import { AssertionError, deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Envelope } from "../../src/protocol.ts";
import type { Decision } from "../../src/store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 812: main's git guard refuses git at once and waits for the owner's answer on its own, so the card outlives the turn.
// Real Hub, Store, DecisionService and DialogGate; only the engine RPC is replaced. The fake engine keeps the dialogs its
// extensions wait on, as the real one does: an answer or a cancel ends the wait, a turn end does not.
export interface Modules {
	readonly hub: typeof import("../../src/hub.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly decisions: typeof import("../../src/decisions.ts");
	readonly guard: typeof import("../../src/security/git-guard.ts");
	readonly client: typeof import("../../src/omo/client.ts");
	readonly retry: typeof import("../../src/engine/provider-retry.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/approvals.ts", anchor: "endTurn(scope: string, reason: string): void {" },
	{ file: "src/store.ts", anchor: "export function markedGuardCard(" },
	{ file: "src/decisions.ts", anchor: "// Bug 812: the engine was told", lines: 5 },
	{ file: "src/decisions.ts", anchor: "guardCardsEnded(owner: DecisionOwner, waiting" },
	{ file: "src/decisions.ts", anchor: "private endGuardCard(decision: Decision): Decision {" },
	{ file: "src/decisions.ts", anchor: "decision.reason === \"receipt_unknown\" || markedGuardCard(decision)", lines: 1 },
	{ file: "src/decisions.ts", anchor: "dialogAnswerRefused(owner: DecisionOwner" },
	{ file: "src/decisions.ts", anchor: "resendGuardAnswer(id: string): void {" },
	{ file: "src/engine/provider-retry.ts", anchor: "state.pendingDialogs.some(", lines: 1 },
	{ file: "src/hub.ts", anchor: "const outlivesTurn =", lines: 1 },
	{ file: "src/hub.ts", anchor: "private mainProviderRetryOffer(state: unknown)" },
	{ file: "src/hub.ts", anchor: "this.dialogs.listScope(this.conversationScope(\"main\")).some(", lines: 2 },
	{ file: "src/hub.ts", anchor: "private hasOpenGuardCard(conv: ConversationInfo): boolean {" },
	{ file: "src/hub.ts", anchor: "// Bug 812: the open reply names", lines: 5 },
	{ file: "src/hub.ts", anchor: "const ended = owner.scope === this.conversationScope(owner.conv)", lines: 4 },
	{ file: "src/hub.ts", anchor: "error instanceof OmoCommandError) this.decisions?.dialogAnswerRefused(", lines: 1 },
	{ file: "src/hub.ts", anchor: "!== admittedAnswer ||", lines: 1 },
];

type Frame = Record<string, unknown> & { id: string };
type Answer = { id: unknown; sessionId: unknown; value?: unknown; cancelled?: unknown };
const OPTIONS = ["Fix and try again", "Proceed this time"];
const PROCEED = "Proceed this time";

/** A failed expectation, so a mutant that never reaches the state counts as killed. */
async function within<T>(name: string, promise: Promise<T>): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([promise, new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(new AssertionError({ message: name })), 3_000);
		})]);
	} finally {
		clearTimeout(timer);
	}
}

