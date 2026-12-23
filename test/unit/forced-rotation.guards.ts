import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the bug 72 follow-up: an unconsumed user input carried by every later turn is released once an
// idle native has passed it twice (it held rotation as an unfinished turn), and a session file or compaction limit forces
// a rotation between main turns even with works and decisions open (proposal 4).
// They take the modules as parameters so the mutation run can execute them against a mutated copy of src/.
// node:assert is used so a killed mutant does not fail the test.

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly hub: typeof import("../../src/hub.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly decisions: typeof import("../../src/decisions.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: "// Bug 72: native settled at least two turns past this input", lines: 7 },
	{ file: "src/hub.ts", anchor: "const forced = reason === \"size\" || reason === \"compactions\";", lines: 2 },
	{ file: "src/hub.ts", anchor: "!Array.isArray(state.pendingQuestions) ||", lines: 2 },
	{ file: "src/hub.ts", anchor: "let forced: ForcedRotationReason | null = null;", lines: 15 },
	{ file: "src/hub.ts", anchor: "private rotationHeldFor(conv: string, forced: boolean)" },
	{ file: "src/hub.ts", anchor: "private forcedRotationReason(conv: ConversationInfo)" },
	{ file: "src/hub.ts", anchor: "private handoffOpenItems(conv: string)" },
	{ file: "src/hub.ts", anchor: "function sessionFileSize(path: string)" },
	{ file: "src/store.ts", anchor: "completedCompactions(conv: string, afterSeq: number)" },
	{ file: "src/store.ts", anchor: "carriedTurns(conv: string, inputSeq: number, turns: number)" },
	{ file: "src/decisions.ts", anchor: "rotated(owner: DecisionOwner): void" },
];

const src = { channel: "web" as const, adapter: "test" };
let seq = 0;

class FakeOmo {
	readonly commands: { type: string; params: Record<string, unknown> }[] = [];
	sessionPath = "";
	streaming = false;
	pendingMessageCount = 0;
	pendingQuestions: Record<string, unknown>[] = [{ id: "q-open" }];
	private readonly waiters: { type: string; count: number; resolve: () => void }[] = [];
	waitFor(type: string, count: number): Promise<void> {
		if (this.count(type) >= count) return Promise.resolve();
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error(`no ${type} #${count}`)), 2000);
			this.waiters.push({ type, count, resolve: () => { clearTimeout(timer); resolve(); } });
		});
	}
	count(type: string): number {
		return this.commands.filter((command) => command.type === type).length;
	}
	async command(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
		this.commands.push({ type, params });
		for (const waiter of [...this.waiters]) {
			if (this.count(waiter.type) < waiter.count) continue;
			this.waiters.splice(this.waiters.indexOf(waiter), 1);
			waiter.resolve();
		}
		if (type === "open_session") {
			this.sessionPath = String(params.sessionPath);
			return { sessionId: "rpc-1", state: { sessionId: "native-1", isStreaming: false, pendingQuestions: [] } };
		}
		if (type === "extension_request" && String(params.name).startsWith("zgw.continuity_readiness")) {
			return { version: 1, status: "ready", reason: null, sessionId: "native-1", sessionPath: this.sessionPath };
		}
		if (type === "get_state") {
			return {
				sessionId: "native-1", sessionFile: this.sessionPath, isStreaming: this.streaming, isCompacting: false, isBashRunning: false,
				pendingMessageCount: this.pendingMessageCount, retryAttempt: 0, thinkingLevel: "high", pendingQuestions: this.pendingQuestions,
			};
		}
		if (type === "list_sessions") return { sessions: [] };
		if (type === "get_entries") return { entries: [], leafId: null };
		if (type === "get_commands") return { commands: [] };
		return {};
	}
	send(): void {}
}

