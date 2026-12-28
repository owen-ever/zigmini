import { AssertionError, deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Collaboration from "../../host/omo-bridge/agent-collaboration.ts";
import type * as Control from "../../host/omo-bridge/agent-control.ts";
import type * as ToolRequest from "../../host/omo-bridge/agent-tool-request.ts";
import type ContinuityControl from "../../host/omo-bridge/continuity-control.ts";
import type GitGuard from "../../host/omo-bridge/git-guard.ts";
import type ProviderRetry from "../../host/omo-bridge/provider-retry.ts";
import type TaskControl from "../../host/omo-bridge/task-control.ts";
import type * as Sessions from "../../src/agent/collaboration-session.ts";
import type * as GuardLib from "../../src/security/git-guard.ts";
import type * as Storage from "../../src/store.ts";
import { RESERVATION_GUARDS } from "../fixtures/agent-collaboration-admission-reservations.ts";
import { withAgent } from "../fixtures/agent-control.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { bind as bindTools, CONTEXT as AGENT_CONTEXT, managed, registry, row } from "./agent-isolation-t02.guards.ts";

// Work 0d5f1d7d: engine 5.1.188 answers ctx.sessionManager getEntries and getBranch with a Promise, 5.1.79 with the value. Every
// guard runs the same bridge behavior with both, and the interleaving guards change state inside the read, where the new engine
// lets another event run. The modules are parameters so the mutation run loads mutated copies of host/omo-bridge/ and src/.

export type Modules = {
	readonly retry: typeof ProviderRetry; readonly lifecycleEntry: string;
	readonly continuity: typeof ContinuityControl;
	readonly collaboration: typeof Collaboration; readonly sessions: typeof Sessions; readonly storage: typeof Storage;
	readonly request: typeof ToolRequest;
	readonly gitGuard: typeof GitGuard; readonly guardLib: typeof GuardLib;
	readonly task: typeof TaskControl;
	readonly control: typeof Control;
};

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "host/omo-bridge/provider-retry.ts", anchor: "const idle = (ctx: Context | undefined)", lines: 26 },
	{ file: "host/omo-bridge/continuity-control.ts", anchor: "async function readTodos(" },
	{ file: "host/omo-bridge/continuity-control.ts", anchor: "export function todoState(" },
	{ file: "host/omo-bridge/continuity-control.ts", anchor: "async function durableReadiness(" },
	{ file: "host/omo-bridge/continuity-control.ts", anchor: "const readiness = async () =>" },
	{ file: "host/omo-bridge/agent-collaboration.ts", anchor: "async reservation(data: unknown)" },
	{ file: "host/omo-bridge/agent-collaboration.ts", anchor: "async settle(): Promise<void>" },
	{ file: "host/omo-bridge/agent-collaboration.ts", anchor: "async observeClientInput(): Promise<void>" },
	{ file: "host/omo-bridge/agent-collaboration.ts", anchor: "private async clientInvocation(" },
	{ file: "host/omo-bridge/agent-tool-request.ts", anchor: "export async function signedToolContext(" },
	{ file: "host/omo-bridge/git-guard.ts", anchor: "const notifyMain = async" },
	{ file: "host/omo-bridge/task-control.ts", anchor: "if (operation === \"report\") {" },
	{ file: "host/omo-bridge/agent-control.ts", anchor: "pi.on(\"tool_execution_end\", async (event, ctx) => {" },
];

type Mode = "sync" | "async";
/** A session read as the engine answers it: 5.1.79 with the value, 5.1.188 with a Promise settled in a later event loop turn. */
function reader<T>(mode: Mode, value: () => T, during: () => void = () => {}): () => T | Promise<T> {
	return () => {
		during();
		return mode === "sync" ? value() : new Promise<T>(resolve => setImmediate(() => resolve(value())));
	};
}
function both(name: string, run: (m: Modules, mode: Mode) => Promise<void>): Guard<Modules>[] {
	return (["sync", "async"] as const).map(mode => ({ name: `${name} (${mode} reads)`, run: (m: Modules) => run(m, mode) }));
}
/** A deadline is a failed expectation, so a mutant that never sends counts as killed. */
function within<T>(promise: Promise<T>, name: string, ms = 5_000): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const deadline = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new AssertionError({ message: name })), ms); });
	return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

type Entry = { id: string; type: string; customType?: string; data?: unknown; parentId?: string | null; message?: Record<string, unknown> };
const user = (id: string, text: string): Entry => ({ id, type: "message", message: { role: "user", content: text } });
const custom = (customType: string, data: unknown): Entry => ({ id: customType, type: "custom", customType, data });
/** Entries a report lookup must pass over: another custom entry and an older report. */
const otherEntries = () => [custom("other", {}), custom("zgw.work_report", { report_id: "older" })];
const reportsIn = (entries: readonly Entry[]) => entries.filter(entry => entry.customType === "zgw.work_report").length;
const command = (seq: number) => `ZGW_WORK_COMMAND ${JSON.stringify({ version: 1, work_id: "w1", command_id: `c${seq}`, command_seq: seq, kind: "instruct", payload: {}, report_rule: "r" })}`;