function rigParts(m: Modules, timeoutMs: number) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-guard-turn-end-"));
	const store = new m.store.Store(dir);
	const events: Envelope[] = [];
	const checks: { test: () => boolean; resolve: () => void }[] = [];
	const changed = () => {
		for (const check of [...checks]) if (check.test()) { checks.splice(checks.indexOf(check), 1); check.resolve(); }
	};
	/** Resolves at the event that makes `test` true. */
	const until = (name: string, test: () => boolean) => within(name, test() ? Promise.resolve()
		: new Promise<void>((resolve) => { checks.push({ test, resolve }); }));
	const engine = {
		opened: 0, sessionPath: "", retries: 0, lifecycle: undefined as unknown, listsDialogs: true,
		waiting: [] as Frame[], answers: [] as Answer[],
		/** What becomes of an answer command: the engine takes it, refuses it, or never sees it (the link is lost on the way). */
		answering: "takes" as "takes" | "refuses" | "never sees",
		/** Holds the engine's reply to an answer command until it resolves. */
		reply: null as Promise<void> | null,
		/** The session's ledger of answered requests, as its state lists it. */
		receipts: [] as { uiRequestId: string; answerId?: string }[],
		duringState: null as (() => void) | null,
	};
	const session = () => `rpc-${engine.opened}`;
	const settle = (id: unknown, params: Record<string, unknown>) => {
		engine.waiting = engine.waiting.filter((frame) => frame.id !== id);
		engine.answers.push({ id, sessionId: params.sessionId, ...("value" in params ? { value: params.value } : {}), ...("cancelled" in params ? { cancelled: params.cancelled } : {}) });
		changed();
	};
	const state = () => ({ sessionId: "native-1", sessionFile: engine.sessionPath, isStreaming: false, isCompacting: false, isBashRunning: false,
		messageCount: 1, pendingMessageCount: 0, retryAttempt: 0, thinkingLevel: "high", pendingQuestions: [], lifecycle: engine.lifecycle,
		answeredUiRequests: engine.receipts, ...(engine.listsDialogs ? { pendingDialogs: [...engine.waiting] } : {}) });
	const omo = {
		async command(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
			if (type === "open_session") {
				engine.opened += 1;
				engine.sessionPath = String(params.sessionPath);
				return { sessionId: session(), state: state() };
			}
			if (type === "get_state") {
				const read = state(), during = engine.duringState;
				engine.duringState = null;
				during?.();
				return read;
			}
			if (type === "get_entries") return { entries: [], leafId: null };
			if (type === "get_commands") return { commands: [] };
			if (type === "get_available_models") return { models: [] };
			if (type === "list_sessions") return { sessions: [] };
			if (type === "extension_ui_response") {
				const answering = engine.answering;
				if (answering === "takes") settle(params.uiRequestId, params);
				await engine.reply;
				if (answering === "refuses") throw new m.client.OmoCommandError(type, "unknown_extension_ui_request");
				if (answering === "never sees") throw new Error("omo_disconnected");
				return {};
			}
			if (type === "extension_request" && params.name === m.retry.PROVIDER_RETRY_RPC) {
				engine.retries += 1;
				changed();
				return { kind: "started" };
			}
			if (type === "extension_request") return { version: 1, status: "ready", reason: null, sessionId: "native-1", sessionPath: engine.sessionPath };
			return {};
		},
		send(record: Record<string, unknown>) {
			if (record.type === "extension_ui_response") settle(record.id, record);
		},
	};
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(timeoutMs), { name: "fake", transcribe: async () => "" },
		{ cwd: dir, sessionDir: join(dir, "sessions"), permissionPreset: "read-only", sttLanguage: "en" },
		(event) => { events.push(event); changed(); });
	const decisions = new m.decisions.DecisionService(store, {
		liveBinding: (decision) => hub.decisionLiveBinding(decision),
		sendLive: (decision) => hub.sendDecisionLive(decision),
		dispatchWork: async () => {}, dispatchMain: async () => {},
		reconcile: (decision) => hub.reconcileDecisionMain(decision.ownerConv),
	}, () => changed(), { onHistory: (event) => hub.publishStored(event) });
	hub.attachOmo(omo as never);
	hub.attachDecisions(decisions);

	const mainPath = () => store.getConversation("main")!.threadId!;
	const card = (id: string, scope = "conv:main", sourceSessionPath = mainPath()): Decision => {
		const decision = store.getDecisionBySource({ scope, sourceSessionPath, sourceRequestId: id });
		if (!decision) throw new AssertionError({ message: `no card for ${id}` });
		return decision;
	};
	const shown = (id: string) => {
		const info = decisions.get(card(id).id);
		return { status: info.status, reason: info.reason, allowedActions: info.allowedActions };
	};
	const guardFrame = (id: string, extra: Record<string, unknown> = { toolCallId: `call-${id}` }): Frame => ({ type: "extension_ui_request", id, method: "select",
		title: m.guard.withGuardAllow("Git security check: commit refused\nfile.txt:1", null), options: OPTIONS, ...extra });
	const raise = (frame: Frame) => {
		engine.waiting.push(frame);
		hub.onEvent({ ...frame, sessionId: session() } as never);
	};
	const answer = (id: string, value = PROCEED) => {
		const { id: decisionId } = card(id);
		return decisions.answer(decisionId, { expectedRevision: decisions.get(decisionId).revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value } });
	};
	/** The bridge raises the dialogs the engine still waits on again, on the new session handle. */
	const replay = () => { for (const frame of engine.waiting) hub.onEvent({ ...frame, sessionId: session() } as never); };
	const start = () => hub.onEvent({ type: "agent_start", sessionId: session() } as never);
	const end = () => hub.onEvent({ type: "agent_settled", sessionId: session() } as never);
	const cancelled = () => engine.answers.filter((sent) => sent.cancelled === true).map((sent) => sent.id);
	/** The text the chat card shows for a card the gateway closed. */
	const closeText = (id: string) => store.recentEvents("main", 1_000).filter((event) => event.type === "action.resolved" &&
		(event.data as { decisionId?: string }).decisionId === card(id).id).map((event) => (event.data as { answer: { reason?: unknown } }).answer.reason);
	return { dir, store, hub, decisions, events, engine, until, session, card, shown, guardFrame, raise, answer, replay, start, end, cancelled, closeText, m };
}

