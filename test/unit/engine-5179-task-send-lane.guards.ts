import { deepStrictEqual, match, ok, rejects, strictEqual } from "node:assert/strict";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { importPlaced, importTaskBundle, MANIFEST, patchedEngine, PIN, SENPI } from "./engine-5179-patched.ts";

// Bug 711: a message to a running sub task went into the followUp queue, which the child reads only after its work, whenever the sender did
// not name a queue; the workflow tool answered "steer" all the same. The task-send-lane patch makes every sender name its queue, sends the
// workflow tool's and the agent() handle's messages into the steer queue, starts a turn when the child rests, and answers with what the
// child's own host said: started, or still waiting. The guards run the patched bundle's own functions, then the host's side of the wire.
// End to end, on a real engine: test/contract/dag-send-steer.contract.test.ts.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-task-send-lane.patch`;
const TASK = "omo-ai/plugin/extensions/omo-task.js";
const HANDLER = `${SENPI}/modes/rpc/client-input-handler.js`;
const CLIENT = `${SENPI}/modes/rpc/rpc-client.js`;

type Lane = "steer" | "followUp";
type Rec = Record<string, unknown>;
interface Sent { readonly kind: string; readonly delivered?: string; readonly waiting?: boolean; readonly run_epoch?: number }
interface Effect { readonly type: string; readonly message: string; readonly clientMessageId?: string }
type Answer = { readonly text: string; readonly details: Rec };
interface TaskBundle {
	port(deps: Rec): { sendToTask(input: Rec): Promise<Sent> };
	wire(client: unknown, routingId: string, effect: Effect): Promise<unknown>;
	transport(deps: Rec): { issue(effect: Effect): Promise<unknown> };
	inputs(deps: Rec): { send(effect: Effect): Promise<unknown> };
	sender(deps: Rec): { steer(message: string, id?: string): Promise<unknown> };
	inProcess(taskId: string, session: Rec): { readonly handle: { steer(message: string, options?: Rec): Promise<unknown> }; beginTurn(message: string, options?: Rec): void };
	handles(deps: Rec): { send(ref: Rec, message: string, caller: Rec): Promise<{ readonly phase: string; readonly host_status: string }> };
}
export interface Modules {
	readonly task: TaskBundle;
	readonly stdio: (send: (command: Rec) => Promise<unknown>) => (effect: Effect, label: string) => Promise<unknown>;
	readonly dagAnswer: (result: Sent) => { readonly answer: Rec; readonly events: Rec[] };
	readonly workflowText: (answer: Rec) => string;
	readonly taskSendAnswer: (result: Rec) => Answer;
	readonly RpcClient: { readonly prototype: object };
	readonly handleClientInput: (session: Rec, command: Rec, io: Rec) => Promise<void>;
	readonly integrity: () => void;
}

const EXPORTS = "export{KV as port,gA as wire,kJ as transport,FG as inputs,GG as sender,IW as inProcess,a8 as handles};";