/** A gateway that records each /internal/work body; the bridge's home, token file and URL point at it while `run` runs. */
async function withWork(run: (posted: () => Promise<Record<string, unknown>>, bodies: Record<string, unknown>[], home: string) => Promise<void>): Promise<void> {
	const bodies: Record<string, unknown>[] = [];
	let arrived = Promise.withResolvers<Record<string, unknown>>();
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) {
		const body = await req.json() as Record<string, unknown>;
		bodies.push(body);
		arrived.resolve(body);
		return Response.json({ update: { id: bodies.length } });
	} });
	const dir = mkdtempSync(join(tmpdir(), "zgw-async-reads-"));
	const env = { ZGW_WORK_URL: `http://127.0.0.1:${server.port}`, ZGW_OMO_TOKEN_FILE: join(dir, "token"), ZIGMINI_HOME: dir, ZGW_HOME: dir };
	const saved = Object.keys(env).map(key => [key, process.env[key]] as const);
	try {
		writeFileSync(join(dir, "token"), "fixture-token");
		Object.assign(process.env, env);
		await run(async () => { const body = await within(arrived.promise, "no_work_post"); arrived = Promise.withResolvers(); return body; }, bodies, dir);
	} finally {
		await server.stop(true);
		for (const [key, value] of saved) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
		rmSync(dir, { recursive: true, force: true });
	}
}

// Provider retry: the lifecycle read awaits, so an idle check or turn epoch from before it decides nothing.
const due = 2_000;
const offer = { runId: "failed-run", humanInputRevision: 4, retryAtMs: due };
const lifecycle = () => ({ state: "waiting_human", persisted: true, runPaused: false, holds: [], runId: offer.runId, humanInputRevision: offer.humanInputRevision,
	failure: { reason: "provider_error", retryAtMs: due }, waitingOn: { children: 0, human: [{ kind: "goal_blocked" }], background: [] },
	lastTurnEnd: { endedBy: "provider-error", providerRetryAtMs: due, budgetSpent: false, deadlineStop: false } });
const failed = (m: Modules, over: Record<string, unknown> = {}) => ({ type: "custom", customType: m.lifecycleEntry, data: { ...lifecycle(), ...over } });
type RetryState = { idle: boolean; epoch: number; queued: boolean; compacting: boolean; held: boolean; admit: boolean; deliveries: string[]; entries: { type: string; customType: string; data: unknown }[] };
function retryRig(m: Modules, mode: Mode, during: (state: RetryState) => void = () => {}, over: Partial<RetryState> = {}) {
	type Api = Parameters<typeof ProviderRetry>[0];
	const state: RetryState = { idle: true, epoch: 2, queued: false, compacting: false, held: false, admit: true, deliveries: [], entries: [failed(m)], ...over };
	const admitted: string[] = [];
	let invoke: (data: unknown) => unknown = () => { throw new Error("missing_retry_rpc"); };
	const ctx = { sessionManager: { getEntries: reader(mode, () => state.entries, () => during(state)) },
		isIdle: () => state.idle, hasPendingMessages: () => state.queued, isCompacting: () => state.compacting, engineTurnsHeld: () => state.held };
	m.retry({ sessionKind: "worker", sessionContext: { zgw_role: "work", zgw_work: "w1" }, on(_event, start) { start({}, ctx); },
		rpc: { handle(_name, handler) { invoke = handler; } },
		session: { admissionGate: () => ({ can_admit: state.admit, turn_epoch: state.epoch }), listAdmittedDeliveries: () => ({ pending: state.deliveries }),
			admitExternalMessage(input) { admitted.push(input.delivery_id); return { kind: "started" }; } } } as Api);
	return { invoke: async (data: unknown = offer) => await invoke(data), admitted };
}

// Continuity readiness: the durable proofs read the todo branch and the tool history.
function continuityRig(m: Modules, mode: Mode, during: () => void = () => {}) {
	type Api = Parameters<typeof ContinuityControl>[0];
	const branch: Entry[] = [], entries: Entry[] = [];
	const rpc = new Map<string, (data?: unknown) => unknown>();
	let start: ((event: unknown, ctx: unknown) => void) | undefined, wake: ((data: unknown) => void) | undefined;
	const native: { idle: boolean; goalStoreFile: string | undefined } = { idle: true, goalStoreFile: "/nonexistent/zgw-async-reads-goal.json" };
	const context = (id: string) => ({ get goalStoreFile() { return native.goalStoreFile; }, isIdle: () => native.idle, hasPendingMessages: () => false,
		isCompacting: () => false, sessionManager: { getSessionId: () => id, getSessionFile: () => `/sessions/${id}.jsonl`,
			getEntries: reader(mode, () => entries, during), getBranch: reader(mode, () => branch, during) } });
	m.continuity({ sessionKind: "interactive", sessionContext: { zgw_role: "main", zgw_conv: "main" }, on(_name, handler) { start = handler as never; },
		events: { on(_name, handler) { wake = handler; return () => {}; } }, rpc: { handle(name, handler) { rpc.set(name, handler); } } } as Api);
	ok(start && wake);
	start({}, context("native-1"));
	wake({ source: "senpi-task", activeCount: 0 });
	const call = (name: string) => rpc.get(name)!() as Promise<Record<string, unknown>>;
	return { branch, entries, native, restart: () => start!({}, context("native-2")),
		ready: async () => (await call("zgw.continuity_readiness")).reason, takeover: () => call("zgw.continuity_readiness_takeover") };
}
const todoState = (...tasks: unknown[]) => ({ schema: "v2", phases: [{ name: "Build", tasks }] });
const todo = (status: string): Entry => custom("senpi.todo-state", todoState({ content: "fix it", status }));
const toolResult = (toolName: string, details: unknown): Entry => ({ id: `${toolName}-result`, type: "message", message: { role: "toolResult", toolName, details } });
const toolCall = (id: string): Entry => ({ id: `${id}-call`, type: "message", message: { role: "assistant", content: [{ type: "toolCall", id, name: "bash", arguments: {} }] } });

