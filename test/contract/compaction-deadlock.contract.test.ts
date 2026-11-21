import { expect, test } from "bun:test";
import { EventEmitter, once } from "node:events";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { Hub } from "../../src/hub.ts";
import { OmoClient, OmoCommandError } from "../../src/omo/client.ts";
import type { Envelope } from "../../src/protocol.ts";
import { Store } from "../../src/store.ts";
import { candidatePolicy, seedCompaction } from "../fixtures/compaction-policy.ts";
import { startHarness, within } from "./harness.ts";

type Request = { readonly summary: boolean; readonly messages: readonly { readonly role: string; readonly content?: unknown }[] };
type Call = { readonly type: string; readonly params: Record<string, unknown>; error?: unknown };
const REFUSAL = "Context remains above the compaction threshold because compaction did not complete. Retry the prompt to run compaction again, or start a new session.";

async function rig() {
	let hub: Hub | undefined;
	const h = await startHarness({
		modelGeometry: { contextWindow: 131_072, maxTokens: 4096 },
		modelFixture: new URL("../fixtures/compaction-deadlock-model.ts", import.meta.url).pathname,
		extensions: [new URL("../fixtures/compaction-runtime-probe.ts", import.meta.url).pathname],
		onEvent(event) { hub?.onEvent(event); },
	});
	const db = new Store(join(h.home, "deadlock-db"));
	const events: Envelope[] = [];
	const signals = new EventEmitter();
	const calls: Call[] = [];
	const retirementCallsAtRotation: number[] = [];
	const command = h.omo.command.bind(h.omo);
	h.omo.command = async <T>(type: string, params: Record<string, unknown> = {}): Promise<T> => {
		const call: Call = { type, params };
		calls.push(call);
		try { return await command<T>(type, params); }
		catch (error) { call.error = error; throw error; }
		finally { signals.emit(`rpc.finished:${type}`, call); }
	};
	try {
		const main = new Hub(db, new DialogGate(60_000), { name: "fake", transcribe: async () => "" }, {
			cwd: h.workDir, sessionDir: h.sessionDir, permissionPreset: "read-only", sttLanguage: "en",
		}, (event) => {
			events.push(event);
			if (event.type === "session.rotated") retirementCallsAtRotation.push(
				calls.filter((call) => call.type === "abort" || call.type === "close_session").length,
			);
			signals.emit(`hub:${event.type}`, event);
		});
		hub = main;
		const policy = await candidatePolicy();
		const reserve = Math.min(policy.settings.reserveTokens, 131_072);
		const seeded = await seedCompaction(h, "public-deadlock.jsonl", 131_072 - reserve + 1024);
		db.rotateThread("main", seeded.path, new Date().toISOString(), null, null);
		main.attachOmo(h.omo);
		await main.onOmoStatus("ready");
		await main.commands("main");
		const opened = calls.find((call) => call.type === "open_session");
		expect(opened?.params.sessionPath).toBe(seeded.path);
		const listed = await command<{ sessions: { sessionId: string; sessionPath: string }[] }>("list_sessions", { include_all: true });
		const sessionId = listed.sessions.find((session) => session.sessionPath === seeded.path)?.sessionId;
		if (!sessionId) throw new TypeError("seeded_session_missing");
		const available = await command<{ models: { provider: string; id: string; contextWindow: number }[] }>("get_available_models", { sessionId });
		expect(available.models.find((model) => model.provider === "fake" && model.id === "fake-2")?.contextWindow).toBe(2_000_000);
		return {
			h, db, hub: main, events, calls, retirementCallsAtRotation, command, sessionId, oldPath: seeded.path,
			wait: (type: string) => within(once(signals, type.startsWith("rpc.") ? type : `hub:${type}`), type, 60_000),
			send: (text: string) => main.sendText("main", text, { channel: "web", adapter: "deadlock-contract" }, "owner"),
			requests: async (): Promise<Request[]> => (await fetch(`${h.fakeModelUrl}/__requests`)).json(),
			mode: async (mode: string) => { expect((await fetch(`${h.fakeModelUrl}/__mode/${mode}`)).ok).toBe(true); },
			async stop() {
				const errors: unknown[] = [];
				for (const close of [() => main.onOmoStatus("disconnected"), () => h.stop(), () => db.close()]) {
					try { await close(); } catch (error) { errors.push(error); }
				}
				signals.removeAllListeners();
				expect(existsSync(dirname(h.home))).toBe(false);
				if (errors.length) throw new AggregateError(errors, "deadlock contract cleanup failed");
			},
		};
	} catch (error) {
		await h.stop();
		db.close();
		throw error;
	}
}

