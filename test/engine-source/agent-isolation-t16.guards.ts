import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import { type Guard, type MutationOperator, type MutationRegion, RELATIONAL_FLIP } from "../fixtures/mutation.ts";

// Agent isolation todo 16, engine part: which threads a session the gateway governs may reach (itself and the ones it created), which
// models it may put them on, and which computers it may move to. The guards run the patched dispatch.ts and the patched
// relocate-session extension, which imports it. The thread tools that ask these functions are the omo part of the same patch.
const NAME = "agent-isolation-t16";
const BUILTIN = "packages/coding-agent/src/core/extensions/builtin";
const DISPATCH = `${BUILTIN}/permission-system/dispatch.ts`;
const RELOCATE = `${BUILTIN}/relocate-session/index.ts`;

type Loose = Record<string, unknown>;
type Model = { provider: string; id: string };
type Refusal = { code: string; message: string } | undefined;
interface Fences {
	threadRefusal(sessionId: string, tool: string, args: unknown, created: unknown): Refusal;
	threadOwned(sessionId: string, thread: unknown, created: unknown): boolean;
	threadModel(sessionId: string): Model | undefined;
	threadModelRefusal(sessionId: string, model: Model | undefined): Refusal;
}
interface Dispatch {
	registerExternalPermissionAuthority(session: object, authority: unknown): () => void;
	createPolicyPermissionAuthority(policy: unknown): unknown;
	registerAgentLineage(session: object, view: unknown): () => void;
	agentSelfThreadOwned(tool: string): boolean;
	agentRelocationAllowed(ctx: unknown, toolCallId: string, target: unknown): boolean;
}
interface Tool { readonly name: string; execute(...args: unknown[]): Promise<{ content: { text: string }[]; details: Loose }> }
export interface Modules {
	readonly dispatch: Loose;
	readonly relocate: (pi: unknown) => void;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const modules = await importPlaced(source, [DISPATCH, RELOCATE]);
	return { dispatch: modules[DISPATCH]!, relocate: modules[RELOCATE]!.default as Modules["relocate"], targets: source.targets };
}

const ADDED = ["agentSelfThreadOwned", "agentThreadOwned", "agentThreadRefusal", "agentThreadModel", "agentThreadModelRefusal", "agentToolGuard", "agentResourceAllowed", "agentRelocationAllowed"];
/** The patched exports; the engine without the patch has none of the todo 16 functions. */
function engine(m: Modules): Dispatch {
	for (const name of ADDED) ok(typeof m.dispatch[name] === "function", `engine source export missing: ${name}`);
	return m.dispatch as unknown as Dispatch;
}
/** What the thread tools ask, through the process-wide lineage registry as they do. */
function fences(m: Modules): Fences {
	engine(m);
	return Reflect.get(globalThis, Symbol.for("senpi.agentLineage")) as Fences;
}

const OWN: Model = { provider: "openai", id: "agent-model" };
const FALLBACK: Model = { provider: "openai", id: "agent-fallback" };
/** A live session, governed when `resources` (what its grants name) is given. */
function session(m: Modules, resources?: string[], models: Model[] = [OWN, FALLBACK]) {
	const e = m.dispatch as unknown as Dispatch;
	const id = `t16-${crypto.randomUUID()}`;
	const manager = { getSessionId: () => id };
	e.registerAgentLineage(manager, { models: () => models, skillBinding: () => undefined });
	if (resources !== undefined)
		e.registerExternalPermissionAuthority(manager, { describe: () => ({}), request: () => ({ requestId: "r" }), checkStart: () => ({ action: "allow" }), settle: () => undefined,
			checkResource: (call: { toolName: string }, resource: string) =>
				call.toolName === "relocate_session" && resources.includes(resource) ? { action: "allow" } : { action: "deny", reason: "scope_not_granted" } });
	return { id, ctx: { sessionManager: manager } };
}
const codeOf = (refusal: Refusal) => refusal?.code ?? null;

