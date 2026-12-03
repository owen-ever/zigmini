import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Envelope } from "../../src/protocol.ts";
import { openIsolatedEmptyStore } from "../fixtures/isolated-empty-store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
export interface Modules {
	readonly hub: typeof import("../../src/hub.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly client: typeof import("../../src/omo/client.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: "// Hold user admission through RPC settlement", lines: 2 },
	{ file: "src/hub.ts", anchor: "for (const release of rt.promptAdmissions) release();", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (rt.promptAdmissions.delete(releaseAdmission)) rt.admitting -= 1;", lines: 1 },
	{ file: "src/hub.ts", anchor: "// A retired session's late answer", lines: 2 },
	{ file: "src/hub.ts", anchor: "// Bug 224: the engine refused this prompt before accepting it", lines: 5 },
	{ file: "src/hub.ts", anchor: "if (retired) return;", lines: 1 },
	{ file: "src/hub.ts", anchor: "const residue = this.residualTurn(convId, reason);", lines: 2 },
	{ file: "src/hub.ts", anchor: "(this.rotationHeldFor(convId, forced) && (residue === null", lines: 1 },
	{ file: "src/hub.ts", anchor: "private residualTurn(conv: string, reason: RotationReason)", lines: 10 },
	{ file: "src/hub.ts", anchor: "private compactionFailuresInRow(conv: string)", lines: 9 },
	{ file: "src/hub.ts", anchor: "if (this.compactionFailuresInRow(conv) >=", lines: 1 },
	{ file: "src/hub.ts", anchor: "// Bug 224: nothing the retired session left unfinished can run any more", lines: 4 },
	{ file: "src/hub.ts", anchor: "private openFreshSession(convId: string)", lines: 25 },
];

const REFUSAL = "Context remains above the compaction threshold because compaction did not complete. Retry the prompt to run compaction again, or start a new session.";
/** The 5.1.51 rollback engine's wording of the same refusal (no retry hint). */
const ROLLBACK_REFUSAL = "Context remains above the compaction threshold because compaction did not complete";
const SRC = { channel: "web" as const, adapter: "guard" };
type Call = { type: string; params: Record<string, unknown> };

function data(event: Envelope | undefined): Record<string, unknown> {
	if (!event || typeof event.data !== "object" || event.data === null) throw new Error("fixture_event_missing");
	return event.data as Record<string, unknown>;
}

/** Real Hub and Store; only the engine RPC transport is replaced (as in compaction-notices.guards.ts). */
export async function withHub(m: Modules, run: (t: ReturnType<typeof rigParts>) => Promise<void>): Promise<void> {
	const t = rigParts(m);
	try {
		await t.hub.onOmoStatus("ready");
		await run(t);
	} finally {
		await t.hub.onOmoStatus("disconnected");
		t.store.close();
		rmSync(t.dir, { recursive: true, force: true });
	}
}

export function rigParts(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-compaction-deadlock-"));
	const store = openIsolatedEmptyStore(m.store.Store, dir);
	const events: Envelope[] = [];
	const calls: Call[] = [];
	const waiters: { type: string; count: number; resolve: () => void }[] = [];
	const state = {
		ids: ["rpc-1", "rpc-2", "rpc-3"], current: "", sessionPath: "",
		busy: {} as Record<string, unknown>, promptErrors: [] as unknown[],
		promptGate: null as Promise<void> | null,
		modelsGate: null as Promise<void> | null,
		customGate: null as Promise<void> | null,
		duringState: null as (() => void) | null,
		models: [] as { provider: string; id: string; name: string }[],
	};
	const rpc = Object.assign(new m.client.OmoClient("ws://127.0.0.1:1", "fixture", { onEvent() {}, onStatus() {} }), {
		async command(type: string, params: Record<string, unknown> = {}) {
			calls.push({ type, params });
			for (const waiter of [...waiters]) {
				if (calls.filter((call) => call.type === waiter.type).length < waiter.count) continue;
				waiters.splice(waiters.indexOf(waiter), 1);
				waiter.resolve();
			}
			if (type === "list_sessions") return { sessions: [] };
			if (type === "open_session") {
				state.sessionPath = String(params.sessionPath);
				state.current = state.ids.shift() ?? "rpc-extra";
				return { sessionId: state.current, state: { sessionId: `native-${state.current}`, isStreaming: false, pendingQuestions: [] } };
			}
			if (type === "get_entries") return { entries: [], leafId: null };
			if (type === "get_commands") return { commands: [] };
			if (type === "get_available_models") {
				if (state.modelsGate) await state.modelsGate;
				return { models: state.models };
			}
			if (type === "get_state") {
				const during = state.duringState;
				state.duringState = null;
				during?.();
			}
			if (type === "get_state") return { sessionId: `native-${state.current}`, sessionFile: state.sessionPath,
				isStreaming: false, isCompacting: false, isBashRunning: false, pendingMessageCount: 0,
				pendingQuestions: [], retryAttempt: 0, thinkingLevel: "high", autoCompactionEnabled: true, ...state.busy };
			if (type === "extension_request") return { version: 1, status: "ready", reason: null,
				sessionId: `native-${state.current}`, sessionPath: state.sessionPath };
			if (type === "prompt") {
				if (state.promptGate) await state.promptGate;
				const error = state.promptErrors.shift();
				if (error) throw error;
				return { disposition: "started" };
			}
			if (type === "send_custom_message" && state.customGate) await state.customGate;
			return {};
		},
	});
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: join(dir, "sessions"), permissionPreset: "read-only", sttLanguage: "ko" },
		(event) => events.push(event));
	hub.attachOmo(rpc);
	const waitCall = (type: string, count: number) => calls.filter((call) => call.type === type).length >= count
		? Promise.resolve()
		: new Promise<void>((resolve) => waiters.push({ type, count, resolve }));
	const typed = (type: string) => events.filter((event) => event.type === type);
	const saidByUser = () => store.recentEvents("main", 1_000).filter((event) => event.type === "message.user")
		.map((event) => (event.data as { text?: string }).text);
	const named = (type: string) => calls.filter((call) => call.type === type);
	/** A main input a turn still holds with no engine run behind it: the shape a refused or lost delivery leaves. */
	const residue = (text: string) => {
		const message = store.appendEvent("main", "message.user", { text });
		return store.appendEvent("main", "main.input", { origin: "user", input_ref: { message_seq: message.seq },
			session_path: store.getConversation("main")?.threadId, handoff: null });
	};
	const compaction = (sessionId: string, requestId: string, outcome: "failed" | "completed" | "cancelled") => {
		hub.onEvent({ type: "compaction_start", sessionId, reason: "threshold", requestId });
		if (outcome === "cancelled") return hub.onEvent({ type: "compaction_end", sessionId, reason: "threshold", requestId, aborted: true });
		return hub.onEvent(outcome === "failed"
			? { type: "compaction_end", sessionId, reason: "threshold", requestId, accepted: false, aborted: false,
				failure: { kind: "quota", provider: "fixture-provider", model: "fixture-model" },
				errorMessage: "Compaction failed; previous context retained" }
			: { type: "compaction_end", sessionId, reason: "threshold", requestId, accepted: true, result: { summary: "fixture" } });
	};
	const storedTypes = () => store.recentEvents("main", 1_000).map((event) => event.type);
	return { dir, store, events, calls, state, hub, waitCall, typed, saidByUser, storedTypes, named, residue, compaction, m };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "failed compactions cannot start a second retirement during manual rotation", run: (m) => withHub(m, async (t) => {
		// Given: failure events arrive while the manual rotation is reading engine state.
		await t.hub.commands("main");
		t.state.duringState = () => {
			t.compaction("rpc-1", "during-rotation-1", "failed");
			t.compaction("rpc-1", "during-rotation-2", "failed");
		};
		// When: the manual rotation owns retirement.
		await t.hub.rotateSession("main", "manual");
		// Then: no automatic retirement races it or replaces its result.
		deepStrictEqual(t.typed("session.rotated").map((event) => data(event).reason), ["manual"]);
		strictEqual(t.named("close_session").length, 1);
		strictEqual(t.named("abort").length, 0);
	}) },
	{ name: "fresh retirement releases only the old prompt admission and late settlement keeps the new hold", run: (m) => withHub(m, async (t) => {
		// Given: the old session's prompt remains unanswered.
		await t.hub.commands("main");
		const oldGate = Promise.withResolvers<void>();
		const newGate = Promise.withResolvers<void>();
		t.state.promptGate = oldGate.promise;
		const oldEntered = t.waitCall("prompt", 1);
		const oldSending = t.hub.sendText("main", "old admission", SRC, "owner");
		await oldEntered;
		let newSending: Promise<void> | undefined;
		try {
			// When: two failed compactions retire that session without settling the prompt.
			await t.compaction("rpc-1", "old-failure-1", "failed");
			await t.compaction("rpc-1", "old-failure-2", "failed");
			await t.hub.commands("main");
			// Then: the new idle session can rotate despite the old unanswered RPC.
			await t.hub.rotateSession("main", "manual");
			strictEqual(t.typed("session.rotated").length, 2);

			// A new request gets its own admission, which an old acknowledgement must not release.
			t.state.promptGate = newGate.promise;
			const newEntered = t.waitCall("prompt", 2);
			newSending = t.hub.sendText("main", "new admission", SRC, "owner");
			await newEntered;
			oldGate.resolve();
			await oldSending;
			await rejects(t.hub.rotateSession("main", "manual"), /turn_running/);
			strictEqual(t.typed("session.rotated").length, 2);
		} finally {
			oldGate.resolve();
			newGate.resolve();
			await oldSending;
			await newSending;
		}
		await t.hub.rotateSession("main", "manual");
		strictEqual(t.typed("session.rotated").length, 3);
	}) },
	{ name: "manual rotation waits for user prompt admission until its RPC settles", run: (m) => withHub(m, async (t) => {
		// Given: an idle engine has received a prompt, but has not acknowledged it.
		await t.hub.commands("main");
		const gate = Promise.withResolvers<void>();
		t.state.promptGate = gate.promise;
		const entered = t.waitCall("prompt", 1);
		const sending = t.hub.sendText("main", "pending admission", SRC, "owner");
		await entered;
		try {
			// When: manual rotation races that pending admission.
			await rejects(t.hub.rotateSession("main", "manual"), /turn_running/);
			// Then: the session and input remain owned by the in-flight request.
			strictEqual(t.named("close_session").length, 0);
			strictEqual(t.typed("session.rotated").length, 0);
			ok(t.store.mainTurn("main") !== null);
		} finally {
			gate.resolve();
			await sending;
		}
		// Settlement releases the admission hold; the existing idle-residue path still works.
		await t.hub.rotateSession("main", "manual");
		strictEqual(t.typed("session.rotated").length, 1);
	}) },
	{ name: "a prompt the engine refused before acceptance closes only its input and keeps the message", run: (m) => withHub(m, async (t) => {
		// Given: the engine refuses the next prompt because compaction did not complete.
		t.state.promptErrors.push(new m.client.OmoCommandError("prompt", REFUSAL));
		// When: the user sends a message.
		await t.hub.sendText("main", "refused message", SRC, "owner");
		// Then: the turn holds nothing, the input is closed as refused, and the message stays in history.
		strictEqual(t.named("prompt").length, 1);
		strictEqual(t.store.mainTurn("main"), null);
		const input = t.typed("main.input").at(-1);
		deepStrictEqual(t.typed("main.input.handled").map(data), [{ input_seq: input?.seq, reason: "prompt_rejected" }]);
		ok(t.saidByUser().includes("refused message"));
		strictEqual(data(t.typed("error").at(-1)).kind, "compaction-required");
		strictEqual(t.typed("turn.completed").length, 0);
	}) },
	{ name: "the rollback engine's refusal wording also closes only its input", run: (m) => withHub(m, async (t) => {
		t.state.promptErrors.push(new m.client.OmoCommandError("prompt", ROLLBACK_REFUSAL));
		await t.hub.sendText("main", "rollback refusal", SRC, "owner");
		strictEqual(t.store.mainTurn("main"), null);
		const input = t.typed("main.input").at(-1);
		deepStrictEqual(t.typed("main.input.handled").map(data), [{ input_seq: input?.seq, reason: "prompt_rejected" }]);
		strictEqual(data(t.typed("error").at(-1)).kind, "compaction-required");
	}) },
	{ name: "a late refusal from the retired session neither closes its input again nor reports an error", run: (m) => withHub(m, async (t) => {
		// Given: the old session holds an unanswered prompt that it will refuse.
		await t.hub.commands("main");
		const gate = Promise.withResolvers<void>();
		t.state.promptGate = gate.promise;
		t.state.promptErrors.push(new m.client.OmoCommandError("prompt", REFUSAL));
		const entered = t.waitCall("prompt", 1);
		const sending = t.hub.sendText("main", "late refusal", SRC, "owner");
		await entered;
		let errorsBefore = 0;
		try {
			// When: two failed compactions open a fresh session before the refusal arrives.
			await t.compaction("rpc-1", "late-failure-1", "failed");
			await t.compaction("rpc-1", "late-failure-2", "failed");
			strictEqual(t.typed("session.rotated").length, 1);
		} finally {
			errorsBefore = t.typed("error").length;
			gate.resolve();
			await sending;
		}
		// Then: the retirement's close is the only one, and the user sees no refusal after the switch.
		deepStrictEqual(t.typed("main.input.handled").filter((event) => data(event).reason === "prompt_rejected"), []);
		deepStrictEqual(t.typed("error").slice(errorsBefore).map((event) => data(event).kind ?? data(event).message), []);
		strictEqual(t.store.mainTurn("main"), null);
	}) },
	{ name: "repeated refusals close each input and nothing accumulates", run: (m) => withHub(m, async (t) => {
		for (const text of ["first", "second"]) {
			t.state.promptErrors.push(new m.client.OmoCommandError("prompt", REFUSAL));
			await t.hub.sendText("main", text, SRC, "owner");
		}
		strictEqual(t.store.mainTurn("main"), null);
		deepStrictEqual(t.typed("main.input.handled").map((event) => data(event).input_seq), t.typed("main.input").map((event) => event.seq));
		deepStrictEqual(t.saidByUser(), ["first", "second"]);
	}) },
	{ name: "unknown delivery and look-alike errors keep the input open", run: async (m) => {
		const lookAlikes = [
			new Error("omo_disconnected"),
			new Error(REFUSAL),
			new m.client.OmoCommandError("prompt", "open_failed: session_worker_exited"),
			new m.client.OmoCommandError("send_custom_message", REFUSAL),
			new m.client.OmoCommandError("open_session", REFUSAL),
			new m.client.OmoCommandError("prompt", `${REFUSAL}.`),
			new m.client.OmoCommandError("prompt", `${ROLLBACK_REFUSAL}.`),
		];
		for (const error of lookAlikes) {
			await withHub(m, async (t) => {
				t.state.promptErrors.push(error);
				await t.hub.sendText("main", "maybe delivered", SRC, "owner");
				ok(t.store.mainTurn("main") !== null, `input stays open after ${String(error)}`);
				strictEqual(t.typed("main.input.handled").length, 0);
			});
		}
	} },
	{ name: "a refused native continuation stays open", run: (m) => withHub(m, async (t) => {
		t.state.promptErrors.push(new m.client.OmoCommandError("prompt", REFUSAL));
		await t.hub.sendText("main", ".", SRC, "owner");
		ok(t.store.mainTurn("main") !== null);
		strictEqual(t.typed("main.input.handled").length, 0);
	}) },
	{ name: "manual rotation retires a residual turn on a proven-idle engine and never replays it", run: (m) => withHub(m, async (t) => {
		// Given: an open session and a turn left with an input no engine run will consume.
		await t.hub.commands("main");
		const from = t.store.getConversation("main")?.threadId;
		t.residue("residual input");
		// When: an automatic rotation and then a manual one are requested.
		const asked = t.named("get_state").length;
		for (const reason of ["age", "size", "compactions"] as const) await rejects(t.hub.rotateSession("main", reason), /turn_running/);
		strictEqual(t.named("get_state").length, asked, "a held rotation refuses before asking the engine");
		await t.hub.rotateSession("main", "manual");
		// Then: only the manual rotation retires the session; the turn closes as interrupted without any replay.
		strictEqual(t.named("close_session").length, 1);
		deepStrictEqual(t.typed("turn.completed").map((event) => data(event).status), ["interrupted"]);
		strictEqual(t.store.mainTurn("main"), null);
		strictEqual(t.named("prompt").length, 0);
		ok(t.saidByUser().includes("residual input"));
		ok(t.store.getConversation("main")?.threadId !== from);
		deepStrictEqual(t.typed("session.rotated").map((event) => data(event).reason), ["manual"]);
	}) },
	{ name: "manual rotation over a residual turn still refuses a busy or unproven engine", run: async (m) => {
		const busy: Record<string, unknown>[] = [
			{ isCompacting: true }, { retryAttempt: 2 }, { isStreaming: true }, { pendingMessageCount: 1 }, { isCompacting: undefined },
		];
		for (const state of busy) {
			await withHub(m, async (t) => {
				await t.hub.commands("main");
				const from = t.store.getConversation("main")?.threadId;
				t.residue("residual input");
				t.state.busy = state;
				await rejects(t.hub.rotateSession("main", "manual"), /session_native_busy/);
				strictEqual(t.named("close_session").length, 0);
				strictEqual(t.typed("turn.completed").length, 0);
				strictEqual(t.store.getConversation("main")?.threadId, from);
			});
		}
	} },
	{ name: "manual rotation still refuses a running turn and an in-flight work wake", run: async (m) => {
		await withHub(m, async (t) => {
			await t.hub.commands("main");
			t.residue("residual input");
			t.hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
			await rejects(t.hub.rotateSession("main", "manual"), /turn_running/);
			strictEqual(t.named("close_session").length, 0);
		});
		await withHub(m, async (t) => {
			await t.hub.commands("main");
			const gate = Promise.withResolvers<void>();
			t.state.customGate = gate.promise;
			const main = t.store.getConversation("main")?.threadId ?? "";
			const created = t.store.createWork({ ownerConv: "main", title: "work", goal: "goal", cwd: "/work", sessionPath: `${t.dir}/work.jsonl`,
				requestKey: "start-1", sourceSessionPath: main, payload: { instructions: "work" } });
			t.store.recordWorkUpdate(created.work.id, { sourceKey: "update-1", commandSeq: created.command.seq, kind: "progress", summary: "progress", details: null });
			const sending = t.waitCall("send_custom_message", 1);
			const wake = t.hub.notifyWorkUpdates("main");
			await sending;
			await rejects(t.hub.rotateSession("main", "manual"), /turn_running/);
			strictEqual(t.named("close_session").length, 0);
			gate.resolve();
			await wake;
		});
	} },
	{ name: "manual rotation over a residual turn refuses when the turn changes while the engine is asked", run: async (m) => {
		const changes: ((t: ReturnType<typeof rigParts>) => void)[] = [
			(t) => { t.hub.onEvent({ type: "agent_start", sessionId: "rpc-1" }); },
			(t) => { t.residue("late residual input"); },
			(t) => { t.store.appendEvent("main", "main.input", { origin: "work_update", input_ref: { update_ids: ["late"], notification_id: "late" },
				session_path: t.store.getConversation("main")?.threadId, handoff: null }); },
		];
		for (const change of changes) {
			await withHub(m, async (t) => {
				await t.hub.commands("main");
				t.residue("residual input");
				t.state.duringState = () => change(t);
				await rejects(t.hub.rotateSession("main", "manual"), /turn_running/);
				strictEqual(t.named("close_session").length, 0);
				strictEqual(t.typed("turn.completed").length, 0);
			});
		}
	} },
	{ name: "cancelled compactions neither count nor reset the failures in a row", run: (m) => withHub(m, async (t) => {
		await t.hub.commands("main");
		await t.compaction("rpc-1", "c-1", "cancelled");
		await t.compaction("rpc-1", "c-2", "failed");
		await t.compaction("rpc-1", "c-3", "cancelled");
		strictEqual(t.typed("session.rotated").length, 0);
		await t.compaction("rpc-1", "c-4", "failed");
		strictEqual(t.typed("session.rotated").length, 1);
	}) },
	{ name: "manual rotation over a residual turn still waits for an open dialog", run: (m) => withHub(m, async (t) => {
		await t.hub.commands("main");
		t.residue("residual input");
		t.hub.onEvent({ type: "extension_ui_request", sessionId: "rpc-1", id: "c1", method: "confirm", title: "fixture" });
		await rejects(t.hub.rotateSession("main", "manual"), /turn_running/);
		strictEqual(t.named("close_session").length, 0);
	}) },
	{ name: "maintenance keeps the session after failures in a row", run: (m) => withHub(m, async (t) => {
		await t.hub.commands("main");
		strictEqual(t.hub.holdMaintenance("fixture-maintenance"), null);
		await t.compaction("rpc-1", "c-1", "failed");
		await t.compaction("rpc-1", "c-2", "failed");
		strictEqual(t.typed("session.rotated").length, 0);
	}) },
	{ name: "manual rotation still waits for a user message that was never sent", run: (m) => withHub(m, async (t) => {
		await t.hub.commands("main");
		t.residue("residual input");
		t.store.acceptMainUser("main", { text: "accepted, not sent" });
		await rejects(t.hub.rotateSession("main", "manual"), /turn_running/);
		strictEqual(t.named("close_session").length, 0);
	}) },
	{ name: "one failed compaction keeps the session", run: (m) => withHub(m, async (t) => {
		await t.hub.commands("main");
		const from = t.store.getConversation("main")?.threadId;
		await t.compaction("rpc-1", "c-1", "failed");
		strictEqual(t.typed("session.rotated").length, 0);
		strictEqual(t.store.getConversation("main")?.threadId, from);
	}) },
	{ name: "a completed compaction between failures resets the count", run: (m) => withHub(m, async (t) => {
		await t.hub.commands("main");
		await t.compaction("rpc-1", "c-1", "failed");
		await t.compaction("rpc-1", "c-2", "completed");
		await t.compaction("rpc-1", "c-3", "failed");
		strictEqual(t.typed("session.rotated").length, 0);
	}) },
	{ name: "a fresh session does not keep the old session's running turn", run: (m) => withHub(m, async (t) => {
		await t.hub.commands("main");
		t.hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		strictEqual(data(t.typed("activity.updated").at(-1)).main, true);
		await t.compaction("rpc-1", "c-1", "failed");
		await t.compaction("rpc-1", "c-2", "failed");
		strictEqual(t.typed("session.rotated").length, 1);
		strictEqual(data(t.typed("activity.updated").at(-1)).main, false);
		strictEqual(t.hub.activity("main").main, false);
	}) },
	{ name: "a repeated failure event counts once", run: (m) => withHub(m, async (t) => {
		await t.hub.commands("main");
		await t.compaction("rpc-1", "c-1", "failed");
		await t.compaction("rpc-1", "c-1", "failed");
		strictEqual(t.typed("session.rotated").length, 0);
		await t.compaction("rpc-1", "c-2", "failed");
		strictEqual(t.typed("session.rotated").length, 1);
	}) },
	{ name: "two failed compactions in a row open a fresh session that takes the next message alone", run: (m) => withHub(m, async (t) => {
		// Given: an open session with history.
		await t.hub.commands("main");
		const from = t.store.getConversation("main")?.threadId ?? "";
		t.store.appendEvent("main", "message.user", { text: "earlier question" });
		// When: two compactions of that session fail in a row.
		await t.compaction("rpc-1", "c-1", "failed");
		await t.compaction("rpc-1", "c-2", "failed");
		// Then: a fresh session takes over without closing being a condition; the old one gets one abort and one close.
		deepStrictEqual(t.typed("session.rotated").map((event) => data(event)), [{ reason: "compaction_failed", from, to: t.store.getConversation("main")?.threadId }]);
		await t.waitCall("close_session", 1);
		deepStrictEqual(t.calls.filter((call) => call.type === "abort" || call.type === "close_session").map((call) => [call.type, call.params.sessionId]),
			[["abort", "rpc-1"], ["close_session", "rpc-1"]]);
		ok(t.saidByUser().includes("earlier question"));
		strictEqual(t.storedTypes().includes("session.transition"), false);
		deepStrictEqual(t.typed("session.transition").map((event) => data(event).active), [true, false]);
		// A late answer of the old session never reaches the conversation.
		await t.hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: "late old answer" }] } });
		strictEqual(t.typed("message.final").length, 0);
		// The next message opens the new session and carries a handoff naming the old file and the recent exchange only.
		await t.hub.sendText("main", "next message", SRC, "owner");
		const prompt = t.named("prompt").at(-1);
		strictEqual(prompt?.params.sessionId, "rpc-2");
		const wire = String(prompt?.params.message);
		ok(wire.includes(from), "handoff names the old session file");
		ok(wire.includes("earlier question"), "handoff carries the recent exchange");
		ok(wire.endsWith("next message"), "the new message comes last");
		strictEqual(t.named("prompt").length, 1);
	}) },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string): Promise<Modules> => ({
	hub: await import(join(src, "hub.ts")), store: await import(join(src, "store.ts")),
	approvals: await import(join(src, "approvals.ts")), client: await import(join(src, "omo/client.ts")),
});
