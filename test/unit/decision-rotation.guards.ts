import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RotationReason } from "../../src/hub.ts";
import type { Decision, DecisionRequest } from "../../src/store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Guards for bug 739: main's session is replaced while its question card is open. The gateway refreshes the card after the
// replacement (the first refresh judged the card by its old session), and the operator's choice must still reach main in the
// new session. Cards that only the old session could act on (a permission, the git guard) stay blocked.
// Real Store, Hub and DecisionService; only the engine is fake. The modules are parameters, as in the neighbouring guards.

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly hub: typeof import("../../src/hub.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly decisions: typeof import("../../src/decisions.ts");
}

const COMMAND = "ZGW_DECISION_COMMAND ";
const src = { channel: "web" as const, adapter: "test" };
const questions = [{ id: "deploy", header: "Deploy", question: "Deploy now?", options: [{ label: "Ship" }, { label: "Hold" }] }];
const answers = { deploy: { selected: ["Ship"] } };

interface Prompt { readonly sessionId: string; readonly message: string }

class FakeOmo {
	opened = 0;
	sessionPath = "";
	loseClose = false;
	readonly prompts: Prompt[] = [];
	private readonly waiters: { match: (prompt: Prompt) => boolean; resolve: (prompt: Prompt) => void }[] = [];
	get sessionId(): string { return `rpc-${this.opened}`; }
	/** The first prompt that matches, already sent or still to come. */
	prompt(match: (prompt: Prompt) => boolean): Promise<Prompt> {
		const sent = this.prompts.find(match);
		if (sent) return Promise.resolve(sent);
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error("no matching prompt")), 2000);
			this.waiters.push({ match, resolve: (prompt) => { clearTimeout(timer); resolve(prompt); } });
		});
	}
	async command(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
		const native = `native-${this.opened}`;
		switch (type) {
			case "open_session":
				this.opened += 1;
				this.sessionPath = String(params.sessionPath);
				return { sessionId: this.sessionId, state: { sessionId: `native-${this.opened}`, isStreaming: false, pendingQuestions: [] } };
			case "extension_request":
				return { version: 1, status: "ready", reason: null, sessionId: native, sessionPath: this.sessionPath, waiting: [],
					carry: { goal: null, todos: [], children: [], cut: { cells: [], terminals: [], monitors: [], tools: [], inProcess: [], other: [] }, unknown: [] } };
			case "get_state":
				return { sessionId: native, sessionFile: this.sessionPath, isStreaming: false, isCompacting: false, isBashRunning: false,
					pendingMessageCount: 0, retryAttempt: 0, thinkingLevel: "high", pendingQuestions: [] };
			case "close_session":
				if (this.loseClose) throw new Error("close_answer_lost");
				return {};
			case "prompt": {
				const prompt = { sessionId: String(params.sessionId), message: String(params.message) };
				this.prompts.push(prompt);
				for (const waiter of this.waiters.filter(({ match }) => match(prompt))) waiter.resolve(prompt);
				return {};
			}
			case "list_sessions": return { sessions: [] };
			case "get_entries": return { entries: [], leafId: null };
			case "get_commands": return { commands: [] };
			default: return {};
		}
	}
	send(): void {}
}