test("bug 224: a required-compaction refusal closes only its input and manual rotation answers the next message", async () => {
	// Given: a real resumed session above the hard reserve, with a summary provider that refuses (a structured refusal,
	// which improvement 357 plan R-4' keeps ineligible for the deterministic fallback, unlike an empty body).
	const t = await rig();
	try {
		await t.mode("refused");
		const mark = t.h.events.length;
		const failed = t.h.waitForEvent("failed blocking compaction", (event) =>
			t.h.events.indexOf(event) >= mark && event.sessionId === t.sessionId &&
			event.type === "compaction_end" && event.accepted === false, 60_000);
		// When: Hub sends the user input through the real bridge and native prompt admission.
		await t.send("PUBLIC_REFUSED_INPUT");
		const failure = await failed;
		const prompt = t.calls.find((call) => call.type === "prompt");
		console.log("DEADLOCK_ADMISSION", JSON.stringify({
			error: prompt?.error instanceof OmoCommandError ? { command: prompt.error.command, code: prompt.error.code } : String(prompt?.error),
			events: t.h.events.slice(mark).map((event) => ({ type: event.type, reason: event.reason,
				accepted: event.accepted, blocking: event.blocking, failure: event.failure })),
			requestKinds: (await t.requests()).map((request) => request.summary ? "summary" : "main"),
		}));
		// Then: refusal is exact, the input is terminal, history survives, and no replay occurs.
		expect(prompt?.error).toBeInstanceOf(OmoCommandError);
		if (!(prompt?.error instanceof OmoCommandError)) throw new TypeError("required_compaction_refusal_missing");
		expect(prompt.error.command).toBe("prompt");
		expect(prompt.error.code).toBe(REFUSAL);
		expect(failure.failure).toMatchObject({ kind: "refused" });
		const input = t.events.find((event) => event.type === "main.input");
		expect(t.events.filter((event) => event.type === "main.input.handled").map((event) => event.data))
			.toEqual([{ input_seq: input?.seq, reason: "prompt_rejected" }]);
		expect(t.db.mainTurn("main")).toBeNull();
		expect(t.db.recentEvents("main", 100).filter((event) => event.type === "message.user").map((event) => event.data))
			.toContainEqual(expect.objectContaining({ text: "PUBLIC_REFUSED_INPUT" }));
		expect((await t.requests()).map((request) => request.summary)).toEqual([true]);
		await t.hub.recover();
		expect(t.calls.filter((call) => call.type === "prompt")).toHaveLength(1);
		const rotated = t.wait("session.rotated");
		await t.hub.rotateSession("main", "manual");
		expect((await rotated)[0].data).toMatchObject({ reason: "manual", from: t.oldPath });
		expect(existsSync(t.oldPath)).toBe(true);
		expect(t.db.getConversation("main")?.threadId).not.toBe(t.oldPath);
		const final = t.wait("message.final");
		const done = t.wait("turn.completed");
		await t.send("PUBLIC_AFTER_MANUAL");
		expect((await final)[0].data).toMatchObject({ text: "PUBLIC_DEADLOCK_ANSWER" });
		await done;
		const mainRequests = (await t.requests()).filter((request) => !request.summary);
		expect(mainRequests).toHaveLength(1);
		expect(JSON.stringify(mainRequests[0]?.messages)).toContain("PUBLIC_AFTER_MANUAL");
		expect(t.calls.filter((call) => call.type === "prompt")).toHaveLength(2);
	} finally { await t.stop(); }
}, 180_000);