// Agent collaboration: one controller with the identity a gateway bind names, on a manager whose reads follow `mode`.
const SESSION = { path: "/fixture/session.jsonl", id: "native" };
function ticket(inputId: string, peer: boolean, extra: Record<string, unknown> = {}) {
	const activationId = peer ? "activation" : null;
	const binding = { convId: "target", agentId: "agent", lifecycleEpoch: 1, inputId, activationId, sessionPath: SESSION.path, durableSessionId: SESSION.id,
		gatewayGeneration: "generation:1", definitionSha: "definition", ownerInputRevision: peer ? 0 : 1 };
	return { identity: { role: "agent", agentId: "agent", convId: "target", convEpoch: 1, lifecycleEpoch: 1, sessionPath: SESSION.path, durableSessionId: SESSION.id,
		sessionIncarnation: "incarnation", gatewayGeneration: "generation:1", inputId, activationId, toolCallId: "binding", logicalCallId: "binding" }, binding,
		requestId: peer ? "request" : null, rootId: peer ? "root" : null, secret: "c".repeat(64), ...extra };
}
const OWNER = ticket("owner", false, { inputEvidence: "client_entry" }), NEXT_OWNER = ticket("owner-2", false, { inputEvidence: "client_entry" });
const PEER = ticket("peer", true, { inputEvidence: "client_entry", reservationId: "reservation" });
const reserve = (control: Collaboration.CollaborationControl, action: "arm" | "release") =>
	control.reservation({ action, reservationId: "reservation", identity: PEER.identity });
function collaborationRig(m: Modules, mode: Mode, during: (control: Collaboration.CollaborationControl, session: { path: string }) => void = () => {}) {
	const entries: Entry[] = [], session = { path: SESSION.path };
	const tools = new Map<string, Collaboration.CollaborationTool>();
	const sent: Collaboration.CollaborationInvocation[] = [];
	let current: Collaboration.CollaborationControl | undefined;
	const manager = { getSessionId: () => SESSION.id, getSessionFile: () => session.path, getLeafId: () => entries.at(-1)?.id ?? null,
		getEntries: reader(mode, () => entries, () => { if (current) during(current, session); }) };
	const control = m.collaboration.registerAgentCollaboration({ sessionKind: "interactive", sessionContext: { zgw_role: "agent", zgw_agent: "agent", zgw_conv: "target" },
		rpc: { handle() {} }, registerTool(tool) { tools.set(tool.name, tool); } }, async (call) => { sent.push(call); return { accepted: true }; });
	ok(control);
	control.start({ sessionManager: manager });
	control.applied({ definitionSha: "definition", fingerprint: "fingerprint" });
	current = control;
	return { control, entries, session, sent, manager, tools, reservation: (action: "arm" | "release") => reserve(control, action),
		call: async (sessionManager: unknown = manager) => tools.get("zgw_agent_requests")!.execute("call-1", {}, undefined, undefined, { sessionManager }) };
}
/** A session manager without a callable leaf, as an engine that cannot name the current branch. */
function withoutLeaf(manager: { getLeafId: unknown }): void { manager.getLeafId = null; }
const input = (id: string, clientInputId: string, parentId: string | null = null): Entry => ({ id, type: "message", parentId, message: { role: "user", clientInputId } });
const assistant = (id: string, parentId: string, content: unknown): Entry => ({ id, type: "message", parentId, message: { role: "assistant", content } });
const askedTool = (id: string, parentId: string, toolCallId: string, name: string): Entry => assistant(id, parentId, [{ type: "toolCall", id: toolCallId, name }]);
/** A custom entry that carries a user message: only a message entry is a turn input. */
const note = (id: string, clientInputId: string, parentId: string | null = null): Entry => ({ ...input(id, clientInputId, parentId), type: "custom" });
/** Two entries that name each other as parent. A walk that does not stop at a seen entry fails here instead of spinning. */
function cycle(): Entry[] {
	let steps = 0;
	const link = (id: string, parent: string): Entry => ({ id, type: "custom", get parentId() {
		if (++steps > 8) throw new AssertionError({ message: "walk_does_not_stop_at_a_cycle" });
		return parent;
	} });
	return [link("c1", "c2"), link("c2", "c1")];
}

// The bridge's request tree as the engine holds it (BC10): the turn input of the assistant message that made the call.
const tree = (mode: Mode, rows: readonly Entry[], during: () => void = () => {}) => ({ getEntries: reader(mode, () => rows, during) });

// Git guard: a work's tool call whose git check could not run. `files` answers getSessionFile in order; the last one stays.
function gitRig(m: Modules, mode: Mode, home: string, entries: Entry[], files: (string | undefined)[] = [SESSION.path]) {
	const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
	const reads: unknown[] = [], read = reader(mode, () => entries);
	m.gitGuard({ sessionKind: "worker", sessionContext: { zgw_role: "work", zgw_work: "w1" }, on: (name: string, handler: never) => { handlers.set(name, handler); },
		appendEntry: (customType: string, data: unknown) => { entries.push({ id: `e${entries.length + 1}`, type: "custom", customType, data }); },
		rpc: { emit() {} }, sendMessage() {} } as never);
	const ctx = { cwd: home, sessionManager: { getSessionFile: () => files.length > 1 ? files.shift() : files[0],
		getEntries: () => { const answer = read(); reads.push(answer); return answer; } }, ui: { select: async () => "no" } };
	return {
		async refused() {
			strictEqual(await handlers.get("tool_call")!({ toolName: "bash", toolCallId: "t1", input: { command: "echo fixture" } }, ctx), undefined);
			new m.guardLib.GuardState(m.guardLib.guardDirs(home).state).recordDenial({ key: "k", mode: "commit", repoName: "r",
				outcome: { kind: "unable", reason: "stalled" }, at: Date.now(), sessionFile: SESSION.path });
			await handlers.get("tool_result")!({ toolName: "bash", toolCallId: "t1", content: [] }, ctx);
		},
		/** The notice is not awaited by the hook: it has ended when its session reads settled and no new one followed. */
		async noticed() {
			for (let seen = -1; seen !== reads.length;) { seen = reads.length; await Promise.all(reads); await new Promise(resolve => setImmediate(resolve)); }
		},
	};
}