/** The part of the bundle from `head` to `tail` (both unique there); `tail` is left out. */
function between(text: string, head: string, tail: string): string {
	const at = text.indexOf(head);
	const end = text.indexOf(tail, at);
	if (at < 0 || end < 0 || text.indexOf(head, at + 1) >= 0) throw new Error(`engine_5179_bundle_part_missing:${head.slice(0, 40)}`);
	return text.slice(at, end);
}
/** The function literal that starts with `head`, to its closing brace. */
function literal(text: string, head: string): string {
	const at = text.indexOf(head);
	if (at < 0 || text.indexOf(head, at + 1) >= 0) throw new Error(`engine_5179_bundle_function_missing:${head.slice(0, 40)}`);
	let depth = 0;
	for (let i = text.indexOf("{", at); i < text.length; i++) {
		if (text[i] === "{") depth++;
		else if (text[i] === "}" && --depth === 0) return text.slice(at, i + 1);
	}
	throw new Error("engine_5179_bundle_function_unclosed");
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const rpc = await importPlaced(patched, [HANDLER, CLIENT]);
	const bundle = patched.texts.get(TASK)!;
	const answerText = (text: string, details: Rec): Answer => ({ text, details });
	const dag = literal(bundle, "function(e,t,n,r,i,o){let s=t.runId,a=n.id,");
	return {
		task: await importTaskBundle<TaskBundle>(patched, EXPORTS),
		stdio: (send) => new Function("d", "tK", `return ${between(bundle, "async(e,t)=>{let n=await d.send(", ",P=FG({")}`)({ send }, (response: { success: boolean }) => { ok(response.success); }),
		dagAnswer(result) {
			const events: Rec[] = [];
			const run = new Function("rne", "see", "nee", "Xte", "ute", `return (${dag})`)(() => ({ append: (event: Rec) => { events.push(event); } }), (event: Rec) => event, (event: Rec) => event, Error, () => "settled") as
				(run: Rec, node: Rec, child: Rec, taskId: string, result: Sent) => Rec;
			return { answer: run({}, { runId: "dag_1" }, { id: "child", state: "running" }, "st_1", result), events };
		},
		workflowText: new Function("o", `return ${between(bundle, '"guidance"===o.delivery?`Stored guidance', ',{kind:"sent",run_id:n')}`) as (answer: Rec) => string,
		taskSendAnswer: new Function("LB", "FB", `return (${literal(bundle, 'function(e){switch(e.kind){case"unresponsive":return LB(e.reason,e);')})`)(answerText, answerText) as (result: Rec) => Answer,
		RpcClient: rpc[CLIENT]!.RpcClient as Modules["RpcClient"],
		handleClientInput: rpc[HANDLER]!.handleClientInput as Modules["handleClientInput"],
		integrity: () => patched.integrity([TASK, HANDLER, CLIENT]),
	};
}

/** One child as its parent keeps it: the record, the live connection and what the send port did with them. */
function parentOf(m: Modules, over: Rec, hostAnswer: unknown = "queued", live = true, held?: Sent) {
	let record: Rec = { task_id: "st_1", name: "child", parent_session_id: "parent", root_session_id: "parent", status: "running", residency_state: "resident",
		execution_mode: "process", runner_kind: "host-session", host_session: { socket: "s" }, host_pid: 7, notification: { run_epoch: 0 }, ...over };
	const calls: [Lane, string][] = [];
	const events: Rec[] = [];
	const child = { steer: async (message: string) => { calls.push(["steer", message]); return hostAnswer; }, followUp: async (message: string) => { calls.push(["followUp", message]); } };
	let connected = live;
	const port = m.task.port({
		store: { load: () => record, list: () => ({ records: [record] }), mutate: (_id: string, change: (record: Rec) => Rec) => (record = change(record)), appendEvent: (_id: string, event: Rec) => { events.push(event); } },
		now: () => 0, sendWhileRunHeld: () => held, liveHandle: () => connected ? child : undefined, destruction: { destroyResidentTask: async () => {} },
		reviveDetached: async () => { record = { ...record, residency_state: "resident" }; connected = true; return { ok: true }; },
	});
	return { calls, events, record: () => record, send: (lane?: Lane) => port.sendToTask({ idOrName: "st_1", message: "stop", callerSessionId: "parent", ...(lane === undefined ? {} : { deliverAs: lane }) }) };
}

/** A child in its parent's own process; `prompt` never ends, so a turn it starts keeps running. */
function sameProcess(m: Modules, state: { readonly isStreaming?: boolean; readonly isCompacting?: boolean }) {
	const calls: string[] = [];
	const child = m.task.inProcess("st_1", { sessionId: "child", model: {}, isStreaming: false, isCompacting: false, ...state, getLastAssistantText: () => "", subscribe: () => () => {},
		prompt: (message: string) => { calls.push(`prompt ${message}`); return new Promise(() => {}); }, steer: async (message: string) => { calls.push(`steer ${message}`); return "queued"; } });
	return { calls, child };
}

/** The host's side: a child session gets one steer command from its parent. */
async function hostGets(m: Modules, state: { readonly isStreaming: boolean; readonly isCompacting: boolean }, whenIdle?: string) {
	const calls: string[] = [];
	const answers: { data?: { disposition?: string } }[] = [];
	const quiet = () => () => {};
	await m.handleClientInput({ ...state, currentTurnId: "1", settingsManager: {}, agent: { subscribe: quiet }, subscribe: quiet,
		sessionManager: { getSessionId: () => "child", getEntries: () => [], getSessionFile: () => "child.jsonl", getOwnership: () => ({ writable: true }), persistHeaderNow: async () => {}, appendCustomEntry: () => {} },
		steer: async () => { calls.push("queue"); return "queued"; },
		prompt: async (_message: string, options: { promptDisposition(value: string): void; onTurnAdmitted(): void }) => { calls.push("turn"); options.promptDisposition("started"); options.onTurnAdmitted(); },
	}, { id: "1", type: "steer", message: "stop", ...(whenIdle === undefined ? {} : { whenIdle }) }, { output: (answer: { data?: { disposition?: string } }) => { answers.push(answer); }, promptCalls: new Set() });
	return { calls, disposition: answers[0]?.data?.disposition };
}

const STEER: Effect = { type: "steer", message: "stop", clientMessageId: "id-1" };
const UNREAD = /^Queued for .*has not read it yet/;

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{ name: "711 a send that names no queue is refused, for every state of the child", async run(m) {
		for (const over of [{}, { status: "pending" }, { status: "completed" }]) {
			const parent = parentOf(m, over);
			await rejects(parent.send(), /needs deliverAs/);
			deepStrictEqual([parent.calls, parent.record().pending_steering], [[], undefined], "nothing was sent or kept");
		}
	} },
	{ name: "711 a running child gets the message in the named queue, and the result says whether it still waits there", async run(m) {
		for (const [answer, waiting] of [["queued", true], ["handled", true], [undefined, true], ["started", false]] as const) {
			const parent = parentOf(m, {}, answer);
			const sent = await parent.send("steer");
			deepStrictEqual([parent.calls, sent.kind, sent.delivered, sent.waiting], [[["steer", "stop"]], "steered", "steer", waiting], String(answer));
		}
		const later = parentOf(m, {});
		strictEqual((await later.send("followUp")).delivered, "followUp");
		deepStrictEqual(later.calls, [["followUp", "stop"]]);
	} },
	{ name: "711 a child of a stopped run holds the message for its resume, in no queue", async run(m) {
		for (const status of ["running", "paused"]) {
			const parent = parentOf(m, { status }, undefined, true, { kind: "held" });
			deepStrictEqual([await parent.send("steer"), parent.calls, parent.record().pending_steering], [{ kind: "held" }, [], undefined], status);
		}
	} },
	{ name: "711 a child that has not started keeps the named queue until it starts", async run(m) {
		for (const lane of ["steer", "followUp"] as const) {
			const parent = parentOf(m, { status: "pending" }, undefined, false);
			strictEqual((await parent.send(lane)).kind, "queued");
			deepStrictEqual((parent.record().pending_steering as Rec[]).map((entry) => [entry.message, entry.deliver_as]), [["stop", lane]]);
		}
	} },
	{ name: "711 a running child whose connection was lost gets the message in the named queue after the reconnect", async run(m) {
		for (const [lane, answer, waiting] of [["steer", "queued", true], ["steer", "started", false], ["followUp", "started", true]] as const) {
			const parent = parentOf(m, { residency_state: "rpc_detached" }, answer, false);
			const sent = await parent.send(lane);
			deepStrictEqual([parent.calls, sent.kind, sent.waiting], [[[lane, "stop"]], "revived", waiting], `${lane} ${answer}`);
			deepStrictEqual(parent.events.map((event) => (event.payload as Rec).delivered), [lane]);
		}
	} },
	{ name: "711 the parent's steer asks an idle child to start, and the host's answer comes all the way back", async run(m) {
		const wire: Rec[] = [];
		const client = Object.assign(Object.create(m.RpcClient.prototype) as Rec, { send: async (command: Rec) => { wire.push(command); return { success: true, data: { disposition: "started" } }; } });
		const good = { send: (effect: Effect) => m.task.wire(client, "routing", effect) };
		const steerOver = (port: () => unknown, reattach?: () => void) => m.task.sender({ beginTurn() {}, promptFailed() {},
			effects: m.task.inputs({ taskId: "st_1", send: m.task.transport({ port, reattach, alive: () => true }).issue }) }).steer(STEER.message, STEER.clientMessageId);
		strictEqual(await steerOver(() => good), "started");
		// The connection breaks under the first try; the second one carries the message.
		const gone = { send: async () => { throw Object.assign(new Error("gone"), { code: "rpc_transport_gone" }); }, transportGone: Promise.resolve() };
		const ports: unknown[] = [gone, good];
		strictEqual(await steerOver(() => ports.shift(), () => {}), "started");
		deepStrictEqual(wire.map(({ type, message, whenIdle, clientMessageId }) => ({ type, message, whenIdle, clientMessageId })), [{ ...STEER, whenIdle: "start" }, { ...STEER, whenIdle: "start" }]);
	} },
	{ name: "711 a child in a process of its own is asked the same way", async run(m) {
		const wire: Rec[] = [];
		const send = m.stdio(async (command) => { wire.push(command); return { success: true, data: { disposition: "queued" } }; });
		strictEqual(await send(STEER, "steer"), "queued");
		await send({ type: "abort", message: "" }, "abort");
		deepStrictEqual(wire.map(({ type, whenIdle }) => [type, whenIdle]), [["steer", "start"], ["abort", undefined]]);
	} },
	{ name: "711 a child in the parent's process starts a turn at rest and queues in a turn or a compaction", async run(m) {
		const rest = sameProcess(m, {});
		strictEqual(await rest.child.handle.steer("stop"), "started");
		deepStrictEqual(rest.calls, ["prompt stop"]);
		for (const state of [{ isStreaming: true }, { isCompacting: true }]) {
			const busy = sameProcess(m, state);
			strictEqual(await busy.child.handle.steer("stop"), "queued");
			deepStrictEqual(busy.calls, ["steer stop"], JSON.stringify(state));
		}
		const starting = sameProcess(m, {});
		starting.child.beginTurn("work");
		strictEqual(await starting.child.handle.steer("stop"), "queued");
		deepStrictEqual(starting.calls, ["prompt work", "steer stop"], "the parent's own turn is on its way");
	} },
	{ name: "711 the host starts a turn for a resting child, and queues at once for a compacting one", async run(m) {
		deepStrictEqual(await hostGets(m, { isStreaming: false, isCompacting: false }, "start"), { calls: ["turn"], disposition: "started" });
		for (const isStreaming of [true, false]) deepStrictEqual(await hostGets(m, { isStreaming, isCompacting: true }, "start"), { calls: ["queue"], disposition: "queued" });
		deepStrictEqual(await hostGets(m, { isStreaming: false, isCompacting: false }), { calls: ["queue"], disposition: "queued" }, "a steer of any other client stays as it was");
	} },
	{ name: "711 the agent() handle steers, and says queued until the child has the message", async run(m) {
		const asked: Rec[] = [];
		const ask = async (result: Sent) => {
			const tasks = { get: () => ({ task_id: "st_1", parent_session_id: "parent", status: "running", notification: { run_epoch: 0 } }), sendToTask: async (input: Rec) => { asked.push(input); return result; } };
			return (await m.task.handles({ tasks }).send({ kind: "agent", id: "st_1", run_epoch: 0 }, "stop", { ownerSessionId: "parent" })).host_status;
		};
		strictEqual(await ask({ kind: "steered", waiting: true }), "queued");
		strictEqual(await ask({ kind: "steered", waiting: false }), "running");
		strictEqual(await ask({ kind: "revived", run_epoch: 0, waiting: true }), "queued");
		strictEqual(await ask({ kind: "revived", run_epoch: 0 }), "revived as epoch 0");
		deepStrictEqual(asked.map((input) => input.deliverAs), ["steer", "steer", "steer", "steer"]);
	} },
	{ name: "711 the workflow tool says queued, started or revived, and never delivered", run(m) {
		const say = (result: Sent) => { const { answer, events } = m.dagAnswer(result); return [answer.delivery, events[0]?.delivery, m.workflowText({ ...answer, nodeId: "child" })] as const; };
		const waits = say({ kind: "steered", waiting: true });
		deepStrictEqual(waits.slice(0, 2), ["queued", "steer"], "the run's history names the queue");
		match(waits[2], /^Queued the message for dag node child\. Its model has not read it yet/);
		deepStrictEqual(say({ kind: "steered", waiting: false }), ["steer", "steer", "Started a turn of dag node child with the message."]);
		deepStrictEqual(say({ kind: "revived" }), ["revive", "revive", "Revived dag node child with the message."]);
		strictEqual(say({ kind: "revived", waiting: true })[0], "queued");
		strictEqual(m.workflowText({ delivery: "queued", nodeId: "child", queuePosition: 1 }), "Queued the message for dag node child; pending host delivery.");
	} },
	{ name: "711 task_send says queued until the child has the message", run(m) {
		const say = (result: Rec) => m.taskSendAnswer({ task_id: "st_1", status: "running", ...result });
		const waits = say({ kind: "steered", delivered: "steer", waiting: true });
		match(waits.text, UNREAD);
		strictEqual(waits.details.waiting, true);
		strictEqual(say({ kind: "steered", delivered: "steer", waiting: false }).text, "Started a turn of st_1 with the message.");
		const back = say({ kind: "revived", run_epoch: 2, waiting: true });
		match(back.text, UNREAD);
		strictEqual(back.details.waiting, true);
		deepStrictEqual(say({ kind: "revived", run_epoch: 2 }), { text: "Revived st_1 (run epoch 2).", details: { kind: "revived", task_id: "st_1", run_epoch: 2 } });
	} },
];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "711 task-send-lane patch binds its files to the manifest", run: ({ integrity }) => integrity() },
];

