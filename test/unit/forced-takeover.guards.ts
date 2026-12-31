import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for work 6f7ef2d9: a forced new session of main (web, app, `zigmini rotate-main --force`) waits for a
// running turn, an open dialog or question, and up to TAKEOVER_WAIT_MS for background items; it carries the unfinished goal,
// todo items, still-running category children and the list of stopped items in the handoff memo; afterwards the gateway
// reconnects the category children to the new session and sends the memo once. Also the new automatic limits (3 h idle
// 10 min, 20 MB, 5 update compactions). Bug 633: a category child that is still starting holds the takeover until its launch ends.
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
	{ file: "host/omo-bridge/continuity-control.ts", anchor: "function takeoverItems(" },
	{ file: "host/omo-bridge/continuity-control.ts", anchor: "const takeover = async () => {" },
	{ file: "host/omo-bridge/continuity-control.ts", anchor: "const childKind = async (id: string)" },
	{ file: "host/omo-bridge/continuity-control.ts", anchor: "pi.rpc.handle(\"zgw.continuity_reattach\"" },
	{ file: "src/hub.ts", anchor: "export const FORCE_ROTATE_MAX_BYTES", lines: 4 },
	{ file: "src/hub.ts", anchor: "requestForcedRotation(convId: string)" },
	{ file: "src/hub.ts", anchor: "private async driveTakeover(convId: string)" },
	{ file: "src/hub.ts", anchor: "private async tryTakeover(convId: string" },
	{ file: "src/hub.ts", anchor: "private takeoverWaiting(convId: string" },
	{ file: "src/hub.ts", anchor: "function takeoverWaitLabel(kind: string" },
	{ file: "src/hub.ts", anchor: "private handoffTakeoverItems(carry: TakeoverCarry)" },
	{ file: "src/hub.ts", anchor: "private async continueTakeover(" },
	{ file: "src/hub.ts", anchor: "async forcedRotationPreview(convId: string)" },
	{ file: "src/hub.ts", anchor: "private async plainRotationBlockers(convId: string" },
	{ file: "src/hub.ts", anchor: "export function rotateRefusal(error: unknown)" },
];

type Item = { id: string; label?: string; startedAt?: string };
type Carry = {
	goal: { objective: string; status: string } | null;
	todos: { phase: string; content: string; status: string }[];
	children: Item[];
	cut: { cells: Item[]; terminals: Item[]; monitors: Item[]; tools: { id: string; name: string; args: string }[]; inProcess: Item[]; other: Item[] };
	unknown: string[];
};
type Takeover = { version: number; status: string; reason: string | null; sessionId?: string; sessionPath?: string; waiting: string[]; carry: Carry };
type Entry = { id: string; type: string; customType?: string; data?: unknown; message?: { role: string; content: unknown; toolCallId?: string; toolName?: string; details?: unknown } };

const emptyCarry = (): Carry => ({ goal: null, todos: [], children: [], cut: { cells: [], terminals: [], monitors: [], tools: [], inProcess: [], other: [] }, unknown: [] });

function bridge(m: Modules, tools: Record<string, (params: Record<string, unknown>) => unknown> = {}) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-takeover-bridge-"));
	const entries: Entry[] = [];
	const hooks = new Map<string, (event: unknown, ctx: unknown) => void>();
	const events = new Map<string, (data: unknown) => void>();
	const rpc = new Map<string, (data?: unknown) => unknown>();
	const calls: { name: string; params: Record<string, unknown> }[] = [];
	/** A deferred tool (one tool_search would load) fails without activation, like the engine's executeTool (inactive_tool). */
	const inactive = new Set(["task_output", "task_send"]);
	m.continuity.default({
		sessionKind: "interactive",
		sessionContext: { zgw_role: "main", zgw_conv: "main" },
		on(name, handler) { hooks.set(name, handler as never); },
		events: { on(name, handler) { events.set(name, handler); return () => {}; } },
		rpc: { handle(name, handler) { rpc.set(name, handler); } },
		async executeTool(name: string, params: unknown, options?: { activateInactiveTool?: boolean }) {
			if (inactive.has(name) && options?.activateInactiveTool !== true) throw new Error(`inactive_tool ${name}`);
			calls.push({ name, params: params as Record<string, unknown> });
			const tool = tools[name];
			if (!tool) throw new Error(`unknown tool ${name}`);
			return tool(params as Record<string, unknown>);
		},
	});
	const native = { idle: true, pending: false, compacting: false };
	const goalStoreFile = join(dir, "goal.json");
	const beforeStart = rpc.get("zgw.continuity_readiness_takeover")!() as Promise<Takeover>;
	hooks.get("session_start")!({}, {
		goalStoreFile,
		isIdle: () => native.idle,
		hasPendingMessages: () => native.pending,
		isCompacting: () => native.compacting,
		sessionManager: {
			getSessionId: () => "native-id",
			getSessionFile: () => "/sessions/main.jsonl",
			getEntries: () => entries,
			getBranch: () => entries,
		},
	});
	const wake = (data: Record<string, unknown>) => events.get("wake_source_state")!(data);
	const takeover = async () => await rpc.get("zgw.continuity_readiness_takeover")!() as Takeover;
	const ready = async () => await rpc.get("zgw.continuity_readiness")!() as { status: string; reason: string | null };
	const reattach = async (data: unknown) => await rpc.get("zgw.continuity_reattach")!(data) as { version: number; results: { id: string; outcome: string; text: string }[] };
	const call = (id: string, name: string, args: unknown) => entries.push({ id: `${id}-call`, type: "message",
		message: { role: "assistant", content: [{ type: "toolCall", id, name, arguments: args }] } });
	const result = (id: string) => entries.push({ id: `${id}-result`, type: "message", message: { role: "toolResult", toolCallId: id, content: [] } });
	const goal = (status: string) => writeFileSync(goalStoreFile, JSON.stringify({ version: 1, goal: { id: "goal-1", threadId: "native-id",
		objective: "ship the fix", status, tokensUsed: 0, timeUsedSeconds: 0, createdAt: 1, updatedAt: 1 } }));
	const todo = (tasks: { content: string; status: string }[]) => entries.push({ id: `todo-${entries.length}`, type: "custom",
		customType: "senpi.todo-state", data: { schema: "v2", phases: [{ name: "Build", tasks }] } });
	const cleanup = () => rmSync(dir, { recursive: true, force: true });
	return { native, wake, takeover, ready, reattach, call, result, goal, goalStoreFile, todo, entries, calls, beforeStart, cleanup };
}