function rig(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-decision-rotation-"));
	const sessions = join(dir, "sessions");
	mkdirSync(sessions);
	const store = new m.store.Store(dir);
	const omo = new FakeOmo();
	const recoveries: { run: () => unknown; ms: number }[] = [];
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" }, {
		cwd: "/work", sessionDir: sessions, permissionPreset: "read-only", sttLanguage: "ko", rotation: {},
		// The close recovery runs when the test says so, never by time.
		closeRecovery: { intervalMs: 1, timeoutMs: 2, clearTimeout() {},
			setTimeout: (run, ms) => { recoveries.push({ run, ms }); return 0 as unknown as ReturnType<typeof setTimeout>; } },
	}, () => {});
	const decisions = new m.decisions.DecisionService(store, {
		liveBinding: (decision) => hub.decisionLiveBinding(decision),
		sendLive: (decision) => hub.sendDecisionLive(decision),
		dispatchMain: (input) => hub.dispatchDecisionMain(input),
		dispatchWork: async () => { throw new Error("unexpected_work_dispatch"); },
		reconcile: (decision) => hub.reconcileDecisionMain(decision.ownerConv),
	}, () => {}, { onHistory: (event) => hub.publishStored(event) });
	hub.attachDecisions(decisions);
	hub.attachOmo(omo as never);
	hub.onOmoStatus("ready");
	const path = join(sessions, "zgw-main-old.jsonl");
	store.setThread("main", path);
	const thread = () => store.getConversation("main")?.threadId;
	const ask = (fields: Record<string, unknown> = {}): Decision => {
		hub.onEvent({ type: "extension_ui_request", sessionId: omo.sessionId, id: "ask-1", method: "question", toolCallId: "tool-1",
			waitForAnswer: true, questions, ...fields });
		const asked = store.openDecisions("conv:main").find((decision) => decision.sourceRequestId === "ask-1");
		ok(asked, "the question is in the inbox");
		return asked;
	};
	const card = (fields: Pick<DecisionRequest, "method" | "payload"> & Partial<DecisionRequest>): Decision => store.createDecision({ ownerConv: "main", scope: "conv:main",
		workId: null, sourceSessionPath: path, sourceRequestId: "card-1", bindingState: "live", ...fields });
	const view = (id: string) => decisions.info(store.getDecision(id)!);
	/** The operator's answer; "accepted" or the refusal's code. */
	const answer = (id: string, mode: "answer" | "resume", response: Record<string, unknown>): string => {
		try {
			decisions.answer(id, { expectedRevision: store.getDecision(id)!.revision, submissionId: crypto.randomUUID(), mode, response });
			return "accepted";
		} catch (error) {
			if (error instanceof m.store.DecisionStoreError) return error.code;
			throw error;
		}
	};
	/** Decision commands queued for main, whether or not they were sent. */
	const queued = () => store.eventsOf("main", ["message.user"], 0).filter((event) => String((event.data as { text?: unknown }).text).startsWith(COMMAND)).length;
	const rotate = async (kind: Replacement): Promise<void> => {
		if (kind === "compaction_failed") (hub as unknown as { openFreshSession(conv: string): void }).openFreshSession("main");
		else if (kind === "lost_close") {
			omo.loseClose = true;
			await rejects(hub.rotateSession("main", "size"), /close_answer_lost/);
			strictEqual(thread(), path, "an unconfirmed close replaces nothing yet");
			omo.loseClose = false;
			await recoveries.find(({ ms }) => ms === 1)?.run();
		} else await hub.rotateSession("main", kind);
		ok(thread() !== path, "main has a new session file");
	};
	const cleanup = () => { decisions.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { dir, store, hub, omo, decisions, ask, card, view, answer, queued, rotate, cleanup };
}
type Rig = ReturnType<typeof rig>;

async function withRig(m: Modules, run: (t: Rig) => Promise<void>): Promise<void> {
	const original = console.error;
	console.error = () => {};
	const t = rig(m);
	try {
		await t.hub.commands("main");
		await run(t);
	} finally {
		t.cleanup();
		console.error = original;
	}
}

/** What the operator meets after the replacement, and what main gets of the choice. */
async function answered(t: Rig, id: string, response: Record<string, unknown>) {
	const { status, allowedActions } = t.view(id);
	const outcome = t.answer(id, "resume", response);
	if (outcome !== "accepted") return { status, allowedActions, outcome, delivered: null };
	const prompt = await t.omo.prompt(({ message }) => message.includes(COMMAND));
	const line = prompt.message.split("\n").find((text) => text.startsWith(COMMAND))!;
	const command = JSON.parse(line.slice(COMMAND.length)) as Record<string, unknown>;
	return { status, allowedActions, outcome, delivered: {
		session: prompt.sessionId === t.omo.sessionId && t.omo.opened > 1 ? "new" : "old",
		card: command.decision_id === id, operation: command.decision_operation, response: command.response } };
}
const reaches = (response: Record<string, unknown>) => ({ status: "pending", allowedActions: ["resume", "recheck"], outcome: "accepted",
	delivered: { session: "new", card: true, operation: "answer", response } });
