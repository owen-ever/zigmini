import { deepStrictEqual, match, strictEqual } from "node:assert/strict";
import { EventEmitter } from "node:events";
import { rmSync } from "node:fs";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 711: the task-send-lane patch, OMO side (the host's side is task-send-lane). A message to a running sub task went into the followUp
// queue, which the child reads only after its work, whenever the sender named no queue; the workflow tool answered "steer" all the same.
// Now the type asks every sender for the queue, the workflow tool and the agent() handle name "steer", a child at rest starts a turn with
// the message, and the answer is what the child itself said: a turn started, or the message still waits. The guards run the real steering
// engine, both kinds of process children, the in-process child and the three tools' answers.
const NAME = "task-send-lane";
const PATCH = patchFile("omo", NAME);
const TASK = "packages/senpi-task/src";
const TOOL = "packages/omo-senpi/src/components/task/dag-tool-control.ts";
const FILES = {
	engine: TASK + "/steering/engine.ts", effects: TASK + "/runners/input-effects.ts", delivery: TASK + "/runners/input-delivery.ts",
	recovery: TASK + "/runners/rpc-host/handle-recovery.ts", dispatch: TASK + "/runners/rpc-host/host-command-dispatch.ts", input: TASK + "/runners/rpc-host/input-command.ts",
	stdio: TASK + "/runners/rpc/handle.ts", local: TASK + "/runners/in-process/child-handle.ts", handles: TASK + "/eval-handles/steer-refs.ts",
	dag: TASK + "/dag/__fixtures__/send-run.ts", results: TASK + "/tools/control/send-results.ts", renderers: TASK + "/tools/control/renderers.ts", workflow: TOOL,
} as const;

type Lane = "steer" | "followUp";
type Rec = Record<string, unknown>;
type Fn = (...args: unknown[]) => unknown;
interface Sent { readonly kind: string; readonly delivered?: string; readonly waiting?: boolean; readonly run_epoch?: number }
interface Engine { sendToTask(input: Rec): Promise<Sent>; notifyStarted(taskId: string): Promise<void> }
interface Delivery { steer(message: string, id?: string): Promise<unknown>; runPrompt(message: string, lane: Lane, id?: string): Promise<unknown> }
interface Child { steer(message: string): Promise<unknown>; abort(): Promise<unknown>; dispose(): Promise<void> }
interface ToolAnswer { readonly content: readonly { readonly text: string }[]; readonly details: Rec }
interface DagRun {
	readonly sends: readonly Rec[];
	readonly manager: { sendToTask(input: Rec): Promise<Rec>; complete(taskId: string): void };
	send(nodeId: string): Promise<{ readonly delivery: string; readonly settled?: Promise<void> }>;
	events(): readonly Rec[];
}
export interface Modules {
	readonly at: (file: keyof typeof FILES, name: string) => Fn;
	readonly targets: readonly string[];
}

const PI_TUI = "packages/senpi-task/src/lazy/pi-tui.ts";
export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const modules = await importPlaced(source, [...Object.values(FILES), PI_TUI]);
	// The engine loads its terminal package at registration; the tools read it when they build their answers.
	await (modules[PI_TUI]!.loadPiTui as () => Promise<unknown>)();
	return {
		targets: source.targets,
		at(file, name) {
			const value = modules[FILES[file]]?.[name];
			if (typeof value !== "function") throw new Error("engine_source_export_missing:" + name);
			return value as Fn;
		},
	};
}