/**
 * task_output's answer: the record snapshot carries the child's execution mode (engine-behavior.md E6) and, once its launch ended,
 * the child session id (host-session runner).
 */
const outputOf = (modes: Record<string, string>) => (params: Record<string, unknown>) => {
	const id = String(params.task_id);
	if (id === "st_err") throw new Error("task host down");
	if (!(id in modes)) return { content: [{ type: "text", text: `No task '${id}' in this session.` }], details: { kind: "not_found", reason: "missing" } };
	return { content: [{ type: "text", text: `${id} [running] transcript` }], details: { kind: "transcript",
		snapshot: { task_id: id, status: "running", execution_mode: modes[id], ...(modes[id] === "process" ? { child_session_id: `child-${id}` } : {}) } } };
};

async function withBridge(m: Modules, tools: Parameters<typeof bridge>[1], run: (b: ReturnType<typeof bridge>) => Promise<void>): Promise<void> {
	const b = bridge(m, tools);
	try {
		await run(b);
	} finally {
		b.cleanup();
	}
}

const src = { channel: "web" as const, adapter: "test" };

class FakeOmo {
	readonly commands: { type: string; params: Record<string, unknown> }[] = [];
	sessionPath = "";
	opens = 0;
	streaming = false;
	takeover: Omit<Takeover, "version" | "sessionId" | "sessionPath"> = { status: "ready", reason: null, waiting: [], carry: emptyCarry() };
	/** The plain (durable) readiness a New session asks; the forced readiness stays ready. */
	durable: { status: string; reason: string | null } = { status: "ready", reason: null };
	reattach: { id: string; outcome: string; text: string }[] | null = null;
	failReattach = false;
	failCustom = false;
	private readonly waiters: { type: string; count: number; resolve: () => void }[] = [];
	waitFor(type: string, count: number): Promise<void> {
		if (this.count(type) >= count) return Promise.resolve();
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error(`no ${type} #${count}`)), 2000);
			this.waiters.push({ type, count, resolve: () => { clearTimeout(timer); resolve(); } });
		});
	}
	count(type: string, name?: string): number {
		return this.commands.filter((command) => command.type === type && (name === undefined || command.params.name === name || command.params.customType === name)).length;
	}
	named(type: string, name: string) {
		return this.commands.filter((command) => command.type === type && (command.params.name === name || command.params.customType === name));
	}
	async command(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
		this.commands.push({ type, params });
		for (const waiter of [...this.waiters]) {
			if (this.count(waiter.type) < waiter.count) continue;
			this.waiters.splice(this.waiters.indexOf(waiter), 1);
			waiter.resolve();
		}
		if (type === "open_session") {
			this.opens += 1;
			this.sessionPath = String(params.sessionPath);
			return { sessionId: `rpc-${this.opens}`, state: { sessionId: `native-${this.opens}`, isStreaming: false, pendingQuestions: [] } };
		}
		if (type === "extension_request" && params.name === "zgw.continuity_readiness_takeover") {
			return { version: 1, ...this.takeover, sessionId: `native-${this.opens}`, sessionPath: this.sessionPath };
		}
		if (type === "extension_request" && String(params.name).startsWith("zgw.continuity_readiness")) {
			return { version: 1, ...(params.name === "zgw.continuity_readiness" ? this.durable : { status: "ready", reason: null }), sessionId: `native-${this.opens}`, sessionPath: this.sessionPath };
		}
		if (type === "extension_request" && params.name === "zgw.continuity_reattach") {
			if (this.failReattach) throw new Error("reattach_refused");
			const data = params.data as { tasks: string[] };
			return { version: 1, results: this.reattach ?? data.tasks.map((id) => ({ id, outcome: "revived", text: `Revived ${id} (run epoch 1).` })) };
		}
		if (type === "get_state") {
			return { sessionId: `native-${this.opens}`, sessionFile: this.sessionPath, isStreaming: this.streaming, isCompacting: false, isBashRunning: false,
				pendingMessageCount: 0, retryAttempt: 0, thinkingLevel: "high", pendingQuestions: [] };
		}
		if (type === "send_custom_message" && this.failCustom) throw new Error("custom_refused");
		if (type === "list_sessions") return { sessions: [] };
		if (type === "get_entries") return { entries: [], leafId: null };
		if (type === "get_commands") return { commands: [] };
		return {};
	}
	send(): void {}
}

function rig(m: Modules, rotation: Record<string, unknown> = {}, agent = false) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-forced-takeover-"));
	const sessions = join(dir, "sessions");
	mkdirSync(sessions);
	const store = new m.store.Store(dir);
	const events: { type: string; conv?: string; data: unknown }[] = [];
	const omo = new FakeOmo();
	const clock = { now: Date.now() };
	const timers: { at: number; callback: () => void; cleared: boolean }[] = [];
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: sessions, permissionPreset: "read-only", sttLanguage: "ko", now: () => clock.now,
			rotation: {
				...rotation,
				setTimeout: (callback: () => void, ms: number) => {
					const timer = { at: clock.now + ms, callback, cleared: false };
					timers.push(timer);
					return timer as unknown as ReturnType<typeof setTimeout>;
				},
				clearTimeout: (timer: ReturnType<typeof setTimeout>) => { (timer as unknown as { cleared: boolean }).cleared = true; },
			} },
		(event) => { events.push(event as never); });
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
	const lastPrompt = () => omo.commands.filter((command) => command.type === "prompt").at(-1)!;
	const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
	/** Starts one main turn: the latest prompt runs (consumed by its exact echo) but does not settle. */
	const start = async (text: string) => {
		await hub.sendText("main", text, src, "owner");
		hub.onEvent({ type: "agent_start", sessionId: `rpc-${omo.opens}` });
		hub.onEvent({ type: "message_end", sessionId: `rpc-${omo.opens}`, message: { role: "user", content: lastPrompt().params.message } });
	};
	/** Ends the running main turn and waits for its turn.completed event. */
	const end = async () => {
		const completed = events.filter((event) => event.type === "turn.completed").length;
		await hub.onEvent({ type: "agent_settled", sessionId: `rpc-${omo.opens}` });
		for (let i = 0; i < 50 && events.filter((event) => event.type === "turn.completed").length === completed; i++) await settle();
		ok(events.filter((event) => event.type === "turn.completed").length > completed, "the turn completed");
		for (let i = 0; i < 5; i++) await settle();
	};
	/** Runs the timers due by now (each once) and lets their work finish. */
	const tick = async (ms: number) => {
		clock.now += ms;
		for (const timer of timers.filter((entry) => !entry.cleared && entry.at <= clock.now)) {
			timer.cleared = true;
			timer.callback();
		}
		for (let i = 0; i < 10; i++) await settle();
	};
	const drain = async () => { for (let i = 0; i < 10; i++) await settle(); };
	const rotated = () => events.filter((event) => event.type === "session.rotated").map((event) => (event.data as { reason: string }).reason);
	const force = () => events.filter((event) => event.type === "session.force").map((event) => (event.data as { state: string }).state);
	const conv = agent ? store.createConversation("helper", "Helper", "agent-1").id : "main";
	const cleanup = () => {
		decisions.stop();
		store.close();
		rmSync(dir, { recursive: true, force: true });
	};
	return { store, hub, omo, events, path, clock, thread, start, end, tick, drain, rotated, force, conv, cleanup };
}