test("bug 224: two real blocking failures rotate without close confirmation and detach late old-session output", async () => {
	// Given: an independent attachment retains the old engine session after Hub abandons it.
	const t = await rig();
	let observer: OmoClient | undefined;
	let forwardOld = false;
	try {
		await t.mode("refused");
		const ready = Promise.withResolvers<void>();
		const oldEvents = new EventEmitter();
		const extra = new OmoClient(t.h.url, t.h.token, {
			onStatus(status) { if (status === "ready") ready.resolve(); },
			onEvent(event) {
				if (forwardOld) t.hub.onEvent(event);
				oldEvents.emit(`native:${event.type}`, event);
				if (event.type === "message_end" && typeof event.message === "object" && event.message !== null &&
					"role" in event.message && event.message.role === "assistant") oldEvents.emit("native:assistant_end", event);
			},
		});
		observer = extra;
		extra.start();
		await within(ready.promise, "observer ready", 10_000);
		const old = await extra.command<{ sessionId: string }>("open_session", {
			sessionPath: t.oldPath, cwd: t.h.workDir, kind: "interactive",
		});
		// When: the real engine rejects two distinct automatic blocking summary requests (one per user message).
		// Improvement 230: a failed manual summary (RPC compact) does not count, so the failures come from prompt admission.
		const requestIds: unknown[] = [];
		const rotated = t.wait("session.rotated");
		void rotated.catch(() => {});
		const closed = t.wait("rpc.finished:close_session");
		void closed.catch(() => {});
		for (let index = 0; index < 2; index++) {
			const mark = t.h.events.length;
			const end = t.h.waitForEvent(`blocking failure ${index}`, (event) =>
				t.h.events.indexOf(event) >= mark && event.sessionId === t.sessionId &&
				event.type === "compaction_end", 60_000);
			await t.send(`PUBLIC_BLOCKED_INPUT_${index}`);
			const event = await end;
			expect(event.reason).toBe("pre_prompt");
			expect(event.accepted).toBe(false);
			expect(event.blocking).not.toBe(false);
			// A structured refusal: R-4' keeps it a real failure (no fallback), so it still counts toward rotation.
			expect(event.failure).toMatchObject({ kind: "refused" });
			requestIds.push(event.requestId);
			if (index === 0) expect(t.events.filter((event) => event.type === "session.rotated")).toHaveLength(0);
		}
		// Then: rotation does not depend on the still-attached old session disappearing.
		expect(new Set(requestIds).size).toBe(2);
		expect(requestIds.every((id) => typeof id === "string")).toBe(true);
		expect(t.events.filter((event) => event.type === "session.rotated")).toHaveLength(1);
		expect((await rotated)[0].data).toMatchObject({ reason: "compaction_failed", from: t.oldPath });
		expect(t.retirementCallsAtRotation).toEqual([0]);
		expect(t.db.getConversation("main")?.threadId).not.toBe(t.oldPath);
		await closed;
		const listed = await t.command<{ sessions: { sessionPath: string }[] }>("list_sessions", { include_all: true });
		expect(listed.sessions.some((session) => session.sessionPath === t.oldPath)).toBe(true);
		expect(existsSync(t.oldPath)).toBe(true);
		expect(t.calls.filter((call) => call.type === "abort" || call.type === "close_session")
			.map((call) => [call.type, call.params.sessionId])).toEqual([["abort", t.sessionId], ["close_session", t.sessionId]]);
		expect((await t.requests()).filter((request) => request.summary)).toHaveLength(2);
		const final = t.wait("message.final");
		const done = t.wait("turn.completed");
		const promptsBeforeNext = t.calls.filter((call) => call.type === "prompt").length;
		await t.send("PUBLIC_AFTER_FAILURES");
		expect((await final)[0].data).toMatchObject({ text: "PUBLIC_DEADLOCK_ANSWER" });
		await done;
		// The two refused triggering prompts went to the old session; nothing after the rotation does.
		expect(t.calls.filter((call) => call.type === "prompt").slice(promptsBeforeNext).map((call) => call.params.sessionId)).not.toContain(t.sessionId);
		const mainRequests = (await t.requests()).filter((request) => !request.summary);
		expect(mainRequests).toHaveLength(1);
		const wire = JSON.stringify(mainRequests[0]?.messages);
		expect(wire).toContain("PUBLIC_AFTER_FAILURES");
		expect(wire).toContain(t.oldPath);
		await t.mode("normal");
		// Let the retained old session answer without another compaction by selecting the larger fake model.
		await extra.command("set_model", { sessionId: old.sessionId, provider: "fake", modelId: "fake-2" });
		const count = t.events.filter((event) => event.type === "message.final").length;
		const late = within(once(oldEvents, "native:agent_settled"), "old session late answer", 60_000);
		const assistant = within(once(oldEvents, "native:assistant_end"), "old session assistant output", 60_000);
		forwardOld = true;
		await extra.command("prompt", { sessionId: old.sessionId, message: "PUBLIC_LATE_OLD_INPUT" });
		expect((await assistant)[0]).toMatchObject({ sessionId: old.sessionId, message: { role: "assistant", stopReason: "stop" } });
		await late;
		expect(t.events.filter((event) => event.type === "message.final")).toHaveLength(count);
		expect(JSON.stringify((await t.requests()).filter((request) => !request.summary).at(-1)?.messages)).toContain("PUBLIC_LATE_OLD_INPUT");
		await extra.command("close_session", { sessionId: old.sessionId });
	} finally {
		observer?.stop();
		await t.stop();
	}
}, 180_000);

