import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Agent isolation todo 16, thread tool part: a session the gateway governs reaches only itself and the threads the store records as
// opened by it, puts a thread only on a model it may use itself, and hands each new thread its own current authority. The engine
// decides (the senpi part of this patch); its lineage registry is a stand-in here. The guards run the patched helpers, the open
// context and the model switch. The files that load the whole thread surface are checked for their wiring in the patched text.
const NAME = "agent-isolation-t16";
const THREAD = "packages/omo-senpi/src/components/thread";
const SCOPE = `${THREAD}/control/create-scope.ts`;
const SET_MODEL = `${THREAD}/control/set-model.ts`;
const OPENED = `${THREAD}/opened-by.ts`;
const CREATE = `${THREAD}/control/create.ts`;
const LOCATE = `${THREAD}/control/locate.ts`;
const HOST = `${THREAD}/control/session-host.ts`;
const LIVE = `${THREAD}/live-surface.ts`;
const PORTS = `${THREAD}/tools/ports.ts`;
const SESSION = `${THREAD}/sdk-core/session`;
const EXECUTION = `${SESSION}/execution.ts`;
const OPERATIONS = `${SESSION}/operations.ts`;
const CONTROLS = `${SESSION}/controls.ts`;

type Loose = Record<string, unknown>;
type Fn = (...args: unknown[]) => unknown;
type Model = { provider: string; id: string };
interface Refused { readonly kind: string; readonly error?: { readonly code: string; readonly message: string; readonly next_action: string; readonly details?: Loose } }
export interface Modules {
	readonly modules: Readonly<Record<string, Loose>>;
	/** The control port's typed refusal; no patch changes its file. */
	readonly refuse: (code: string, message: string, next: string) => Error;
	readonly read: (path: string) => string;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const { refuse } = await import(join(source.tree, THREAD, "control/port.ts")) as Pick<Modules, "refuse">;
	return { modules: await importPlaced(source, [SCOPE, SET_MODEL, OPENED]), refuse, read: source.read, targets: source.targets };
}
function fn(m: Modules, path: string, name: string): Fn {
	const value = m.modules[path]?.[name];
	ok(typeof value === "function", `engine source export missing: ${name}`);
	return value as Fn;
}
const scope = (m: Modules, name: string) => fn(m, SCOPE, name);

const AGENT = "agent-1";
const LINEAGE = Symbol.for("senpi.agentLineage");
const OWN: Model = { provider: "openai", id: "own" };
/** The engine's lineage registry with AGENT governed and one allowed model; `asked` lists what the thread tools passed it. */
function registry(options: { model?: Model | undefined; confirms?: boolean; transfer?: () => Promise<never> } = {}) {
	const asked: unknown[][] = [];
	const model = "model" in options ? options.model : OWN;
	return {
		asked,
		governed: (id: string) => id === AGENT,
		threadRefusal: (...args: unknown[]) => { asked.push(args); return (args[3] as string[]).includes("own") ? undefined : { code: "agent_thread_not_owned", message: "not yours" }; },
		threadOwned: (id: string, thread: string, created: string[]) => thread === id || created.includes(thread),
		threadModel: () => model,
		threadModelRefusal: (_id: string, wanted: Model | undefined) => wanted === undefined || (model !== undefined && wanted.id === model.id) ? undefined : { code: "agent_thread_model_outside_ceiling", message: "too high" },
		transfer: options.transfer ?? (async (parent: string, task: string) => {
			asked.push(["transfer", parent, task]);
			return { context: "one-time", confirmed: async () => options.confirms ?? true, close: () => { asked.push(["close"]); } };
		}),
	};
}
async function withRegistry<T>(lineage: unknown, run: () => T | Promise<T>): Promise<T> {
	const before = Reflect.get(globalThis, LINEAGE);
	Reflect.set(globalThis, LINEAGE, lineage);
	try {
		return await run();
	} finally {
		if (before === undefined) Reflect.deleteProperty(globalThis, LINEAGE);
		else Reflect.set(globalThis, LINEAGE, before);
	}
}
/** A thread store whose creation record lists `threads` for AGENT; `queries` counts its reads. */
function store(threads: string[], fails = false) {
	const queries: string[] = [];
	return { queries, threadChildren: async (creator: string) => {
		queries.push(creator);
		if (fails) throw new Error("store locked");
		return creator === AGENT ? threads.map((created_durable_id) => ({ created_durable_id, created_device: null, created_at: 1 })) : [];
	} };
}
const reason = (result: unknown) => (result as Refused | undefined)?.error?.details?.reason ?? null;

