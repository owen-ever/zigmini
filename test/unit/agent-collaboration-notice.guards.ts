import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Envelope } from "../../src/protocol.ts";
import type { Guard } from "../fixtures/mutation.ts";

// C-4 fallback notice guards (agent-collaboration-292, gap notify). They take the modules as a parameter so the mutation
// run can execute them against a mutated copy of src/ and web/; node:assert keeps a killed mutant an assertion failure.

export async function load(root: string) {
	const hub: typeof import("../../src/hub.ts") = await import(join(root, "src/hub.ts"));
	const store: typeof import("../../src/store.ts") = await import(join(root, "src/store.ts"));
	const approvals: typeof import("../../src/approvals.ts") = await import(join(root, "src/approvals.ts"));
	const text: typeof import("../../src/server-text.ts") = await import(join(root, "src/server-text.ts"));
	const web: typeof import("../../web/collaboration.js") = await import(join(root, "web/collaboration.js"));
	return { Hub: hub.Hub, collaborationNotice: hub.collaborationNotice, Store: store.Store, DialogGate: approvals.DialogGate,
		setServerLanguage: text.setServerLanguage, isCollaborationFallback: web.isCollaborationFallback, root };
}
export type Modules = Awaited<ReturnType<typeof load>>;

const stt = { name: "fake", transcribe: async () => "" };
const message = (data: Record<string, unknown>) => ({ type: "message.collaboration", data });

function inKorean<T>(m: Modules, run: () => T): T {
	m.setServerLanguage(() => "ko");
	try { return run(); } finally { m.setServerLanguage(() => "en"); }
}