type Rig = ReturnType<typeof rigParts>;

/** Main's session is open and one turn runs. */
async function withMain(m: Modules, run: (t: Rig) => Promise<void>, timeoutMs = 60_000): Promise<void> {
	const t = rigParts(m, timeoutMs);
	try {
		t.hub.finishActivityRecovery(await t.hub.onOmoStatus("ready"));
		await t.hub.commands("main");
		await t.start();
		await run(t);
	} finally {
		t.hub.stopProviderRetries();
		await t.hub.reconcileDecisionMain("main").catch(() => undefined);
		await t.hub.onOmoStatus("disconnected");
		t.decisions.stop();
		t.store.close();
		rmSync(t.dir, { recursive: true, force: true });
	}
}

const PERMISSION: Frame = { type: "extension_ui_request", id: "permission", method: "select", title: "Permission required: write a.txt", options: ["Allow once", "Deny"] };
/** Another extension's choice inside a tool call: no guard mark. */
const CHOICE: Frame = { type: "extension_ui_request", id: "choice", method: "select", title: "Which one?", options: ["A", "B"], toolCallId: "call-choice" };
const ANSWERABLE = { status: "pending", reason: null, allowedActions: ["answer"] };
const ENDED = { status: "closed", reason: "git_guard_ended", allowedActions: [] };
const UNSENT = { status: "closed", reason: "git_guard_unsent", allowedActions: [] };