/** One child as its parent keeps it: the record, the live connection and what the steering engine did with them. */
function parentOf(m: Modules, over: Rec, hostAnswer: unknown = "queued", live = true, held?: Sent) {
	let record: Rec = { task_id: "st_1", name: "child", parent_session_id: "parent", root_session_id: "parent", status: "running", residency_state: "resident",
		execution_mode: "process", runner_kind: "host-session", host_session: { socket: "s" }, host_pid: 7, notification: { run_epoch: 0 }, ...over };
	const calls: [Lane, string][] = [];
	const events: Rec[] = [];
	const child = { steer: async (message: string) => { calls.push(["steer", message]); return hostAnswer; }, followUp: async (message: string) => { calls.push(["followUp", message]); } };
	let connected = live;
	const engine = m.at("engine", "createSteeringEngine")({
		store: { load: () => record, list: () => ({ records: [record] }), mutate: (_id: string, change: (record: Rec) => Rec) => (record = change(record)), appendEvent: (_id: string, event: Rec) => { events.push(event); } },
		now: () => 0, sendWhileRunHeld: () => held === undefined ? undefined : Promise.resolve(held), liveHandle: () => connected ? child : undefined,
		destruction: { destroyResidentTask: async () => {} }, reserveForRevive: () => ({ ok: true, commit() {}, release() {} }),
		reviveDetached: async () => { record = { ...record, residency_state: "resident" }; connected = true; return { ok: true }; },
	}) as Engine;
	return {
		calls, record: () => record, started: () => engine.notifyStarted("st_1"),
		lanes: () => events.filter((event) => event.type === "steered").map((event) => (event.payload as Rec).delivered),
		send: (lane: Lane) => engine.sendToTask({ idOrName: "st_1", message: "stop", callerSessionId: "parent", deliverAs: lane }),
	};
}

/** The way of an input to a child on a task host, from the parent's handle to the host's client. */
function toHost(m: Modules, answer: (command: string) => Promise<unknown>, lostFirst = false) {
	const wire: Rec[] = [];
	const take = (type: string) => async (message: string, second?: Rec, third?: Rec) => { wire.push({ type, message, ...(type === "prompt" ? second : third) }); return answer(type); };
	const client = { steer: take("steer"), followUp: take("followUp"), prompt: take("prompt") };
	const good = { send: (command: unknown) => m.at("dispatch", "dispatchHostCommand")(client, "routing", command) };
	const lost = { send: async () => { throw Object.assign(new Error("gone"), { code: "rpc_transport_gone" }); }, transportGone: Promise.resolve() };
	const ports: unknown[] = lostFirst ? [lost, good] : [good];
	const recovery = m.at("recovery", "createHandleRecovery")({ taskId: "st_1", port: () => ports.length > 1 ? ports.shift() : ports[0], alive: () => true, reattach: async () => undefined }) as { issue: Fn };
	const effects = m.at("effects", "createInputEffects")({ taskId: "st_1", send: (command: unknown) => recovery.issue(m.at("input", "toHostInput")(command)) });
	return { wire, child: m.at("delivery", "createInputDelivery")({ effects, beginTurn() {}, promptFailed() {} }) as Delivery };
}

/** A child in a process of its own; nothing is started, the client is a fake. */
async function withStdioChild<T>(m: Modules, use: (child: Child, wire: Rec[]) => Promise<T>): Promise<T> {
	const wire: Rec[] = [];
	const client = { extensionEvents: { subscribe: () => () => {} }, stderrTail: "", exited: false, onEvent: () => () => {}, detach() {},
		send: async (command: Rec) => { wire.push(command); return { type: "response", command: command.type, success: true, data: { disposition: "queued" } }; } };
	const child = m.at("stdio", "createRpcChildHandle")({ client, child: Object.assign(new EventEmitter(), { pid: undefined }), taskId: "st_1", heartbeatIntervalMs: 60_000, now: () => 1 }) as Child;
	try { return await use(child, wire); } finally { await child.dispose(); }
}

/** A child in its parent's own process. Its prompt never ends, so a turn it starts keeps running. */
function sameProcess(m: Modules, state: { readonly isStreaming?: boolean; readonly isCompacting?: boolean } = {}) {
	const calls: string[] = [];
	const session = { sessionId: "child", isStreaming: false, isCompacting: false, ...state, getLastAssistantText: () => undefined, subscribe: () => () => {},
		prompt: (message: string) => { calls.push("prompt " + message); return new Promise(() => {}); }, steer: async (message: string) => { calls.push("steer " + message); return "queued"; } };
	return { calls, child: m.at("local", "createStagedChildHandle")({ taskId: "st_1", session, promptText: "work" }) as { readonly handle: Child; begin(): void } };
}