// Task control: the zgw_work_report tool of a work or of main. `lost` drops appended entries.
function reportRig(m: Modules, mode: Mode, role: "work" | "main", entries: Entry[], lost = false) {
	type Report = { name: string; execute(id: string, params: Record<string, unknown>, signal: undefined, update: undefined, ctx: unknown): Promise<unknown> };
	const tools = new Map<string, Report>();
	const rpc = new Map<string, (data?: unknown) => unknown>();
	let start: ((event: unknown, ctx: unknown) => Promise<void>) | undefined;
	m.task({ sessionKind: role === "main" ? "interactive" : "worker", sessionContext: role === "main" ? { zgw_role: "main", zgw_conv: "main" } : { zgw_role: "work", zgw_work: "w1" },
		rpc: { handle(name: string, handler: never) { rpc.set(name, handler); }, emit() {} }, events: { on() { return () => {}; } },
		on(name: string, handler: never) { if (name === "session_start") start = handler; }, registerTool(tool: Report) { tools.set(tool.name, tool); },
		appendEntry(customType: string, data: unknown) { if (!lost) entries.push({ id: `e${entries.length + 1}`, type: "custom", customType, data }); } } as never);
	const ctx = { sessionManager: { getSessionId: () => SESSION.id, getSessionFile: () => SESSION.path, getEntries: reader(mode, () => entries) } };
	return { rpc, start: async () => start!({}, ctx),
		report: async (params: Record<string, unknown>, id = "call-1") => tools.get("zgw_work_report")!.execute(id, params, undefined, undefined, ctx) };
}

// Agent control: a managed agent whose held calls ask the gateway; `gateway.answer` decides what a request gets.
async function withHeldCalls(m: Modules, mode: Mode, run: (t: { api: Awaited<ReturnType<typeof managed>>; bodies: unknown[]; gateway: { answer: () => Promise<Response> };
	recorded: (callId: string) => void; end: (callId: string) => Promise<unknown> }) => Promise<void>): Promise<void> {
	await withAgent(m.control, async (w) => {
		const api = await managed(m, w.home, w.knowledge, mode === "async");
		bindTools(api, w.home);
		registry(api, [row("generate_image", "builtin", "builtin:generate_image")]);
		// Neither names the held operation: another custom entry and another operation.
		for (const customType of ["other", "agent_tool_operation"]) api.sessionEntries.push({ type: "custom", customType, data: { operationId: "agent-op:other" } });
		const bodies: unknown[] = [], gateway = { answer: async () => Response.json({ requestId: "r" }) };
		const realFetch = globalThis.fetch;
		globalThis.fetch = Object.assign(async (url: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
			if (String(url).endsWith("/internal/agent-tools/request")) { bodies.push(init?.body); return gateway.answer(); }
			return realFetch(url, init);
		}, { preconnect: realFetch.preconnect });
		const ids = (callId: string) => ({ operationId: `agent-op:${callId}`, requestId: `agent-tool-request:agent-op:${callId}` });
		try {
			await run({ api, bodies, gateway,
				recorded: (callId) => { api.sessionEntries.push({ type: "custom", customType: "agent_tool_operation",
					data: { ...ids(callId), toolName: "generate_image", toolCallId: callId, input: { prompt: "x" }, path: "direct" } }); },
				end: (callId) => api.emit("tool_execution_end", { toolCallId: callId, toolName: "generate_image", isError: true,
					result: { content: [{ type: "text", text: JSON.stringify({ state: "permission_pending", ...ids(callId) }) }] } }) });
		} finally { globalThis.fetch = realFetch; }
		await api.emit("session_shutdown");
	}, { context: AGENT_CONTEXT });
}

