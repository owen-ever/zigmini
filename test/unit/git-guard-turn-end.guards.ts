import { AssertionError, deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Envelope } from "../../src/protocol.ts";
import type { Decision } from "../../src/store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 812, and improvement 822 for main: main's git security card is no dialog of its turn, so a turn end, a reconnect and the
// provider retry pass it by (test/unit/git-guard-held.guards.ts has its answers and approvals). A work's card is a dialog its
// tool call waits on, with a time limit. Real Hub, Store, DecisionService and DialogGate; only the engine RPC is replaced. The
// fake engine keeps the dialogs its extensions wait on, as the real one does: an answer or a cancel ends the wait, a turn end does not.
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
	{ file: "src/store.ts", anchor: "export function markedGuardCard(" },
	{ file: "src/decisions.ts", anchor: "// Bug 812: the engine was told", lines: 5 },
	{ file: "src/decisions.ts", anchor: "private endGuardCard(decision: Decision): Decision {" },
	{ file: "src/decisions.ts", anchor: "decision.reason === \"receipt_unknown\" || markedGuardCard(decision)", lines: 1 },
	{ file: "src/decisions.ts", anchor: "dialogAnswerRefused(owner: DecisionOwner" },
	{ file: "src/decisions.ts", anchor: "resendGuardAnswer(id: string): void {" },
	{ file: "src/engine/provider-retry.ts", anchor: "state.pendingDialogs.length !== 0", lines: 1 },
	{ file: "src/hub.ts", anchor: "this.dialogs.listScope(this.conversationScope(\"main\")).length > 0 ||", lines: 3 },
	{ file: "src/hub.ts", anchor: "error instanceof OmoCommandError) this.decisions?.dialogAnswerRefused(", lines: 1 },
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
		opened: 0, sessionPath: "", retries: 0, lifecycle: undefined as unknown,
		waiting: [] as Frame[], answers: [] as Answer[],
		/** What becomes of an answer command: the engine takes it, refuses it, or never sees it (the link is lost on the way). */
		answering: "takes" as "takes" | "refuses" | "never sees",
	};
	const session = () => `rpc-${engine.opened}`;
	const settle = (id: unknown, params: Record<string, unknown>) => {
		engine.waiting = engine.waiting.filter((frame) => frame.id !== id);
		engine.answers.push({ id, sessionId: params.sessionId, ...("value" in params ? { value: params.value } : {}), ...("cancelled" in params ? { cancelled: params.cancelled } : {}) });
		changed();
	};
	const state = () => ({ sessionId: "native-1", sessionFile: engine.sessionPath, isStreaming: false, isCompacting: false, isBashRunning: false,
		messageCount: 1, pendingMessageCount: 0, retryAttempt: 0, thinkingLevel: "high", pendingQuestions: [], lifecycle: engine.lifecycle,
		pendingDialogs: engine.waiting.filter(({ sessionId }) => sessionId !== "rpc-worker") });
	const omo = {
		async command(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
			if (type === "open_session") {
				engine.opened += 1;
				engine.sessionPath = String(params.sessionPath);
				return { sessionId: session(), state: state() };
			}
			if (type === "get_state") return state();
			if (type === "get_entries") return { entries: [], leafId: null };
			if (type === "get_commands") return { commands: [] };
			if (type === "get_available_models") return { models: [] };
			if (type === "list_sessions") return { sessions: [] };
			if (type === "extension_ui_response") {
				if (engine.answering === "takes") settle(params.uiRequestId, params);
				if (engine.answering === "refuses") throw new m.client.OmoCommandError(type, "unknown_extension_ui_request");
				if (engine.answering === "never sees") throw new Error("omo_disconnected");
				return {};
			}
			if (type === "extension_request" && params.name === m.retry.PROVIDER_RETRY_RPC) {
				engine.retries += 1;
				changed();
				return { kind: "started" };
			}
			return {};
		},
		send(record: Record<string, unknown>) {
			if (record.type === "extension_ui_response") settle(record.id, record);
		},
	};
	const dialogs = new m.approvals.DialogGate(timeoutMs);
	const hub = new m.hub.Hub(store, dialogs, { name: "fake", transcribe: async () => "" },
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
	let made: { conv: string; scope: string; sessionId: string; sessionPath: string } | null = null;
	/** A work of main with its own session, whose tool calls wait on their dialogs. Made on first use: an open work opens main on a reconnect. */
	const worker = () => {
		if (made) return made;
		const sessionPath = join(dir, "work.jsonl");
		const { work } = store.createWork({ ownerConv: "main", title: "w", goal: "g", cwd: dir, sessionPath,
			requestKey: JSON.stringify([mainPath(), crypto.randomUUID()]), sourceSessionPath: mainPath(), payload: { instructions: "commit" } });
		made = { conv: "main", scope: `work:${work.id}`, sessionId: "rpc-worker", sessionPath };
		ok(hub.bindScopedUiOwner(made));
		return made;
	};
	const card = (id: string): Decision => {
		const decision = store.getDecisionBySource({ scope: "conv:main", sourceSessionPath: mainPath(), sourceRequestId: id }) ??
			(made && store.getDecisionBySource({ scope: made.scope, sourceSessionPath: made.sessionPath, sourceRequestId: id }));
		if (!decision) throw new AssertionError({ message: `no card for ${id}` });
		return decision;
	};
	const shown = (id: string) => {
		const info = decisions.get(card(id).id);
		return { status: info.status, reason: info.reason, allowedActions: info.allowedActions };
	};
	const title = "Git security check: commit refused\nfile.txt:1";
	/** The card of main's guard, with the line that hands it to the gateway. */
	const mainFrame = (id: string): Frame => ({ type: "extension_ui_request", id, method: "select", options: OPTIONS, toolCallId: `call-${id}`,
		title: m.guard.withGuardAllow(m.guard.withHeldCard(title, { card: `1-${crypto.randomUUID()}.json`, key: id, mode: "commit", repository: "r", engine: false, proceed: PROCEED, replaces: [] }), null) });
	const workFrame = (id: string): Frame => ({ type: "extension_ui_request", id, method: "select", options: OPTIONS, toolCallId: `call-${id}`, title: m.guard.withGuardAllow(title, null) });
	const raise = (frame: Frame) => {
		engine.waiting.push(frame);
		hub.onEvent({ ...frame, sessionId: session() } as never);
	};
	/** The engine shows a dialog of the work's session; the work router hands it to the hub. */
	const raiseWork = (frame: Frame) => {
		const owner = worker(), shownFrame = { ...frame, sessionId: owner.sessionId };
		if (!engine.waiting.some(({ id }) => id === frame.id)) engine.waiting.push(shownFrame);
		hub.handleScopedUiRequest(owner, shownFrame as never);
	};
	const answer = (id: string, value = PROCEED) => {
		const { id: decisionId } = card(id), info = decisions.get(decisionId);
		return decisions.answer(decisionId, { expectedRevision: info.revision, submissionId: crypto.randomUUID(), mode: info.allowedActions[0], response: { value } });
	};
	const connect = async () => {
		hub.finishActivityRecovery(await hub.onOmoStatus("ready"));
		if (made) ok(hub.bindScopedUiOwner(made));
	};
	const start = () => hub.onEvent({ type: "agent_start", sessionId: session() } as never);
	const end = () => hub.onEvent({ type: "agent_settled", sessionId: session() } as never);
	const cancelled = () => engine.answers.filter((sent) => sent.cancelled === true).map((sent) => sent.id);
	/** The text the chat card shows for a card the gateway closed. */
	const closeText = (id: string) => store.recentEvents("main", 1_000).filter((event) => event.type === "action.resolved" &&
		(event.data as { decisionId?: string }).decisionId === card(id).id).map((event) => (event.data as { answer: { reason?: unknown } }).answer.reason);
	return { dir, store, hub, dialogs, decisions, events, engine, until, session, worker, connect, card, shown, mainFrame, workFrame, raise, raiseWork, answer, start, end, cancelled, closeText, m };
}