/** A main run that failed at the provider and is due for its automatic retry now. */
function failedRun() {
	const retryAtMs = Date.now() - 1;
	return { state: "waiting_human", persisted: true, runPaused: false, holds: [], runId: "failed-run", humanInputRevision: 1,
		failure: { reason: "provider_error", retryAtMs }, waitingOn: { children: 0, human: [{ kind: "goal_blocked" }], background: [] },
		lastTurnEnd: { endedBy: "provider-error", providerRetryAtMs: retryAtMs, budgetSpent: false, deadlineStop: false } };
}
const fail = (t: Rig) => {
	t.engine.lifecycle = failedRun();
	return t.hub.onEvent({ type: "session_lifecycle", sessionId: t.session(), lifecycle: t.engine.lifecycle } as never);
};
/** A timer registered after the retry's own due timer runs after it; then every reaction to that attempt settles. */
const attempted = async () => {
	await new Promise<void>((resolve) => setTimeout(resolve, 2));
	await new Promise<void>((resolve) => setImmediate(resolve));
};

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "main's guard card stays answerable after its turn and later turns, and the answer reaches the waiting guard once", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("guard"));
		await t.end();
		deepStrictEqual(t.shown("guard"), ANSWERABLE);
		await t.start();
		await t.end();
		deepStrictEqual(t.shown("guard"), ANSWERABLE);
		deepStrictEqual(t.engine.answers, []);
		t.answer("guard");
		await t.until("the engine's receipt", () => t.card("guard").status === "delivered");
		deepStrictEqual(t.engine.answers, [{ id: "guard", sessionId: t.session(), value: PROCEED }]);
		throws(() => t.answer("guard"), /decision_conflict/);
	}) },
	{ name: "the card of the engine's own git (no tool call) stays answerable after the turn too", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("engine-git", {}));
		await t.end();
		deepStrictEqual(t.shown("engine-git"), ANSWERABLE);
		t.answer("engine-git", "Fix and try again");
		await t.until("the engine's receipt", () => t.card("engine-git").status === "delivered");
		deepStrictEqual(t.engine.answers, [{ id: "engine-git", sessionId: t.session(), value: "Fix and try again" }]);
	}) },
	{ name: "a turn end still cancels the permission and every other dialog of the turn, and their cards stay as before", run: (m) => withMain(m, async (t) => {
		t.raise(PERMISSION);
		t.raise(CHOICE);
		t.raise(t.guardFrame("guard"));
		await t.end();
		deepStrictEqual(t.cancelled(), ["permission", "choice"]);
		for (const id of ["permission", "choice"]) {
			const { status, bindingState, bindingReason } = { bindingReason: t.shown(id).reason, ...t.card(id) };
			ok(status !== "closed", id);
			deepStrictEqual([bindingState, bindingReason], ["unknown", "engine_wait_cancelled"], id);
		}
		deepStrictEqual(t.shown("guard"), ANSWERABLE);
	}) },
	{ name: "a Stop of main ends the guard's wait and closes its card with the reason; other cards stay as before", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("guard"));
		await t.end();
		await t.start();
		t.raise(CHOICE);
		await t.hub.interrupt("main");
		deepStrictEqual(t.cancelled().sort(), ["choice", "guard"]);
		deepStrictEqual(t.shown("guard"), ENDED);
		strictEqual(t.card("guard").bindingState, "closed");
		deepStrictEqual(t.closeText("guard"), [m.decisions.GIT_GUARD_ENDED.en]);
		ok(t.card("choice").status !== "closed");
		throws(() => t.answer("guard"), /decision_conflict/);
		deepStrictEqual(t.engine.answers.filter((sent) => sent.value !== undefined), [], "no choice reached the engine");
	}) },
	{ name: "a Stop does not close a card whose answer is on its way; its delivery is unknown", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("guard"));
		const asked = t.card("guard");
		t.store.claimDecision(asked.id, { expectedRevision: asked.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: PROCEED } } as never,
			{ sourceSessionPath: asked.sourceSessionPath!, sourceRequestId: "guard" });
		await t.hub.interrupt("main");
		deepStrictEqual([t.card("guard").status, t.card("guard").reason], ["needs_review", "receipt_unknown"]);
	}) },
	{ name: "interrupting a work closes that work's guard card and leaves main's", run: (m) => withMain(m, async (t) => {
		const sessionPath = join(t.dir, "work.jsonl"), mainPath = t.store.getConversation("main")!.threadId!;
		const { work } = t.store.createWork({ ownerConv: "main", title: "w", goal: "g", cwd: t.dir, sessionPath,
			requestKey: JSON.stringify([mainPath, crypto.randomUUID()]), sourceSessionPath: mainPath, payload: { instructions: "commit" } });
		const worker = { conv: "main", scope: `work:${work.id}`, sessionId: "rpc-worker", sessionPath };
		ok(t.hub.bindScopedUiOwner(worker));
		t.raise(t.guardFrame("mains"));
		t.hub.handleScopedUiRequest(worker, { ...t.guardFrame("works"), sessionId: worker.sessionId } as never);
		t.hub.cancelScopedDialogs(worker);
		const card = t.card("works", worker.scope, sessionPath);
		deepStrictEqual([card.status, card.reason], ["closed", "git_guard_ended"]);
		deepStrictEqual(t.cancelled(), ["works"]);
		deepStrictEqual(t.shown("mains"), ANSWERABLE);
	}) },
	{ name: "a lost link keeps the card open; the reconnect opens idle main's session again and the raised dialog is answerable", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("guard"));
		await t.end();
		await t.hub.onOmoStatus("disconnected");
		ok(t.card("guard").status !== "closed");
		strictEqual(t.card("guard").bindingState, "unknown");
		deepStrictEqual(t.engine.answers, [], "a lost link tells the engine nothing");
		throws(() => t.answer("guard"), /invalid_decision_answer/);
		const id = t.card("guard").id;
		t.hub.finishActivityRecovery(await t.hub.onOmoStatus("ready"));
		strictEqual(t.engine.opened, 2, "the open card alone opens the idle session again");
		ok(t.card("guard").status !== "closed", "the engine still waits");
		t.replay();
		deepStrictEqual(t.shown("guard"), ANSWERABLE);
		strictEqual(t.card("guard").id, id);
		t.answer("guard");
		await t.until("the engine's receipt", () => t.card("guard").status === "delivered");
		deepStrictEqual(t.engine.answers, [{ id: "guard", sessionId: "rpc-2", value: PROCEED }]);
	}) },
	{ name: "an idle main with no guard card, or only a closed one, is not opened by a reconnect", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("guard"));
		t.answer("guard");
		await t.until("the engine's receipt", () => t.card("guard").status === "delivered");
		t.raise(CHOICE);
		await t.end();
		await t.hub.onOmoStatus("disconnected");
		t.hub.finishActivityRecovery(await t.hub.onOmoStatus("ready"));
		strictEqual(t.engine.opened, 1);
	}) },
	{ name: "after a reconnect a guard card the engine no longer waits on closes, and one it waits on stays", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("gone"));
		t.raise(t.guardFrame("kept"));
		t.raise(CHOICE);
		await t.end();
		await t.hub.onOmoStatus("disconnected");
		t.engine.waiting = t.engine.waiting.filter((frame) => frame.id === "kept");
		t.hub.finishActivityRecovery(await t.hub.onOmoStatus("ready"));
		deepStrictEqual(t.shown("gone"), ENDED);
		deepStrictEqual(t.closeText("gone"), [m.decisions.GIT_GUARD_ENDED.en]);
		ok(t.card("choice").status !== "closed", "only guard cards close");
		t.replay();
		deepStrictEqual(t.shown("kept"), ANSWERABLE);
	}) },
	{ name: "an engine that does not list its dialogs proves nothing about the card", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("guard"));
		await t.end();
		await t.hub.onOmoStatus("disconnected");
		t.engine.listsDialogs = false;
		t.hub.finishActivityRecovery(await t.hub.onOmoStatus("ready"));
		strictEqual(t.engine.opened, 2);
		ok(t.card("guard").status !== "closed");
	}) },
	{ name: "a card whose time runs out after the turn closes as expired and the guard gets no approval", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("guard"));
		await t.end();
		// The gate's deadline is the behavior under test.
		await t.until("the dialog's deadline", () => t.engine.answers.length > 0);
		deepStrictEqual(t.engine.answers, [{ id: "guard", sessionId: t.session(), cancelled: true }]);
		deepStrictEqual(t.shown("guard"), { status: "closed", reason: "git_guard_expired", allowedActions: [] });
		throws(() => t.answer("guard"), /decision_conflict/);
	}, 60) },
	{ name: "an open guard card does not hold main's provider retry", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("guard"));
		await t.end();
		await fail(t);
		await t.until("the provider retry", () => t.engine.retries === 1);
		deepStrictEqual(t.shown("guard"), ANSWERABLE);
	}) },
	{ name: "the retry a reconnect picks up again is not held by the guard card either", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("guard"));
		await t.end();
		t.engine.lifecycle = { ...failedRun(), failure: { reason: "provider_error", retryAtMs: Date.now() + 600_000 } };
		await t.hub.onEvent({ type: "session_lifecycle", sessionId: t.session(), lifecycle: t.engine.lifecycle } as never);
		await t.hub.onOmoStatus("disconnected");
		t.engine.lifecycle = failedRun();
		t.hub.finishActivityRecovery(await t.hub.onOmoStatus("ready"));
		await t.until("the provider retry", () => t.engine.retries === 1);
	}) },
	{ name: "any other open dialog still holds the provider retry until it ends", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("guard"));
		await t.end();
		t.raise(CHOICE);
		await fail(t);
		await attempted();
		strictEqual(t.engine.retries, 0);
		t.answer("choice", "A");
		await t.until("the choice's receipt", () => t.card("choice").status === "delivered");
		await t.until("the provider retry", () => t.engine.retries === 1);
	}) },
	{ name: "an open decision whose dialog the turn end cancelled still holds the provider retry", run: (m) => withMain(m, async (t) => {
		t.raise(CHOICE);
		await t.end();
		deepStrictEqual(t.hub.snapshot().approvals, []);
		await fail(t);
		await attempted();
		strictEqual(t.engine.retries, 0);
	}) },
	{ name: "a stopped decision service closes no card", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("guard"));
		const { sourceSessionPath } = t.card("guard");
		t.decisions.stop();
		deepStrictEqual(t.decisions.guardCardsEnded({ conv: "main", scope: "conv:main", sessionPath: sourceSessionPath! }, null), []);
		strictEqual(t.card("guard").status, "pending");
	}) },
	{ name: "an engine state with a dialog that is not the guard's offers no retry", run: (m) => withMain(m, async (t) => {
		await t.end();
		// The engine waits on a dialog the gateway has not seen yet.
		t.engine.waiting.push(CHOICE);
		await fail(t);
		await attempted();
		strictEqual(t.engine.retries, 0);
		const state = { isStreaming: false, isCompacting: false, isBashRunning: false, pendingMessageCount: 0, lifecycle: failedRun() };
		strictEqual(m.retry.idleProviderRetry({ ...state, pendingDialogs: [t.guardFrame("works")] }), null, "a work's guard dialog holds its running call");
		strictEqual(m.retry.idleProviderRetry({ ...state, pendingDialogs: [] })?.runId, "failed-run");
	}) },
	{ name: "a forced rotation closes the open guard card with its reason and leaves no dialog; an age rotation waits for it", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("guard"));
		await t.end();
		const old = t.card("guard").id;
		await rejects(t.hub.rotateSession("main", "age"), /turn_running/);
		deepStrictEqual(t.shown("guard"), ANSWERABLE);
		await t.hub.rotateSession("main", "size");
		const closed = t.store.getDecision(old)!;
		deepStrictEqual([closed.status, closed.reason], ["closed", "git_guard_ended"]);
		deepStrictEqual(t.cancelled(), ["guard"]);
		deepStrictEqual(t.hub.snapshot().approvals, []);
	}) },
	{ name: "an answer the engine refuses closes the guard card and says that it did not arrive; another dialog's card stays", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("guard"));
		t.raise(CHOICE);
		t.engine.answering = "refuses";
		t.answer("choice", "A");
		t.answer("guard");
		await t.until("the card's end", () => t.closeText("guard").length > 0);
		deepStrictEqual(t.closeText("guard"), [m.decisions.GIT_GUARD_UNSENT.en]);
		deepStrictEqual(t.shown("guard"), UNSENT);
		strictEqual(t.card("choice").status, "submitted");
	}) },
	{ name: "a refusal counts only for the card's own answer, while the card is open and the service runs", run: (m) => withMain(m, async (t) => {
		const owner = { conv: "main", scope: "conv:main", sessionPath: t.store.getConversation("main")!.threadId! };
		t.raise(t.guardFrame("taken"));
		t.answer("taken");
		await t.until("the engine's receipt", () => t.card("taken").status === "delivered");
		t.decisions.dialogAnswerRefused(owner, "taken", t.card("taken").submissionId!);
		strictEqual(t.card("taken").status, "delivered");
		t.raise(t.guardFrame("guard"));
		t.engine.answering = "never sees";
		t.answer("guard");
		t.decisions.dialogAnswerRefused(owner, "guard", crypto.randomUUID());
		strictEqual(t.card("guard").status, "submitted");
		t.decisions.stop();
		t.decisions.dialogAnswerRefused(owner, "guard", t.card("guard").submissionId!);
		strictEqual(t.card("guard").status, "submitted");
	}) },
	{ name: "an answer lost with the link goes again when the reconnect raises the guard's dialog, and only the guard's", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("guard"));
		t.raise(CHOICE);
		t.engine.answering = "never sees";
		t.answer("guard");
		t.answer("choice", "A");
		await t.hub.onOmoStatus("disconnected");
		ok(t.card("guard").status !== "closed");
		t.engine.answering = "takes";
		t.hub.finishActivityRecovery(await t.hub.onOmoStatus("ready"));
		ok(t.card("guard").status !== "closed", "the engine still waits");
		t.replay();
		await t.until("the engine's receipt", () => t.card("guard").status === "delivered");
		deepStrictEqual(t.engine.answers, [{ id: "guard", sessionId: "rpc-2", value: PROCEED }]);
		// A frame of the settled request that comes late is not answered a second time.
		t.hub.onEvent({ ...t.guardFrame("guard"), sessionId: t.session() } as never);
		strictEqual(t.engine.answers.length, 1);
	}) },
	{ name: "a guard answer that cannot go again says that its delivery is unknown", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("guard"));
		t.engine.answering = "never sees";
		t.answer("guard");
		await t.hub.onOmoStatus("disconnected");
		t.decisions.resendGuardAnswer(t.card("guard").id);
		deepStrictEqual([t.card("guard").status, t.card("guard").reason], ["needs_review", "receipt_unknown"]);
	}) },
	{ name: "after a reconnect an answer no guard waits for closes its card as not arrived, and one the engine lists as taken is delivered", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("lost"));
		t.raise(t.guardFrame("taken"));
		t.engine.answering = "never sees";
		t.answer("lost");
		t.answer("taken");
		await t.hub.onOmoStatus("disconnected");
		t.engine.waiting = [];
		t.engine.receipts = [{ uiRequestId: "taken", answerId: t.card("taken").submissionId! }];
		t.hub.finishActivityRecovery(await t.hub.onOmoStatus("ready"));
		strictEqual(t.card("taken").status, "delivered");
		deepStrictEqual(t.shown("lost"), UNSENT);
	}) },
	{ name: "a receipt after a lost link delivers a guard card, and leaves another dialog's card held for its lost owner as before", run: (m) => withMain(m, async (t) => {
		const owner = { conv: "main", scope: "conv:main", sessionPath: t.store.getConversation("main")!.threadId! };
		t.raise(t.guardFrame("guard"));
		t.raise(CHOICE);
		t.engine.answering = "never sees";
		t.answer("guard");
		t.answer("choice", "A");
		await t.hub.onOmoStatus("disconnected");
		const held = ["needs_review", "owner_disconnected"];
		deepStrictEqual([t.card("choice").status, t.card("choice").reason], held);
		t.decisions.dialogAnswersReceived(owner, ["guard", "choice"].map((id) => ({ uiRequestId: id, answerId: t.card(id).submissionId! })));
		strictEqual(t.card("guard").status, "delivered");
		deepStrictEqual([t.card("choice").status, t.card("choice").reason], held);
	}) },
	{ name: "a receipt delivers another dialog's card held as unknown, as before", run: (m) => withMain(m, async (t) => {
		t.raise(CHOICE);
		const asked = t.card("choice"), owner = { conv: "main", scope: "conv:main", sessionPath: asked.sourceSessionPath! }, answerId = crypto.randomUUID();
		t.store.claimDecision(asked.id, { expectedRevision: asked.revision, submissionId: answerId, mode: "answer", response: { value: "A" } } as never,
			{ sourceSessionPath: asked.sourceSessionPath!, sourceRequestId: "choice" });
		await t.hub.interrupt("main");
		strictEqual(t.card("choice").reason, "receipt_unknown");
		t.decisions.dialogAnswersReceived(owner, [{ uiRequestId: "choice", answerId }]);
		strictEqual(t.card("choice").status, "delivered");
	}) },
	{ name: "a session that ends while the answer is on its way keeps the card until the engine's word on that answer", run: async (m) => {
		for (const answering of ["takes", "refuses"] as const) await withMain(m, async (t) => {
			t.raise(t.guardFrame("guard"));
			await t.end();
			const reply = Promise.withResolvers<void>();
			t.engine.reply = reply.promise;
			t.engine.answering = answering;
			t.answer("guard");
			await t.hub.onEvent({ type: "session_closed", sessionId: t.session() } as never);
			ok(!["closed", "delivered"].includes(t.card("guard").status));
			reply.resolve();
			const status = answering === "takes" ? "delivered" : "closed";
			await t.until("the engine's word", () => t.card("guard").status === status);
			if (answering === "refuses") deepStrictEqual(t.shown("guard"), UNSENT);
		});
	} },
	{ name: "an answer given while a rotation reads the session keeps that session, so its approval is not lost", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("guard"));
		await t.end();
		t.engine.duringState = () => { t.answer("guard"); };
		await rejects(t.hub.rotateSession("main", "size"), /turn_running/);
		await t.until("the engine's receipt", () => t.card("guard").status === "delivered");
		strictEqual(t.engine.opened, 1);
	}) },
	{ name: "a session the engine closed or an update moved closes its guard card with the same true reason", run: (m) => withMain(m, async (t) => {
		t.raise(t.guardFrame("guard"));
		await t.end();
		await t.hub.onEvent({ type: "session_closed", sessionId: t.session() } as never);
		deepStrictEqual(t.shown("guard"), ENDED);
		deepStrictEqual(t.hub.snapshot().approvals, []);
		await t.hub.commands("main");
		t.raise(t.guardFrame("moved"));
		await t.hub.onEvent({ type: "session_parked", sessionId: t.session() } as never);
		deepStrictEqual(t.shown("moved"), ENDED);
		deepStrictEqual(t.hub.snapshot().approvals, []);
	}) },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	hub: await import(join(src, "hub.ts")),
	store: await import(join(src, "store.ts")),
	approvals: await import(join(src, "approvals.ts")),
	decisions: await import(join(src, "decisions.ts")),
	guard: await import(join(src, "security/git-guard.ts")),
	client: await import(join(src, "omo/client.ts")),
	retry: await import(join(src, "engine/provider-retry.ts")),
});