const listed = (t: Rig, id: string) => (t.hub.snapshot().approvals as { decisionId?: string }[]).some((entry) => entry.decisionId === id);

/** The state an earlier version left the card in after a replacement. */
const held = (t: Rig, id: string) => t.store.transitionDecision(id, t.store.getDecision(id)!.revision, { status: "needs_review", reason: "owner_unknown" });

/** lost_close: the close was not confirmed, and the gateway's own check finished the replacement later. */
type Replacement = RotationReason | "lost_close";
const REPLACEMENTS: readonly Replacement[] = ["size", "compactions", "age", "manual", "manual_force", "compaction_failed", "lost_close"];

/** Bug 739: these fail while the card is judged by the session that asked. */
export const GUARDS: readonly Guard<Modules>[] = [
	...REPLACEMENTS.map((kind): Guard<Modules> => ({
		name: `main's required question takes its answer in the new session after a replacement: ${kind}`,
		run: (m) => withRig(m, async (t) => {
			const asked = t.ask();
			deepStrictEqual([t.view(asked.id).status, t.view(asked.id).allowedActions, listed(t, asked.id)], ["pending", ["resume", "recheck"], true]);
			await t.rotate(kind);
			t.decisions.refresh();
			const inChat = listed(t, asked.id);
			deepStrictEqual({ inChat, ...await answered(t, asked.id, { answers }) }, { inChat: true, ...reaches({ answers }) });
		}),
	})),
	{ name: "a chat message as the first event after the replacement leaves the question answerable", run: (m) => withRig(m, async (t) => {
		const asked = t.ask();
		await t.rotate("size");
		await t.hub.sendText("main", "hello", src, "owner");
		await t.omo.prompt(({ message }) => message.includes("hello"));
		deepStrictEqual(await answered(t, asked.id, { answers }), reaches({ answers }));
	}) },
	{ name: "a question main did not wait for takes its answer in the new session", run: (m) => withRig(m, async (t) => {
		const asked = t.ask({ waitForAnswer: false, deadlineAtMs: Date.now() + 600_000 });
		strictEqual(t.view(asked.id).bindingState, "live");
		await t.rotate("size");
		t.decisions.refresh();
		deepStrictEqual(await answered(t, asked.id, { answers }), reaches({ answers }));
	}) },
	{ name: "a selection card of main takes its answer in the new session", run: (m) => withRig(m, async (t) => {
		const asked = t.card({ method: "select", payload: { title: "Which plan?", options: ["A", "B"] } });
		await t.rotate("size");
		t.decisions.refresh();
		deepStrictEqual(await answered(t, asked.id, { value: "B" }), reaches({ value: "B" }));
	}) },
	{ name: "a question an earlier version held as owner_unknown takes its answer again, in the inbox only", run: (m) => withRig(m, async (t) => {
		const asked = t.ask();
		await t.rotate("size");
		held(t, asked.id);
		t.decisions.refresh();
		strictEqual(listed(t, asked.id), false);
		deepStrictEqual(await answered(t, asked.id, { answers }), { ...reaches({ answers }), status: "needs_review" });
	}) },
	{ name: "a timed out question held as owner_unknown takes its answer again and stays expired", run: (m) => withRig(m, async (t) => {
		const asked = t.card({ method: "question", payload: { title: "Deploy", questions }, bindingState: "expired" });
		await t.rotate("size");
		held(t, asked.id);
		t.decisions.refresh();
		strictEqual(t.view(asked.id).bindingState, "expired");
		deepStrictEqual(await answered(t, asked.id, { answers }), { ...reaches({ answers }), status: "needs_review" });
	}) },
];