function rig(m: Modules, rotation: { forceMaxBytes?: number; forceUpdateCompactions?: number } = {}) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-forced-rotation-"));
	const sessions = join(dir, "sessions");
	mkdirSync(sessions);
	const store = new m.store.Store(dir);
	const events: { type: string; data: unknown }[] = [];
	const omo = new FakeOmo();
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: sessions, permissionPreset: "read-only", sttLanguage: "ko", rotation }, (event) => { events.push(event); });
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
	const blockers = () => hub.rotationStatus().main?.blockers.map((b) => `${b.kind}:${b.state ?? ""}`) ?? [];
	const lastPrompt = () => omo.commands.filter((command) => command.type === "prompt").at(-1)!;
	/** One main turn: the latest prompt runs (consumed by its exact echo), then settles; resolves after its reconciliation. */
	const turn = async (text: string, lost?: string) => {
		await hub.sendText("main", text, src, "owner");
		const prompt = lastPrompt();
		hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: { role: "user", content: prompt.params.message } });
		if (lost) await hub.sendText("main", lost, src, "owner");
		const states = omo.count("get_state");
		await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		await omo.waitFor("get_state", states + 1);
		// Every remaining step of the reconciliation is a settled promise: one macrotask boundary drains them.
		await new Promise<void>((resolve) => setImmediate(resolve));
	};
	const openWork = () => {
		seq += 1;
		return store.createWork({
			ownerConv: "main", title: "long work", goal: "goal", cwd: "/work", sessionPath: `/sessions/w${seq}.jsonl`,
			requestKey: `start-${seq}`, sourceSessionPath: path, payload: { instructions: "do it" },
		}).work;
	};
	const openDecision = () => store.createDecision({ ownerConv: "main", scope: "conv:main", workId: null, sourceSessionPath: path,
		sourceRequestId: `q${++seq}`, method: "select", payload: { title: "Which plan?", options: ["A", "B"] }, bindingState: "live" });
	const compactions = (status: string, n: number) => {
		for (let i = 0; i < n; i++) store.appendEvent("main", "session.compaction", { status, reason: "threshold" });
	};
	const rotated = () => events.filter((event) => event.type === "session.rotated").map((event) => (event.data as { reason: string }).reason);
	const cleanup = () => {
		decisions.stop();
		store.close();
		rmSync(dir, { recursive: true, force: true });
	};
	return { store, hub, omo, events, path, thread, blockers, turn, openWork, openDecision, compactions, rotated, lastPrompt, cleanup };
}

async function withRig(m: Modules, run: (t: ReturnType<typeof rig> & { logs: string[] }) => Promise<void>, rotation?: Parameters<typeof rig>[1]): Promise<void> {
	const logs: string[] = [];
	const original = console.error;
	console.error = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
	const t = rig(m, rotation);
	try {
		await run({ ...t, logs });
	} finally {
		t.cleanup();
		console.error = original;
	}
}