test("357 contract change: a terminal provider summary failure applies the protected fallback and does not rotate", async () => {
	// Given: the stimulus the two bug 224 tests used before improvement 357, a terminal provider error on the summary.
	const t = await rig();
	try {
		await t.mode("provider");
		const mark = t.h.events.length;
		const end = t.h.waitForEvent("fallback compaction", (event) =>
			t.h.events.indexOf(event) >= mark && event.sessionId === t.sessionId && event.type === "compaction_end", 60_000);
		const final = t.wait("message.final");
		const done = t.wait("turn.completed");
		// When: the user input reaches native prompt admission above the hard reserve.
		await t.send("PUBLIC_PROVIDER_FAILURE_INPUT");
		const event = await end;
		// Then (plan R-4'): the engine applies the deterministic fallback instead of failing, so the input is answered
		// in the same session, nothing counts toward the bug 224 rotation, and the input is not rejected.
		expect(event.reason).toBe("pre_prompt");
		expect(event.accepted).toBe(true);
		expect(event.fallback).toMatchObject({ summaryFailure: { kind: "provider", requestSent: true } });
		expect((await final)[0].data).toMatchObject({ text: "PUBLIC_DEADLOCK_ANSWER" });
		await done;
		expect(t.calls.filter((call) => call.type === "prompt").map((call) => call.error)).toEqual([undefined]);
		expect(t.events.filter((event) => event.type === "session.compaction").map((event) => (event.data as { status?: string }).status))
			.toEqual(["running", "completed"]);
		expect(t.events.filter((event) => event.type === "main.input.handled")).toHaveLength(0);
		expect(t.events.filter((event) => event.type === "session.rotated")).toHaveLength(0);
		expect(t.calls.filter((call) => call.type === "abort" || call.type === "close_session")).toHaveLength(0);
		expect(t.db.getConversation("main")?.threadId).toBe(t.oldPath);
		expect((await t.requests()).map((request) => request.summary)).toEqual([true, false]);
	} finally { await t.stop(); }
}, 180_000);