export const GUARDS: readonly Guard<Modules>[] = [
	...both("provider retry admits the due failed run it reads from the session lifecycle, once", async (m, mode) => {
		const r = retryRig(m, mode);
		deepStrictEqual(await r.invoke(), { kind: "started" });
		deepStrictEqual(r.admitted, [`zgw-provider-retry:${offer.runId}`]);
	}),
	...both("provider retry admits nothing when a turn starts or the session stops being idle while the lifecycle is read", async (m, mode) => {
		const turn = retryRig(m, mode, (state) => { state.epoch += 1; });
		deepStrictEqual(await turn.invoke(), { kind: "busy" });
		const run = retryRig(m, mode, (state) => { state.idle = false; });
		deepStrictEqual(await run.invoke(), { kind: "not_eligible" });
		deepStrictEqual([...turn.admitted, ...run.admitted], []);
	}),
	...both("provider retry refuses a malformed or early offer and a session that is not idle, and takes the offer at its exact time", async (m, mode) => {
		const busy: Partial<RetryState>[] = [{ idle: false }, { queued: true }, { compacting: true }, { held: true }];
		for (const over of busy) {
			const r = retryRig(m, mode, undefined, over);
			deepStrictEqual([await r.invoke(), r.admitted], [{ kind: "not_eligible" }, []], JSON.stringify(over));
		}
		deepStrictEqual(await retryRig(m, mode).invoke(null), { kind: "not_eligible" });
		const now = Date.now;
		try {
			Date.now = () => due - 1;
			deepStrictEqual(await retryRig(m, mode).invoke(), { kind: "not_eligible" });
			Date.now = () => due;
			deepStrictEqual(await retryRig(m, mode).invoke(), { kind: "started" });
		} finally { Date.now = now; }
	}),
	...both("provider retry needs the same provider failure in the last lifecycle entry and a free admission gate", async (m, mode) => {
		const spent = { lastTurnEnd: { ...lifecycle().lastTurnEnd, budgetSpent: true } };
		const other = { type: "custom", customType: "other", data: {} };
		const cases: [Partial<RetryState>, string][] = [
			[{ entries: [] }, "stale_failure"], [{ entries: [failed(m, { runId: "other-run" })] }, "stale_failure"], [{ entries: [failed(m, spent)] }, "stale_failure"],
			[{ entries: [failed(m), other] }, "started"], [{ admit: false }, "busy"], [{ deliveries: ["d1"] }, "busy"],
		];
		for (const [over, kind] of cases) {
			const r = retryRig(m, mode, undefined, over);
			deepStrictEqual([await r.invoke(), r.admitted.length], [{ kind }, kind === "started" ? 1 : 0], JSON.stringify(over));
		}
	}),
	...both("main readiness reads the last todo state from the todo tools too, and from no other entry", async (m, mode) => {
		for (const toolName of ["todo", "todowrite"]) {
			const c = continuityRig(m, mode);
			c.branch.push(toolResult(toolName, todoState({ content: "fix it", status: "in_progress" })));
			strictEqual(await c.ready(), "unfinished_todo", toolName);
			c.branch.push(toolResult("bash", {}), custom("other", {}));
			strictEqual(await c.ready(), "unfinished_todo", `${toolName} before other entries`);
			c.branch.push(toolResult(toolName, todoState({ content: "fix it", status: "abandoned" })));
			strictEqual(await c.ready(), null, `${toolName} abandoned`);
		}
	}),
	...both("main readiness refuses a todo state it cannot read, and names a missing status unknown", async (m, mode) => {
		const done = { content: "fix it", status: "completed" };
		for (const [data, reason] of [
			[null, "todo_state_unknown"], [{ ...todoState(done), schema: "v3" }, "todo_state_unknown"], [{ schema: "v2" }, "todo_state_unknown"],
			[{ phases: [null] }, "todo_state_unknown"], [{ phases: [{ name: 1, tasks: [done] }] }, "todo_state_unknown"], [{ phases: [{ name: "Build" }] }, "todo_state_unknown"],
			[todoState(null), "unfinished_todo"], [todoState({ ...done, content: 1 }), "unfinished_todo"], [{ phases: todoState(done).phases }, null],
		] as const) {
			const c = continuityRig(m, mode);
			c.branch.push(custom("senpi.todo-state", data));
			strictEqual(await c.ready(), reason, JSON.stringify(data));
		}
		const c = continuityRig(m, mode);
		c.branch.push(custom("senpi.todo-state", todoState({ content: "fix it" })));
		deepStrictEqual(((await c.takeover()).carry as { todos: unknown }).todos, [{ phase: "Build", content: "fix it", status: "unknown" }]);
	}),
	...both("main readiness holds for an unreadable or open goal, and answers a session that is busy at the start without a read", async (m, mode) => {
		let act = () => {};
		const c = continuityRig(m, mode, () => act());
		const dir = mkdtempSync(join(tmpdir(), "zgw-async-reads-goal-"));
		const goal = (status: string) => writeFileSync(join(dir, "goal.json"), JSON.stringify({ version: 1,
			goal: { threadId: "native-1", id: "g1", objective: "ship", status, tokensUsed: 0, timeUsedSeconds: 0, createdAt: 0, updatedAt: 0 } }));
		try {
			c.native.goalStoreFile = undefined;
			strictEqual(await c.ready(), "goal_store_unavailable");
			c.native.goalStoreFile = join(dir, "goal.json");
			goal("active");
			strictEqual(await c.ready(), "unfinished_goal");
			goal("complete");
			strictEqual(await c.ready(), null);
		} finally { rmSync(dir, { recursive: true, force: true }); }
		let reads = 0;
		c.native.idle = false;
		act = () => { reads += 1; c.native.idle = true; };
		deepStrictEqual([await c.ready(), reads], ["native_run", 0]);
	}),
	...both("main readiness reads the open todo branch and the unresolved tool history, and the takeover lists both", async (m, mode) => {
		const c = continuityRig(m, mode);
		strictEqual(await c.ready(), null);
		c.branch.push(todo("in_progress"));
		strictEqual(await c.ready(), "unfinished_todo");
		const carry = (await c.takeover()).carry as { todos: unknown[]; cut: { tools: { id: string }[] } };
		deepStrictEqual(carry.todos, [{ phase: "Build", content: "fix it", status: "in_progress" }]);
		c.branch.push(todo("completed"));
		strictEqual(await c.ready(), null);
		c.entries.push(toolCall("open"));
		strictEqual(await c.ready(), "tool_result_unresolved");
		deepStrictEqual(((await c.takeover()).carry as typeof carry).cut.tools.map(tool => tool.id), ["open"]);
	}),
	...both("main readiness answers the live state after its proofs: a run or a new session that starts during the read wins", async (m, mode) => {
		let act = () => {};
		const c = continuityRig(m, mode, () => act());
		act = () => { c.native.idle = false; };
		strictEqual(await c.ready(), "native_run");
		c.native.idle = true;
		act = () => { act = () => {}; c.restart(); };
		strictEqual(await c.ready(), "gateway_main_unavailable");
		strictEqual(await c.ready(), null);
	}),
	...both("a settle keeps an owner input that has not reached the session and ends the one that has", async (m, mode) => {
		const r = collaborationRig(m, mode);
		r.control.bind(ticket("owner", false, { inputEvidence: "client_entry" }));
		await r.control.settle();
		strictEqual(r.control.identity()?.inputId, "owner");
		r.entries.push(input("u1", "owner"));
		await r.control.settle();
		strictEqual(r.control.identity(), null);
	}),
	...both("a bind that arrives while a settle reads the session keeps its new binding", async (m, mode) => {
		let bindDuring = false;
		const r = collaborationRig(m, mode, (control) => {
			if (!bindDuring) return;
			bindDuring = false;
			control.bind(ticket("owner-2", false, { inputEvidence: "client_entry" }));
		});
		r.control.bind(ticket("owner", false, { inputEvidence: "client_entry" }));
		r.entries.push(input("u1", "owner"));
		bindDuring = true;
		await r.control.settle();
		strictEqual(r.control.identity()?.inputId, "owner-2");
	}),
	...both("a reservation is released only while its input is unsent and still reserved after the read", async (m, mode) => {
		const persisted = collaborationRig(m, mode);
		persisted.control.bind(PEER);
		persisted.entries.push(input("u1", "peer"));
		await rejects(persisted.reservation("release"), /reservation_conflict/);
		const unsent = collaborationRig(m, mode);
		unsent.control.bind(PEER);
		deepStrictEqual(await unsent.reservation("release"), { inputId: "peer", state: "released" });
		let armDuring = true;
		const armed = collaborationRig(m, mode, (control) => { if (armDuring) { armDuring = false; void reserve(control, "arm"); } });
		armed.control.bind(PEER);
		await rejects(armed.reservation("release"), /reservation_conflict/);
		strictEqual(armed.control.identity()?.inputId, "peer", "the armed input keeps its binding");
	}),
	...both("a reservation call needs its id, its exact identity and the session it was made in, and arms once", async (m, mode) => {
		const r = collaborationRig(m, mode), identity = PEER.identity, reservationId = "reservation";
		r.control.bind(PEER);
		for (const data of [null, { action: "arm" }, { action: "arm", reservationId: "unknown", identity }, { action: "hold", reservationId, identity },
			{ action: "arm", reservationId, identity: { ...identity, convId: "foreign" } }]) await rejects(r.control.reservation(data), /reservation_conflict/, JSON.stringify(data));
		await rejects(new m.collaboration.CollaborationControl("agent", async () => null).reservation({ reservationId }), /reservation_conflict/, "no session");
		r.session.path = "/fixture/moved.jsonl";
		await rejects(r.reservation("arm"), /reservation_conflict/, "another session file");
		r.session.path = SESSION.path;
		deepStrictEqual(await r.reservation("arm"), { inputId: "peer", state: "armed" });
		await rejects(r.reservation("arm"), /reservation_conflict/, "armed twice");
	}),
	...both("a release passes over other entries and ends its binding, and a session file that changes during the read refuses it", async (m, mode) => {
		const r = collaborationRig(m, mode);
		r.control.bind(PEER);
		r.entries.push(input("u0", "earlier"), note("n0", "peer"));
		deepStrictEqual(await r.reservation("release"), { inputId: "peer", state: "released" });
		strictEqual(r.control.identity(), null);
		const moved = collaborationRig(m, mode, (_control, session) => { session.path = "/fixture/moved.jsonl"; });
		moved.control.bind(PEER);
		await rejects(moved.reservation("release"), /reservation_conflict/);
		strictEqual(moved.control.identity()?.inputId, "peer");
	}),
	...both("a settle ends a binding without client evidence, and other entries do not end one that waits for its input", async (m, mode) => {
		const r = collaborationRig(m, mode);
		r.control.bind(ticket("owner", false));
		await r.control.settle();
		strictEqual(r.control.identity(), null);
		r.control.bind(NEXT_OWNER);
		r.entries.push(input("u0", "earlier"), note("n0", "owner-2"));
		await r.control.settle();
		strictEqual(r.control.identity()?.inputId, "owner-2");
	}),
	...both("observing a client input takes the nearest user message of the branch, and only when it is the bound input", async (m, mode) => {
		const r = collaborationRig(m, mode);
		await r.control.observeClientInput();
		r.control.bind(ticket("owner", false));
		await r.control.observeClientInput();
		strictEqual(r.control.identity()?.consumed, false, "a binding without client evidence is not observed");
		for (const rows of [[], [input("u1", "owner"), input("u2", "other", "u1")], [askedTool("a1", "gone", "call-1", "edit")], cycle()]) {
			const wrong = collaborationRig(m, mode);
			wrong.control.bind(OWNER);
			wrong.entries.push(...rows);
			await rejects(wrong.control.observeClientInput(), /native_input_mismatch/, rows.map(entry => entry.id).join());
			strictEqual(wrong.control.identity()?.consumed, false);
		}
		const right = collaborationRig(m, mode);
		right.control.bind(OWNER);
		right.entries.push(input("u1", "owner"), note("n1", "other", "u1"), askedTool("a1", "n1", "call-1", "edit"));
		await right.control.observeClientInput();
		deepStrictEqual([right.control.identity()?.consumed, right.control.identity()?.inputEntryId], [true, "u1"]);
		withoutLeaf(right.manager);
		await rejects(right.control.observeClientInput(), /native_context_mismatch/);
	}),
	...both("a bind during the tree read of an observed input or of a tool call ends that call and signs nothing", async (m, mode) => {
		for (const act of ["observe", "call"] as const) {
			const r = collaborationRig(m, mode, control => { control.bind(NEXT_OWNER); });
			r.control.bind(OWNER);
			r.entries.push(input("u1", "owner"), askedTool("a1", "u1", "call-1", "zgw_agent_requests"));
			await rejects(act === "observe" ? r.control.observeClientInput() : r.call(), /binding_missing/, act);
			deepStrictEqual([r.control.identity()?.inputId, r.control.identity()?.consumed, r.sent.length], ["owner-2", false, 0], act);
		}
	}),
	...both("a tool call with client evidence signs its own part of the assistant message above the bound input", async (m, mode) => {
		const r = collaborationRig(m, mode);
		r.control.bind(OWNER);
		const part = (id: string) => ({ type: "toolCall", id, name: "zgw_agent_requests" });
		r.entries.push(input("u1", "owner"), note("n1", "other", "u1"), assistant("a1", "n1", "plain text"),
			assistant("a2", "a1", [{ type: "text", text: "asking" }, part("call-0"), part("call-1")]));
		await r.call();
		deepStrictEqual(r.sent.map(call => call.proof.identity.logicalCallId), [JSON.stringify([SESSION.id, "a2", 2])]);
		deepStrictEqual([r.control.identity()?.consumed, r.control.identity()?.inputEntryId], [true, "u1"]);
	}),
	...both("a tool call with client evidence is refused without its invocation, its input or its own session", async (m, mode) => {
		const text = [{ type: "text", text: "no call" }], asked = (parentId: string) => askedTool("a1", parentId, "call-1", "zgw_agent_requests");
		const cases: [Entry[], RegExp][] = [
			[[input("u1", "other"), asked("u1")], /native_input_mismatch/], [[input("u1", "owner"), assistant("a1", "u1", text)], /native_input_mismatch/],
			[[asked("gone")], /native_invocation_missing/], [cycle(), /native_invocation_missing/],
		];
		for (const [rows, code] of cases) {
			const r = collaborationRig(m, mode);
			r.control.bind(OWNER);
			r.entries.push(...rows);
			await rejects(r.call(), code, rows.map(entry => entry.id).join());
			deepStrictEqual([r.sent.length, r.control.identity()?.consumed], [0, false]);
		}
		const r = collaborationRig(m, mode);
		r.control.bind(OWNER);
		await rejects(r.call({ ...r.manager }), /native_context_mismatch/, "another session manager");
		withoutLeaf(r.manager);
		await rejects(r.call(), /native_context_mismatch/, "no leaf");
	}),
	...both("an owner tool call without client evidence needs no client input id in the session", async (m, mode) => {
		const r = collaborationRig(m, mode);
		r.control.bind(ticket("owner", false));
		ok(r.control.input({ inputId: "owner" }));
		r.entries.push(user("u1", "hello"), askedTool("a1", "u1", "call-1", "zgw_agent_requests"));
		await r.call();
		strictEqual(r.sent[0]?.proof.identity.logicalCallId, JSON.stringify([SESSION.id, "a1", 0]));
	}),
	...both("a peer tool call proves its consumed client input from the session tree and signs the invocation that made it", async (m, mode) => {
		const r = collaborationRig(m, mode);
		r.control.bind(PEER);
		await r.reservation("arm");
		r.entries.push(input("u1", "peer"), askedTool("a1", "u1", "call-1", "zgw_agent_requests"));
		await r.control.observeClientInput();
		strictEqual(r.control.capture().identity.inputId, "peer");
		const tool = r.tools.get("zgw_agent_requests");
		ok(tool);
		await tool.execute("call-1", {}, undefined, undefined, { sessionManager: r.manager });
		strictEqual(r.sent.length, 1);
		strictEqual(r.sent[0]?.proof.identity.logicalCallId, JSON.stringify([SESSION.id, "a1", 0]));
	}),
	...both("an owner tool call without client evidence finds the invocation in the session history", async (m, mode) => {
		const r = collaborationRig(m, mode);
		r.control.bind(ticket("owner", false));
		ok(r.control.input({ inputId: "owner" }));
		r.entries.push(input("u1", "owner"), askedTool("a1", "u1", "call-2", "zgw_agent_requests"));
		await r.tools.get("zgw_agent_requests")!.execute("call-2", {}, undefined, undefined, { sessionManager: r.manager });
		strictEqual(r.sent[0]?.proof.identity.logicalCallId, JSON.stringify([SESSION.id, "a1", 0]));
	}),
	...both("a held tool call signs the native input of its turn, and a rebind during the read signs nothing", async (m, mode) => {
		const rows = [input("u1", "input-u1"), askedTool("a1", "u1", "call-1", "edit")];
		strictEqual(await m.request.callInputId(tree(mode, rows), "call-1"), "input-u1");
		strictEqual(await m.request.callInputId(tree(mode, rows), "call-missing"), null);
		let session = tree(mode, rows);
		const binding = { context: (toolCallId: string, inputId: string) => ({ nativeInstance: session, identity: { toolCallId, inputId } }) as never };
		deepStrictEqual((await m.request.signedToolContext(binding, "call-1", null) as unknown as { identity: unknown }).identity, { toolCallId: "call-1", inputId: "input-u1" });
		session = tree(mode, rows, () => { session = tree(mode, rows); });
		strictEqual(await m.request.signedToolContext(binding, "call-1", null), null);
		strictEqual(await m.request.signedToolContext({ context: () => null as never }, "call-1", null), null, "an unbound session");
	}),
	...both("a work's failed git check reports to main with the latest command and the report entry it read back", async (m, mode) => withWork(async (posted, _bodies, home) => {
		const entries: Entry[] = [user("u1", command(6)), user("u2", command(7)), ...otherEntries()];
		await gitRig(m, mode, home, entries).refused();
		const body = await posted();
		const payload = body.payload as { entry_id: string; report: { command_id: string; command_seq: number } };
		strictEqual(body.operation, "report");
		deepStrictEqual([payload.entry_id, payload.report.command_id, payload.report.command_seq], ["e5", "c7", 7]);
		strictEqual(entries.at(-1)?.id, "e5");
	})),
	...both("a failed git check of a session without a file, or of a work without a command, reports nothing", async (m, mode) => withWork(async (_posted, bodies, home) => {
		const cases: [Entry[], (string | undefined)[]][] = [[[user("u1", command(7))], [SESSION.path, undefined]], [[user("u1", "hello")], [SESSION.path]]];
		for (const [entries, files] of cases) {
			const rig = gitRig(m, mode, home, entries, files);
			await rig.refused();
			await rig.noticed();
			deepStrictEqual([reportsIn(entries), bodies.length], [0, 0]);
		}
	})),
	...both("a work report names its command and posts the entry it appended; the same call reuses that entry", async (m, mode) => withWork(async (posted) => {
		const entries: Entry[] = [user("u1", command(7)), ...otherEntries()];
		const rig = reportRig(m, mode, "work", entries);
		const half = { kind: "progress", command_seq: 7, summary: "half", details: {} };
		await rig.report(half);
		const first = (await posted()).payload as { entry_id: string; report: { command_id: string } };
		await rig.report(half);
		const second = (await posted()).payload as typeof first;
		deepStrictEqual([first.entry_id, first.report.command_id, second.entry_id], ["e4", "c7", "e4"]);
		strictEqual(reportsIn(entries), 2, "the older report and this one");
	})),
	...both("a work report is refused when its call already reported something else or its entry was not stored", async (m, mode) => withWork(async (_posted, bodies) => {
		const half = { kind: "progress", command_seq: 7, summary: "half", details: {} };
		const entries: Entry[] = [user("u1", command(7))];
		const rig = reportRig(m, mode, "work", entries);
		await rig.report(half);
		await rejects(rig.report({ ...half, summary: "changed" }), /report_key_conflict/);
		await rejects(reportRig(m, mode, "work", [user("u1", command(7))], true).report(half), /work_report_entry_missing/);
		deepStrictEqual([bodies.length, reportsIn(entries)], [1, 1]);
	})),
	...both("main reports only a replacement question for a decision command it received, and never in a peer's turn", async (m, mode) => withWork(async (posted, bodies) => {
		const received = { decision_id: "d1", submission_id: "s1", decision_operation: "recheck" };
		const rig = reportRig(m, mode, "main", [user("u1", `ZGW_DECISION_COMMAND ${JSON.stringify(received)}`), ...otherEntries()]);
		const question = { kind: "question", summary: "pick one", details: { replaces_decision_id: "d1", submission_id: "s1" } };
		await rig.report(question);
		deepStrictEqual((await posted()).payload, { work_id: null, entry_id: "e4", owner_conv: "main", report: { report_id: JSON.stringify([SESSION.path, "call-1"]),
			owner_conv: "main", work_id: null, command_id: "s1", command_seq: null, ...question } });
		await rejects(rig.report({ ...question, kind: "progress" }, "call-2"), /main_question_only/, "another kind");
		await rejects(rig.report({ ...question, command_seq: 7 }, "call-3"), /main_question_only/, "an extra key");
		// The start binds the native session before it asks for the work folder, which only the file tools need.
		await rejects(rig.start(), /native_cwd_missing/);
		const peer = ticket("peer", true), { definitionSha } = rig.rpc.get("zgw.agent_collaboration_runtime")!() as { definitionSha: string };
		rig.rpc.get("zgw.agent_collaboration_bind")!({ ...peer, identity: { ...peer.identity, role: "main", agentId: null }, binding: { ...peer.binding, agentId: null, definitionSha } });
		await rejects(rig.report(question, "call-4"), /collaboration_owner_answer_forbidden/);
		strictEqual(bodies.length, 1);
	})),
	...both("a held agent tool call becomes one request card from the stored operation", async (m, mode) => withHeldCalls(m, mode, async (t) => {
		t.recorded("tc-1");
		await Promise.all([t.end("tc-1"), t.end("tc-1")]);
		strictEqual(t.bodies.length, 1);
	})),
	...both("a call that is not held or has no stored operation asks nothing, and a failed request is reported and can be asked again", async (m, mode) => withHeldCalls(m, mode, async (t) => {
		await t.api.emit("tool_execution_end", { toolCallId: "tc-1", toolName: "generate_image", isError: false, result: { content: [] } });
		await t.end("tc-1");
		strictEqual(t.bodies.length, 0);
		t.recorded("tc-1");
		const accept = t.gateway.answer;
		t.gateway.answer = () => Promise.reject("not an error object");
		await t.end("tc-1");
		deepStrictEqual(t.api.entries.filter(entry => entry.name === "zgw.agent_warning").map(entry => (entry.data as { code: string }).code)
			.filter(code => code.startsWith("agent_tool_request")), ["agent_tool_request_failed:unknown"]);
		t.gateway.answer = accept;
		await t.end("tc-1");
		strictEqual(t.bodies.length, 2);
	})),
	// The release and rebind rules of a reservation (releasedInputs, retiredClientInputs) are watched by the admission fixture's guards.
	...RESERVATION_GUARDS.map((guard): Guard<Modules> => ({ name: guard.name, run: (m) => guard.run({ native: m.collaboration, sessions: m.sessions, storage: m.storage }) })),
];

export async function load(src: string, root: string): Promise<Modules> {
	const bridge = (file: string) => import(join(root, "host/omo-bridge", file));
	return {
		retry: (await bridge("provider-retry.ts")).default, lifecycleEntry: (await import(join(src, "engine/session-record.ts"))).LIFECYCLE_ENTRY,
		continuity: (await bridge("continuity-control.ts")).default, collaboration: await bridge("agent-collaboration.ts"),
		sessions: await import(join(src, "agent/collaboration-session.ts")), storage: await import(join(src, "store.ts")),
		request: await bridge("agent-tool-request.ts"), gitGuard: (await bridge("git-guard.ts")).default,
		guardLib: await import(join(src, "security/git-guard.ts")), task: (await bridge("task-control.ts")).default, control: await bridge("agent-control.ts"),
	};
}