function released(t: ReturnType<typeof rig>, inputSeq: number): boolean {
	return t.events.some((event) => event.type === "main.input.handled" &&
		(event.data as { input_seq: number; reason?: string }).input_seq === inputSeq &&
		(event.data as { reason?: string }).reason === "unconsumed_released");
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "an-unconsumed-input-carried-past-two-idle-settles-is-released-and-stops-holding-rotation", run: (m) => withRig(m, async (t) => {
		await t.turn("first", "lost");
		const lost = t.store.mainTurn("main")?.inputs.at(-1);
		ok(lost, "the lost input is carried");
		strictEqual(t.store.carriedTurns("main", lost.seq, 2), 1);
		strictEqual(released(t, lost.seq), false, "one settle is not proof");
		ok(t.blockers().includes("main_turn:unfinished_turn"), "still an unfinished turn");
		await t.turn("third");
		strictEqual(t.store.carriedTurns("main", lost.seq, 2), 2);
		strictEqual(released(t, lost.seq), true);
		strictEqual(t.store.mainTurn("main"), null, "no unfinished turn remains");
		deepStrictEqual(t.blockers(), []);
		ok(t.events.some((event) => event.type === "notice" && (event.data as { input_seq?: number }).input_seq === lost.seq),
			"the user was told the input was not confirmed");
		strictEqual(t.omo.count("prompt"), 3, "the lost input is never resent");
	}) },
	{ name: "an-input-native-still-queues-or-runs-is-not-released", run: (m) => withRig(m, async (t) => {
		await t.turn("first", "lost");
		const lost = t.store.mainTurn("main")!.inputs.at(-1)!;
		t.omo.pendingMessageCount = 1;
		await t.turn("second");
		strictEqual(released(t, lost.seq), false, "native still queues a message");
		t.omo.pendingMessageCount = 0;
		t.omo.streaming = true;
		await t.turn("third");
		strictEqual(released(t, lost.seq), false, "native is still streaming");
		ok(t.blockers().includes("main_turn:unfinished_turn"));
		t.omo.streaming = false;
		await t.turn("fourth");
		strictEqual(released(t, lost.seq), true, "released at the next idle settle");
	}) },
	{ name: "a-session-file-at-the-size-limit-rotates-between-turns-with-works-and-decisions-open", run: (m) => withRig(m, async (t) => {
		const work = t.openWork();
		const decision = t.openDecision();
		const review = t.openDecision();
		t.store.setDecisionBinding(review.id, review.revision, { state: "unknown", reason: "owner_disconnected" });
		const foreign = t.store.createDecision({ ownerConv: "elsewhere", scope: "conv:elsewhere", workId: null, sourceSessionPath: null,
			sourceRequestId: "foreign", method: "select", payload: { title: "Other?", options: ["A"] }, bindingState: "live" });
		await t.hub.commands("main");
		writeFileSync(t.path, "x".repeat(999));
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), [], "below the limit nothing is forced");
		writeFileSync(t.path, "x".repeat(1000));
		t.hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), [], "a running main turn is not a safe point");
		strictEqual(t.omo.count("close_session"), 0);
		deepStrictEqual(t.logs, [], "the sweep waits without trying");
		await rejects(t.hub.rotateSession("main", "size"), /turn_running/);
		strictEqual(t.events.some((event) => event.type === "session.transition"), false, "refused before any transition starts");
		await t.hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), ["size"]);
		ok(t.thread() !== t.path, "a new session file");
		ok(t.omo.commands.some((c) => c.type === "extension_request" && c.params.name === "zgw.continuity_readiness_forced"));
		strictEqual(t.store.getWork(work.id)?.status, work.status, "the work keeps running");
		const after = t.store.getDecision(decision.id);
		strictEqual(after?.bindingState, "expired");
		strictEqual(after?.reason, "session_rotated");
		strictEqual(t.store.getSessionMeta("main").handoff?.includes(decision.id), true, "the next session gets the open decision");
		strictEqual(t.store.getSessionMeta("main").handoff?.includes("ZGW_WORK_STATE"), true, "the next session is told where the works are");
		strictEqual(t.store.getSessionMeta("main").handoff?.includes(foreign.id), false, "another conversation's decision is not handed over");
		strictEqual(t.store.getSessionMeta("main").handoff?.includes(`${review.id}: Which plan? (needs_review)`), true, "a decision under review is handed over");
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), ["size"], "the new session is below the limit");
	}, { forceMaxBytes: 1000 }) },
	{ name: "the-tenth-update-compaction-forces-a-rotation-and-only-completed-ones-of-the-session-count", run: (m) => withRig(m, async (t) => {
		t.openWork();
		await t.hub.commands("main");
		t.compactions("completed", 5);
		t.store.appendEvent("main", "session.rotated", { reason: "age", from: "/old", to: t.path });
		t.compactions("completed", 10);
		t.compactions("failed", 3);
		t.compactions("cancelled", 2);
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), [], "the first compaction and nine updates do not force");
		t.compactions("completed", 1);
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), ["compactions"]);
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), ["compactions"], "the count starts over in the new session");
	}, { forceUpdateCompactions: 10 }) },
	{ name: "a-forced-rotation-expires-only-live-non-permission-waits-of-the-closed-session", run: (m) => withRig(m, async (t) => {
		const live = t.openDecision();
		const permission = t.store.createDecision({ ownerConv: "main", scope: "conv:main", workId: null, sourceSessionPath: t.path,
			sourceRequestId: "perm", method: "confirm", permission: true, payload: { title: "Allow?" }, bindingState: "live" } as never);
		const other = t.store.createDecision({ ownerConv: "main", scope: "conv:main", workId: null, sourceSessionPath: "/sessions/other.jsonl",
			sourceRequestId: "elsewhere", method: "select", payload: { title: "Other?", options: ["A"] }, bindingState: "live" });
		await t.hub.commands("main");
		const questions = (t.hub as unknown as { questions: Map<string, { scope: string }> }).questions;
		questions.set("q-card", { scope: "conv:main" });
		writeFileSync(t.path, "x".repeat(10));
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), ["size"], "bugs 72/86: an open main question does not hold a forced rotation");
		strictEqual(questions.has("q-card"), false, "its card closes with the old session");
		strictEqual(t.store.getDecision(live.id)?.bindingState, "expired");
		ok(t.store.getDecision(permission.id)?.bindingState !== "expired", "a permission is never resumed");
		strictEqual(t.store.getDecision(other.id)?.bindingState, "live", "another session's wait stays");
	}, { forceMaxBytes: 10 }) },
	{ name: "a-conversation-without-a-session-file-is-never-forced", run: (m) => withRig(m, async (t) => {
		t.store.setThread("main", "zgw-main.jsonl");
		t.compactions("completed", 3);
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), [], "a relative thread is not a session file");
		t.store.appendEvent("main", "session.rotated", { reason: "manual", from: "zgw-main.jsonl", to: t.path });
		t.store.setThread("main", t.path);
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), [], "a session file omo has not written yet has no size");
		deepStrictEqual(t.logs, []);
	}, { forceMaxBytes: 1, forceUpdateCompactions: 1 }) },
	{ name: "an-unconfirmed-session-close-holds-a-forced-rotation-without-retrying", run: (m) => withRig(m, async (t) => {
		await t.hub.commands("main");
		writeFileSync(t.path, "x".repeat(10));
		t.store.appendEvent("main", "session.close.unknown", { sessionPath: t.path, sessionId: "rpc-1", message: "lost" });
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), []);
		deepStrictEqual(t.logs, []);
		strictEqual(t.omo.count("close_session"), 0);
	}, { forceMaxBytes: 10 }) },
	{ name: "below-both-limits-a-young-session-is-not-rotated-and-an-open-work-holds-nothing", run: (m) => withRig(m, async (t) => {
		t.openWork();
		await t.hub.commands("main");
		writeFileSync(t.path, "x".repeat(10));
		t.compactions("completed", 3);
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), []);
		strictEqual(t.omo.count("close_session"), 0);
		deepStrictEqual(t.blockers(), [], "bugs 72/86: an open work does not hold rotation");
	}, { forceMaxBytes: 11, forceUpdateCompactions: 3 }) },
	{ name: "the-forced-reason-is-named-in-the-handoff-and-the-notice", run: (m) => withRig(m, async (t) => {
		await t.hub.commands("main");
		await rejects(t.hub.rotateSession("main", "manual"), /session_native_busy/, "only a forced rotation closes an open native question");
		t.omo.pendingQuestions = [];
		await t.hub.rotateSession("main", "manual");
		deepStrictEqual(t.omo.commands.flatMap(({ params }) => String(params.name).startsWith("zgw.continuity_readiness") ? [params.name] : []),
			["zgw.continuity_readiness", "zgw.continuity_readiness"], "a manual rotation asks the engine for no forced hand-over");
		t.omo.pendingQuestions = [{ id: "q-open" }];
		const manual = t.store.getSessionMeta("main").handoff ?? "";
		ok(!manual.includes("끝나지 않은 작업은 그대로"), "a manual rotation without works has no work note");
		ok(!manual.includes("열린 결정"), "no decision header without open decisions");
		t.openWork();
		await t.hub.commands("main");
		t.omo.pendingQuestions = [];
		await t.hub.rotateSession("main", "manual");
		t.omo.pendingQuestions = [{ id: "q-open" }];
		ok((t.store.getSessionMeta("main").handoff ?? "").includes("끝나지 않은 작업은 그대로"), "bugs 72/86: one open work is named in any rotation");
		const only = t.store.createDecision({ ownerConv: "main", scope: "conv:main", workId: null, sourceSessionPath: t.thread()!,
			sourceRequestId: "only", method: "select", payload: { title: "Only one?", options: ["A"] }, bindingState: "live" });
		await t.hub.commands("main");
		writeFileSync(t.thread()!, "x".repeat(2 * 1024 * 1024));
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), ["manual", "manual", "size"]);
		const handoff = t.store.getSessionMeta("main").handoff ?? "";
		ok(handoff.includes("끝나지 않은 작업은 그대로"), "a forced rotation names the open works");
		ok(handoff.includes("세션 파일이 2MB에 닿음"), handoff);
		ok(handoff.includes(`${only.id}: Only one? (pending)`), "a single open decision is handed over");
		ok(t.events.some((event) => event.type === "notice" && String((event.data as { message?: string }).message).includes("reached 2 MB")));
	}, { forceMaxBytes: 2 * 1024 * 1024 }) },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")),
	hub: await import(join(src, "hub.ts")),
	approvals: await import(join(src, "approvals.ts")),
	decisions: await import(join(src, "decisions.ts")),
}) as Modules;