/** What the workflow tool says for the outcome of a send. */
async function workflowSays(m: Modules, sent: Rec): Promise<{ readonly text: string; readonly details: Rec }> {
	const answer = await m.at("workflow", "sendAction")({ manager: { snapshot() {} }, parentSessionId: () => "parent", send: async () => sent }, { action: "send", node_id: "a", message: "stop" }, "run") as ToolAnswer;
	return { text: answer.content[0]!.text, details: answer.details };
}

/** The workflow tool's send to one node, on a real run store; the steering engine's outcome is given. */
async function toNode(m: Modules, kind: "steered" | "revived", waiting: boolean) {
	const roots: string[] = [];
	try {
		const running = (failed: Rec) => ({ ...failed, status: "running", nodes: (failed.nodes as Rec[]).map((node) => ({ ...node, state: "running" })) });
		const run = m.at("dag", "sendRun")(roots, ["a"], { answer: () => kind, ...(kind === "steered" ? { record: running } : {}) }) as DagRun;
		const outcome = run.manager.sendToTask;
		run.manager.sendToTask = async (input) => ({ ...await outcome(input), ...(waiting ? { waiting: true } : {}) });
		const sent = await run.send("a");
		if (kind === "revived") { run.manager.complete("task-a"); await sent.settled; }
		const history = run.events().filter((event) => event.type === "dag.node.steered").map((event) => event.delivery);
		return { lanes: run.sends.map((input) => input.deliverAs), delivery: sent.delivery, history, text: (await workflowSays(m, sent as unknown as Rec)).text };
	} finally {
		for (const root of roots) rmSync(root, { recursive: true, force: true });
	}
}

/** The agent() handle's send; the steering engine's outcome is given. */
async function byHandle(m: Modules, outcome: Sent) {
	const asked: Rec[] = [];
	const tasks = { get: () => ({ task_id: "st_1", parent_session_id: "parent", status: "running", notification: { run_epoch: 0 } }), sendToTask: async (input: Rec) => { asked.push(input); return outcome; } };
	const { host_status } = await m.at("handles", "sendRef")({ tasks }, { kind: "agent", id: "st_1", run_epoch: 0 }, "stop", { ownerSessionId: "parent" }) as { host_status: string };
	return [asked.map((input) => input.deliverAs), host_status];
}

