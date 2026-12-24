import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { importPlaced, type PatchedSource, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Agent isolation todo 18: a user Stop of the whole session (`interrupt { background: "session" }`) holds the session, cancels the
// inputs queued before it and names their client ids, stops the turn, the engine's background set (bash jobs and detached cells, the
// upstream `background: "stop"` path) and every owned-execution source (terminal watches and sessions, child tasks, cells the
// background set does not reach), one receipt per execution; while the Stop holds a registered agent, input that is not a person's is
// refused. The behavior guards run the patched run-background-jobs.ts and the RPC files; the RPC answer module is loaded only by the
// guards that need it (it imports the provider package). agent-session.ts, connection-handler.ts, terminal/extension.ts and the codemode
// index import other folders, so GUARDS checks their wiring in the patched text.
const NAME = "agent-isolation-t18";
const JOBS = "packages/coding-agent/src/core/run-background-jobs.ts";
const RPC = "packages/coding-agent/src/modes/rpc";
const GATE = `${RPC}/automatic-input-gate.ts`;
const VALIDATION = `${RPC}/pause-command-validation.ts`;
const ACTIONS = `${RPC}/session-control-actions-data.ts`;
const SESSION = "packages/coding-agent/src/core/agent-session.ts";
const HANDLER = `${RPC}/connection-handler.ts`;
const TERMINAL = "packages/coding-agent/src/core/extensions/builtin/terminal/extension.ts";
const CODEMODE = "packages/senpi-codemode/src/index.ts";
const TARGETS = [SESSION, TERMINAL, JOBS, GATE, HANDLER, `${RPC}/method-classes-schema-session.ts`, VALIDATION,
	`${RPC}/rpc-session-command-types.ts`, ACTIONS, CODEMODE];

type Loose = Record<string, unknown>;
type Item = { kind?: string; id: string; description?: string; reason?: string };
type Receipt = { stopped: Item[]; failed: Item[] };
interface Registry {
	register(sessionId: string, kind: string, stop: () => Promise<Receipt>): () => void;
	stop(sessionId: string): Promise<Receipt>;
}
type Interrupt = (session: unknown, requestedTurnId: unknown, stop: () => Promise<void>, background?: unknown) => Promise<Loose>;
export interface Modules {
	readonly jobs: Loose;
	readonly rpc: Record<string, Loose>;
	/** session-control-actions-data.ts, placed on first use. */
	readonly actions: () => Promise<Loose>;
	readonly read: (path: string) => string;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source: PatchedSource = await patchedSource(src, root, "senpi", NAME, options);
	const jobs = (await importPlaced(source, [JOBS]))[JOBS]!;
	const rpc = await importPlaced(source, [GATE, VALIDATION]);
	let actions: Promise<Loose> | undefined;
	return {
		jobs,
		rpc,
		actions: () => (actions ??= importPlaced(source, [ACTIONS]).then((placed) => placed[ACTIONS]!)),
		read: source.read,
		targets: source.targets,
	};
}

function registry(m: Modules): Registry {
	const owned = m.jobs.ownedExecution as Registry | undefined;
	ok(typeof owned?.register === "function" && typeof owned.stop === "function", "engine source export missing: ownedExecution");
	return owned;
}
function refusal(m: Modules): (session: unknown, command: unknown, person: boolean) => string | undefined {
	const refuse = m.rpc[GATE]?.stoppedAgentInputRefusal;
	ok(typeof refuse === "function", "engine source export missing: stoppedAgentInputRefusal");
	return refuse as (session: unknown, command: unknown, person: boolean) => string | undefined;
}
async function interrupt(m: Modules): Promise<Interrupt> {
	const run = (await m.actions()).interruptRunningTurn;
	ok(typeof run === "function", "engine source export missing: interruptRunningTurn");
	return run as Interrupt;
}

let sessions = 0;
const sessionId = () => `t18-session-${++sessions}-${crypto.randomUUID()}`;

/** A session for interruptRunningTurn: what it was asked, in order, and the answers of its stops. */
function fakeSession(running: boolean) {
	const calls: string[] = [];
	return {
		calls,
		isStreaming: running,
		retryAttempt: 0,
		externalAdmission: { turnEpoch: 7 },
		holdForUserStop() {
			calls.push("hold");
			return [{ clientMessageId: "m1" }, { text: "no id" }, { clientMessageId: "m2" }];
		},
		async stopRunBackgroundJobs(turnId: string) {
			calls.push(`turn-jobs:${turnId}`);
			return { stopped: [{ kind: "bash", id: "bash_1" }], failed: [{ kind: "bash", id: "bash_2", reason: "alive" }] };
		},
		async stopAllRunBackgroundJobs(tried?: readonly Item[]) {
			calls.push(`all-jobs:${(tried ?? []).map((item) => item.id).join(",")}`);
			return { stopped: [{ kind: "bash", id: "bash_3" }], failed: [] };
		},
		extensionRunner: {
			async requestRpc(name: string) {
				calls.push(`rpc:${name}`);
				return { stopped: [{ cellId: "cell_1" }], failed: [] };
			},
		},
		async stopOwnedExecution(idle: boolean) {
			calls.push(`owned:${idle}`);
			return { stopped: [{ kind: "terminal", id: "watch_1", description: "watch" }], failed: [{ kind: "task", id: "st_1", reason: "cancel pending" }] };
		},
	};
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a session's owned-execution sources are asked in order, each item named by its source's kind; a throwing source is one failed item",
		async run(m) {
			const owned = registry(m);
			const id = sessionId();
			const other = sessionId();
			const asked: string[] = [];
			owned.register(id, "terminal", async () => {
				asked.push("terminal");
				return { stopped: [{ id: "watch_1", description: "watch" }], failed: [{ id: "bash_9", reason: "alive" }] };
			});
			const unregisterTask = owned.register(id, "task", async () => {
				asked.push("task");
				throw new Error("task host gone");
			});
			owned.register(other, "eval", async () => {
				asked.push("other");
				return { stopped: [{ id: "cell_x" }], failed: [] };
			});
			deepStrictEqual(await owned.stop(id), {
				stopped: [{ kind: "terminal", id: "watch_1", description: "watch" }],
				failed: [{ kind: "terminal", id: "bash_9", reason: "alive" }, { kind: "task", id: "task", reason: "task host gone" }],
			});
			deepStrictEqual(asked, ["terminal", "task"]);
			unregisterTask();
			unregisterTask();
			deepStrictEqual((await owned.stop(id)).failed, [{ kind: "terminal", id: "bash_9", reason: "alive" }]);
			deepStrictEqual(await owned.stop(sessionId()), { stopped: [], failed: [] });
		},
	},
	{
		name: "a source registered after the session's sources were all gone survives a repeated drop of an old one, and its own drop leaves nothing",
		async run(m) {
			const owned = registry(m);
			const id = sessionId(), other = sessionId();
			const source = (item: string) => async () => ({ stopped: [{ id: item }], failed: [] });
			const dropOther = owned.register(other, "terminal", source("bash_9"));
			const dropOld = [owned.register(id, "terminal", source("bash_1")), owned.register(id, "eval", source("cell_1"))];
			for (const drop of dropOld) drop();
			const dropNew = owned.register(id, "eval", source("cell_2"));
			for (const drop of dropOld) drop();
			deepStrictEqual(await owned.stop(id), { stopped: [{ kind: "eval", id: "cell_2" }], failed: [] });
			dropNew();
			deepStrictEqual(await owned.stop(id), { stopped: [], failed: [] });
			deepStrictEqual(await owned.stop(other), { stopped: [{ kind: "terminal", id: "bash_9" }], failed: [] });
			dropOther();
		},
	},
	{
		name: "a session whose last source is gone leaves no entry behind in the registry",
		run(m) {
			const owned = registry(m), id = sessionId(), maps: Map<unknown, unknown>[] = [];
			const source = (item: string) => async () => ({ stopped: [{ id: item }], failed: [] });
			// Nothing the registry returns shows an empty entry, so its own map is caught while the session is entered.
			const set = Map.prototype.set;
			Map.prototype.set = function (this: Map<unknown, unknown>, key: unknown, value: unknown) { if (key === id) maps.push(this); return set.call(this, key, value); };
			let drops: (() => void)[];
			try { drops = [owned.register(id, "terminal", source("bash_1")), owned.register(id, "eval", source("cell_1"))]; } finally { Map.prototype.set = set; }
			const [entries] = maps;
			ok(entries !== undefined && maps.every((map) => map === entries), "the registry's own map");
			drops[0]!();
			strictEqual(entries.has(id), true);
			drops[1]!();
			strictEqual(entries.has(id), false);
		},
	},
	{
		name: "a session Stop that names the turn of an idle session holds and cancels the queue, and stops nothing",
		async run(m) {
			const session = fakeSession(false);
			deepStrictEqual(await (await interrupt(m))(session, "7", async () => { session.calls.push("stop"); }, "session"),
				{ interrupted: false, background: { stopped: [], failed: [] }, cancelledInputs: ["m1", "m2"] });
			deepStrictEqual(session.calls, ["hold"]);
		},
	},
	{
		name: "the registry is one per process: a second module copy finds it on globalThis under senpi.ownedExecution",
		run(m) {
			strictEqual(Reflect.get(globalThis, Symbol.for("senpi.ownedExecution")), registry(m));
		},
	},
	{
		name: "a stopped registered agent refuses input that is not a person's; a person's input, a named turn, an ordinary session or no hold pass",
		run(m) {
			const refuse = refusal(m);
			const session = (managed: boolean, held: boolean) => ({ hasExternalPermissionAuthority: () => managed, automaticInputHoldLive: () => held });
			const command = { type: "prompt", message: "hi" };
			const refused = refuse(session(true, true), command, false);
			ok(refused?.startsWith("agent_session_stopped:") === true, String(refused));
			strictEqual(refuse(session(true, true), command, true), undefined);
			strictEqual(refuse(session(true, true), { ...command, expectedTurnId: "7" }, false), undefined);
			strictEqual(refuse(session(false, true), command, false), undefined);
			strictEqual(refuse(session(true, false), command, false), undefined);
		},
	},
	{
		name: "interrupt accepts background \"session\"; another value is refused with the \"background must be \" prefix the gateway reads",
		run(m) {
			const check = m.rpc[VALIDATION]?.interruptBackgroundError as (background: unknown) => string | undefined;
			strictEqual(check("session"), undefined);
			strictEqual(check("stop"), undefined);
			strictEqual(check(undefined), undefined);
			strictEqual(check("all"), 'background must be "stop" or "session".');
			const validate = m.rpc[VALIDATION]?.validatePauseCommand as (value: Loose) => string | undefined;
			deepStrictEqual(["session", "stop", "all"].map((background) => validate({ type: "interrupt", background })), [undefined, undefined, 'background must be "stop" or "session".']);
		},
	},
	{
		name: "a session Stop of an idle session holds first, then stops the background set and every owned execution with a session_abort",
		async run(m) {
			const run = await interrupt(m);
			const session = fakeSession(false);
			let stops = 0;
			const answer = await run(session, undefined, async () => {
				stops++;
			}, "session");
			deepStrictEqual(answer, {
				interrupted: false,
				background: {
					stopped: [{ kind: "bash", id: "bash_3" }, { kind: "eval_cell", id: "cell_1" }, { kind: "terminal", id: "watch_1", description: "watch" }],
					failed: [{ kind: "task", id: "st_1", reason: "cancel pending" }],
				},
				cancelledInputs: ["m1", "m2"],
			});
			strictEqual(session.calls[0], "hold");
			strictEqual(session.calls.at(-1), "owned:true");
			strictEqual(stops, 0);
		},
	},
	{
		name: "a session Stop of a running turn holds, stops the turn and its jobs, then the rest of the set (not retrying a failed job) and the owned executions",
		async run(m) {
			const run = await interrupt(m);
			const session = fakeSession(true);
			let stops = 0;
			const answer = await run(session, "7", async () => {
				stops++;
			}, "session");
			strictEqual(stops, 1);
			deepStrictEqual(answer, {
				interrupted: true,
				turnId: "7",
				background: {
					stopped: [{ kind: "bash", id: "bash_1" }, { kind: "bash", id: "bash_3" }, { kind: "eval_cell", id: "cell_1" }, { kind: "terminal", id: "watch_1", description: "watch" }],
					failed: [{ kind: "bash", id: "bash_2", reason: "alive" }, { kind: "task", id: "st_1", reason: "cancel pending" }],
				},
				cancelledInputs: ["m1", "m2"],
			});
			strictEqual(session.calls[0], "hold");
			ok(session.calls.includes("all-jobs:bash_2"), JSON.stringify(session.calls));
			strictEqual(session.calls.at(-1), "owned:false");
		},
	},
	{
		name: "a session Stop that names a turn no longer running holds nothing and stops nothing",
		async run(m) {
			const run = await interrupt(m);
			const running = fakeSession(true);
			deepStrictEqual(await run(running, "6", async () => undefined, "session"), { interrupted: false, turnId: "7", background: { stopped: [], failed: [] } });
			deepStrictEqual(running.calls, []);
			const idle = fakeSession(false);
			deepStrictEqual(await run(idle, "6", async () => undefined, "session"), { interrupted: false, background: { stopped: [], failed: [] } });
			deepStrictEqual(idle.calls, []);
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "upstream's stopAll stops the background jobs of every turn once, with a receipt each; a job that ended on its own is not stopped",
		async run(m) {
			interface Jobs { register(turnId: string, job: object): () => void; stopAll(): Promise<Receipt> }
			const jobs = new (m.jobs.RunBackgroundJobs as new () => Jobs)();
			const stopped: string[] = [];
			const job = (id: string, fails = false) => ({ kind: "bash", id, async stop() { stopped.push(id); if (fails) throw new Error("still running"); } });
			jobs.register("1", job("a"));
			jobs.register("2", job("b", true));
			jobs.register("2", job("c"))();
			const failed = [{ kind: "bash", id: "b", reason: "still running" }];
			deepStrictEqual([await jobs.stopAll(), stopped], [{ stopped: [{ kind: "bash", id: "a" }], failed }, ["a", "b"]]);
			// Upstream keeps a job whose stop failed, so a later stop tries it again (senpi#6712); a stopped one is gone.
			deepStrictEqual([await jobs.stopAll(), stopped], [{ stopped: [], failed }, ["a", "b", "b"]]);
		},
	},
	{
		name: "background \"stop\" of a running turn stops the turn, its jobs and the rest of the set, without a hold or the owned executions; an idle interrupt without background does nothing",
		async run(m) {
			const run = (await m.actions()).interruptRunningTurn as Interrupt;
			const running = fakeSession(true);
			let stops = 0;
			deepStrictEqual(await run(running, undefined, async () => { stops++; }, "stop"), { interrupted: true, turnId: "7", background: {
				stopped: [{ kind: "bash", id: "bash_1" }, { kind: "bash", id: "bash_3" }, { kind: "eval_cell", id: "cell_1" }], failed: [{ kind: "bash", id: "bash_2", reason: "alive" }] } });
			ok(stops === 1 && !running.calls.includes("hold") && !running.calls.some((call) => call.startsWith("owned:")), JSON.stringify(running.calls));
			const idle = fakeSession(false);
			deepStrictEqual([await run(idle, undefined, async () => { stops++; }), idle.calls, stops], [{ interrupted: false }, [], 1]);
		},
	},
	{
		name: "background \"stop\" keeps upstream's whole background set without a hold, a cancelled queue or the owned executions",
		async run(m) {
			const run = (await m.actions()).interruptRunningTurn as Interrupt;
			const idle = fakeSession(false);
			deepStrictEqual(await run(idle, undefined, async () => undefined, "stop"),
				{ interrupted: false, background: { stopped: [{ kind: "bash", id: "bash_3" }, { kind: "eval_cell", id: "cell_1" }], failed: [] } });
			ok(!idle.calls.includes("hold") && !idle.calls.some((call) => call.startsWith("owned:")), JSON.stringify(idle.calls));
			const running = fakeSession(true);
			let stops = 0;
			deepStrictEqual(await run(running, undefined, async () => {
				stops++;
			}), { interrupted: true, turnId: "7" });
			deepStrictEqual([stops, running.calls], [1, []]);
		},
	},
	{
		name: "an input of a person or one that names its turn is never kept as a notice; an automatic one is while a hold is live",
		run(m) {
			const hold = m.rpc[GATE]?.holdAutomaticInput as (session: unknown, command: unknown, person: boolean) => boolean;
			const session = {
				sessionManager: { getOwnership: () => ({ writable: true }), getSessionFile: () => undefined },
				noteAutomaticInput: () => true,
			};
			strictEqual(hold(session, { type: "prompt", message: "x" }, true), false);
			strictEqual(hold(session, { type: "prompt", message: "x", expectedTurnId: "1" }, false), false);
			strictEqual(hold(session, { type: "prompt", message: "x" }, false), true);
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

/** `first` occurs in `text`, and before `second`. */
function before(text: string, first: string, second: string): void {
	const a = text.indexOf(first);
	ok(a >= 0, `missing: ${first}`);
	ok(text.indexOf(second, a) >= 0, `missing after ${first}: ${second}`);
}

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes the ten source files; the session holds and clears its queue, and its owned stop reads the shared registry",
		run({ read, targets }) {
			deepStrictEqual([...targets].sort(), [...TARGETS].sort());
			const session = read(SESSION);
			before(session, "\tholdForUserStop(): readonly QueuedInput[] {\n\t\tthis._runHolds.stamp();\n\t\tthis.refreshLifecycle();", "return this.clearQueue().ordered;");
			before(session, "\tasync stopOwnedExecution(idle: boolean): Promise<OwnedExecutionOutcome> {", "await this._emitSessionAbort();");
			before(session, "await this._emitSessionAbort();", "const owned = await ownedExecution.stop(this.sessionManager.getSessionId());");
		},
	},
	{
		name: "both input paths refuse a stopped agent's automatic input before it could be kept as a notice; the wire schema takes \"session\"",
		run({ read }) {
			const handler = read(HANDLER);
			before(handler, "case \"prompt\": {", "const stoppedAgent = stoppedAgentInputRefusal(session, command, person);");
			before(handler, "const stoppedAgent = stoppedAgentInputRefusal(session, command, person);", "if (holdAutomaticInput(session, command, person))\n\t\t\t\t\treturn success(id, \"prompt\"");
			before(handler, "case \"follow_up\": {", "const stoppedAgent = stoppedAgentInputRefusal(session, command, person);");
			before(handler, "case \"follow_up\": {\n\t\t\t\tconst person", "if (holdAutomaticInput(session, command, person))\n\t\t\t\t\treturn success(id, command.type");
			strictEqual(handler.split("return error(id, command.type, stoppedAgent, \"agent_session_stopped\");").length, 2);
			ok(read(`${RPC}/method-classes-schema-session.ts`).includes('background: Opt(literals("stop", "session")),'));
			ok(read(`${RPC}/rpc-session-command-types.ts`).includes('background?: "stop" | "session";'));
		},
	},
	{
		name: "the terminal extension and codemode register their session's source at session_start and drop it at shutdown",
		run({ read }) {
			const terminal = read(TERMINAL);
			ok(terminal.includes('ownedStop = ownedExecution.register(ctx.sessionManager.getSessionId(), "terminal", () => stopOwnedTerminals(state));'));
			ok(terminal.includes("].filter((id) => !governed || agentHandleOwned(session, bundle.manager, id, bundle.manager.get(id)));"));
			before(terminal, 'pi.on("session_shutdown", async (event, ctx) => {', "ownedStop?.();\n\t\townedStop = undefined;");
			const codemode = read(CODEMODE);
			ok(codemode.includes("await stopDetachedCells([activeCells, baselineCells])"));
			ok(codemode.includes("cellManager: baselineCells,"));
			before(codemode, "const dropRuntime = async (): Promise<void> => {", "ownedStop?.();\n\t\townedStop = undefined;");
		},
	},
];

const PATCH = patchFile("senpi", NAME);
// Each region is a run of added lines only, so every mutant still applies; the guards above run each mutated patch.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+\t\tasync stop(sessionId) {", lines: 13 },
	{ file: PATCH, anchor: "+\t\t\t\tif (current?.delete(key) === true && current.size === 0) sources.delete(sessionId);", lines: 1 },
	{ file: PATCH, anchor: "+\tif (person || command.expectedTurnId !== undefined) return undefined;", lines: 2 },
	{ file: PATCH, anchor: "+\treturn background === undefined || background === \"stop\" || background === \"session\"", lines: 1 },
	{ file: PATCH, anchor: "+\tconst wholeSession = background === \"session\";", lines: 12 },
	{ file: PATCH, anchor: "+\tif (wholeSession) {", lines: 6 },
	{ file: PATCH, anchor: "+\tconst background = await set;", lines: 3 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [];