/** The relocation tools on an extension host whose app offers `targets` and accepts every move; `asked` lists the moves it was asked for. */
function relocationTools(m: Modules, targets: string[]) {
	const tools = new Map<string, Tool>();
	const asked: string[] = [];
	m.relocate({
		on: () => undefined, getActiveTools: () => [], setActiveTools: () => undefined, registerTool: (tool: Tool) => tools.set(tool.name, tool),
		session: {
			relocationOffered: () => true,
			relocationTargets: async () => ({ status: "listed", targets: targets.map((name) => ({ name, online: true })) }),
			requestRelocation: async ({ target }: { target: string }) => { asked.push(target); return { status: "scheduled", target, moveId: "m1" }; },
		},
	});
	const list = async (ctx: unknown) => (await tools.get("list_relocation_targets")!.execute("c1", {}, undefined, undefined, ctx)).details;
	const move = async (ctx: unknown, target: string) => (await tools.get("relocate_session")!.execute("c2", { target, reason: "r" }, undefined, undefined, ctx)).details;
	return { list, move, asked };
}
const names = (listed: Loose) => (listed.targets as { name: string }[]).map((target) => target.name);

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a governed session owns itself and exactly the threads the store records as created by it; a malformed record owns nothing",
		run(m) {
			const f = fences(m);
			const s = session(m, []);
			const owned = (thread: unknown, created: unknown) => f.threadOwned(s.id, thread, created);
			deepStrictEqual([owned(s.id, []), owned("own", ["own"]), owned("own", []), owned("own", undefined), owned("own", "own"), owned(7, [7])], [true, true, false, false, false, false]);
			deepStrictEqual([f.threadOwned(session(m).id, "anything", []), f.threadOwned("t16-unknown", "anything", [])], [true, true]);
		},
	},
	{
		name: "an entry of the agent's own session file that claims a thread grants nothing; only the store's record does",
		run(m) {
			const f = fences(m);
			const e = engine(m);
			const id = `t16-${crypto.randomUUID()}`;
			const claims = [{ type: "custom", customType: "zgw-agent-thread", data: { thread: "forged" } }];
			const manager = { getSessionId: () => id, getEntries: () => claims, getBranch: () => claims };
			e.registerAgentLineage(manager, { models: () => [OWN], skillBinding: () => undefined });
			e.registerExternalPermissionAuthority(manager, e.createPolicyPermissionAuthority({ revision: 1, grants: [], missing: "deny" }));
			deepStrictEqual([f.threadOwned(id, "forged", []), f.threadOwned(id, "own", ["own"])], [false, true]);
			for (const tool of ["thread_read", "thread_send", "thread_close"]) strictEqual(codeOf(f.threadRefusal(id, tool, { thread: "forged" }, ["own"])), "agent_thread_not_owned", tool);
		},
	},
	{
		name: "every tool that names a thread reaches only the caller itself or a created id; names, devices and fuzzy matches are refused",
		run(m) {
			const f = fences(m);
			const s = session(m, []);
			const r = (tool: string, args: unknown) => codeOf(f.threadRefusal(s.id, tool, args, ["own"]));
			for (const tool of ["thread_read", "thread_send", "thread_handoff", "thread_interrupt", "thread_retract", "thread_close", "thread_unload", "thread_rename", "thread_set_model",
				"thread_set_reasoning", "thread_archive"]) {
				const self = ["thread_close", "thread_unload", "thread_archive"].includes(tool) ? "agent_thread_self_refused" : null;
				deepStrictEqual([tool, r(tool, { thread: "own" }), r(tool, { thread: "self" }), r(tool, {}), r(tool, undefined), r(tool, { thread: s.id }), r(tool, { thread_id: "own" }),
					r(tool, { thread: "foreign" }), r(tool, { thread: "main" }), r(tool, { thread: 7 })],
					[tool, null, self, self, self, self, self, "agent_thread_not_owned", "agent_thread_not_owned", "agent_thread_not_owned"]);
			}
			deepStrictEqual([r("thread_read", { thread: "own", device: "elsewhere" }), r("thread_list", { device: "elsewhere" }), r("thread_create", { name: "n", device: "elsewhere" })],
				["agent_thread_device_refused", "agent_thread_device_refused", "agent_thread_device_refused"]);
			deepStrictEqual([r("thread_handoff", { thread: "own", match: "fuzzy" }), r("thread_handoff", { thread: "own", match: "exact" })], ["agent_thread_not_owned", null]);
			strictEqual(codeOf(f.threadRefusal(s.id, "thread_close", { thread: s.id }, [s.id])), "agent_thread_self_refused");
			strictEqual(codeOf(f.threadRefusal(s.id, "thread_read", { thread: "own" }, undefined)), "agent_thread_not_owned");
		},
	},
	{
		name: "a create opens or forks only owned threads, a list is allowed, and a thread tool the fence does not know, a restart included, is refused",
		run(m) {
			const f = fences(m);
			const s = session(m, []);
			const r = (tool: string, args: unknown) => codeOf(f.threadRefusal(s.id, tool, args, ["own"]));
			deepStrictEqual([r("thread_create", { name: "n" }), r("thread_create", { thread: "own" }), r("thread_create", { fork_from: "self" }), r("thread_list", { all_scope: true })], [null, null, null, null]);
			deepStrictEqual([r("thread_create", { thread: "foreign" }), r("thread_create", { fork_from: "foreign" }), r("thread_create", { thread: "own", fork_from: "foreign" })],
				["agent_thread_not_owned", "agent_thread_not_owned", "agent_thread_not_owned"]);
			deepStrictEqual([r("thread_restart", { thread: "own" }), r("thread_answer", {}), r("thread_added_later", { thread: "own" })],
				["agent_thread_tool_refused", "agent_thread_tool_refused", "agent_thread_tool_refused"]);
		},
	},
	{
		name: "a session no authority governs is never refused a thread, a tool or a model",
		run(m) {
			const f = fences(m);
			for (const id of [session(m).id, "t16-unknown"]) {
				deepStrictEqual([f.threadRefusal(id, "thread_restart", { thread: "foreign", device: "d" }, []), f.threadModel(id), f.threadModelRefusal(id, { provider: "x", id: "y" })],
					[undefined, undefined, undefined]);
			}
		},
	},
	{
		name: "the agent's own session is never one it may close, unload or archive (operator decision 3755c9bf)",
		run(m) {
			const e = engine(m);
			deepStrictEqual(["thread_close", "thread_unload", "thread_archive", "thread_rename", "thread_read", "thread_send", "thread_set_model"].map((tool) => e.agentSelfThreadOwned(tool)),
				[false, false, false, true, true, true, true]);
		},
	},
	{
		name: "a governed caller's threads start on its own model and stay inside its model and allowed fallbacks",
		run(m) {
			const f = fences(m);
			const s = session(m, []);
			deepStrictEqual(f.threadModel(s.id), OWN);
			deepStrictEqual([OWN, FALLBACK, { provider: "openai", id: "other" }, { provider: "anthropic", id: "agent-model" }, undefined].map((model) => codeOf(f.threadModelRefusal(s.id, model))),
				[null, null, "agent_thread_model_outside_ceiling", "agent_thread_model_outside_ceiling", "agent_thread_model_outside_ceiling"]);
			strictEqual(f.threadModel(session(m, [], []).id), undefined);
		},
	},
	{
		name: "a governed session may move only to a computer its relocate_session grant names; without a session nothing is fenced",
		run(m) {
			const e = engine(m);
			const named = session(m, ["relocation:dest"]);
			deepStrictEqual([e.agentRelocationAllowed(named.ctx, "c1", "dest"), e.agentRelocationAllowed(named.ctx, "c1", "other"), e.agentRelocationAllowed(session(m, []).ctx, "c1", "dest"),
				e.agentRelocationAllowed(session(m).ctx, "c1", "anywhere"), e.agentRelocationAllowed(undefined, "c1", "anywhere")], [true, false, false, true, true]);
		},
	},
	{
		name: "under a real policy a relocate_session grant that names no computer allows none, and a target that is no name is refused",
		run(m) {
			const e = engine(m);
			const under = (...grants: unknown[]) => {
				const { ctx } = session(m);
				e.registerExternalPermissionAuthority(ctx.sessionManager, e.createPolicyPermissionAuthority({ revision: 1, grants, missing: "deny" }));
				return (target: unknown) => e.agentRelocationAllowed(ctx, "c1", target);
			};
			const named = under({ toolName: "relocate_session", resources: ["relocation:dest"] });
			deepStrictEqual(["dest", "other", 7, undefined, ""].map(named), [true, false, false, false, false]);
			deepStrictEqual([under({ toolName: "relocate_session", resources: [] })("dest"), under()("dest")], [false, false]);
		},
	},
	{
		name: "the relocation tools show a governed session only granted computers, and the app is never asked to move it to another",
		async run(m) {
			engine(m);
			const { list, move, asked } = relocationTools(m, ["dest", "other"]);
			const { ctx } = session(m, ["relocation:dest"]);
			deepStrictEqual(names(await list(ctx)), ["dest"]);
			const refused = await move(ctx, "other");
			deepStrictEqual([refused.status, refused.reason, asked], ["refused", "agent_relocation_target_not_granted", []]);
			deepStrictEqual([(await move(ctx, "dest")).status, asked], ["scheduled", ["dest"]]);
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a session no authority governs lists every offered computer and moves to any of them",
		async run(m) {
			const { list, move, asked } = relocationTools(m, ["dest", "other"]);
			const { ctx } = session(m);
			deepStrictEqual(names(await list(ctx)), ["dest", "other"]);
			deepStrictEqual([(await move(ctx, "other")).status, asked], ["scheduled", ["other"]]);
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes the permission dispatch and the relocation extension only",
		run({ targets }) {
			deepStrictEqual([...targets].sort(), [DISPATCH, RELOCATE].sort());
		},
	},
];

const PATCH = patchFile("senpi", NAME);
/** Todos 8 and 16 use the same two functions; the earlier patch adds them. */
const GUARD_PATCH = patchFile("senpi", "agent-isolation-t08");
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+function agentThreadSession(" },
	{ file: PATCH, anchor: "+export function agentSelfThreadOwned(" },
	{ file: PATCH, anchor: "+export function agentThreadOwned(" },
	{ file: PATCH, anchor: "+export function agentThreadRefusal(" },
	{ file: PATCH, anchor: "+export function agentThreadModel(" },
	{ file: PATCH, anchor: "+export function agentThreadModelRefusal(" },
	{ file: GUARD_PATCH, anchor: "+export function agentToolGuard(" },
	{ file: GUARD_PATCH, anchor: "+export function agentResourceAllowed(" },
	{ file: PATCH, anchor: "+export function agentRelocationAllowed(" },
	{ file: PATCH, anchor: "+\t\t\tconst result: RelocationTargetsResult =", lines: 4 },
	{ file: PATCH, anchor: "+\t\t\tif (!agentRelocationAllowed(ctx, toolCallId, params.target)) {", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [RELATIONAL_FLIP];