/** task_send's answer and the line it draws. */
function taskSendSays(m: Modules, outcome: Rec) {
	const answer = m.at("results", "mapSendOutcome")({ task_id: "st_1", status: "running", ...outcome }) as ToolAnswer;
	const row = m.at("renderers", "renderTaskSendResult")(answer, {}, { fg: (_color: string, text: string) => text }) as { render(width: number): string[] };
	return { text: answer.content[0]!.text, details: answer.details, row: row.render(200)[0] };
}
const UNREAD = /^Queued for st_1.* Its model has not read it yet; it reads it at its next step\. Do not send it again\.$/;

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "the result of a send to a running child says whether the message still waits", async run(m) {
		for (const [answer, waiting] of [["queued", true], ["handled", true], [undefined, true], ["started", undefined]] as const) {
			const sent = await parentOf(m, {}, answer).send("steer");
			deepStrictEqual([sent.kind, sent.delivered, sent.waiting], ["steered", "steer", waiting], String(answer));
		}
	} },
	{ name: "a running child whose connection was lost gets the message in the named queue after the reconnect", async run(m) {
		for (const [lane, answer, waiting] of [["steer", "queued", true], ["steer", "started", undefined], ["followUp", "started", true]] as const) {
			const parent = parentOf(m, { residency_state: "rpc_detached" }, answer, false);
			const sent = await parent.send(lane);
			deepStrictEqual([parent.calls, sent.kind, sent.waiting, parent.lanes()], [[[lane, "stop"]], "revived", waiting, [lane]], lane + " " + answer);
		}
	} },
	{ name: "a steer asks a task host to start a child at rest, and the host's answer comes all the way back, also after a lost connection", async run(m) {
		for (const lostFirst of [false, true]) {
			const host = toHost(m, async () => "started", lostFirst);
			strictEqual(await host.child.steer("stop", "id-1"), "started");
			deepStrictEqual(host.wire, [{ type: "steer", message: "stop", clientMessageId: "id-1", whenIdle: "start" }]);
		}
	} },
	{ name: "a child in a process of its own is asked the same way", async run(m) {
		await withStdioChild(m, async (child, wire) => {
			strictEqual(await child.steer("stop"), "queued");
			deepStrictEqual(wire.filter((command) => command.type === "steer").map(({ message, whenIdle }) => [message, whenIdle]), [["stop", "start"]]);
		});
	} },
	{ name: "a child in the parent's process starts a turn at rest and queues in a turn or a compaction", async run(m) {
		const rest = sameProcess(m);
		strictEqual(await rest.child.handle.steer("stop"), "started");
		deepStrictEqual(rest.calls, ["prompt stop"]);
		for (const state of [{ isStreaming: true }, { isCompacting: true }]) {
			const busy = sameProcess(m, state);
			strictEqual(await busy.child.handle.steer("stop"), "queued");
			deepStrictEqual(busy.calls, ["steer stop"], JSON.stringify(state));
		}
		const starting = sameProcess(m);
		starting.child.begin();
		strictEqual(await starting.child.handle.steer("stop"), "queued");
		deepStrictEqual(starting.calls, ["prompt work", "steer stop"], "the parent's own turn is on its way");
	} },
	{ name: "the agent() handle steers, and says queued until the child has the message", async run(m) {
		deepStrictEqual(await byHandle(m, { kind: "steered", waiting: true }), [["steer"], "queued"]);
		deepStrictEqual(await byHandle(m, { kind: "steered" }), [["steer"], "running"]);
		deepStrictEqual(await byHandle(m, { kind: "revived", run_epoch: 0, waiting: true }), [["steer"], "queued"]);
		deepStrictEqual(await byHandle(m, { kind: "revived", run_epoch: 0 }), [["steer"], "revived as epoch 0"]);
	} },
	{ name: "the workflow tool steers, says queued, started or revived, and never delivered", async run(m) {
		const unread = "Queued the message for dag node a. Its model has not read it yet; it reads it at its next step. Do not send it again.";
		deepStrictEqual(await toNode(m, "steered", true), { lanes: ["steer"], delivery: "queued", history: ["steer"], text: unread });
		deepStrictEqual(await toNode(m, "steered", false), { lanes: ["steer"], delivery: "steer", history: ["steer"], text: "Started a turn of dag node a with the message." });
		deepStrictEqual(await toNode(m, "revived", true), { lanes: ["steer"], delivery: "queued", history: ["revive"], text: unread });
		deepStrictEqual(await toNode(m, "revived", false), { lanes: ["steer"], delivery: "revive", history: ["revive"], text: "Revived dag node a with the message." });
	} },
	{ name: "task_send says queued until the child has the message", run(m) {
		const waits = taskSendSays(m, { kind: "steered", delivered: "steer", waiting: true });
		match(waits.text, UNREAD);
		deepStrictEqual([waits.details.waiting, waits.row], [true, "task_send queued for st_1 (running)"]);
		deepStrictEqual(taskSendSays(m, { kind: "steered", delivered: "steer" }), { text: "Started a turn of st_1 with the message.",
			details: { kind: "steered", task_id: "st_1", status: "running", delivered: "steer" }, row: "task_send started a turn of st_1 (running)" });
		const back = taskSendSays(m, { kind: "revived", run_epoch: 2, waiting: true });
		match(back.text, UNREAD);
		deepStrictEqual(back.details, { kind: "revived", task_id: "st_1", run_epoch: 2, waiting: true });
	} },
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a running child gets the message in the named queue", async run(m) {
		for (const lane of ["steer", "followUp"] as const) {
			const parent = parentOf(m, {});
			strictEqual((await parent.send(lane)).delivered, lane);
			deepStrictEqual([parent.calls, parent.lanes()], [[[lane, "stop"]], [lane]]);
		}
	} },
	{ name: "a child that has not started keeps the named queue until it starts", async run(m) {
		for (const lane of ["steer", "followUp"] as const) {
			const parent = parentOf(m, { status: "pending" }, undefined, false);
			strictEqual((await parent.send(lane)).kind, "queued");
			deepStrictEqual((parent.record().pending_steering as Rec[]).map((entry) => [entry.message, entry.deliver_as]), [["stop", lane]]);
		}
	} },
	{ name: "a stored message goes into the queue it was stored with", async run(m) {
		const parent = parentOf(m, { pending_steering: [{ id: "1", message: "now", deliver_as: "steer" }, { id: "2", message: "later", deliver_as: "followUp" }] });
		await parent.started();
		deepStrictEqual([parent.calls, parent.record().pending_steering], [[["steer", "now"], ["followUp", "later"]], undefined]);
	} },
	{ name: "a child of a stopped run holds the message for its resume, in no queue", async run(m) {
		for (const status of ["running", "paused"]) {
			const parent = parentOf(m, { status }, undefined, true, { kind: "held" });
			deepStrictEqual([await parent.send("steer"), parent.calls, parent.record().pending_steering], [{ kind: "held" }, [], undefined], status);
		}
	} },
	{ name: "a finished child starts its next run with the message", async run(m) {
		const parent = parentOf(m, { status: "completed" });
		deepStrictEqual([await parent.send("steer"), parent.calls], [{ kind: "revived", task_id: "st_1", run_epoch: 1 }, [["followUp", "stop"]]]);
	} },
	{ name: "only a steer asks a host to start a turn, and a child that refuses it as busy gets a queued prompt", async run(m) {
		const host = toHost(m, async (command) => { if (command === "steer") throw new Error("Agent is already processing."); return "queued"; });
		strictEqual(await host.child.steer("stop", "id-1"), undefined);
		await host.child.runPrompt("later", "followUp", "id-2");
		deepStrictEqual(host.wire.slice(1), [{ type: "prompt", message: "stop", streamingBehavior: "followUp", clientMessageId: "id-1" },
			{ type: "prompt", message: "later", streamingBehavior: "followUp", clientMessageId: "id-2" }]);
		await withStdioChild(m, async (child, wire) => {
			await child.abort();
			deepStrictEqual(wire.filter((command) => command.type === "abort"), [{ type: "abort" }]);
		});
	} },
	{ name: "a message the child has not taken yet names its place, and a revive its run", async run(m) {
		const { text, details } = await workflowSays(m, { nodeId: "a", taskId: "st_1", delivery: "queued", queuePosition: 1 });
		deepStrictEqual([text, details.delivery, details.queue_position], ["Queued the message for dag node a; pending host delivery.", "queued", 1]);
		const revived = taskSendSays(m, { kind: "revived", run_epoch: 2 });
		deepStrictEqual([revived.text, revived.details], ["Revived st_1 (run epoch 2).", { kind: "revived", task_id: "st_1", run_epoch: 2 }]);
	} },
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes only the send path of the task package and its answers, and none of upstream's own tests", run: ({ targets }) => deepStrictEqual([...targets].sort(), [
		"packages/omo-senpi/src/components/task/dag-tool-contract.ts",
		"packages/omo-senpi/src/components/task/dag-tool-control.ts",
		"packages/senpi-task/src/dag/node-send.ts",
		"packages/senpi-task/src/eval-handles/run-after-engine.ts",
		"packages/senpi-task/src/eval-handles/steer-refs.ts",
		"packages/senpi-task/src/index.ts",
		"packages/senpi-task/src/manager/child-handle.ts",
		"packages/senpi-task/src/manager/manager-contract.ts",
		"packages/senpi-task/src/manager/manager.ts",
		"packages/senpi-task/src/runners/in-process/child-handle.ts",
		"packages/senpi-task/src/runners/input-delivery.ts",
		"packages/senpi-task/src/runners/input-effects.ts",
		"packages/senpi-task/src/runners/rpc-host/handle-port.ts",
		"packages/senpi-task/src/runners/rpc-host/handle-recovery.ts",
		"packages/senpi-task/src/runners/rpc-host/handle-teardown.ts",
		"packages/senpi-task/src/runners/rpc-host/handle.ts",
		"packages/senpi-task/src/runners/rpc-host/host-command-dispatch.ts",
		"packages/senpi-task/src/runners/rpc-host/open-session.ts",
		"packages/senpi-task/src/runners/rpc-host/session-client-connection.ts",
		"packages/senpi-task/src/runners/rpc-host/session-transport.ts",
		"packages/senpi-task/src/runners/rpc/handle.ts",
		"packages/senpi-task/src/runners/types.ts",
		"packages/senpi-task/src/steering/engine.ts",
		"packages/senpi-task/src/steering/index.ts",
		"packages/senpi-task/src/steering/pending-steering.ts",
		"packages/senpi-task/src/steering/revive-running.ts",
		"packages/senpi-task/src/steering/revive.ts",
		"packages/senpi-task/src/steering/types.ts",
		"packages/senpi-task/src/tools/control/renderers.ts",
		"packages/senpi-task/src/tools/control/send-results.ts",
		"packages/senpi-task/src/tools/control/types.ts",
	]) },
];