function hubRig(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-collab-notice-"));
	const frames: Envelope[] = [];
	const store = new m.Store(dir);
	const hub = new m.Hub(store, new m.DialogGate(60_000), stt, { cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko" },
		frame => { frames.push(frame); });
	store.createConversation("cB", "B");
	const cursors = () => new Map(store.listConversations().map(c => [c.id, store.recentEvents(c.id, 1).at(-1)?.seq ?? 0]));
	return { store, hub, frames, cursors, close() { store.close(); rmSync(dir, { recursive: true, force: true }); } };
}

/**
 * Runs the Hub's private result finalization over a real Store whose finalize and request lookup return the given result;
 * only those two Store reads are replaced, so the reply-notice loop reads the committed reply messages for real.
 */
function finalizeWith(m: Modules, result: { readonly id: string; readonly requestId: string } | null, replies: readonly [string, Record<string, unknown>][]) {
	const t = hubRig(m);
	try {
		return inKorean(m, () => {
			for (const [conv, data] of replies) t.store.appendEvent(conv, "message.collaboration", data);
			Object.assign(t.store, {
				finalizeAgentActivation: (id: string) => { strictEqual(id, "act-1"); return { result, missing: false }; },
				getAgentRequest: (id: string) => id === "req-1" ? { id, requesterConv: "main", targetConv: "cB" } : null,
			});
			t.hub.attachCollaboration({ gate: () => ({}) } as never);
			(t.hub as unknown as { finalizeCollaboration(activationId: string): void }).finalizeCollaboration("act-1");
			return t.frames.filter(f => f.type === "notice").map(f => [f.conv, f.data]);
		});
	} finally { t.close(); }
}

const reply = (resultId: string, outgoing: boolean, text: string) => ({ requestId: "req-1", rootId: "req-1", resultId, direction: "reply", outgoing, text });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "N1 each collaboration message maps to one notice with exactly kind, requestId, direction and message", run: m => inKorean(m, () => {
		deepStrictEqual(m.collaborationNotice(message({ requestId: "r1", direction: "request", outgoing: true, text: " 요약해 주세요 " })),
			{ kind: "collaboration", requestId: "r1", direction: "request", message: "협업 요청을 보냈습니다: 요약해 주세요" });
		deepStrictEqual(m.collaborationNotice(message({ requestId: "r1", direction: "request", outgoing: false, text: "요약해 주세요" })),
			{ kind: "collaboration", requestId: "r1", direction: "request", message: "협업 요청을 받았습니다: 요약해 주세요" });
		deepStrictEqual(m.collaborationNotice(message({ requestId: "r1", resultId: "x", direction: "reply", text: "DONE" })),
			{ kind: "collaboration", requestId: "r1", direction: "reply", message: "협업 결과를 받았습니다: DONE" });
		deepStrictEqual(m.collaborationNotice(message({ requestId: "r1", resultId: "x", direction: "reply", outgoing: true })),
			{ kind: "collaboration", requestId: "r1", direction: "reply", message: "협업 결과를 보냈습니다." });
		deepStrictEqual(m.collaborationNotice(message({ requestId: "r1", direction: "reply", text: "   " })),
			{ kind: "collaboration", requestId: "r1", direction: "reply", message: "협업 결과를 받았습니다." });
	}) },
	{ name: "N2 anything that is not a well-formed collaboration message gets no notice", run: m => {
		for (const event of [
			{ type: "agent.collaboration.status", data: { requestId: "r1", direction: "request", state: "running" } },
			{ type: "notice", data: { requestId: "r1", direction: "request" } },
			message({ direction: "request", text: "t" }),
			message({ requestId: 7, direction: "request" }),
			message({ requestId: "r1", direction: "other" }),
			message({ requestId: "r1" }),
			{ type: "message.collaboration", data: null },
			{ type: "message.collaboration", data: "r1" },
		]) strictEqual(m.collaborationNotice(event), null, JSON.stringify(event));
	} },
	{ name: "N3 a queued request publishes one fallback notice after each side's message, in that side's conversation, never twice", run: m => {
		const t = hubRig(m);
		try {
			inKorean(m, () => {
				const before = t.cursors();
				t.store.appendEvent("main", "message.collaboration", { requestId: "req-1", rootId: "req-1", direction: "request", text: "검토해 주세요", outgoing: true });
				t.store.appendEvent("cB", "message.collaboration", { requestId: "req-1", rootId: "req-1", direction: "request", text: "검토해 주세요", outgoing: false });
				t.store.appendEvent("cB", "message.collaboration", { requestId: "req-other", rootId: "req-other", direction: "request", text: "다른 요청", outgoing: false });
				t.hub.collaborationQueued("req-1", before);
				const seen = t.frames.map(f => [f.conv, f.type, (f.data as { requestId?: string }).requestId, (f.data as { kind?: string }).kind ?? null]);
				deepStrictEqual(seen, [
					["main", "message.collaboration", "req-1", null], ["main", "notice", "req-1", "collaboration"],
					["cB", "message.collaboration", "req-1", null], ["cB", "notice", "req-1", "collaboration"],
				]);
				deepStrictEqual(t.frames.filter(f => f.type === "notice").map(f => f.data), [
					{ kind: "collaboration", requestId: "req-1", direction: "request", message: "협업 요청을 보냈습니다: 검토해 주세요" },
					{ kind: "collaboration", requestId: "req-1", direction: "request", message: "협업 요청을 받았습니다: 검토해 주세요" },
				]);
				for (const conv of ["main", "cB"]) {
					const stored = t.store.eventsAfter(conv, 0, -1).filter(e => e.type === "notice");
					strictEqual(stored.length, 1, conv);
					ok(typeof t.frames.find(f => f.conv === conv && f.type === "notice")?.seq === "number", conv);
				}
				// A later publication pass over the same request (nothing new committed) adds no second notice.
				const count = t.frames.length;
				t.hub.collaborationQueued("req-1", t.cursors());
				strictEqual(t.frames.length, count);
			});
		} finally { t.close(); }
	} },
	{ name: "N4 the web skips only the well-formed collaboration fallback notice", run: m => {
		strictEqual(m.isCollaborationFallback({ type: "notice", data: { kind: "collaboration", requestId: "r", direction: "request", message: "m" } }), true);
		strictEqual(m.isCollaborationFallback({ type: "notice", data: { kind: "collaboration", requestId: "r", direction: "reply", message: "m" } }), true);
		for (const event of [
			{ type: "notice", data: { kind: "version", requestId: "r", direction: "request", message: "m" } },
			{ type: "notice", data: { kind: "collaboration", direction: "request", message: "m" } },
			{ type: "notice", data: { kind: "collaboration", requestId: 3, direction: "request", message: "m" } },
			{ type: "notice", data: { kind: "collaboration", requestId: "r", direction: "other", message: "m" } },
			{ type: "message.collaboration", data: { kind: "collaboration", requestId: "r", direction: "request" } },
			{ type: "notice", data: null }, null, undefined,
		]) strictEqual(m.isCollaborationFallback(event), false, JSON.stringify(event));
	} },
	{ name: "N6 a committed result publishes one reply notice on the requester then the target, only for that result's own reply", run: m => {
		deepStrictEqual(finalizeWith(m, { id: "res-1", requestId: "req-1" }, [["main", reply("res-1", false, "DONE")], ["cB", reply("res-1", true, "DONE")]]), [
			["main", { kind: "collaboration", requestId: "req-1", direction: "reply", message: "협업 결과를 받았습니다: DONE" }],
			["cB", { kind: "collaboration", requestId: "req-1", direction: "reply", message: "협업 결과를 보냈습니다: DONE" }],
		]);
		// A side whose last collaboration message is another result's reply gets no notice for this result.
		deepStrictEqual(finalizeWith(m, { id: "res-1", requestId: "req-1" }, [["main", reply("res-1", false, "DONE")], ["cB", reply("res-1", true, "DONE")], ["cB", reply("res-old", true, "OLD")]]), [
			["main", { kind: "collaboration", requestId: "req-1", direction: "reply", message: "협업 결과를 받았습니다: DONE" }],
		]);
		// No committed result (result_missing or nothing to do) and an unknown request publish nothing.
		deepStrictEqual(finalizeWith(m, null, [["main", reply("res-1", false, "DONE")], ["cB", reply("res-1", true, "DONE")]]), []);
		deepStrictEqual(finalizeWith(m, { id: "res-1", requestId: "req-gone" }, [["main", reply("res-1", false, "DONE")], ["cB", reply("res-1", true, "DONE")]]), []);
	} },
	{ name: "N5 the web notice case checks the fallback before it draws a system line", run: m => {
		const source = readFileSync(join(m.root, "web/app.js"), "utf8");
		const start = source.indexOf("\t\tcase \"notice\":\n");
		ok(start > 0, "notice case missing");
		const body = source.slice(start, source.indexOf("break;", source.indexOf("systemLine(", start)));
		ok(/\n\t\t\tif \(isCollaborationFallback\(e\)\) break;\n\t\t\tsystemLine\(t\("chat\.notice"/.test(body), body);
		ok(/import \{[^}]*\bisCollaborationFallback\b[^}]*\} from "\.\/collaboration\.js";/.test(source), "import missing");
	} },
];