type Rig = ReturnType<typeof rigParts>;

/** Main's session is open and one turn runs. */
async function withMain(m: Modules, run: (t: Rig) => Promise<void>, timeoutMs = 60_000): Promise<void> {
	const t = rigParts(m, timeoutMs);
	try {
		await t.connect();
		await t.hub.commands("main");
		await t.start();
		await run(t);
	} finally {
		t.hub.stopProviderRetries();
		await t.hub.reconcileDecisionMain("main").catch(() => undefined);
		await t.hub.onOmoStatus("disconnected");
		t.decisions.stop();
		// An open dialog's timer would outlive this test and write to the closed store.
		for (const { actionId } of t.dialogs.list()) t.dialogs.cancel(actionId, "the test is over");
		t.store.close();
		rmSync(t.dir, { recursive: true, force: true });
	}
}

const PERMISSION: Frame = { type: "extension_ui_request", id: "permission", method: "select", title: "Permission required: write a.txt", options: ["Allow once", "Deny"] };
/** Another extension's choice inside a tool call: no guard mark. */
const CHOICE: Frame = { type: "extension_ui_request", id: "choice", method: "select", title: "Which one?", options: ["A", "B"], toolCallId: "call-choice" };
const ANSWERABLE = { status: "pending", reason: null, allowedActions: ["answer"] };
const HELD = { status: "pending", reason: "main_released", allowedActions: ["resume"] };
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
	{ name: "a turn end cancels the permission and every other dialog of the turn; main's guard card is none and stays", run: (m) => withMain(m, async (t) => {
		t.raise(t.mainFrame("guard"));
		deepStrictEqual(t.engine.waiting, [], "the engine's wait ends as soon as the gateway has the card");
		t.raise(PERMISSION);
		t.raise(CHOICE);
		await t.end();
		deepStrictEqual(t.cancelled(), ["guard", "permission", "choice"]);
		for (const id of ["permission", "choice"]) {
			const { status, bindingState } = t.card(id);
			ok(status !== "closed", id);
			deepStrictEqual([bindingState, t.shown(id).reason], ["unknown", "engine_wait_cancelled"], id);
		}
		await t.start();
		await t.end();
		deepStrictEqual(t.shown("guard"), HELD);
	}) },
	{ name: "a guard card of main without the line for the gateway is a dialog of its turn, and says why it closed", run: (m) => withMain(m, async (t) => {
		t.raise(t.workFrame("older-guard"));
		deepStrictEqual(t.shown("older-guard"), ANSWERABLE);
		await t.end();
		deepStrictEqual(t.shown("older-guard"), ENDED);
		deepStrictEqual(t.closeText("older-guard"), [m.decisions.GIT_GUARD_ENDED.en]);
	}) },
	{ name: "a reconnect does not open an idle main for its guard card, and the card stays answerable meanwhile", run: (m) => withMain(m, async (t) => {
		t.raise(t.mainFrame("guard"));
		await t.end();
		await t.hub.onOmoStatus("disconnected");
		deepStrictEqual(t.shown("guard"), HELD);
		await t.connect();
		strictEqual(t.engine.opened, 1);
		deepStrictEqual(t.shown("guard"), HELD);
	}) },
	{ name: "a Stop does not close a card of main whose answer is on its way", run: (m) => withMain(m, async (t) => {
		t.raise(t.mainFrame("guard"));
		t.answer("guard");
		await t.hub.interrupt("main");
		ok(["submitted", "needs_review"].includes(t.card("guard").status));
		deepStrictEqual(t.closeText("guard"), []);
	}) },
	{ name: "an open guard card of main does not hold the provider retry", run: (m) => withMain(m, async (t) => {
		t.raise(t.mainFrame("guard"));
		await t.end();
		await fail(t);
		await t.until("the provider retry", () => t.engine.retries === 1);
		deepStrictEqual(t.shown("guard"), HELD);
	}) },
	{ name: "the retry a reconnect picks up again is not held by the guard card either", run: (m) => withMain(m, async (t) => {
		t.raise(t.mainFrame("guard"));
		await t.end();
		t.engine.lifecycle = { ...failedRun(), failure: { reason: "provider_error", retryAtMs: Date.now() + 600_000 } };
		await t.hub.onEvent({ type: "session_lifecycle", sessionId: t.session(), lifecycle: t.engine.lifecycle } as never);
		await t.hub.onOmoStatus("disconnected");
		t.engine.lifecycle = failedRun();
		await t.connect();
		await t.until("the provider retry", () => t.engine.retries === 1);
	}) },
	{ name: "any other open dialog still holds the provider retry until it ends", run: (m) => withMain(m, async (t) => {
		t.raise(t.mainFrame("guard"));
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
	{ name: "an engine state with an open dialog offers no retry", run: (m) => withMain(m, async (t) => {
		await t.end();
		// The engine waits on a dialog the gateway has not seen yet.
		t.engine.waiting.push(CHOICE);
		await fail(t);
		await attempted();
		strictEqual(t.engine.retries, 0);
		const state = { isStreaming: false, isCompacting: false, isBashRunning: false, pendingMessageCount: 0, lifecycle: failedRun() };
		strictEqual(m.retry.idleProviderRetry({ ...state, pendingDialogs: [t.workFrame("works")] }), null);
		strictEqual(m.retry.idleProviderRetry({ ...state, pendingDialogs: [] })?.runId, "failed-run");
	}) },
	{ name: "interrupting a work closes that work's guard card and leaves main's", run: (m) => withMain(m, async (t) => {
		t.raise(t.mainFrame("mains"));
		t.raiseWork(t.workFrame("works"));
		t.hub.cancelScopedDialogs(t.worker());
		deepStrictEqual(t.shown("works"), ENDED);
		strictEqual(t.card("works").bindingState, "closed");
		deepStrictEqual(t.closeText("works"), [m.decisions.GIT_GUARD_ENDED.en]);
		deepStrictEqual(t.cancelled(), ["mains", "works"]);
		deepStrictEqual(t.shown("mains"), HELD);
	}) },
	{ name: "a work's guard card still ends with its time limit; main's does not", run: (m) => withMain(m, async (t) => {
		t.raise(t.mainFrame("mains"));
		t.raiseWork(t.workFrame("works"));
		deepStrictEqual(t.shown("works"), ANSWERABLE);
		// The gate's deadline is the behavior under test.
		await t.until("the dialog's deadline", () => t.cancelled().includes("works"));
		deepStrictEqual(t.shown("works"), { status: "closed", reason: "git_guard_expired", allowedActions: [] });
		deepStrictEqual(t.engine.answers.filter((sent) => sent.value !== undefined), [], "no choice reached the engine");
		throws(() => t.answer("works"), /decision_conflict|invalid_decision_answer/);
		deepStrictEqual(t.shown("mains"), HELD);
	}, 60) },
	{ name: "an answer the engine refuses closes a work's guard card and says that it did not arrive; another dialog's card stays", run: (m) => withMain(m, async (t) => {
		t.raiseWork(t.workFrame("guard"));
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
		t.raiseWork(t.workFrame("taken"));
		t.answer("taken");
		await t.until("the engine's receipt", () => t.card("taken").status === "delivered");
		t.decisions.dialogAnswerRefused(t.worker(), "taken", t.card("taken").submissionId!);
		strictEqual(t.card("taken").status, "delivered");
		t.raiseWork(t.workFrame("guard"));
		t.engine.answering = "never sees";
		t.answer("guard");
		t.decisions.dialogAnswerRefused(t.worker(), "guard", crypto.randomUUID());
		strictEqual(t.card("guard").status, "submitted");
		t.decisions.stop();
		t.decisions.dialogAnswerRefused(t.worker(), "guard", t.card("guard").submissionId!);
		strictEqual(t.card("guard").status, "submitted");
	}) },
	{ name: "an answer lost with the link goes again when the engine shows a work's guard dialog again, and only the guard's", run: (m) => withMain(m, async (t) => {
		const choice = { ...CHOICE, id: "work-choice" };
		t.raiseWork(t.workFrame("guard"));
		t.raiseWork(choice);
		t.engine.answering = "never sees";
		t.answer("guard");
		t.answer("work-choice", "A");
		await t.hub.onOmoStatus("disconnected");
		ok(t.card("guard").status !== "closed");
		t.engine.answering = "takes";
		await t.connect();
		t.raiseWork(t.workFrame("guard"));
		t.raiseWork(choice);
		await t.until("the engine's receipt", () => t.card("guard").status === "delivered");
		deepStrictEqual(t.engine.answers, [{ id: "guard", sessionId: "rpc-worker", value: PROCEED }]);
		// A frame of the settled request that comes late is not answered a second time.
		t.raiseWork(t.workFrame("guard"));
		strictEqual(t.engine.answers.length, 1);
	}) },
	{ name: "a guard answer that cannot go again says that its delivery is unknown", run: (m) => withMain(m, async (t) => {
		t.raiseWork(t.workFrame("guard"));
		t.engine.answering = "never sees";
		t.answer("guard");
		await t.hub.onOmoStatus("disconnected");
		t.decisions.resendGuardAnswer(t.card("guard").id);
		deepStrictEqual([t.card("guard").status, t.card("guard").reason], ["needs_review", "receipt_unknown"]);
	}) },
	{ name: "a receipt after a lost link delivers a work's guard card, and leaves another dialog's card held for its lost owner as before", run: (m) => withMain(m, async (t) => {
		const choice = { ...CHOICE, id: "work-choice" };
		t.raiseWork(t.workFrame("guard"));
		t.raiseWork(choice);
		t.engine.answering = "never sees";
		t.answer("guard");
		t.answer("work-choice", "A");
		await t.hub.onOmoStatus("disconnected");
		const held = ["needs_review", "owner_disconnected"];
		deepStrictEqual([t.card("work-choice").status, t.card("work-choice").reason], held);
		t.decisions.dialogAnswersReceived(t.worker(), ["guard", "work-choice"].map((id) => ({ uiRequestId: id, answerId: t.card(id).submissionId! })));
		strictEqual(t.card("guard").status, "delivered");
		deepStrictEqual([t.card("work-choice").status, t.card("work-choice").reason], held);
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
