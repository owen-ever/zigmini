import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 711: the task-send-lane patch, the child's host (the parent's side is omo-task-send-lane). A parent steers its child with
// whenIdle "start": a child at rest starts a turn with the message. During a compaction that path, prompt(), waits for the end of the
// compaction or refuses, so the parent got no answer in time. The host now queues the message at once there, as for a plain steer. The
// guards run the real input handler with the engine's own admission ledger and session store.
const NAME = "task-send-lane";
const PATCH = patchFile("senpi", NAME);
const RPC = "packages/coding-agent/src/modes/rpc";
const HANDLER = RPC + "/client-input-handler.ts";
const CLIENT = RPC + "/rpc-client.ts";

type Rec = Record<string, unknown>;
type State = { readonly isStreaming: boolean; readonly isCompacting: boolean };
interface Store { persistHeaderNow(): Promise<unknown> }
interface Io { output(record: Rec): void; readonly promptCalls: Set<Promise<unknown>>; readonly preflights?: { track(abandon: (error: Error) => void): () => void } }
export interface Modules {
	readonly handle: (session: object, command: Rec, io: Io) => Promise<void>;
	/** The engine's own in-memory session store, which the admission ledger writes to. */
	readonly store: () => Store;
	readonly RpcClient: { readonly prototype: object };
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const placed = await importPlaced(source, [HANDLER, CLIENT]);
	const { SessionManager } = await import(join(source.tree, "packages/coding-agent/src/core/session-manager.ts")) as { SessionManager: { inMemory(): Store } };
	return {
		handle: placed[HANDLER]!.handleClientInput as Modules["handle"], store: () => SessionManager.inMemory(),
		RpcClient: placed[CLIENT]!.RpcClient as Modules["RpcClient"], targets: source.targets,
	};
}

const REST: State = { isStreaming: false, isCompacting: false };
/** A session whose three input methods note their call, and the answers its client gets. */
function childOf(m: Modules, state: State, store = m.store()) {
	const calls: string[] = [];
	const answers: Rec[] = [];
	const queue = (name: string, mode: string) => async (text: string, _images: unknown, options: Rec) => {
		calls.push(name);
		(options.onQueuedInput as (input: Rec) => void)({ text, mode, enqueueOrder: 1 });
		return "queued";
	};
	const session = {
		...state, agent: { subscribe: () => () => {}, state: {} }, subscribe: () => () => {}, settingsManager: { getThreadChainCountLimit: () => 8 },
		sessionManager: store, queuedInputRestored() {}, currentTurnId: "turn-1", steer: queue("steer", "steer"), followUp: queue("followUp", "followUp"),
		prompt: async (_text: string, options: { promptDisposition(value: string): void; onTurnAdmitted(): void }) => { calls.push("prompt"); options.promptDisposition("started"); options.onTurnAdmitted(); },
	};
	const send = (type: string, whenIdle?: string, preflights?: Io["preflights"]) => m.handle(session, { id: "1", type, message: "stop", clientMessageId: "id-1", ...(whenIdle === undefined ? {} : { whenIdle }) },
		{ output: (record) => { answers.push(record); }, promptCalls: new Set(), ...(preflights === undefined ? {} : { preflights }) });
	return { calls, answers, send };
}
/** The session method one input reached, and what its sender was told. */
async function gets(m: Modules, state: State, type: string, whenIdle?: string) {
	const child = childOf(m, state);
	await child.send(type, whenIdle);
	return [child.calls, child.answers.map((answer) => (answer.data as Rec | undefined)?.disposition)];
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a compacting child queues its parent's message at once, in a run and at rest", async run(m) {
		for (const isStreaming of [true, false]) {
			deepStrictEqual(await gets(m, { isStreaming, isCompacting: true }, "steer", "start"), [["steer"], ["queued"]]);
			deepStrictEqual(await gets(m, { isStreaming, isCompacting: true }, "follow_up", "start"), [["followUp"], ["queued"]]);
		}
	} },
];

/** What the patch must leave alone, and what the engine does by itself: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a child at rest starts a turn, and a running one decides in the same step", async run(m) {
		for (const isStreaming of [false, true]) deepStrictEqual(await gets(m, { isStreaming, isCompacting: false }, "steer", "start"), [["prompt"], ["started"]]);
	} },
	{ name: "a steer that does not ask for a start is only queued", async run(m) {
		for (const isCompacting of [false, true]) deepStrictEqual(await gets(m, { isStreaming: false, isCompacting }, "steer"), [["steer"], ["queued"]]);
	} },
	{ name: "an input the host gave up while it was being admitted reaches no session", async run(m) {
		for (const state of [REST, { isStreaming: false, isCompacting: true }]) {
			let giveUp = (_error: Error): void => { throw new Error("the input was not tracked"); };
			const admissionOver = Promise.withResolvers<void>();
			const store = m.store();
			const save = store.persistHeaderNow.bind(store);
			store.persistHeaderNow = async () => { const saved = await save(); giveUp(new Error("handed over")); return saved; };
			const child = childOf(m, state, store);
			await child.send("steer", "start", { track(abandon) { giveUp = abandon; return () => { admissionOver.resolve(); }; } });
			await admissionOver.promise;
			deepStrictEqual([child.calls, child.answers.map((answer) => [answer.success, answer.error])], [[], [[false, "handed over"]]]);
		}
	} },
	{ name: "the engine's client passes the wish for a start on and returns the host's answer", async run(m) {
		const wire: Rec[] = [];
		const client = Object.assign(Object.create(m.RpcClient.prototype) as { steer(...args: unknown[]): Promise<unknown> }, {
			send: async (command: Rec) => { wire.push(command); return { type: "response", command: "steer", success: true, data: { disposition: "started" } }; } });
		strictEqual(await client.steer("stop", undefined, { clientMessageId: "id-1", whenIdle: "start" }), "started");
		await client.steer("stop", undefined, { clientMessageId: "id-2" });
		deepStrictEqual(wire.map(({ type, message, clientMessageId, whenIdle }) => [type, message, clientMessageId, whenIdle]), [["steer", "stop", "id-1", "start"], ["steer", "stop", "id-2", undefined]]);
	} },
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes only the host's input handler", run: ({ targets }) => deepStrictEqual(targets, [HANDLER]) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: '+\t\t\t\t\t\tif (command.whenIdle === "start" && !session.isCompacting)', lines: 1 },
	{ file: PATCH, anchor: "+\t\t\t\t\t\tlifetime.signal.throwIfAborted();", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "compaction-ignored", pattern: / && !session\.isCompacting/g, replace: () => "" },
	{ name: "abandoned-input-kept", pattern: /lifetime\.signal\.throwIfAborted\(\);/g, replace: () => "" },
];