const added = (anchor: string, lines = 1): MutationRegion => ({ file: PATCH, anchor: "+" + anchor, lines });
// The added lines these guards run. Left out: the queue a workpool names (no guard starts a pool; the workpool contracts do), types, and the
// line that reads a process child's answer, where "success or steer" cannot be told from "success and steer": only a steer's answer is used.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	added('      deliverAs: "steer",'),
	added('      return { nodeId, taskId, delivery: outcome.waiting === true ? "queued" : "steer" }'),
	added('      return { nodeId, taskId, delivery: outcome.waiting === true ? "queued" : "revive", settled }'),
	added('    deliverAs: "steer",'),
	added("      if (outcome.waiting === true) return runAt(outcome.run_epoch).queued(ref)"),
	added("      if (outcome.waiting === true) return runAt(ref.run_epoch).queued(ref)"),
	added("      if (turnActive || session.isStreaming === true"),
	added('      return "started"'),
	added("        return await input.effects.send({"),
	added("        return await write(identified)"),
	added("      return await live.send(command)"),
	added("      return await host.port().send(command)"),
	added("      return client.steer(command.message, undefined"),
	added('      command.type === "steer" ? {'),
	added('  return input.deliverAs === "steer" ? handle.steer'),
	added('  return answer === "started" ? {}'),
	added("      ...waiting,"),
	added('    return { kind: "revived", task_id: record.task_id, run_epoch: reopened.notification.run_epoch, ...waiting }'),
	added("        deliver_as: input.deliverAs,"),
	added("        outcome.waiting === undefined", 9),
	added('    case "revived": {', 12),
	added("        text: `task_send ${details.waiting"),
	added("            ? sent.queuePosition === undefined"),
	added('            : sent.delivery === "steer"'),
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "queue-swapped", pattern: /deliverAs: "steer"/g, replace: () => 'deliverAs: "followUp"' },
	{ name: "queue-fixed", pattern: /deliver_as: input\.deliverAs/g, replace: () => 'deliver_as: "followUp"' },
	{ name: "start-not-asked", pattern: /, whenIdle: "start"/g, replace: () => "" },
	{ name: "host-answer-dropped", pattern: /return await /g, replace: () => "await " },
	{ name: "start-unsaid", pattern: /return "started"/g, replace: () => 'return "queued"' },
	{ name: "waiting-dropped", pattern: /\.\.\.waiting\b/g, replace: () => "...{}" },
];