async function withRig(m: Modules, run: (t: ReturnType<typeof rig>) => Promise<void>, rotation?: Record<string, unknown>, agent = false): Promise<void> {
	const original = console.error;
	console.error = () => {};
	// A fire-and-forget trigger (void this.driveTakeover) must never reject.
	const rejections: unknown[] = [];
	const onRejection = (reason: unknown) => { rejections.push(reason); };
	process.on("unhandledRejection", onRejection);
	const t = rig(m, rotation, agent);
	try {
		await run(t);
		await t.drain();
		deepStrictEqual(rejections.map(String), [], "no unhandled rejection");
	} finally {
		process.off("unhandledRejection", onRejection);
		t.cleanup();
		console.error = original;
	}
}

const children = (...ids: string[]) => ids.map((id) => ({ id, label: `child ${id}`, startedAt: "2026-12-18T00:00:00.000Z" }));

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "takeover-readiness-lists-every-background-owner-and-waits-only-for-the-stopping-kinds", run: (m) =>
		withBridge(m, { task_output: outputOf({ st_proc: "process", st_inproc: "in-process" }) }, async (b) => {
			b.wake({ source: "senpi-task", kind: "children", activeCount: 2, items: [
				{ id: "st_proc", description: "category worker", startedAtMs: 1 }, { id: "st_inproc", description: "inside main", startedAtMs: 2 }] });
			b.wake({ source: "senpi-codemode", activeCount: 1, items: [{ id: "cell-1", description: "build check", startedAtMs: 3 }] });
			b.wake({ source: "terminal-background-sessions", activeCount: 1, items: [{ id: "bash_1", description: "dev server", startedAtMs: 4 }] });
			b.wake({ source: "terminal-monitors", activeCount: 1, monitors: [{ id: "mon_1", description: "log watch", startedAtMs: 5 }] });
			b.call("call-9", "bash", { command: "git push origin feat" });
			b.call("call-8", "read", { path: "a.txt" });
			b.result("call-8");
			const answer = await b.takeover();
			strictEqual(answer.version, 1);
			strictEqual(answer.status, "ready");
			strictEqual(answer.reason, null);
			strictEqual(answer.sessionPath, "/sessions/main.jsonl");
			deepStrictEqual([...answer.waiting].sort(), ["eval_cells", "in_process_children", "terminals", "tool_calls"]);
			deepStrictEqual(answer.carry.children.map((item) => [item.id, item.label]), [["st_proc", "category worker"]]);
			deepStrictEqual(answer.carry.cut.inProcess.map((item) => item.id), ["st_inproc"]);
			deepStrictEqual(answer.carry.cut.cells, [{ id: "cell-1", label: "build check", startedAt: new Date(3).toISOString() }]);
			deepStrictEqual(answer.carry.cut.terminals.map((item) => item.id), ["bash_1"]);
			deepStrictEqual(answer.carry.cut.monitors.map((item) => [item.id, item.label]), [["mon_1", "log watch"]]);
			deepStrictEqual(answer.carry.cut.tools.map((tool) => [tool.id, tool.name]), [["call-9", "bash"]], "a settled call is not listed");
			ok(answer.carry.cut.tools[0]!.args.includes("git push origin feat"), answer.carry.cut.tools[0]!.args);
			deepStrictEqual(answer.carry.unknown, []);
			const early = await b.beforeStart;
			deepStrictEqual([early.status, early.reason, early.waiting, early.carry], ["unknown", "gateway_main_unavailable", [], null], "asked before the session started");
		}) },
	{ name: "monitors-and-category-children-alone-never-hold-a-takeover", run: (m) =>
		withBridge(m, { task_output: outputOf({ st_proc: "process" }) }, async (b) => {
			b.wake({ source: "senpi-task", kind: "children", activeCount: 1, items: [{ id: "st_proc", description: "worker", startedAtMs: 1 }] });
			b.wake({ source: "terminal-monitors", activeCount: 1, monitors: [{ id: "mon_1", description: "log", startedAtMs: 5 }] });
			const answer = await b.takeover();
			strictEqual(answer.status, "ready");
			deepStrictEqual(answer.waiting, []);
			deepStrictEqual(answer.carry.children.map((item) => item.id), ["st_proc"]);
			b.wake({ source: "senpi-task", kind: "children", activeCount: 0, items: [] });
			b.wake({ source: "terminal-monitors", activeCount: 0, monitors: [] });
			const after = await b.takeover();
			deepStrictEqual(after.carry.children, [], "a finished owner leaves the lists");
			deepStrictEqual(after.carry.cut.monitors, []);
			b.wake({ source: "omo-dag", kind: "children", activeCount: 1, channels: [{ id: "run-1" }] });
			const dag = await b.takeover();
			deepStrictEqual(dag.waiting, ["native_wake:omo-dag"], "another live owner waits like the cells do");
			deepStrictEqual(dag.carry.cut.other, [{ id: "omo-dag", label: "omo-dag" }]);
			b.wake({ source: "omo-dag", kind: "children", activeCount: 1, items: [{ id: "run-1", description: "review" }] });
			deepStrictEqual((await b.takeover()).carry.cut.other, [{ id: "run-1", label: "omo-dag: review" }]);
		}) },
	{ name: "an-unfinished-goal-and-todo-move-to-the-carry-instead-of-holding", run: (m) =>
		withBridge(m, {}, async (b) => {
			b.wake({ source: "senpi-task", kind: "children", activeCount: 0, items: [] });
			b.goal("active");
			b.todo([{ content: "write tests", status: "completed" }, { content: "fix hub", status: "in_progress" }, { content: "docs", status: "pending" },
				{ content: "old idea", status: "abandoned" }]);
			strictEqual((await b.ready()).reason, "unfinished_goal", "the plain readiness still refuses");
			const answer = await b.takeover();
			strictEqual(answer.status, "ready");
			deepStrictEqual(answer.waiting, []);
			deepStrictEqual(answer.carry.goal, { objective: "ship the fix", status: "active" });
			deepStrictEqual(answer.carry.todos, [{ phase: "Build", content: "fix hub", status: "in_progress" }, { phase: "Build", content: "docs", status: "pending" }]);
			b.goal("complete");
			strictEqual((await b.takeover()).carry.goal, null, "a completed goal is not carried");
			deepStrictEqual((await b.takeover()).carry.unknown, []);
			writeFileSync(b.goalStoreFile, "{ not json");
			b.entries.push({ id: "todo-bad", type: "custom", customType: "senpi.todo-state", data: { schema: "v9" } });
			const unreadable = await b.takeover();
			deepStrictEqual([unreadable.carry.goal, unreadable.carry.todos, unreadable.carry.unknown], [null, [], ["goal", "todo"]], "unreadable state is named, not guessed");
		}) },
	{ name: "a-busy-native-still-reports-its-lists", run: (m) =>
		withBridge(m, {}, async (b) => {
			b.wake({ source: "senpi-task", kind: "children", activeCount: 0, items: [] });
			b.wake({ source: "senpi-codemode", activeCount: 1, items: [{ id: "cell-1", description: "x", startedAtMs: 1 }] });
			b.native.idle = false;
			let answer = await b.takeover();
			deepStrictEqual([answer.status, answer.reason], ["unknown", "native_run"]);
			deepStrictEqual(answer.carry.cut.cells.map((item) => item.id), ["cell-1"]);
			b.native.idle = true;
			b.native.pending = true;
			answer = await b.takeover();
			strictEqual(answer.reason, "native_queue");
			b.native.pending = false;
			b.native.compacting = true;
			strictEqual((await b.takeover()).reason, "native_compaction");
			b.native.compacting = false;
			strictEqual((await b.takeover()).status, "ready");
		}) },
	{ name: "an-unknown-task-registry-or-child-kind-waits-and-is-named", run: (m) =>
		withBridge(m, { task_output: outputOf({ st_proc: "process" }) }, async (b) => {
			let answer = await b.takeover();
			deepStrictEqual(answer.waiting, ["task_registry_unknown"]);
			deepStrictEqual(answer.carry.unknown, ["task_registry"]);
			b.wake({ source: "senpi-task", kind: "children", activeCount: 2, items: [{ id: "st_proc", description: "a" }, { id: "st_gone", description: "b" }] });
			answer = await b.takeover();
			deepStrictEqual(answer.waiting, ["in_process_children"]);
			deepStrictEqual(answer.carry.cut.inProcess.map((item) => item.id), ["st_gone"], "an unreadable kind is treated as stopping");
			for (const id of ["st_gone", "st_err"]) {
				b.wake({ source: "senpi-task", kind: "children", activeCount: 1, items: [{ id, description: "x" }] });
				const one = await b.takeover();
				deepStrictEqual([one.waiting, one.carry.unknown], [["in_process_children"], ["child_kind"]], id);
			}
			b.wake({ source: "senpi-task", kind: "children", activeCount: 2, items: [{ id: "st_proc", description: "a" }, { id: "st_gone", description: "b" }] });
			answer = await b.takeover();
			deepStrictEqual(answer.carry.unknown, ["child_kind"]);
			deepStrictEqual(answer.carry.children.map((item) => item.id), ["st_proc"]);
			await b.takeover();
			strictEqual(b.calls.filter((call) => call.name === "task_output" && call.params.task_id === "st_proc").length, 1, "a known kind is read once");
			deepStrictEqual(b.calls[0]!.params, { task_id: "st_proc", mode: "tail", tail_lines: 1 });
			b.wake({ source: "senpi-task", kind: "children", activeCount: 1 });
			answer = await b.takeover();
			deepStrictEqual([answer.waiting, answer.carry.unknown, answer.carry.cut.inProcess], [["in_process_children"], ["child_kind"], []],
				"a child the event does not list is unknown and waited for");
		}) },
	{ name: "a-category-child-still-starting-holds-the-takeover-until-its-launch-ends", run: (m) => {
		const snapshots: Record<string, Record<string, unknown>> = {
			st_new: { status: "running", execution_mode: "process" },
			st_queued: { status: "pending", execution_mode: "process", child_session_id: "child-q" },
			st_pid: { status: "running", execution_mode: "process", pid: 4242 },
		};
		return withBridge(m, { task_output: (params) => ({ content: [], details: { kind: "transcript", snapshot: { task_id: params.task_id, ...snapshots[String(params.task_id)] } } }) }, async (b) => {
			const only = (id: string) => b.wake({ source: "senpi-task", kind: "children", activeCount: 1, items: [{ id, description: `child ${id}` }] });
			only("st_new");
			let answer = await b.takeover();
			deepStrictEqual([answer.status, answer.waiting, answer.carry.children.map((item) => item.id), answer.carry.unknown], ["ready", ["child_launch"], ["st_new"], []],
				"a child without its child session id is still starting: carried and waited for");
			snapshots.st_new = { status: "running", execution_mode: "process", child_session_id: "child-new" };
			answer = await b.takeover();
			deepStrictEqual([answer.waiting, answer.carry.children.map((item) => item.id)], [[], ["st_new"]], "its launch ended");
			snapshots.st_new = { status: "running", execution_mode: "process" };
			deepStrictEqual((await b.takeover()).waiting, [], "a launched child is not read again");
			strictEqual(b.calls.filter((call) => call.params.task_id === "st_new").length, 2);
			only("st_queued");
			deepStrictEqual((await b.takeover()).waiting, ["child_launch"], "a pending child has not started");
			deepStrictEqual((await b.takeover()).waiting, ["child_launch"], "a starting child is read again");
			only("st_pid");
			deepStrictEqual((await b.takeover()).waiting, [], "a child-process child with its pid has started");
		});
	} },
	{ name: "reattach-sends-one-cross-session-task-send-per-child", run: (m) =>
		withBridge(m, { task_send: (params) => {
			if (params.to === "st_09bad") throw new Error("host down");
			return { content: [{ type: "text", text: `Revived ${String(params.to)} (run epoch 1).` }], details: params.to === "st_01a" ? { kind: "revived" } : {} };
		} }, async (b) => {
			const answer = await b.reattach({ tasks: ["st_01a", "st_02b", "st_09bad"], message: "keep going" });
			strictEqual(answer.version, 1);
			deepStrictEqual(answer.results.map((result) => [result.id, result.outcome]), [["st_01a", "revived"], ["st_02b", "sent"], ["st_09bad", "error"]]);
			ok(answer.results[0]!.text.includes("Revived st_01a"));
			ok(answer.results[2]!.text.includes("host down"));
			deepStrictEqual(b.calls.map((call) => call.params), [
				{ to: "st_01a", message: "keep going", all_scope: true }, { to: "st_02b", message: "keep going", all_scope: true },
				{ to: "st_09bad", message: "keep going", all_scope: true }]);
			for (const bad of [{ tasks: "st_01a", message: "x" }, { tasks: ["st_01a"], message: " " }, { tasks: [], message: "x" }, { tasks: ["../etc"], message: "x" },
				{ tasks: Array.from({ length: 33 }, (_, i) => `st_${i}`), message: "x" }]) {
				await rejects(async () => b.reattach(bad), /invalid_reattach/, JSON.stringify(bad).slice(0, 60));
			}
			const most = await b.reattach({ tasks: Array.from({ length: 32 }, (_, i) => `st_${i}`), message: "x" });
			strictEqual(most.results.length, 32, "thirty-two children are the most one request names");
			strictEqual(b.calls.length, 35, "a refused request sends nothing");
		}) },

	{ name: "a-forced-rotation-asked-during-a-main-turn-runs-right-after-that-turn", run: (m) => withRig(m, async (t) => {
		await t.start("long work");
		strictEqual(t.hub.requestForcedRotation("main"), "scheduled");
		await t.drain();
		strictEqual(t.omo.count("close_session"), 0, "the running turn is never stopped");
		strictEqual(t.omo.count("extension_request", "zgw.continuity_readiness_takeover"), 0, "a running turn holds before anything is asked");
		deepStrictEqual(t.rotated(), []);
		deepStrictEqual(t.force(), ["scheduled"]);
		ok(t.events.some((event) => event.type === "notice" && (event.data as { kind?: string }).kind === "session-force-scheduled"));
		strictEqual(t.hub.requestForcedRotation("main"), "already", "a second request keeps the one schedule");
		deepStrictEqual(t.force(), ["scheduled", "scheduled"], "a second request shows the schedule again");
		ok(t.hub.rotationStatus().main?.takeover, "the health names the schedule");
		await t.end();
		await t.omo.waitFor("close_session", 1);
		await t.drain();
		deepStrictEqual(t.rotated(), ["manual_force"]);
		ok(t.thread() !== t.path, "a new session file");
		strictEqual(t.omo.count("extension_request", "zgw.continuity_readiness_takeover") >= 1, true);
		strictEqual(t.omo.count("extension_request", "zgw.continuity_readiness"), 0, "the durable readiness is not asked");
		ok(t.force().includes("done"));
		strictEqual(t.hub.rotationStatus().main?.takeover ?? null, null, "the schedule ends with the rotation");
		ok((t.store.getSessionMeta("main").handoff ?? "").includes("강제로 새 세션"), t.store.getSessionMeta("main").handoff ?? "");
	}) },
	{ name: "an-open-question-holds-a-forced-rotation-until-it-closes", run: (m) => withRig(m, async (t) => {
		await t.hub.commands("main");
		const questions = (t.hub as unknown as { questions: Map<string, { scope: string }> }).questions;
		questions.set("q-card", { scope: "conv:main" });
		t.hub.requestForcedRotation("main");
		await t.drain();
		await t.tick(5_000);
		await t.tick(10 * 60_000);
		strictEqual(t.omo.count("close_session"), 0, "an open question holds even after the cap");
		strictEqual(t.omo.count("extension_request", "zgw.continuity_readiness_takeover"), 0, "an open question holds before anything is asked");
		strictEqual(questions.has("q-card"), true);
		const preview = await t.hub.forcedRotationPreview("main");
		deepStrictEqual([preview.turnRunning, preview.questions, preview.dialogs], [false, 1, 0]);
		questions.delete("q-card");
		await t.tick(5_000);
		await t.omo.waitFor("close_session", 1);
		await t.drain();
		deepStrictEqual(t.rotated(), ["manual_force"]);
	}) },
	{ name: "background-items-are-waited-for-up-to-the-cap-then-closed-and-listed-in-the-memo", run: (m) => withRig(m, async (t) => {
		await t.hub.commands("main");
		t.omo.takeover = { status: "ready", reason: null, waiting: ["eval_cells", "tool_calls"], carry: { ...emptyCarry(), unknown: ["child_kind"],
			cut: { cells: [{ id: "cell-7", label: "long build" }], terminals: [{ id: "bash_3", label: "server" }], monitors: [{ id: "mon_2", label: "log watch" }],
				tools: [{ id: "call-1", name: "bash", args: "{\"command\":\"git push\"}" }], inProcess: [{ id: "st_in", label: "inside" }], other: [{ id: "run-4", label: "omo-dag" }] } } };
		t.hub.requestForcedRotation("main");
		await t.drain();
		strictEqual(t.omo.count("close_session"), 0);
		deepStrictEqual(t.force(), ["scheduled", "waiting"]);
		const transitions = () => t.events.filter((event) => event.type === "session.transition").length;
		const waiting = t.events.find((event) => event.type === "session.force" && (event.data as { state: string }).state === "waiting")!.data as { waitUntil: string; waiting: string[] };
		strictEqual(Date.parse(waiting.waitUntil), t.clock.now + 60_000, "the cap counts from the first wait");
		deepStrictEqual(waiting.waiting, ["eval_cells", "tool_calls"]);
		t.hub.requestForcedRotation("main");
		deepStrictEqual(t.force(), ["scheduled", "waiting", "waiting"], "a second request shows the wait again");
		await t.tick(59_999);
		strictEqual(t.omo.count("close_session"), 0, "still inside the cap");
		strictEqual(transitions(), 0, "waiting for background work shows no session switch");
		strictEqual(t.events.filter((event) => event.type === "notice" && (event.data as { kind?: string }).kind === "session-force-waiting").length, 1, "the wait is announced once");
		const said = (t.events.find((event) => event.type === "notice" && (event.data as { kind?: string }).kind === "session-force-waiting")!.data as { message: string }).message;
		ok(/eval cells|eval 셀/.test(said) && /tool calls without a result|결과 없는 도구 호출/.test(said) && !/eval_cells|tool_calls/.test(said), `the notice names the work in words: ${said}`);
		await t.tick(1);
		await t.omo.waitFor("close_session", 1);
		await t.drain();
		deepStrictEqual(t.rotated(), ["manual_force"]);
		const sent = t.omo.named("send_custom_message", "zgw.session_takeover");
		strictEqual(sent.length, 1, "stopped work makes the new session continue");
		const memo = (JSON.parse(String(sent[0]!.params.content)) as { handoff: string }).handoff;
		for (const text of ["cell-7", "long build", "bash_3", "mon_2", "call-1", "git push", "st_in", "run-4", "child_kind", "이전 세션을 닫으면서 멈춘 일"]) {
			ok(memo.includes(text), `${text} in\n${memo}`);
		}
		for (const text of ["끝나지 않은 할 일", "끝나지 않은 목표", "계속 도는 하위 작업"]) ok(!memo.includes(text), `no ${text} in\n${memo}`);
		strictEqual(t.omo.count("extension_request", "zgw.continuity_reattach"), 0, "no child to reconnect");
	}, { takeoverWaitMs: 60_000, takeoverPollMs: 5_000 }) },
	{ name: "the-carry-goes-into-the-memo-and-the-new-session-is-reconnected-and-told-once", run: (m) => withRig(m, async (t) => {
		await t.hub.commands("main");
		t.omo.takeover = { status: "ready", reason: null, waiting: [], carry: { ...emptyCarry(), goal: { objective: "ship the fix", status: "active" },
			todos: [{ phase: "Build", content: "fix hub", status: "in_progress" }], children: children("st_p1") } };
		t.hub.requestForcedRotation("main");
		await t.omo.waitFor("send_custom_message", 1);
		await t.drain();
		deepStrictEqual(t.rotated(), ["manual_force"]);
		const reattach = t.omo.named("extension_request", "zgw.continuity_reattach");
		strictEqual(reattach.length, 1);
		strictEqual(reattach[0]!.params.sessionId, "rpc-2", "sent from the new session");
		deepStrictEqual((reattach[0]!.params.data as { tasks: string[] }).tasks, ["st_p1"]);
		const custom = t.omo.named("send_custom_message", "zgw.session_takeover");
		strictEqual(custom.length, 1);
		strictEqual(custom[0]!.params.sessionId, "rpc-2");
		strictEqual(custom[0]!.params.triggerTurn, true);
		strictEqual(custom[0]!.params.display, false);
		const content = JSON.parse(String(custom[0]!.params.content)) as { handoff: string; reattached: { id: string; outcome: string }[] };
		for (const text of ["ship the fix", "fix hub", "st_p1", "task_send(all_scope: true)", "task_send에 all_scope: true", "task_output"]) ok(content.handoff.includes(text), `${text} in\n${content.handoff}`);
		ok(!content.handoff.includes("이전 세션을 닫으면서 멈춘 일"), "nothing stopped");
		deepStrictEqual(content.reattached, [{ id: "st_p1", outcome: "revived", text: "Revived st_p1 (run epoch 1)." }]);
		strictEqual(t.store.getSessionMeta("main").handoff, null, "the memo is not sent again with the next message");
		ok(t.events.some((event) => event.type === "notice" && (event.data as { kind?: string }).kind === "session-force-continued"));
		await t.tick(5_000);
		await t.tick(5 * 60_000);
		strictEqual(t.omo.named("extension_request", "zgw.continuity_reattach").length, 1, "the children are reconnected once");
		strictEqual(t.omo.named("send_custom_message", "zgw.session_takeover").length, 1, "the memo is sent once");
		strictEqual(t.omo.count("close_session"), 1);
	}) },
	{ name: "a-starting-child-holds-the-forced-rotation-and-the-notice-names-it", run: (m) => withRig(m, async (t) => {
		await t.hub.commands("main");
		t.omo.takeover = { status: "ready", reason: null, waiting: ["child_launch"], carry: { ...emptyCarry(), children: children("st_new") } };
		t.hub.requestForcedRotation("main");
		await t.drain();
		strictEqual(t.omo.count("close_session"), 0, "the old session stays open while the child starts");
		deepStrictEqual(t.force(), ["scheduled", "waiting"]);
		const said = (t.events.find((event) => event.type === "notice" && (event.data as { kind?: string }).kind === "session-force-waiting")!.data as { message: string }).message;
		ok(/subtasks that are still starting|아직 시작 중인 하위 작업/.test(said) && !said.includes("child_launch"), said);
		await t.tick(5_000);
		strictEqual(t.omo.count("close_session"), 0, "still starting at the next check");
		t.omo.takeover = { status: "ready", reason: null, waiting: [], carry: { ...emptyCarry(), children: children("st_new") } };
		await t.tick(5_000);
		await t.omo.waitFor("send_custom_message", 1);
		await t.drain();
		deepStrictEqual(t.rotated(), ["manual_force"], "closed once the launch ended");
		deepStrictEqual((t.omo.named("extension_request", "zgw.continuity_reattach")[0]!.params.data as { tasks: string[] }).tasks, ["st_new"]);
	}) },
	{ name: "a-forced-rotation-with-nothing-to-carry-sends-no-continuation", run: (m) => withRig(m, async (t) => {
		await t.hub.commands("main");
		t.hub.requestForcedRotation("main");
		await t.omo.waitFor("close_session", 1);
		await t.drain();
		deepStrictEqual(t.rotated(), ["manual_force"]);
		strictEqual(t.omo.count("extension_request", "zgw.continuity_reattach"), 0);
		strictEqual(t.omo.count("send_custom_message", "zgw.session_takeover"), 0);
		const memo = t.store.getSessionMeta("main").handoff;
		ok(memo !== null, "the memo waits for the next message as in any rotation");
		ok(!memo.includes("강제 교체 인계"), memo);
	}) },
	{ name: "an-unconfirmed-session-close-or-a-running-rotation-holds-a-forced-rotation", run: (m) => withRig(m, async (t) => {
		await t.hub.commands("main");
		t.store.appendEvent("main", "session.close.unknown", { sessionPath: t.path, sessionId: "rpc-1", message: "lost" });
		t.hub.requestForcedRotation("main");
		await t.drain();
		strictEqual(t.omo.count("extension_request", "zgw.continuity_readiness_takeover"), 0, "nothing is asked of an uncertain session");
		deepStrictEqual(t.force(), ["scheduled"], "it waits, it does not fail");
		ok(t.hub.rotationStatus().main?.takeover);
	}) },
	{ name: "a-reattach-without-an-answer-is-named-unknown-or-error", run: (m) => withRig(m, async (t) => {
		await t.hub.commands("main");
		t.omo.takeover = { status: "ready", reason: null, waiting: [], carry: { ...emptyCarry(), children: children("st_p1") } };
		t.omo.reattach = [];
		t.hub.requestForcedRotation("main");
		await t.omo.waitFor("send_custom_message", 1);
		await t.drain();
		const first = JSON.parse(String(t.omo.named("send_custom_message", "zgw.session_takeover")[0]!.params.content)) as { reattached: unknown };
		deepStrictEqual(first.reattached, [{ id: "st_p1", outcome: "unknown", text: "" }]);
		t.omo.failReattach = true;
		t.hub.requestForcedRotation("main");
		await t.omo.waitFor("send_custom_message", 2);
		await t.drain();
		const second = JSON.parse(String(t.omo.named("send_custom_message", "zgw.session_takeover")[1]!.params.content)) as { reattached: unknown };
		deepStrictEqual(second.reattached, [{ id: "st_p1", outcome: "error", text: "reattach_refused" }]);
	}) },
	{ name: "a-busy-native-or-maintenance-is-waited-for-not-failed", run: (m) => withRig(m, async (t) => {
		await t.hub.commands("main");
		t.omo.streaming = true;
		t.hub.requestForcedRotation("main");
		await t.drain();
		deepStrictEqual(t.force(), ["scheduled"], "a streaming native is a retry, not a failure");
		strictEqual(t.omo.count("close_session"), 0);
		t.omo.streaming = false;
		const questions = (t.hub as unknown as { questions: Map<string, { scope: string }> }).questions;
		questions.set("q-card", { scope: "conv:main" });
		await t.tick(5_000);
		questions.delete("q-card");
		strictEqual(t.hub.holdMaintenance("m-1"), null);
		const asked = t.omo.count("extension_request", "zgw.continuity_readiness_takeover");
		await t.tick(5_000);
		strictEqual(t.omo.count("extension_request", "zgw.continuity_readiness_takeover"), asked, "maintenance holds before anything is asked");
		let refused = "";
		try { t.hub.requestForcedRotation("main"); } catch (error) { refused = (error as Error).message; }
		strictEqual(refused, "maintenance_held");
		t.hub.releaseMaintenance("m-1");
		await t.tick(5_000);
		await t.omo.waitFor("close_session", 1);
		await t.drain();
		deepStrictEqual(t.rotated(), ["manual_force"]);
	}) },
	{ name: "an-unknown-conversation-is-refused-by-name", run: (m) => withRig(m, async (t) => {
		let refused = "";
		try { t.hub.requestForcedRotation("nope"); } catch (error) { refused = (error as Error).message; }
		strictEqual(refused, "unknown_conversation:nope");
		await rejects(t.hub.forcedRotationPreview("nope"), /^Error: unknown_conversation:nope$/);
	}) },
	{ name: "an-unexpected-readiness-ends-the-schedule-as-failed", run: (m) => withRig(m, async (t) => {
		await t.hub.commands("main");
		t.omo.takeover = { status: "unknown", reason: "gateway_main_unavailable", waiting: [], carry: emptyCarry() };
		t.hub.requestForcedRotation("main");
		await t.drain();
		deepStrictEqual(t.force(), ["scheduled", "failed"]);
		const failed = t.events.find((event) => event.type === "session.force" && (event.data as { state: string }).state === "failed")!.data as { message?: string };
		strictEqual(failed.message, "session_ownership_unknown:gateway_main_unavailable");
		ok(t.events.some((event) => event.type === "notice" && (event.data as { kind?: string }).kind === "session-force-failed"));
		strictEqual(t.hub.rotationStatus().main?.takeover ?? null, null);
		strictEqual(t.omo.count("close_session"), 0);
		await t.tick(5_000);
		strictEqual(t.omo.count("extension_request", "zgw.continuity_readiness_takeover"), 1, "a failed schedule is not tried again");
	}) },
	{ name: "a-refused-continuation-keeps-the-memo-for-the-next-message", run: (m) => withRig(m, async (t) => {
		await t.hub.commands("main");
		t.omo.takeover = { status: "ready", reason: null, waiting: [], carry: { ...emptyCarry(), todos: [{ phase: "Build", content: "fix hub", status: "pending" }] } };
		t.omo.failCustom = true;
		t.hub.requestForcedRotation("main");
		await t.omo.waitFor("send_custom_message", 1);
		await t.drain();
		deepStrictEqual(t.rotated(), ["manual_force"]);
		ok(t.events.some((event) => event.type === "notice" && (event.data as { kind?: string; message?: string }).kind === "session-force-failed" &&
			String((event.data as { message?: string }).message).includes("custom_refused")));
		ok(t.force().includes("done"), "the rotation itself is done");
		ok((t.store.getSessionMeta("main").handoff ?? "").includes("fix hub"), "the memo goes with the next message");
	}) },
	{ name: "an-agent-conversation-refuses-a-forced-rotation", run: (m) => withRig(m, async (t) => {
		let refused = "";
		try { t.hub.requestForcedRotation(t.conv); } catch (error) { refused = (error as Error).message; }
		strictEqual(refused, "force_agent_unsupported");
		deepStrictEqual(t.force(), []);
	}, {}, true) },
	{ name: "the-preview-names-the-wait-and-what-moves-and-stops", run: (m) => withRig(m, async (t) => {
		await t.start("long work");
		t.omo.takeover = { status: "unknown", reason: "native_run", waiting: ["eval_cells"], carry: { ...emptyCarry(), children: children("st_p1"),
			cut: { ...emptyCarry().cut, cells: [{ id: "cell-1", label: "watch" }] } } };
		const questions = (t.hub as unknown as { questions: Map<string, { scope: string }> }).questions;
		questions.set("q-card", { scope: "conv:main" });
		t.omo.durable = { status: "unknown", reason: "native_wake_ownership" };
		const preview = await t.hub.forcedRotationPreview("main");
		deepStrictEqual(preview.blockers, ["main_turn", "question", "children", "eval_cells"], "why a plain New session is held, in the fixed order");
		strictEqual(preview.questions, 1);
		strictEqual(preview.dialogs, 0);
		strictEqual(preview.available, true);
		strictEqual(preview.reason, null);
		strictEqual(preview.turnRunning, true);
		strictEqual(preview.scheduled, null);
		strictEqual(preview.waitMs, 5 * 60_000);
		deepStrictEqual(preview.carry.children.map((item) => item.id), ["st_p1"]);
		deepStrictEqual(preview.cut.cells.map((item) => item.id), ["cell-1"]);
		strictEqual(t.omo.count("close_session"), 0, "a preview changes nothing");
		t.hub.requestForcedRotation("main");
		ok((await t.hub.forcedRotationPreview("main")).scheduled, "a scheduled change is shown");
	}) },

	{ name: "the-preview-says-whether-a-plain-new-session-is-held-and-why", run: (m) => withRig(m, async (t) => {
		await t.hub.commands("main");
		t.omo.takeover = { status: "ready", reason: null, waiting: [], carry: { ...emptyCarry(), cut: { ...emptyCarry().cut, monitors: [{ id: "mon_1", label: "log" }] } } };
		deepStrictEqual((await t.hub.forcedRotationPreview("main")).blockers, [], "an idle main with only a monitor is not held");
		const dialogs = (t.hub as unknown as { dialogs: { open(request: { actionId: string; conv: string; scope: string }, onResolved: () => void): unknown; cancel(actionId: string, reason: string): boolean } }).dialogs;
		dialogs.open({ actionId: "dialog-1", conv: "main", scope: "conv:main" }, () => {});
		deepStrictEqual((await t.hub.forcedRotationPreview("main")).blockers, ["dialog"], "an open dialog is named as such");
		strictEqual(dialogs.cancel("dialog-1", "test"), true);
		deepStrictEqual((await t.hub.forcedRotationPreview("main")).blockers, [], "a closed dialog holds nothing");
		t.omo.durable = { status: "unknown", reason: "unfinished_goal" };
		t.omo.takeover = { status: "ready", reason: null, waiting: ["tool_calls"], carry: { ...emptyCarry(), goal: { objective: "ship", status: "active" },
			todos: [{ phase: "Build", content: "fix", status: "pending" }], cut: { ...emptyCarry().cut, tools: [{ id: "call-1", name: "bash", args: "{}" }],
				terminals: [{ id: "bash_1", label: "server" }], inProcess: [{ id: "st_in", label: "inside" }], other: [{ id: "run-1", label: "dag" }] } } };
		deepStrictEqual((await t.hub.forcedRotationPreview("main")).blockers, ["goal", "todo", "terminals", "tool_calls", "in_process_children", "other"]);
		t.omo.durable = { status: "unknown", reason: "task_registry_uninitialized" };
		t.omo.takeover = { status: "ready", reason: null, waiting: [], carry: emptyCarry() };
		deepStrictEqual((await t.hub.forcedRotationPreview("main")).blockers, ["other"], "a reason no list explains is named other");
		t.omo.durable = { status: "unknown", reason: "native_run" };
		deepStrictEqual((await t.hub.forcedRotationPreview("main")).blockers, ["main_turn"], "a busy native is a running turn");
	}) },

	{ name: "a-held-plain-new-session-is-refused-with-a-held-code", run: (m) => {
		const refusal = (m.hub as unknown as { rotateRefusal(error: unknown): { message: string; code?: string } }).rotateRefusal;
		strictEqual(refusal(new Error("turn_running")).code, "turn_running");
		strictEqual(refusal(new Error("session_ownership_unknown:unfinished_goal")).code, "rotation_held");
		strictEqual(refusal(new Error("session_native_busy")).code, "rotation_held");
		strictEqual(refusal(new Error("session_thinking_level_unknown")).code, undefined, "other failures are not held");
		strictEqual(refusal(new Error("session_thinking_level_unknown")).message, "Error: session_thinking_level_unknown");
		deepStrictEqual(refusal(new Error("agents_locked")), { message: "agents_locked" });
	} },

	{ name: "five-update-compactions-force-a-rotation-by-default", run: (m) => withRig(m, async (t) => {
		await t.hub.commands("main");
		for (let i = 0; i < 5; i++) t.store.appendEvent("main", "session.compaction", { status: "completed", reason: "threshold" });
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), [], "the first compaction and four updates do not force");
		t.store.appendEvent("main", "session.compaction", { status: "completed", reason: "threshold" });
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), ["compactions"]);
	}) },
	{ name: "a-20-mb-session-file-forces-a-rotation-by-default", run: (m) => withRig(m, async (t) => {
		await t.hub.commands("main");
		writeFileSync(t.path, Buffer.alloc(20 * 1024 * 1024 - 1, 120));
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), []);
		writeFileSync(t.path, Buffer.alloc(20 * 1024 * 1024, 120));
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), ["size"]);
	}) },
	{ name: "a-session-rotates-for-age-after-3-hours-and-10-quiet-minutes-by-default", run: (m) => withRig(m, async (t) => {
		await t.start("hello");
		await t.end();
		const last = Date.parse(t.store.lastActivity("main")!);
		const at = (sessionMs: number, quietMs: number) => {
			t.clock.now = last + quietMs;
			t.store.rotateThread("main", t.path, new Date(t.clock.now - sessionMs).toISOString(), null, "high");
		};
		at(3 * 3_600_000 - 1, 10 * 60_000);
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), [], "one ms short of 3 h is not old enough");
		at(3 * 3_600_000, 10 * 60_000 - 1);
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), [], "one ms short of 10 quiet minutes is not quiet enough");
		at(3 * 3_600_000, 10 * 60_000);
		await t.hub.sweepSessions();
		deepStrictEqual(t.rotated(), ["age"]);
	}) },
];

/** Imports the modules the guards test from a mutant tree's src/ and bridge (runMutant runs it in the child process). */
export const load = async (src: string, root: string): Promise<Modules> => ({
	continuity: await import(join(root, "host/omo-bridge/continuity-control.ts")),
	store: await import(join(src, "store.ts")),
	hub: await import(join(src, "hub.ts")),
	approvals: await import(join(src, "approvals.ts")),
	decisions: await import(join(src, "decisions.ts")),
}) as Modules;
