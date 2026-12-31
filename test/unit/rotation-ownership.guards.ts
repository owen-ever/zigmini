import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bugs 86 and 72: the bridge readiness no longer refuses a main session that ever used a tool
// outside a fixed list (eval, memory, task ...); only an unresolved call or a live wake owner holds it. The gateway's age
// and manual rotations wait only for a main turn, a dialog or a native question; open works, their reports and inbox
// decisions carry over to the next session.
// They take the modules as parameters so the mutation run can execute them against a mutated copy of src/ and the bridge.
// node:assert is used so a killed mutant does not fail the test.

export interface Modules {
	readonly continuity: typeof import("../../host/omo-bridge/continuity-control.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly hub: typeof import("../../src/hub.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly decisions: typeof import("../../src/decisions.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "host/omo-bridge/continuity-control.ts", anchor: "// Bug 86: only a tool call without its result", lines: 16 },
	{ file: "host/omo-bridge/continuity-control.ts", anchor: "const readiness = async () => {" },
	{ file: "host/omo-bridge/continuity-control.ts", anchor: "pi.on(\"session_start\", (event, ctx) => {", lines: 9 },
	{ file: "src/hub.ts", anchor: "private rotationHoldsFor(conv: string, forced: boolean)" },
	{ file: "src/hub.ts", anchor: "private rotationHeldFor(conv: string, forced: boolean)" },
	{ file: "src/hub.ts", anchor: "private rotationHolds(conv: string)" },
	{ file: "src/hub.ts", anchor: "private rotationEligible(conv: ConversationInfo)" },
	{ file: "src/hub.ts", anchor: "private handoffOpenItems(conv: string)" },
];

type Entry = { id: string; type: string; message?: { role: string; content: unknown; toolCallId?: string } };
type Readiness = { version: number; status: string; reason: string | null };

/** The bridge's continuity handlers on a fake idle main session, which begins with `entries`. */
function bridge(m: Modules, entries: Entry[] = [], reason = "startup") {
	const hooks = new Map<string, (event: unknown, ctx: unknown) => void>();
	const events = new Map<string, (data: unknown) => void>();
	const rpc = new Map<string, () => unknown>();
	m.continuity.default({
		sessionKind: "interactive",
		sessionContext: { zgw_role: "main", zgw_conv: "main" },
		on(name, handler) { hooks.set(name, handler as never); },
		events: { on(name, handler) { events.set(name, handler); return () => {}; } },
		rpc: { handle(name, handler) { rpc.set(name, handler); } },
	});
	const readiness = async () => await rpc.get("zgw.continuity_readiness")!() as Readiness;
	const beforeStart = readiness();
	const native = { idle: true, pending: false, compacting: false, onRead: () => {} };
	hooks.get("session_start")!({ type: "session_start", reason }, {
		goalStoreFile: "/nonexistent/zgw-goal.json",
		isIdle: () => native.idle,
		hasPendingMessages: () => native.pending,
		isCompacting: () => native.compacting,
		sessionManager: {
			getSessionId: () => "native-id",
			getSessionFile: () => "/sessions/main.jsonl",
			getEntries: () => { native.onRead(); return entries; },
			getBranch: () => { native.onRead(); return entries; },
		},
	});
	const wake = (source: string, activeCount: number) => events.get("wake_source_state")!({ source, activeCount });
	const ready = async () => {
		const answer = await readiness();
		strictEqual(answer.version, 1);
		strictEqual(answer.status, answer.reason === null ? "ready" : "unknown", `status of ${answer.reason}`);
		return answer.reason;
	};
	const call = (id: string, name: string) => entries.push({ id: `${id}-call`, type: "message",
		message: { role: "assistant", content: [{ type: "text", text: "working" }, { type: "toolCall", id, name }] } });
	const result = (id: string) => entries.push({ id: `${id}-result`, type: "message", message: { role: "toolResult", toolCallId: id, content: [] } });
	const takeover = async () => await rpc.get("zgw.continuity_readiness_takeover")!() as { carry: { cut: { tools: { id: string; name: string }[] } } };
	return { wake, ready, call, result, takeover, entries, native, beforeStart };
}

const src = { channel: "web" as const, adapter: "test" };
let seq = 0;

class FakeOmo {
	readonly commands: { type: string; params: Record<string, unknown> }[] = [];
	sessionPath = "";
	count(type: string): number {
		return this.commands.filter((command) => command.type === type).length;
	}
	async command(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
		this.commands.push({ type, params });
		if (type === "open_session") {
			this.sessionPath = String(params.sessionPath);
			return { sessionId: "rpc-1", state: { sessionId: "native-1", isStreaming: false, pendingQuestions: [] } };
		}
		if (type === "extension_request" && String(params.name).startsWith("zgw.continuity_readiness")) {
			return { version: 1, status: "ready", reason: null, sessionId: "native-1", sessionPath: this.sessionPath };
		}
		if (type === "get_state") {
			return { sessionId: "native-1", sessionFile: this.sessionPath, isStreaming: false, isCompacting: false, isBashRunning: false,
				pendingMessageCount: 0, retryAttempt: 0, thinkingLevel: "high", pendingQuestions: [] };
		}
		if (type === "list_sessions") return { sessions: [] };
		if (type === "get_entries") return { entries: [], leafId: null };
		if (type === "get_commands") return { commands: [] };
		return {};
	}
	send(): void {}
}

/** A gateway whose main session is past the age and quiet limits (both zero) once main has had one user message. */
async function withHub(m: Modules, run: (t: Awaited<ReturnType<typeof hubRig>>) => Promise<void>, options: RigOptions = {}): Promise<void> {
	const logs: string[] = [];
	const original = console.error;
	console.error = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
	const t = await hubRig(m, logs, options);
	try {
		await run(t);
	} finally {
		t.cleanup();
		console.error = original;
	}
}

interface RigOptions {
	/** Skips the first user turn, so main has never used the session. */
	readonly unused?: boolean;
	readonly idleMs?: number;
	readonly maxAgeMs?: number;
}

async function hubRig(m: Modules, logs: string[], options: RigOptions) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-rotation-ownership-"));
	const sessions = join(dir, "sessions");
	mkdirSync(sessions);
	const store = new m.store.Store(dir);
	const events: { type: string; data: unknown }[] = [];
	const omo = new FakeOmo();
	const clock = { fixed: null as number | null };
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: sessions, permissionPreset: "read-only", sttLanguage: "ko", now: () => clock.fixed ?? Date.now(),
			rotation: { maxAgeMs: options.maxAgeMs ?? 0, idleMs: options.idleMs ?? 0 } },
		(event) => { events.push(event); });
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
	if (options.unused) {
		await hub.commands("main");
	} else {
		// One finished main turn: main has used the session, and nothing of the turn stays open.
		await hub.sendText("main", "hello", src, "owner");
		const prompt = omo.commands.filter((command) => command.type === "prompt").at(-1)!;
		hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: { role: "user", content: prompt.params.message } });
		await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		await new Promise<void>((resolve) => setImmediate(resolve));
	}
	const questions = (hub as unknown as { questions: Map<string, { scope: string }> }).questions;
	const openWork = () => {
		seq += 1;
		const created = store.createWork({
			ownerConv: "main", title: "long work", goal: "goal", cwd: "/work", sessionPath: `/sessions/w${seq}.jsonl`,
			requestKey: `start-${seq}`, sourceSessionPath: path, payload: { instructions: "do it" },
		});
		store.setWorkCommandDelivery(created.command.id, "accepted");
		return created.work;
	};
	const status = () => hub.rotationStatus().main;
	const rotated = () => events.filter((event) => event.type === "session.rotated").map((event) => (event.data as { reason: string }).reason);
	const cleanup = () => {
		decisions.stop();
		store.close();
		rmSync(dir, { recursive: true, force: true });
	};
	return { store, hub, omo, events, logs, path, clock, questions, openWork, status, rotated, cleanup };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a tool call that an engine which is gone left without a result holds nothing; one of this engine does", run: async (m) => {
		const cut = (): Entry[] => [{ id: "cut-call", type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "cut", name: "eval" }] } }];
		const tools = async (t: ReturnType<typeof bridge>) => (await t.takeover()).carry.cut.tools.map(({ id }) => id);
		const reopened = bridge(m, cut());
		reopened.wake("senpi-task", 0);
		strictEqual(await reopened.ready(), null);
		deepStrictEqual(await tools(reopened), []);
		reopened.call("now", "eval");
		strictEqual(await reopened.ready(), "tool_result_unresolved");
		deepStrictEqual(await tools(reopened), ["now"]);
		const detached = bridge(m, [...cut(), { id: "cut-result", type: "message", message: { role: "toolResult", toolCallId: "cut", content: [] } }]);
		detached.wake("senpi-task", 0);
		detached.wake("codemode-cells", 1);
		strictEqual(await detached.ready(), "native_wake_ownership", "a cell an update carried over still runs");
		const asked = bridge(m, [{ id: "ask-call", type: "message", message: { role: "assistant", content: [
			{ type: "toolCall", id: "ask", name: "mcp__custom-tools__ask_user_question" }, { type: "toolCall", id: "other", name: "ask_user_question_later" }] } }]);
		asked.wake("senpi-task", 0);
		strictEqual(await asked.ready(), "tool_result_unresolved", "this engine asks the question again");
		deepStrictEqual(await tools(asked), ["ask"]);
		const reloaded = bridge(m, cut(), "reload");
		reloaded.wake("senpi-task", 0);
		strictEqual(await reloaded.ready(), "tool_result_unresolved", "a reload keeps the engine and its call");
	} },
	{ name: "a-main-that-used-eval-memory-and-task-is-ready-once-every-call-has-its-result", run: async (m) => {
		const b = bridge(m);
		deepStrictEqual(await b.beforeStart, { version: 1, status: "unknown", reason: "gateway_main_unavailable", sessionPath: undefined, sessionId: undefined });
		b.wake("senpi-task", 0);
		strictEqual(await b.ready(), null, "an empty session is ready");
		b.entries.push({ id: "label", type: "label" });
		b.entries.push({ id: "echo", type: "message", message: { role: "toolResult", toolCallId: "echo-1",
			content: [{ type: "toolCall", id: "quoted", name: "eval" }] } });
		strictEqual(await b.ready(), null, "only an assistant message makes tool calls; an entry without a message is skipped");
		for (const [id, name] of [["e1", "eval"], ["m1", "memory"], ["t1", "task"], ["p1", "apply_patch"], ["w1", "webfetch"]] as const) {
			b.call(id, name);
			strictEqual(await b.ready(), "tool_result_unresolved", `${name} without its result`);
			b.result(id);
			strictEqual(await b.ready(), null, `a settled ${name} call leaves nothing behind`);
		}
	} },
	// Work e8d27219: the same scan names each unresolved call by its id and tool for the forced takeover's list; the plain readiness
	// above reads only whether one exists.
	{ name: "an-unresolved-call-is-named-by-its-id-and-tool", run: async (m) => {
		const b = bridge(m);
		b.wake("senpi-task", 0);
		b.call("c1", "bash");
		b.entries.push({ id: "odd-call", type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: 7, name: 9 }] } });
		deepStrictEqual((await b.takeover()).carry.cut.tools.map((tool) => [tool.id, tool.name]), [["c1", "bash"], ["", ""]],
			"a call without a string id or name is listed with empty ones");
	} },
	{ name: "a-live-wake-owner-still-holds-the-main-session", run: async (m) => {
		const b = bridge(m);
		strictEqual(await b.ready(), "task_registry_uninitialized");
		b.wake("senpi-task", 0);
		b.call("e1", "eval");
		b.result("e1");
		for (const source of ["senpi-codemode", "terminal-background-sessions", "senpi-task"]) {
			b.wake(source, 1);
			strictEqual(await b.ready(), "native_wake_ownership", `a live ${source} owner`);
			b.wake(source, 0);
			strictEqual(await b.ready(), null, `${source} settled`);
		}
		for (const [flag, reason] of [["idle", "native_run"], ["pending", "native_queue"], ["compacting", "native_compaction"]] as const) {
			b.native[flag] = !b.native[flag];
			strictEqual(await b.ready(), reason);
			b.native[flag] = !b.native[flag];
			strictEqual(await b.ready(), null);
		}
		// Busy at the start is the answer at once: the history is not read, so a run that ends meanwhile does not make it ready.
		let reads = 0;
		b.native.onRead = () => { reads += 1; b.native.idle = true; };
		b.native.idle = false;
		deepStrictEqual([await b.ready(), reads], ["native_run", 0]);
	} },
	{ name: "an-age-rotation-carries-open-works-reports-and-decisions-to-the-next-session", run: (m) => withHub(m, async (t) => {
		const work = t.openWork();
		t.store.observeWork(work.id, "running", "agent_start");
		const update = t.store.recordWorkUpdate(work.id, { sourceKey: "half", kind: "progress", commandSeq: 1, summary: "half way", details: {} });
		const decision = t.store.createDecision({ ownerConv: "main", scope: "conv:main", workId: null, sourceSessionPath: t.path,
			sourceRequestId: "q-open", method: "select", payload: { title: "Which plan?", options: ["A", "B"] }, bindingState: "live" });
		deepStrictEqual(t.status(), { blocked: false, blockedSince: null, blockers: [] }, "works, reports and decisions do not hold rotation");
		strictEqual(t.hub.holdMaintenance("probe"), "maintenance_gateway_work", "an open work still holds a maintenance hold");
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), ["age"]);
		ok(t.store.getConversation("main")?.threadId !== t.path, "a new session file");
		ok(t.omo.commands.some((c) => c.type === "extension_request" && c.params.name === "zgw.continuity_readiness"), "the durable readiness");
		deepStrictEqual(t.logs, []);
		strictEqual(t.store.getWork(work.id)?.status, "running", "the work keeps running");
		const handoff = t.store.getSessionMeta("main").handoff ?? "";
		ok(handoff.includes("끝나지 않은 작업은 그대로"), "the next session is told where the works are");
		ok(handoff.includes(`${decision.id}: Which plan? (pending)`), "the next session gets the open decision");
		strictEqual(t.store.getDecision(decision.id)?.bindingState, "expired", "the old session's wait is answerable by resume");
		// The rotation already started the wake for the unreported report; this joins that same flight.
		await t.hub.notifyWorkUpdates("main");
		const wakes = t.events.filter((event) => event.type === "main.input" && (event.data as { origin?: string }).origin === "work_update");
		strictEqual(wakes.length, 1, "one wake");
		deepStrictEqual((wakes[0]!.data as { input_ref: { update_ids: string[] } }).input_ref.update_ids, [update.id]);
		strictEqual((wakes[0]!.data as { session_path?: string }).session_path, t.store.getConversation("main")?.threadId, "in the new session");
	}) },
	{ name: "an-age-or-manual-rotation-waits-only-for-a-main-turn", run: (m) => withHub(m, async (t) => {
		t.openWork();
		t.hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		deepStrictEqual(t.status()?.blockers, [{ kind: "main_turn", state: "running" }], "the health lists only the main turn");
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), [], "a running main turn is not a safe point");
		strictEqual(t.omo.count("close_session"), 0);
		await rejects(t.hub.rotateSession("main", "manual"), /turn_running/);
		await t.hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" });
		await new Promise<void>((resolve) => setImmediate(resolve));
		deepStrictEqual(t.status()?.blockers, []);
		await t.hub.rotateSession("main", "manual");
		deepStrictEqual(t.rotated(), ["manual"], "a manual rotation with an open work");
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), ["manual"], "no user message in the new session yet: no age rotation");
	}) },
	{ name: "a-session-main-never-used-is-not-rotated-by-age", run: (m) => withHub(m, async (t) => {
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), []);
		strictEqual(t.omo.count("close_session"), 0);
	}, { unused: true }) },
	{ name: "an-age-rotation-waits-the-full-quiet-time", run: (m) => withHub(m, async (t) => {
		const last = Date.parse(t.store.lastActivity("main")!);
		t.clock.fixed = last + 60_000 - 1;
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), [], "one millisecond short of the quiet time");
		t.clock.fixed = last + 60_000;
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), ["age"]);
	}, { idleMs: 60_000 }) },
	{ name: "an-age-rotation-waits-the-full-session-age", run: (m) => withHub(m, async (t) => {
		const started = Date.parse(t.store.getSessionMeta("main").startedAt ?? t.store.getConversation("main")!.createdAt);
		t.clock.fixed = started + 3_600_000 - 1;
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), [], "one millisecond short of the session age");
		t.clock.fixed = started + 3_600_000;
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), ["age"]);
	}, { maxAgeMs: 3_600_000 }) },
	{ name: "an-unconfirmed-session-close-holds-an-age-rotation-without-trying", run: (m) => withHub(m, async (t) => {
		t.store.appendEvent("main", "session.close.unknown", { sessionPath: t.path, sessionId: "rpc-1", message: "lost" });
		deepStrictEqual(t.status()?.blockers, [{ kind: "session_close_unknown" }]);
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), []);
		deepStrictEqual(t.logs, [], "no attempt, so no failure line");
		strictEqual(t.omo.count("close_session"), 0);
	}) },
	{ name: "an-open-main-question-holds-age-and-manual-rotation-and-shows-in-the-health", run: (m) => withHub(m, async (t) => {
		t.questions.set("q-main", { scope: "conv:main" });
		t.questions.set("q-work", { scope: "work:other" });
		deepStrictEqual(t.status()?.blockers, [{ kind: "question", id: "q-main" }], "only main's own question");
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), []);
		await rejects(t.hub.rotateSession("main", "manual"), /turn_running/);
		t.questions.delete("q-main");
		deepStrictEqual(t.status()?.blockers, []);
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), ["age"], "a work's question does not hold main");
		const handoff = t.store.getSessionMeta("main").handoff ?? "";
		ok(!handoff.includes("끝나지 않은 작업은 그대로"), "no work note without open works");
		ok(!handoff.includes("열린 결정"), "no decision header without open decisions");
	}) },
];

/** Imports the modules the guards test from a mutant tree (runMutant runs it in the child process). */
export const load = async (src: string, root: string): Promise<Modules> => ({
	continuity: await import(join(root, "host/omo-bridge/continuity-control.ts")),
	store: await import(join(src, "store.ts")),
	hub: await import(join(src, "hub.ts")),
	approvals: await import(join(src, "approvals.ts")),
	decisions: await import(join(src, "decisions.ts")),
}) as Modules;