/** These hold today and must keep holding: an old approval is never used in another session. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a permission card of the replaced session takes no answer", run: (m) => withRig(m, async (t) => {
		const asked = t.card({ method: "confirm", permission: true, payload: { title: "Allow?" } });
		await t.rotate("size");
		t.decisions.refresh();
		const { status, allowedActions } = t.view(asked.id);
		deepStrictEqual({ status, allowedActions, answer: t.answer(asked.id, "answer", { confirmed: true }), resume: t.answer(asked.id, "resume", { confirmed: true }), queued: t.queued() },
			{ status: "needs_review", allowedActions: ["recheck"], answer: "decision_conflict", resume: "decision_conflict", queued: 0 });
	}) },
	{ name: "a git guard card of the replaced session is closed and takes no answer", run: (m) => withRig(m, async (t) => {
		const asked = t.card({ method: "select", payload: { title: "Git check", options: ["Proceed", "Stop"], gitGuard: true, toolCallId: "tool-git" } });
		await t.rotate("size");
		t.decisions.refresh();
		const { status, allowedActions } = t.view(asked.id);
		deepStrictEqual({ status, allowedActions, answer: t.answer(asked.id, "answer", { value: "Proceed" }), resume: t.answer(asked.id, "resume", { value: "Proceed" }), queued: t.queued() },
			{ status: "closed", allowedActions: [], answer: "decision_conflict", resume: "decision_conflict", queued: 0 });
	}) },
	...([
		["a permission card", { method: "confirm", permission: true, payload: { title: "Allow?" }, bindingState: "closed" }],
		["a git guard card", { method: "select", payload: { title: "Git check", options: ["Proceed"], gitGuard: true }, bindingState: "closed" }],
		["a question the engine may have answered", { method: "question", payload: { title: "Deploy", questions }, bindingState: "unknown" }],
		["a question no session is recorded for", { method: "question", payload: { title: "Deploy", questions }, bindingState: "closed", sourceSessionPath: null }],
	] as const).map(([what, fields]): Guard<Modules> => ({ name: `${what} held as owner_unknown stays as it is`, run: (m) => withRig(m, async (t) => {
		// A card an earlier version left held for the replaced session. A rotation itself closes a git guard card now (bug 812).
		await t.rotate("size");
		const asked = t.card(fields);
		const before = held(t, asked.id);
		t.decisions.refresh();
		const { allowedActions } = t.view(asked.id);
		deepStrictEqual({ card: t.store.getDecision(asked.id), allowedActions }, { card: before, allowedActions: ["recheck"] });
	}) })),
	{ name: "a question that already has an answer is not opened for a second one", run: (m) => withRig(m, async (t) => {
		const asked = t.ask();
		await t.rotate("size");
		t.store.submitDecision(asked.id, { expectedRevision: t.store.getDecision(asked.id)!.revision, submissionId: crypto.randomUUID(), mode: "resume", response: { answers } });
		const before = held(t, asked.id);
		t.decisions.refresh();
		deepStrictEqual({ card: t.store.getDecision(asked.id), allowedActions: t.view(asked.id).allowedActions }, { card: before, allowedActions: ["recheck"] });
	}) },
	{ name: "a question a session still waits on is not answerable from another session", run: (m) => withRig(m, async (t) => {
		const asked = t.card({ method: "question", payload: { title: "Deploy", questions } });
		t.store.setThread("main", join(t.dir, "elsewhere.jsonl"));
		strictEqual(t.store.decisionContextReason(t.store.getDecision(asked.id)!), "owner_unknown");
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/store.ts", anchor: "export function releasedMainCard(" },
	{ file: "src/store.ts", anchor: "!releasedMainCard(decision))) return \"owner_unknown\";", lines: 1 },
	{ file: "src/decisions.ts", anchor: "if (context === null && decision.status === \"needs_review\"", lines: 3 },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")), hub: await import(join(src, "hub.ts")),
	approvals: await import(join(src, "approvals.ts")), decisions: await import(join(src, "decisions.ts")),
});
