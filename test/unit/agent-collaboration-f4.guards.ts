import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { join } from "node:path";
import type { Envelope } from "../../src/protocol.ts";
import type { Guard } from "../fixtures/mutation.ts";
import { request, world } from "../fixtures/agent-collaboration-store.ts";

// F4 gate findings of agent-collaboration-292. F4-1: the reply run of a request the owner started signs a 294 card as an
// owner card. F4-2: a result-less final reply gets the C-4 fallback notice. The modules are parameters so
// test/mutation/agent-collaboration-f4.test.ts can run these guards against a mutated copy of src/ and the bridge.

export async function load(src: string, root: string = join(src, "..")) {
	return {
		storage: await import(join(src, "store.ts")) as typeof import("../../src/store.ts"),
		hub: await import(join(src, "hub.ts")) as typeof import("../../src/hub.ts"),
		approvals: await import(join(src, "approvals.ts")) as typeof import("../../src/approvals.ts"),
		text: await import(join(src, "server-text.ts")) as typeof import("../../src/server-text.ts"),
		control: await import(join(root, "host/omo-bridge/agent-control.ts")) as typeof import("../../host/omo-bridge/agent-control.ts"),
	};
}
type Modules = Awaited<ReturnType<typeof load>>;

/** A bridge collaboration state that is (or is not) a peer and captures the given binding; it counts the input checks. */
function bridgeState(peer: boolean, activationId: string | null, requestId: string | null) {
	const seen = { observed: 0, captured: 0 };
	return { seen, control: {
		isPeer: () => peer,
		// Work 0d5f1d7d: the proof awaits its session read.
		observeClientInput: async () => { seen.observed += 1; },
		capture: () => { seen.captured += 1; return { identity: { activationId }, requestId }; },
	} };
}

function inKorean<T>(m: Modules, run: () => T): T {
	m.text.setServerLanguage(() => "ko");
	try { return run(); } finally { m.text.setServerLanguage(() => "en"); }
}

/**
 * main asked A and the owner cancelled the request before it ran, so the real Store appended one result-less final reply
 * to main. The real Hub runs over that Store with only its dispatch stubbed (no engine).
 */
function finalReplyWorld(m: Modules) {
	const w = world(m.storage);
	const frames: Envelope[] = [];
	const hub = new m.hub.Hub(w.store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko" }, frame => { frames.push(frame); });
	Object.assign(hub, { dispatchCollaboration: async () => {} });
	const { requestId } = w.store.acceptAgentRequest(request("f42:cancel", "A"), w.main, w.gate);
	w.store.cancelAgentRequestAsOwner({ requestId, expectedRevision: w.store.getAgentRequest(requestId)!.revision, reason: "owner_cancelled" });
	return { w, hub, requestId,
		ready() { (hub as unknown as { omoStatus: string }).omoStatus = "ready"; },
		notices: () => frames.filter(f => f.type === "notice").map(f => [f.conv, f.data]),
		close() { w.close(); } };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "F4-1 the reply run of a request the owner started signs its card as an owner card after proving its consumed input", run: async m => {
		// Given: a bound activation with no request to execute (the root request's reply run).
		const { seen, control } = bridgeState(true, "activation-reply", null);
		// When/Then: the card carries no collaboration binding, and the consumed input was checked first.
		strictEqual(await m.control.collaborationToolCard(control), null);
		deepStrictEqual(seen, { observed: 1, captured: 1 });
	} },
	{ name: "F4-1 a peer request execution still signs its card with its activation and names its request", run: async m => {
		const { seen, control } = bridgeState(true, "activation-1", "request-1");
		deepStrictEqual(await m.control.collaborationToolCard(control), { activationId: "activation-1", requestId: "request-1" });
		deepStrictEqual(seen, { observed: 1, captured: 1 });
	} },
	{ name: "F4-1 a peer without its activation is refused as binding_missing; an owner turn is never checked as a peer", run: async m => {
		for (const [activationId, requestId] of [[null, "request-1"], [null, null]] as const) {
			const { control } = bridgeState(true, activationId, requestId);
			await rejects(m.control.collaborationToolCard(control), (error: unknown) => error instanceof Error && error.message === "binding_missing", JSON.stringify([activationId, requestId]));
		}
		const owner = bridgeState(false, "activation-1", "request-1");
		strictEqual(await m.control.collaborationToolCard(owner.control), null);
		deepStrictEqual(owner.seen, { observed: 0, captured: 0 });
		strictEqual(await m.control.collaborationToolCard(undefined), null);
	} },
	{ name: "F4-2 a result-less final reply maps to one reply notice naming its final state and reason; a malformed one gets none", run: m => inKorean(m, () => {
		const final = (data: Record<string, unknown>) => ({ type: "agent.collaboration.final_reply", data });
		deepStrictEqual(m.hub.collaborationNotice(final({ requestId: "r1", direction: "reply", state: "interrupted", reason: "result_missing", resultId: null })),
			{ kind: "collaboration", requestId: "r1", direction: "reply", message: "협업 요청이 결과 없이 끝났습니다: interrupted (result_missing)" });
		for (const event of [
			final({ direction: "reply", state: "cancelled", reason: "owner_cancelled" }),
			final({ requestId: "r1", direction: "reply", reason: "owner_cancelled" }),
			final({ requestId: "r1", direction: "reply", state: "cancelled" }),
			final({ requestId: "r1", direction: "reply", state: 3, reason: "owner_cancelled" }),
			{ type: "agent.collaboration.final_reply", data: null },
			{ type: "agent.collaboration.status", data: { requestId: "r1", direction: "reply", state: "cancelled", reason: "owner_cancelled" } },
		]) strictEqual(m.hub.collaborationNotice(event), null, JSON.stringify(event));
	}) },
	{ name: "F4-2 the reply wake sends one notice for a result-less final reply in the requester's conversation, once, after the engine is ready", run: m => {
		const t = finalReplyWorld(m);
		try {
			inKorean(m, () => {
				const expected = [["main", { kind: "collaboration", requestId: t.requestId, direction: "reply", message: "협업 요청이 결과 없이 끝났습니다: cancelled (owner_cancelled)" }]];
				// A wake before the engine is ready sends nothing and keeps the notice owed.
				t.hub.wakeCollaborationReplies();
				deepStrictEqual(t.notices(), []);
				t.ready();
				t.hub.wakeCollaborationReplies();
				deepStrictEqual(t.notices(), expected);
				// The notice is stored after the final reply in main only, and a later wake adds no second one.
				const events = t.w.store.eventsAfter("main", 0, -1);
				const finalSeq = events.find(e => e.type === "agent.collaboration.final_reply")?.seq ?? Infinity;
				const stored = events.filter(e => e.type === "notice");
				strictEqual(stored.length, 1);
				ok(stored[0]!.seq > finalSeq);
				t.hub.wakeCollaborationReplies();
				deepStrictEqual(t.notices(), expected);
				strictEqual(t.w.store.eventsAfter("A", 0, -1).filter(e => e.type === "notice").length, 0);
			});
		} finally { t.close(); }
	} },
];