const added = (anchor: string): MutationRegion => ({ file: PATCH, anchor: `+${anchor}`, lines: 1 });
// The added lines these guards run. Left out: the queue the workflow tool and a workpool name (the contract test and the workpool contracts
// send through a real run and a real pool), continueTask and the running branch of LV (nothing in this engine reaches them), and the
// line task_send draws in the terminal UI.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	added('case"steer":return e.steer('), added("let O=async(e,t)=>"), added("n+=1;try{return await i.send(r)"), added("if(await i.transportGone"), added("try{return await d(m)"),
	added("async steer(n,r)"), added("steer:async(e,n)=>o||"), added("return{sendToTask:async function"), added("sendToTask({idOrName:t.id,"), added("?jV(e,o,t.message"),
	added("if(!qV(e,s,s,a))"), added('{type:"steered",payload:{delivered:zgwLane'), added("let zgwDisposition;try{"), added('{kind:"steered",task_id:t.task_id'),
	added('case"revived":return o.waiting'), added("{let s=t.runId,a=n.id,zgwWaiting"), added('case"steered":return rne(e,t)'), added('{nodeId:a,taskId:r,delivery:zgwWaiting?"queued":"revive"'),
	added('"queued"===o.delivery?void 0'), added("return LB(e.waiting?`Queued for ${e.task_id} as"), added("return LB(e.waiting?`Queued for ${e.task_id}. Its"),
	added("                    if (command.whenIdle"), added('            type: "steer", ...(recovery'),
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "queue-swapped", pattern: /deliverAs:"steer"(?=\}\))/g, replace: () => 'deliverAs:"followUp"' },
	{ name: "start-not-asked", pattern: /,whenIdle:"start"/g, replace: () => "" },
	{ name: "start-not-sent", pattern: /\{ whenIdle: recovery\.whenIdle \}/g, replace: () => "{}" },
	{ name: "type-test-flipped", pattern: /"steer"===(?:e\.type|zgwLane|o)(?=\?)|"steer"===o\.delivery/g, replace: (m) => m.replace("===", "!==") },
	{ name: "unnamed-queue-accepted", pattern: /"steer"!==h&&"followUp"!==h/g, replace: () => "!1" },
	{ name: "steer-refused", pattern: /"steer"!==h&&/g, replace: () => "" },
	{ name: "follow-up-refused", pattern: /&&"followUp"!==h/g, replace: () => "" },
	{ name: "host-answer-dropped", pattern: /return await (?=[deim][.(])|return (?=tK\()/g, replace: () => "await " },
	{ name: "disposition-dropped", pattern: /,n\.data\?\.disposition|zgwDisposition=(?!;)/g, replace: () => "" },
	{ name: "wait-test-flipped", pattern: /"started"!==zgwDisposition|!0===i\.waiting|void 0===o\.queuePosition/g, replace: (m) => m.includes("!==") ? m.replace("!==", "===") : m.replace("===", "!==") },
	{ name: "answer-swapped", pattern: /\b(?:o\.waiting|e\.waiting|zgwWaiting)(?=\?[^.])/g, replace: (m) => `!${m}` },
	{ name: "busy-test-dropped", pattern: /o\|\|(?=t\.isStreaming)|\|\|t\.isStreaming|\|\|t\.isCompacting/g, replace: () => "" },
	{ name: "compaction-test-dropped", pattern: / && !session\.isCompacting/g, replace: () => "" },
	{ name: "queue-not-passed-on", pattern: /,h\),h\)/g, replace: () => ",h))" },
	{ name: "event-queue-fixed", pattern: /delivered:zgwLane/g, replace: () => 'delivered:"followUp"' },
];