/** A thread's control whose host offers `first`, then `fresh`; a switch to `first` is refused by the engine when `refuses`. */
function control(m: Modules, first: Model, fresh: Model, refuses: boolean) {
	const switched: string[] = [];
	return {
		switched,
		thread_id: "own", title: "own",
		getAvailableModels: async (options?: { fresh?: boolean }) => ({ models: [options?.fresh === true ? fresh : first], held: false }),
		getModelState: async () => ({ model: first, thinkingLevel: "off" }),
		setModel: async (provider: string, id: string) => {
			switched.push(`${provider}/${id}`);
			if (refuses) throw m.refuse("model_not_found", "gone", "pick another");
			return { provider, id };
		},
	};
}
/** The switch's answer, or the error it threw as data. */
const setModel = (m: Modules, on: unknown, options: Loose) => (fn(m, SET_MODEL, "setModelOn")(on, "gpt-x", undefined, undefined, options) as Promise<unknown>)
	.catch((error: unknown) => ({ kind: "threw", error: String(error) }));

/** What the patch changes: each of these fails on the source without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a governed caller's call is decided on the threads the store records as opened by it; a record that cannot be read proves none",
		async run(m) {
			const lineage = registry();
			await withRegistry(lineage, async () => {
				const refusal = (from: unknown) => scope(m, "agentThreadRefusal")(from, AGENT, "thread_read", { thread: "own" }) as Promise<Refused | undefined>;
				strictEqual(await refusal(store(["own"])), undefined);
				const refused = await refusal(store([]));
				deepStrictEqual([refused?.kind, refused?.error?.code, refused?.error?.message, reason(refused)], ["error", "scope_denied", "not yours", "agent_thread_not_owned"]);
				strictEqual(reason(await refusal(store(["own"], true))), "agent_thread_not_owned");
				strictEqual(reason(await refusal({ threadChildren: async () => ({ rows: [{ created_durable_id: "own" }] }) })), "agent_thread_not_owned");
			});
			deepStrictEqual(lineage.asked[0], [AGENT, "thread_read", { thread: "own" }, ["own"]]);
		},
	},
	{
		name: "a resolved thread that the caller did not open is refused, whatever address led to it",
		async run(m) {
			await withRegistry(registry(), async () => {
				const outside = (thread: string) => scope(m, "agentThreadNotOwned")(store(["own"]), AGENT, thread) as Promise<unknown>;
				deepStrictEqual([await outside("own"), await outside(AGENT), reason(await outside("main"))], [undefined, undefined, "agent_thread_not_owned"]);
			});
		},
	},
	{
		name: "a governed caller lists only its own threads, and its limit counts only those",
		async run(m) {
			await withRegistry(registry(), async () => {
				const rows = ["main", AGENT, "other", "own", "own-2"].map((thread) => ({ thread }));
				const list = (limit?: number) => {
					const asked: boolean[] = [];
					return (scope(m, "agentThreadList")(store(["own", "own-2"]), AGENT, limit, async (unlimited: boolean) => { asked.push(unlimited); return { kind: "ok", scope: "all", threads: rows }; }) as Promise<{ threads: { thread: string }[] }>)
						.then((listed) => [listed.threads.map((row) => row.thread), asked]);
				};
				deepStrictEqual(await list(), [[AGENT, "own", "own-2"], [true]]);
				deepStrictEqual(await list(2), [[AGENT, "own"], [true]]);
				const unread = await (scope(m, "agentThreadList")(store(["own"], true), AGENT, undefined, async () => ({ kind: "ok", scope: "all", threads: rows })) as Promise<unknown>);
				deepStrictEqual(unread, { kind: "ok", scope: "all", threads: [{ thread: AGENT }] });
				const failed = { kind: "error", error: { code: "device_unavailable" } };
				// An answer without a list is passed on as it is, a good one too.
				for (const answer of [failed, { kind: "ok", scope: "all" }]) strictEqual(await scope(m, "agentThreadList")(store([]), AGENT, undefined, async () => answer), answer);
			});
		},
	},
	{
		name: "a new thread starts on the creator's own model or one it may use; a reopened thread keeps its profile",
		async run(m) {
			await withRegistry(registry(), () => {
				const profile = (value: Loose, asked: Loose) => scope(m, "agentThreadProfile")(AGENT, value, asked);
				deepStrictEqual(profile({ name: "n" }, { thinkingLevel: "low" }), { thinkingLevel: "low", provider: "openai", modelId: "own" });
				deepStrictEqual(profile({ name: "n" }, { provider: "openai", modelId: "own" }), { provider: "openai", modelId: "own" });
				// Half a model is no model: the creator's own one is taken.
				for (const half of [{ provider: "x" }, { modelId: "y" }]) deepStrictEqual(profile({ name: "n" }, half), { provider: "openai", modelId: "own" });
				strictEqual(reason(profile({ name: "n" }, { provider: "openai", modelId: "higher" })), "agent_thread_model_outside_ceiling");
				const kept = { provider: "x", modelId: "y" };
				strictEqual(profile({ thread: "own" }, kept), kept);
			});
			await withRegistry(registry({ model: undefined }), () => {
				strictEqual(reason(scope(m, "agentThreadProfile")(AGENT, { name: "n" }, {})), "agent_thread_model_outside_ceiling");
			});
		},
	},
	{
		name: "a new thread takes its creator's authority on this device only; one that cannot be handed it, or does not confirm it, is refused",
		async run(m) {
			const authority = (thread: string | undefined, device?: string) => scope(m, "agentThreadAuthority")(AGENT, thread, device) as Promise<{ transfer?: { context: string } }>;
			const lineage = registry();
			await withRegistry(lineage, async () => {
				strictEqual((await authority("t-1")).transfer?.context, "one-time");
				strictEqual(reason(await authority("t-1", "elsewhere")), "agent_thread_device_refused");
				strictEqual(await scope(m, "agentThreadUnconfirmed")((await authority("t-2")).transfer, "t-2"), undefined);
				strictEqual((await authority(undefined)).transfer?.context, "one-time");
			});
			deepStrictEqual(lineage.asked, [["transfer", AGENT, "t-1"], ["transfer", AGENT, "t-2"], ["transfer", AGENT, "thread"]]);
			const silent = registry({ confirms: false });
			await withRegistry(silent, async () => {
				strictEqual(reason(await scope(m, "agentThreadUnconfirmed")((await authority("t-3")).transfer, "t-3")), "agent_thread_authority_unconfirmed");
			});
			deepStrictEqual(silent.asked, [["transfer", AGENT, "t-3"], ["close"]]);
			await withRegistry(registry({ transfer: async () => { throw new Error("channel down"); } }), async () => {
				const refused = await authority("t-4") as unknown as Refused;
				deepStrictEqual([reason(refused), refused.error?.message.includes("channel down")], ["agent_thread_authority_unavailable", true]);
			});
		},
	},
	{
		name: "any other caller is asked nothing: no refusal, no filter, no model change, no channel, and no store read",
		async run(m) {
			for (const lineage of [registry(), undefined]) {
				await withRegistry(lineage, async () => {
					const from = store(["own"]);
					const listed = { kind: "ok", threads: [{ thread: "main" }] };
					const profile = { provider: "x", modelId: "y" };
					deepStrictEqual([
						await scope(m, "agentThreadRefusal")(from, "main-1", "thread_restart", { thread: "any" }), await scope(m, "agentThreadNotOwned")(from, "main-1", "any"),
						scope(m, "agentThreadModelRefusal")("main-1", { provider: "x", id: "y" }), await scope(m, "agentThreadAuthority")("main-1", "t", "elsewhere"),
						await scope(m, "agentThreadUnconfirmed")(undefined, "t"),
					], [undefined, undefined, undefined, undefined, undefined]);
					strictEqual(await scope(m, "agentThreadList")(from, "main-1", 1, async (unlimited: boolean) => unlimited ? "unlimited" : listed), listed);
					strictEqual(scope(m, "agentThreadProfile")("main-1", { name: "n" }, profile), profile);
					deepStrictEqual([from.queries, lineage?.asked ?? []], [[], []]);
				});
			}
		},
	},
	{
		name: "the open context of a governed creator's thread carries the channel beside upstream's own fields",
		run(m) {
			const context = fn(m, OPENED, "openContext");
			deepStrictEqual(context(undefined, { thread: "a", device: "d" }, undefined, true, "one-time"),
				{ context: { approvals: "refuse", opened_by: JSON.stringify({ thread: "a", device: "d" }), zgw_child_authority: "one-time" } });
			deepStrictEqual(context(undefined, undefined, undefined, undefined, "one-time"), { context: { zgw_child_authority: "one-time" } });
		},
	},
	{
		name: "a model the caller may not use is refused before the switch is sent, the model matched after an engine refusal included",
		async run(m) {
			const refused = { kind: "error", error: { code: "scope_denied" } };
			const asked: Model[] = [];
			const only = (id: string) => ({ refusedModel: (model: Model) => { asked.push(model); return model.provider === id ? undefined : refused; } });
			const high = control(m, { provider: "openai", id: "gpt-x" }, { provider: "openai", id: "gpt-x" }, false);
			deepStrictEqual([await setModel(m, high, only("nobody")), high.switched], [refused, []]);
			const moved = control(m, { provider: "openai", id: "gpt-x" }, { provider: "azure", id: "gpt-x" }, true);
			deepStrictEqual([await setModel(m, moved, only("openai")), moved.switched], [refused, ["openai/gpt-x"]]);
			deepStrictEqual(asked, [{ provider: "openai", id: "gpt-x" }, { provider: "openai", id: "gpt-x" }, { provider: "azure", id: "gpt-x" }]);
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a create narrowed to one workspace is still refused as an argument error, and an open without a channel sends upstream's context",
		run(m) {
			deepStrictEqual((scope(m, "createScopeRefusal")() as Refused).error?.code, "invalid_arguments");
			const context = fn(m, OPENED, "openContext");
			deepStrictEqual(context(undefined, undefined), {});
			deepStrictEqual(context(["s"], undefined, { a: 1 }, true), { context: { approvals: "refuse", initial_skills: '["s"]', metadata: '{"a":1}' } });
		},
	},
	{
		name: "a switch no one refuses is sent once and answered from the thread's state",
		async run(m) {
			const thread = control(m, { provider: "openai", id: "gpt-x" }, { provider: "openai", id: "gpt-x" }, false);
			const answer = await setModel(m, thread, {}) as { kind: string; model_switch?: string };
			deepStrictEqual([answer.kind, answer.model_switch, thread.switched], ["ok", "applied", ["openai/gpt-x"]]);
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

/** The text between `from` and the next `until` after it; a missing marker fails. */
function between(text: string, from: string, until: string): string {
	const at = text.indexOf(from);
	ok(at >= 0, `missing: ${from}`);
	const end = text.indexOf(until, at + from.length);
	ok(end >= 0, `missing after ${from}: ${until}`);
	return text.slice(at, end);
}
/** Fails unless `parts` occur in `text` in this order. */
function inOrder(text: string, ...parts: string[]): void {
	let from = 0;
	for (const part of parts) {
		const at = text.indexOf(part, from);
		ok(at >= 0, `missing or out of order: ${part}`);
		from = at + part.length;
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "every session call is refused before a read, a receipt or a view, and every control and read checks the thread it resolved",
		run({ read, targets }) {
			deepStrictEqual([...targets].sort(), [SCOPE, SET_MODEL, OPENED, CREATE, LOCATE, HOST, LIVE, PORTS, EXECUTION, OPERATIONS, CONTROLS].sort());
			inOrder(between(read(EXECUTION), "  async function execute<", "const explicitKey ="),
				"if (parsed.kind === \"error\")", "if (operator === undefined) {", "await agentThreadRefusal(store, callerId, name, asked)", "if (outside !== undefined) return outside", "readReceipt(");
			inOrder(between(read(LOCATE), "export async function locateControl(", "\n}\n"),
				"if (resolved.kind === \"error\") return", "await agentThreadNotOwned(options.store, callerId, resolved.id)", "result: unacted(outside)", "createRelayControl(", "createLocalControl(");
			ok(read(OPERATIONS).includes("agentThreadList(store, callerId, args.limit, (unlimited) => {"));
			ok(read(CONTROLS).includes("refusedModel: (model) => agentThreadModelRefusal(callerId, model),"));
		},
	},
	{
		name: "a create takes the model rule first, then the channel, and records the thread or sends its prompt only after the thread confirmed",
		run({ read }) {
			const create = read(CREATE);
			inOrder(between(create, "export async function createThread(", "\n}\n"),
				"agentThreadProfile(callerId, value, asked.profile)", "plan.creates ? await agentThreadAuthority(callerId, createdId, plan.host.device) : undefined", "await plan.host.open(", "{ childAuthority: authority.context }",
				"await agentThreadUnconfirmed(authority, outcome.thread.thread_id)", "await recordThreadCreator(", "await firstPrompt(");
			inOrder(between(read(LIVE), "openSession: preparesMutation(async (params) => {", "...sessionMethods("), "metadata, name, childAuthority, ...openParams } = params", "openContext(initialSkills, openedBy, metadata, refuseApprovals, childAuthority)");
		},
	},
];

const PATCH = patchFile("omo", NAME);
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+function isThreadLineage(" },
	{ file: PATCH, anchor: "+function governing(" },
	{ file: PATCH, anchor: "+export async function agentThreadRefusal(", lines: 11 },
	{ file: PATCH, anchor: "+export async function agentThreadNotOwned(", lines: 10 },
	{ file: PATCH, anchor: "+export async function agentThreadList(", lines: 14 },
	{ file: PATCH, anchor: "+export function agentThreadModelRefusal(", lines: 6 },
	{ file: PATCH, anchor: "+export function agentThreadProfile(", lines: 21 },
	{ file: PATCH, anchor: "+export async function agentThreadAuthority(", lines: 14 },
	{ file: PATCH, anchor: "+export async function agentThreadUnconfirmed(", lines: 6 },
	{ file: PATCH, anchor: "+  if (childAuthority !== undefined) context[", lines: 1 },
	{ file: PATCH, anchor: "+  if (refused !== undefined) return refused", lines: 1 },
	{ file: PATCH, anchor: "+    if (refusedRematch !== undefined) return refusedRematch", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [];