/** Hand-written source regressions the guards must kill; the mutation suite runs every one with a fresh seed order. */
export const F4_MUTANTS: readonly { readonly id: string; readonly file: string; readonly anchor: string; readonly remove: string; readonly replace: string }[] = [
	{ id: "root-reply-refused", file: "host/omo-bridge/agent-control.ts", anchor: "if (identity.activationId !== null && requestId === null) return null;",
		remove: "if (identity.activationId !== null && requestId === null) return null;", replace: "void requestId;" },
	{ id: "root-reply-ignores-request", file: "host/omo-bridge/agent-control.ts", anchor: "if (identity.activationId !== null && requestId === null) return null;",
		remove: "identity.activationId !== null && requestId === null", replace: "identity.activationId !== null" },
	{ id: "half-bound-peer-allowed", file: "host/omo-bridge/agent-control.ts", anchor: "if (identity.activationId === null || requestId === null) throw new CollaborationExtensionError(\"binding_missing\");",
		remove: "identity.activationId === null || requestId === null", replace: "false" },
	{ id: "owner-turn-checked-as-peer", file: "host/omo-bridge/agent-control.ts", anchor: "if (!control?.isPeer()) return null;",
		remove: "!control?.isPeer()", replace: "!control" },
	{ id: "final-reply-unmapped", file: "src/hub.ts", anchor: "if (event.type === \"agent.collaboration.final_reply\" && typeof data === \"object\"",
		remove: "event.type === \"agent.collaboration.final_reply\" &&", replace: "false &&" },
	{ id: "final-reply-reason-unchecked", file: "src/hub.ts", anchor: "\"state\" in data && typeof data.state === \"string\" && \"reason\" in data && typeof data.reason === \"string\") {",
		remove: "\"reason\" in data && typeof data.reason === \"string\"", replace: "true" },
	{ id: "wake-skips-final-replies", file: "src/hub.ts", anchor: "for (const reply of this.store.takeFinalReplies()) this.noticeCollaboration(reply);",
		remove: "this.noticeCollaboration(reply);", replace: "void reply;" },
	{ id: "final-reply-not-recorded", file: "src/store.ts", anchor: "this.finalReplyOutbox.add(message.seq);",
		remove: "this.finalReplyOutbox.add(message.seq);", replace: "void message;" },
	{ id: "final-reply-taken-twice", file: "src/store.ts", anchor: "this.finalReplyOutbox.clear();",
		remove: "this.finalReplyOutbox.clear();", replace: "void seqs;" },
];
