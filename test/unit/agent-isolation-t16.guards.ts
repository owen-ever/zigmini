import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type * as ApplyPatch from "../../src/engine/apply-patch.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { buildEngineTree, GUARD_TEMPS, LINKED, load, PATCHED, type Modules } from "./agent-isolation-t13.guards.ts";
import { bindCalls, load as loadHubModules, withHub, type Call } from "./agent-isolation-t02.guards.ts";
import { meta, setup } from "./agent-tool-adapters.guards.ts";

// Guards for plan agent-isolation-review-20261114 todo 16 (thread tools and relocation of a registered agent limited to what it owns; a
// thread's model inside the agent's model and allowed fallbacks). ENGINE_GUARDS run the t16 patch bytes without a process: the dispatch.js
// section through the todo 13 loader, the omo.js helper (zgwT16, one self-contained hunk) evaluated from the patch line, each omo.js wiring
// line and the omo-thread-client.js line evaluated whole inside a small completion with stubs, and the relocate-session extension imported
// from a tree the todo 13 builder applies the candidate patches to. The store worker hunk (one read query, no operator a mutant changes) is
// covered by the real-engine contract. No guard starts a process.
export { GUARD_TEMPS, load };

const ADAPTERS = "host/omo-bridge/agent-tool-adapters.ts";
const CATALOG = "src/agent/tool-catalog.ts";
const PATCH = "host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch";
const RELOCATE = "@code-yeongyu/senpi/dist/core/extensions/builtin/relocate-session/index.js";
const HELPER_LINE = "+var zgwT16=";

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: ADAPTERS, anchor: "\tprivate ownedSession(" },
	{ file: ADAPTERS, anchor: "\tprivate ownedThread(" },
	{ file: ADAPTERS, anchor: "\tprivate modelCeiling(" },
	{ file: ADAPTERS, anchor: "\t\t\tcase \"owned_session\": {", lines: 8 },
	{ file: ADAPTERS, anchor: "\t\t\tcase \"relocation_target\":", lines: 4 },
	{ file: ADAPTERS, anchor: "\t\t// Todo 16: a thread control's `session:` resource", lines: 2 },
	{ file: CATALOG, anchor: "const adapterReadyOf = ", lines: 2 },
];
/** F1b/F1c/F14/F15: the Hub's identity claim, admission, their calls around the open, and the recovery (killed by HUB_GUARDS). */
export const HUB_MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: "export function claimAgentSessionIdentity(" },
	{ file: "src/hub.ts", anchor: "export function admitAgentSessionIdentity(" },
	{ file: "src/hub.ts", anchor: "\t\tconst identity = managed && !resumed ? claimAgentSessionIdentity(", lines: 1 },
	{ file: "src/hub.ts", anchor: "\t\t\t\tconst refusal = managed && reported !== null ? admitAgentSessionIdentity(", lines: 2 },
	{ file: "src/hub.ts", anchor: "\tprivate unrecordedAgentFile(conv: ConversationInfo): boolean {" },
	{ file: "src/hub.ts", anchor: "\t\t\tif (this.unrecordedAgentFile(conv) || (from !== null && rt.identityRefused === from))", lines: 1 },
	{ file: "src/hub.ts", anchor: "\t\t\t\t\trt.identityRefused = sessionPath;", lines: 1 },
	{ file: "src/hub.ts", anchor: "\t\t\t\tif (error instanceof Error && (error.message === AGENT_SESSION_IDENTITY_MISMATCH", lines: 3 },
];
export const ENGINE_MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+function agentThreadSession(sessionId) {" },
	{ file: PATCH, anchor: "+export function agentSelfThreadOwned(toolName) {" },
	{ file: PATCH, anchor: "+const createdSet = ", lines: 1 },
	{ file: PATCH, anchor: "+export function agentThreadOwned(sessionId, threadId, created) {" },
	{ file: PATCH, anchor: "+export function agentThreadRefusal(sessionId, toolName, args, created) {" },
	{ file: PATCH, anchor: "+export function agentThreadModel(sessionId) {" },
	{ file: PATCH, anchor: "+export function agentThreadModelRefusal(sessionId, model) {" },
	{ file: PATCH, anchor: "+export async function agentThreadBindingRefusal(sessionId, bindingId, list) {" },
	{ file: PATCH, anchor: "+export function agentThreadList(sessionId, result, created) {" },
	{ file: PATCH, anchor: "+export function agentRelocationAllowed(ctx, toolCallId, target) {" },
	// omo.js: the helper every thread tool hunk calls (one minified line); relocate-session/index.js: its two tool bodies.
	{ file: PATCH, anchor: HELPER_LINE, lines: 1 },
	{ file: PATCH, anchor: "+            const offered = await pi.session.relocationTargets(signal);", lines: 5 },
	{ file: PATCH, anchor: "+            if (!agentRelocationAllowed(ctx, _toolCallId, params.target)) {", lines: 4 },
	// omo.js wiring hunks and the omo-thread-client.js hunk (each one '+' line), evaluated whole by the wiring guards below.
	...["+v=CP(OP[e],i);if(", "+execute:(e,n,r,i,o)=>h(\"thread_list\"", "+async function obe(", "+:\"not_live\"===o.kind?l_e:", "+if(\"match\"!==l.kind)return l;",
		"+if(n.model.provider===l.model.provider", "+}(n,e.remote?.permissionPreset", "+else{let zgwD=", "+if(void 0===n)throw t;g=n}}", "+let s=o?.sessionManager",
		"+o(\"thread_report\",", "+o(\"thread_outbox\",", "+o(\"thread_outbox_ack\",", "+void 0===t?{}:{context:{...n.context"].map((anchor) => ({ file: PATCH, anchor, lines: 1 })),
];

type Model = { provider: string; id: string };
type Refusal = { code: string; message: string } | undefined;
type Entry = { type: string; customType: string; data: unknown };
type Page = { kind: string; bindings?: { binding_id: string }[]; next_cursor?: string | null };
type Json = Record<string, unknown>;
interface EngineT16 {
	registerExternalPermissionAuthority(session: object, authority: unknown): () => void;
	createPolicyPermissionAuthority(policy: unknown): unknown;
	registerAgentLineage(session: object, view: { models: () => Model[]; skillBinding: () => undefined }): () => void;
	agentSelfThreadOwned(toolName: string): boolean;
	agentThreadOwned(sessionId: string, threadId: unknown, created: unknown): boolean;
	agentThreadRefusal(sessionId: string, toolName: string, args: Json, created: unknown): Refusal;
	agentThreadModel(sessionId: string): Model | undefined;
	agentThreadModelRefusal(sessionId: string, model: Model): Refusal;
	agentThreadBindingRefusal(sessionId: string, bindingId: string, list: (query: Json) => Promise<Page>): Promise<Refusal>;
	agentThreadList(sessionId: string, result: unknown, created: unknown): unknown;
	agentRelocationAllowed(ctx: unknown, toolCallId: string, target: unknown): boolean;
}
interface Lineage {
	threadRefusal(sessionId: string, toolName: string, args: Json, created: unknown): Refusal;
	threadOwned(sessionId: string, threadId: unknown, created: unknown): boolean;
	threadModel(sessionId: string): Model | undefined;
	threadModelRefusal(sessionId: string, model: Model): Refusal;
	transfer: unknown;
	governed: unknown;
}
type Fail = (code: string, message: string, next: string, details?: Json) => Json;
interface Helper {
	refusal(store: unknown, fail: Fail, caller: string, tool: string, args: Json): Promise<Json | undefined>;
	resolved(store: unknown, fail: Fail, caller: string, id: string): Promise<Json | undefined>;
	list(store: unknown, caller: string, result: unknown): Promise<unknown>;
	model(fail: Fail, caller: string, model: Model): Json | undefined;
	profile(fail: Fail, caller: string, args: Json, profile: Json): { profile?: Json; refusal?: Json };
	device(fail: Fail, caller: string, creates: boolean, device: unknown): Json | undefined;
	transfer(fail: Fail, caller: string, creates: boolean, id: unknown): Promise<{ transfer?: unknown; refusal?: Json }>;
	confirmed(fail: Fail, transfer: unknown, opened: unknown): Promise<Json | undefined>;
	binding(fail: Fail, caller: string, id: string, list: (query: Json) => Promise<Page>, next: string): Promise<Json | undefined>;
}

const engine = async (m: Modules) => await m.engine() as unknown as EngineT16;
const lineage = () => (globalThis as unknown as Record<symbol, Lineage>)[Symbol.for("senpi.agentLineage")]!;
const MODELS: Model[] = [{ provider: "openai", id: "agent-model" }, { provider: "openai", id: "agent-fallback" }];
let sequence = 0;
/** A session manager with its own entries, registered for lineage; governed when `grants` is given (a pushed policy). */
function session(e: EngineT16, grants?: unknown[]) {
	const id = `t16-guard-${++sequence}-${crypto.randomUUID()}`;
	const entries: Entry[] = [];
	const manager = { getSessionId: () => id, getEntries: () => entries, appendCustomEntry: (customType: string, data: unknown) => { entries.push({ type: "custom", customType, data }); } };
	e.registerAgentLineage(manager, { models: () => MODELS, skillBinding: () => undefined });
	if (grants !== undefined) e.registerExternalPermissionAuthority(manager, e.createPolicyPermissionAuthority({ revision: 1, grants, missing: "deny" }));
	return { id, manager, entries };
}
const codeOf = (refusal: Refusal) => refusal?.code ?? null;
/** The thread error builder's shape (omo.js LP): a refusal is scope_denied with the reason in details. */
const fail: Fail = (code, message, next, details) => ({ kind: "error", error: { code, message, next_action: next, ...(details === undefined ? {} : { details }) } });
const reason = (value: unknown) => ((((value as Json | undefined)?.error as Json | undefined)?.details as Json | undefined)?.reason ?? null);
/** The omo.js helper exactly as the patch line (possibly a mutant) defines it, evaluated on its own. */
function helper(m: Modules): Helper {
	const line = readFileSync(join(m.root, PATCH), "utf8").split("\n").find((entry) => entry.startsWith(HELPER_LINE));
	if (line === undefined) throw new Error("t16_helper_line_missing");
	const code = line.slice(1, line.indexOf("function _be(e){"));
	return new Function(`${code}\nreturn zgwT16;`)() as Helper;
}
/** A thread store whose creation record lists `created` for `creator`; `queries` counts the lookups. */
function store(creator: string, created: string[], options: { fails?: boolean; malformed?: boolean } = {}) {
	const queries: Json[] = [];
	return { queries, threadCreationsOf: async (query: Json) => {
		queries.push(query);
		if (options.fails) throw new Error("store_locked");
		if (options.malformed) return { rows: created };
		return query.creator_durable_id === creator ? created : [];
	} };
}
let relocateModule: Promise<{ default: (pi: unknown) => void }> | undefined;
/** relocate-session/index.js of the candidate patches (t16 included), next to their dispatch.js, typebox and the types it imports. */
const relocate = (m: Modules) => relocateModule ??= (async () => {
	const applier = await import(join(m.root, "src/engine/apply-patch.ts")) as typeof ApplyPatch;
	const tree = buildEngineTree(m.root, applier, [...PATCHED, RELOCATE], [...LINKED, "@code-yeongyu/senpi/dist/core/extensions/session-control-types.js", "typebox"], "node_modules");
	return await import(join(tree, RELOCATE)) as { default: (pi: unknown) => void };
})();
/** The relocate tools registered on a fake extension host whose app offers `targets` and accepts every move. */
async function relocationTools(m: Modules, targets: string[]) {
	const tools = new Map<string, { execute: (...args: unknown[]) => Promise<{ details: Json }> }>();
	const asked: string[] = [];
	const pi = { on: () => undefined, getActiveTools: () => [], setActiveTools: () => undefined, registerTool: (tool: { name: string; execute: (...args: unknown[]) => Promise<{ details: Json }> }) => tools.set(tool.name, tool),
		session: { relocationOffered: () => true, relocationTargets: async () => ({ status: "listed", targets: targets.map((name) => ({ name, online: true })) }),
			requestRelocation: async (request: { target: string }) => { asked.push(request.target); return { status: "scheduled", target: request.target, moveId: "m1" }; } } };
	(await relocate(m)).default(pi);
	return { tools, asked };
}

/** The '+' line (possibly a mutant) the patch puts in place of the stock text `minus`, without its marker. */
function wired(m: Modules, minus: string): string {
	const lines = readFileSync(join(m.root, PATCH), "utf8").split("\n");
	const at = lines.indexOf(`-${minus}`);
	if (at < 0 || !lines[at + 1]?.startsWith("+")) throw new Error(`t16_wiring_missing:${minus.slice(0, 40)}`);
	return lines[at + 1]!.slice(1);
}
const AsyncFunction = (async () => undefined).constructor as new (...args: string[]) => (...args: unknown[]) => Promise<unknown>;
/** Runs one wiring line inside `body` (its completion to a function body) with `stubs` as the names it uses. */
const evaluate = (body: string, stubs: Record<string, unknown>) => new AsyncFunction(...Object.keys(stubs), body)(...Object.values(stubs));
/** A recording stub: each call's arguments go to `calls`; it returns `value()`. */
function recorder(value: () => unknown) {
	const calls: unknown[][] = [];
	return { calls, fn: (...args: unknown[]) => { calls.push(args); return value(); } };
}
const rejection = async (run: Promise<unknown>) => { try { await run; return "resolved"; } catch (error) { return error; } };

export const ENGINE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "T16 ownership: a governed session owns itself and the threads the store records as created by it; its session file grants nothing", run: async (m) => {
		const e = await engine(m);
		const s = session(e, []);
		const plain = session(e);
		s.entries.push({ type: "custom", customType: "zgw-agent-thread", data: { thread: "t16-forged" } });
		deepStrictEqual([e.agentThreadOwned(s.id, s.id, []), e.agentThreadOwned(s.id, "t16-own", ["t16-own"]), e.agentThreadOwned(s.id, "t16-forged", []),
			e.agentThreadOwned(s.id, "t16-own", []), e.agentThreadOwned(s.id, "t16-own", undefined), e.agentThreadOwned(s.id, "t16-own", "t16-own"), e.agentThreadOwned(s.id, 7, [7])],
			[true, true, false, false, false, false, false]);
		deepStrictEqual([e.agentThreadOwned(plain.id, "anything", []), e.agentThreadOwned("t16-unknown-session", "anything", [])], [true, true]);
		deepStrictEqual([lineage().threadOwned(s.id, "t16-forged", []), lineage().threadOwned(s.id, "t16-own", ["t16-own"])], [false, true]);
	} },
	{ name: "T16 refusal: answers, devices, fuzzy names and every target that is neither self nor a created id are refused before anything runs", run: async (m) => {
		const e = await engine(m);
		const s = session(e, []);
		s.entries.push({ type: "custom", customType: "zgw-agent-thread", data: { thread: "t16-forged" } });
		const created = ["t16-own"];
		const r = (tool: string, args: Json) => codeOf(e.agentThreadRefusal(s.id, tool, args, created));
		deepStrictEqual([r("thread_answer", { binding_id: "b" }), r("thread_read", { thread: "t16-own", device: "elsewhere" }), r("thread_handoff", { thread: "t16-own", match: "fuzzy" })],
			["agent_thread_answer_refused", "agent_thread_device_refused", "agent_thread_not_owned"]);
		for (const tool of ["thread_read", "thread_send", "thread_handoff", "thread_interrupt", "thread_close", "thread_rename", "thread_set_model", "thread_set_reasoning", "thread_archive"]) {
			// Operator decision 3755c9bf: close and archive reach only created threads; the agent's own session is refused with its own code.
			const self = tool === "thread_close" || tool === "thread_archive" ? "agent_thread_self_refused" : null;
			deepStrictEqual([tool, r(tool, { thread: "t16-own" }), r(tool, { thread: "self" }), r(tool, {}), r(tool, { thread: s.id }), r(tool, { thread: "t16-foreign" }), r(tool, { thread: "main" }),
				r(tool, { thread: "t16-forged" })], [tool, null, self, self, self, "agent_thread_not_owned", "agent_thread_not_owned", "agent_thread_not_owned"]);
		}
		deepStrictEqual([codeOf(e.agentThreadRefusal(s.id, "thread_close", { thread: "self" }, [s.id])), codeOf(e.agentThreadRefusal(s.id, "thread_archive", { thread: s.id }, [s.id]))],
			["agent_thread_self_refused", "agent_thread_self_refused"]);
		deepStrictEqual([r("thread_create", { name: "n" }), r("thread_create", { thread: "t16-own" }), r("thread_create", { thread: "t16-foreign" }), r("thread_create", { fork_from: "t16-foreign" }),
			r("thread_create", { thread: "t16-own", fork_from: "t16-foreign" }), r("thread_list", { all_scope: true }), r("thread_report", { text: "x" }), r("thread_outbox", { binding_id: "b" })],
			[null, null, "agent_thread_not_owned", "agent_thread_not_owned", "agent_thread_not_owned", null, null, null]);
		deepStrictEqual(codeOf(e.agentThreadRefusal(s.id, "thread_read", { thread: "t16-own" }, undefined)), "agent_thread_not_owned");
		const plain = session(e);
		deepStrictEqual([codeOf(e.agentThreadRefusal(plain.id, "thread_answer", {}, [])), codeOf(e.agentThreadRefusal(plain.id, "thread_read", { thread: "t16-foreign", device: "d" }, []))], [null, null]);
		strictEqual(codeOf(lineage().threadRefusal(s.id, "thread_read", { thread: "t16-foreign" }, created)), "agent_thread_not_owned");
	} },
	{ name: "T16 self decision point (operator decision 3755c9bf): the agent never closes or archives its own session; every other thread tool may act on it", run: async (m) => {
		const e = await engine(m);
		deepStrictEqual(["thread_close", "thread_archive", "thread_rename", "thread_read", "thread_send", "thread_set_model"].map((tool) => e.agentSelfThreadOwned(tool)),
			[false, false, true, true, true, true]);
	} },
	{ name: "T16 model ceiling: a governed caller's threads start on its own model and stay inside its model and allowed fallbacks", run: async (m) => {
		const e = await engine(m);
		const s = session(e, []);
		deepStrictEqual(e.agentThreadModel(s.id), MODELS[0]);
		deepStrictEqual([MODELS[0]!, MODELS[1]!, { provider: "openai", id: "other" }, { provider: "anthropic", id: "agent-model" }].map((model) => codeOf(e.agentThreadModelRefusal(s.id, model))),
			[null, null, "agent_thread_model_outside_ceiling", "agent_thread_model_outside_ceiling"]);
		const plain = session(e);
		deepStrictEqual([e.agentThreadModel(plain.id), codeOf(e.agentThreadModelRefusal(plain.id, { provider: "x", id: "y" }))], [undefined, null]);
		deepStrictEqual([lineage().threadModel(s.id), codeOf(lineage().threadModelRefusal(s.id, { provider: "openai", id: "other" }))], [MODELS[0], "agent_thread_model_outside_ceiling"]);
	} },
	{ name: "T16 bindings: a governed caller reads or acknowledges only a binding listed for its own session; a failed lookup refuses", run: async (m) => {
		const e = await engine(m);
		const s = session(e, []);
		const queries: Json[] = [];
		const pages = (...list: Page[]) => async (query: Json) => { queries.push(query); return list.shift() ?? { kind: "ok", bindings: [] }; };
		strictEqual(codeOf(await e.agentThreadBindingRefusal(s.id, "b-2", pages({ kind: "ok", bindings: [{ binding_id: "b-1" }], next_cursor: "c1" }, { kind: "ok", bindings: [{ binding_id: "b-2" }], next_cursor: null }))), null);
		deepStrictEqual(queries, [{ filter: { session_durable_id: s.id }, limit: 200 }, { filter: { session_durable_id: s.id }, limit: 200, cursor: "c1" }]);
		strictEqual(codeOf(await e.agentThreadBindingRefusal(s.id, "b-9", pages({ kind: "ok", bindings: [{ binding_id: "b-1" }], next_cursor: null }))), "agent_thread_binding_not_owned");
		strictEqual(codeOf(await e.agentThreadBindingRefusal(s.id, "b-1", pages({ kind: "error" }))), "agent_thread_binding_not_owned");
		strictEqual(codeOf(await e.agentThreadBindingRefusal(s.id, "b-1", pages({ kind: "error", bindings: [{ binding_id: "b-1" }] }))), "agent_thread_binding_not_owned");
		strictEqual(codeOf(await e.agentThreadBindingRefusal(s.id, "b-1", pages({ kind: "ok", bindings: "b-1" as unknown as [] }))), "agent_thread_binding_not_owned");
		strictEqual(codeOf(await e.agentThreadBindingRefusal(s.id, "b-1", async () => { throw new Error("store_down"); })), "agent_thread_binding_unknown");
		const plain = session(e);
		let asked = 0;
		strictEqual(codeOf(await e.agentThreadBindingRefusal(plain.id, "b-1", async () => { asked++; return { kind: "ok", bindings: [] }; })), null);
		strictEqual(asked, 0);
	} },
	{ name: "T16 list: a governed caller's thread list keeps only itself and the threads it created; other results and ungoverned callers are unchanged", run: async (m) => {
		const e = await engine(m);
		const s = session(e, []);
		const listed = { kind: "ok", scope: "all", threads: [{ thread: s.id }, { thread: "t16-own" }, { thread: "t16-main" }, {}] };
		deepStrictEqual(e.agentThreadList(s.id, listed, ["t16-own"]), { kind: "ok", scope: "all", threads: [{ thread: s.id }, { thread: "t16-own" }] });
		deepStrictEqual(e.agentThreadList(s.id, listed, undefined), { kind: "ok", scope: "all", threads: [{ thread: s.id }] });
		const failed = { kind: "error", threads: [{ thread: "t16-main" }] };
		strictEqual(e.agentThreadList(s.id, failed, ["t16-main"]), failed);
		strictEqual(e.agentThreadList(session(e).id, listed, []), listed);
	} },
	{ name: "T16 relocation: a governed session moves only to a destination its relocate_session grant names; an ungoverned one is unchanged", run: async (m) => {
		const e = await engine(m);
		const named = session(e, [{ toolName: "relocate_session", resources: ["relocation:t16-dest"] }]);
		const unnamed = session(e, [{ toolName: "relocate_session", resources: [] }]);
		const none = session(e, []);
		const ctx = (s: { manager: object }) => ({ sessionManager: s.manager });
		deepStrictEqual([e.agentRelocationAllowed(ctx(named), "c1", "t16-dest"), e.agentRelocationAllowed(ctx(named), "c1", "t16-other"), e.agentRelocationAllowed(ctx(named), "c1", 7),
			e.agentRelocationAllowed(ctx(unnamed), "c1", "t16-dest"), e.agentRelocationAllowed(ctx(none), "c1", "t16-dest"), e.agentRelocationAllowed(ctx(session(e)), "c1", "anywhere"),
			e.agentRelocationAllowed(undefined, "c1", "anywhere")], [true, false, false, false, false, true, true]);
	} },
	{ name: "T16 omo.js helper: ownership comes from the store's creation record of the caller; refusals are scope_denied with the reason", run: async (m) => {
		const e = await engine(m);
		const h = helper(m);
		const s = session(e, []);
		s.entries.push({ type: "custom", customType: "zgw-agent-thread", data: { thread: "t16-forged" } });
		const st = store(s.id, ["t16-own"]);
		deepStrictEqual([await h.refusal(st, fail, s.id, "thread_read", { thread: "t16-own" }), reason(await h.refusal(st, fail, s.id, "thread_read", { thread: "t16-forged" })),
			reason(await h.refusal(st, fail, s.id, "thread_answer", {})), ((await h.refusal(st, fail, s.id, "thread_read", { thread: "main" }))?.error as Json)?.code],
			[undefined, "agent_thread_not_owned", "agent_thread_answer_refused", "scope_denied"]);
		deepStrictEqual(st.queries.at(-1), { creator_durable_id: s.id });
		deepStrictEqual([await h.resolved(st, fail, s.id, "t16-own"), await h.resolved(st, fail, s.id, s.id), reason(await h.resolved(st, fail, s.id, "t16-forged"))],
			[undefined, undefined, "agent_thread_not_owned"]);
		const listed = { kind: "ok", threads: [{ thread: s.id }, { thread: "t16-own" }, { thread: "t16-forged" }] };
		deepStrictEqual(await h.list(st, s.id, listed), { kind: "ok", threads: [{ thread: s.id }, { thread: "t16-own" }] });
		// A store that fails or answers malformed grants nothing created.
		deepStrictEqual([reason(await h.refusal(store(s.id, ["t16-own"], { fails: true }), fail, s.id, "thread_read", { thread: "t16-own" })),
			reason(await h.refusal(store(s.id, ["t16-own"], { malformed: true }), fail, s.id, "thread_read", { thread: "t16-own" }))], ["agent_thread_not_owned", "agent_thread_not_owned"]);
		const plain = session(e);
		const asked = store(plain.id, []);
		deepStrictEqual([await h.refusal(asked, fail, plain.id, "thread_answer", {}), await h.resolved(asked, fail, plain.id, "anything"), await h.list(asked, plain.id, listed), asked.queries.length],
			[undefined, undefined, listed, 0]);
	} },
	{ name: "T16 omo.js helper: models, create profile, devices, the authority hand-over and bindings", run: async (m) => {
		const e = await engine(m);
		const h = helper(m);
		const s = session(e, []);
		const plain = session(e);
		deepStrictEqual([h.model(fail, s.id, MODELS[1]!), reason(h.model(fail, s.id, { provider: "openai", id: "other" })), h.model(fail, plain.id, { provider: "x", id: "y" })],
			[undefined, "agent_thread_model_outside_ceiling", undefined]);
		deepStrictEqual(h.profile(fail, s.id, { name: "n" }, { thinkingLevel: "low" }), { profile: { thinkingLevel: "low", provider: "openai", modelId: "agent-model" } });
		deepStrictEqual(h.profile(fail, s.id, { name: "n" }, { provider: "openai", modelId: "agent-fallback" }), { profile: { provider: "openai", modelId: "agent-fallback" } });
		strictEqual(reason(h.profile(fail, s.id, { name: "n" }, { provider: "openai", modelId: "other" }).refusal), "agent_thread_model_outside_ceiling");
		deepStrictEqual([h.profile(fail, s.id, { thread: "t16-own" }, { provider: "x", modelId: "y" }), h.profile(fail, plain.id, { name: "n" }, { provider: "x", modelId: "y" })],
			[{ profile: { provider: "x", modelId: "y" } }, { profile: { provider: "x", modelId: "y" } }]);
		deepStrictEqual([reason(h.device(fail, s.id, true, "elsewhere")), h.device(fail, s.id, true, undefined), h.device(fail, s.id, false, "elsewhere"), h.device(fail, plain.id, true, "elsewhere")],
			["agent_thread_device_refused", undefined, undefined, undefined]);
		const l = lineage();
		const original = l.transfer;
		const calls: unknown[][] = [];
		let closed = 0;
		const link = (ok: boolean) => ({ context: "ctx", confirmed: async () => ok, close: () => { closed++; } });
		try {
			l.transfer = async (...args: unknown[]) => { calls.push(args); return link(true); };
			deepStrictEqual([await h.transfer(fail, s.id, false, "d1"), await h.transfer(fail, plain.id, true, "d1"), calls.length], [{}, {}, 0]);
			strictEqual(((await h.transfer(fail, s.id, true, "d1")).transfer as { context: string }).context, "ctx");
			await h.transfer(fail, s.id, true, undefined);
			deepStrictEqual(calls, [[s.id, "d1"], [s.id, "thread"]]);
			l.transfer = async () => { throw new Error("channel_down"); };
			const refused = await h.transfer(fail, s.id, true, "d1");
			deepStrictEqual([reason(refused.refusal), String(((refused.refusal?.error as Json)?.message)).includes("channel_down"), refused.transfer], ["agent_thread_authority_unavailable", true, undefined]);
		} finally {
			l.transfer = original;
		}
		deepStrictEqual([await h.confirmed(fail, undefined, {}), await h.confirmed(fail, link(true), {}), closed], [undefined, undefined, 0]);
		strictEqual(reason(await h.confirmed(fail, link(false), { thread: { thread_id: "t1" } })), "agent_thread_authority_unconfirmed");
		strictEqual(closed, 1);
		const own = async () => ({ kind: "ok", bindings: [{ binding_id: "b-own" }] });
		deepStrictEqual([await h.binding(fail, s.id, "b-own", own, "next"), reason(await h.binding(fail, s.id, "b-other", own, "next")),
			(((await h.binding(fail, s.id, "b-other", own, "t16-next")) as Json).error as Json).next_action], [undefined, "agent_thread_binding_not_owned", "t16-next"]);
	} },
	{ name: "T16 omo.js wiring: thread tool calls (receipt and exec path), resolving a thread and the list pass the caller to the helper; a refusal returns before the stock call", run: async (m) => {
		const FP = (value: unknown) => ({ fp: value });
		for (const [minus, body, callerStubs] of [
			[`v=CP(OP[e],i);if("error"===v.kind)return FP(v);let y,w=v.value,`, (line: string) => `let v;${line}_z=0;return {ran:w};`, { t: { store: "S" }, LP: "LP", g: "caller" }],
			[`let s=o?.sessionManager?.getSessionId?.()??t.callerSessionId(),l=CP(OP[e],i);if("error"===l.kind)return FP(l);`, (line: string) => `${line}return {ran:l.value};`,
				{ o: { sessionManager: { getSessionId: () => "caller" } }, t: { store: "S", callerSessionId: () => "other" }, r: "LP" }],
		] as const) {
			const line = wired(m, minus);
			const call = async (checked: unknown, refusal: unknown) => {
				const helper = recorder(() => refusal);
				const result = await evaluate(body(line), { CP: () => checked, OP: {}, e: "thread_read", i: "args", FP, zgwT16: { refusal: async (...args: unknown[]) => helper.fn(...args) }, ...callerStubs });
				return [result, helper.calls];
			};
			deepStrictEqual(await call({ kind: "error" }, "R"), [{ fp: { kind: "error" } }, []]);
			deepStrictEqual(await call({ kind: "ok", value: "V" }, undefined), [{ ran: "V" }, [["S", "LP", "caller", "thread_read", "V"]]]);
			deepStrictEqual((await call({ kind: "ok", value: "V" }, "R"))[0], { fp: "R" });
		}
		const exec = wired(m, `let s=o?.sessionManager?.getSessionId?.()??t.callerSessionId(),l=CP(OP[e],i);if("error"===l.kind)return FP(l);`);
		const seen: unknown[] = [];
		await evaluate(`${exec}return 0;`, { o: undefined, t: { store: "S", callerSessionId: () => "fallback" }, CP: () => ({ kind: "ok", value: "V" }), OP: {}, e: "x", i: "a", FP, r: "LP",
			zgwT16: { refusal: async (...args: unknown[]) => { seen.push(args[2]); return undefined; } } });
		deepStrictEqual(seen, ["fallback"]);
		// obe resolves a thread for read/send/...: an ok entry the helper refuses becomes that error; the stock lookup is unchanged.
		const obe = wired(m, `async function obe(e,t,n,r,i){let o=ST(HP(e,t,n,!0)),a=await QP(e,o,n,i,r,"exact",!0);`);
		const resolve = async (found: unknown, refusal: unknown) => {
			const lookups = recorder(() => found);
			const helper = recorder(() => refusal);
			const fn = await evaluate(`${obe}return {through:a}}return obe;`, { ST: (x: unknown) => ({ st: x }), HP: (...args: unknown[]) => ({ hp: args }), QP: async (...args: unknown[]) => lookups.fn(...args),
				zgwT16: { resolved: async (...args: unknown[]) => helper.fn(...args) }, LP: "LP" }) as (...args: unknown[]) => Promise<unknown>;
			return [await fn({ store: "S" }, "T", "N", "R", "caller"), lookups.calls, helper.calls];
		};
		const entry = { kind: "ok", entry: { thread_id: "thr" } };
		deepStrictEqual(await resolve(entry, undefined), [{ through: entry }, [[{ store: "S" }, { st: { hp: [{ store: "S" }, "T", "N", true] } }, "N", "caller", "R", "exact", true]],
			[["S", "LP", "caller", "thr"]]]);
		deepStrictEqual((await resolve(entry, "RO"))[0], { kind: "error", result: "RO" });
		deepStrictEqual(await resolve({ kind: "not_found" }, "RO"), [{ through: { kind: "not_found" } }, [[{ store: "S" }, { st: { hp: [{ store: "S" }, "T", "N", true] } }, "N", "caller", "R", "exact", true]], []]);
		const list = wired(m, `execute:(e,n,r,i,o)=>h("thread_list",e,n,o,async(e,n)=>await(async(...e)=>await(await LC()).listAcross(...e))(t.remote,vbe(t,e,n.all_scope,n.state),!0===n.all_scope,n.state))}`);
		const listed = async (args: Json) => {
			const execute = await evaluate(`return {${list}.execute;`, { h: (_name: string, e: unknown, n: unknown, _o: unknown, fn: (...a: unknown[]) => unknown) => fn(e, n, undefined, "caller"),
				LC: async () => ({ listAcross: async (...across: unknown[]) => ({ kind: "ok", across }) }), vbe: (_t: unknown, _e: unknown, all: unknown) => `scope:${String(all)}`,
				zgwT16: { list: async (store: unknown, caller: unknown, result: unknown) => ({ store, caller, result }) }, t: { store: "S", remote: "R" } }) as (...a: unknown[]) => Promise<unknown>;
			return await execute("tc", args, undefined, undefined, undefined);
		};
		deepStrictEqual(await listed({ all_scope: true, state: "live" }), { store: "S", caller: "caller", result: { kind: "ok", across: ["R", "scope:true", true, "live"] } });
		deepStrictEqual(await listed({}), { store: "S", caller: "caller", result: { kind: "ok", across: ["R", "scope:undefined", false, undefined] } });
	} },
	{ name: "T16 omo.js wiring: a model change and a new thread's profile, device, authority hand-over and confirmation go through the helper before the stock call", run: async (m) => {
		const live = wired(m, `:"not_live"===o.kind?l_e:await d_e(o.control,n.model,n.provider)}`);
		const route = (o: Json) => evaluate(`return "error"===o.kind?o.result${live.slice(0, -1)};`, { o, l_e: "NOT_LIVE", d_e: async (...de: unknown[]) => ({ de }), n: { model: "m", provider: "p" }, i: "caller" });
		deepStrictEqual([await route({ kind: "not_live" }), await route({ kind: "live", control: "C" })], ["NOT_LIVE", { de: ["C", "m", "p", "caller"] }]);
		const first = wired(m, `if("match"!==l.kind)return l;try{i=await e.setModel(l.model.provider,l.model.id)}`);
		const model = { provider: "p", id: "id" };
		const setFirst = async (l: Json, refusal: unknown) => {
			const helper = recorder(() => refusal);
			const sets = recorder(() => "SET");
			const result = await evaluate(`let i;${first}catch(x){throw x}return {set:i};`, { l, zgwT16: { model: helper.fn }, LP: "LP", zgwC: "caller", e: { setModel: async (...a: unknown[]) => sets.fn(...a) } });
			return [result, helper.calls, sets.calls];
		};
		deepStrictEqual(await setFirst({ kind: "ambiguous" }, undefined), [{ kind: "ambiguous" }, [], []]);
		deepStrictEqual(await setFirst({ kind: "match", model }, "RM"), ["RM", [["LP", "caller", model]], []]);
		deepStrictEqual(await setFirst({ kind: "match", model }, undefined), [{ set: "SET" }, [["LP", "caller", model]], [["p", "id"]]]);
		const fallback = wired(m, `if(n.model.provider===l.model.provider&&n.model.id===l.model.id)throw t;i=await e.setModel(n.model.provider,n.model.id)}`);
		const failure = new Error("t16-first-failed");
		const setFallback = (next: Json, refusal: unknown) => evaluate(`let i;try{throw failure}catch(t){${fallback}return {set:i};`, { n: { model: next }, l: { model },
			failure, zgwT16: { model: () => refusal }, LP: "LP", zgwC: "caller", e: { setModel: async (p: string, id: string) => `${p}/${id}` } });
		deepStrictEqual([await rejection(setFallback(model, undefined)), await setFallback({ provider: "p", id: "other" }, undefined), await setFallback({ provider: "q", id: "id" }, undefined),
			await setFallback({ provider: "q", id: "id" }, "RN")], [failure, { set: "p/other" }, { set: "q/id" }, "RN"]);
		const profile = wired(m, `}(n,e.remote?.permissionPreset?.());if("kind"in l)return l;`);
		const create = async (picked: Json, answer: Json) => {
			const helper = recorder(() => answer);
			const pick = recorder(() => picked);
			const result = await evaluate(`let l=function(a,b){return pick(a,b)${profile}return {l,zgwX};`, { pick: pick.fn, n: { name: "n" }, e: { remote: { permissionPreset: () => "preset" } },
				zgwT16: { profile: helper.fn }, LP: "LP", o: "caller" });
			return [result, helper.calls, pick.calls];
		};
		deepStrictEqual((await create({ kind: "error" }, {}))[0], { kind: "error" });
		deepStrictEqual((await create({ profile: "P0", x: 1 }, { refusal: "RP" }))[0], "RP");
		deepStrictEqual(await create({ profile: "P0", x: 1 }, { profile: "P1" }), [{ l: { profile: "P1", x: 1 }, zgwX: {} }, [["LP", "caller", { name: "n" }, "P0"]], [[{ name: "n" }, "preset"]]]);
		const open = wired(m, `else try{g=await f.host.open({...f.request,`);
		const opening = async (device: unknown, transfer: Json) => {
			const opened = recorder(() => "OPENED");
			const handed = recorder(() => transfer);
			const result = await evaluate(`let g,zgwX={};if(skip)g="skipped";${open}tail:1})}catch(x){throw x}}return {g,zgwX};`, { skip: false,
				zgwT16: { device: () => device, transfer: async (...a: unknown[]) => handed.fn(...a) }, LP: "LP", o: "caller", h: "id",
				f: { creates: true, request: { a: 1 }, host: { device: "D", open: async (...a: unknown[]) => opened.fn(...a) } } });
			return [result, handed.calls, opened.calls];
		};
		deepStrictEqual(await opening("RD", {}), ["RD", [], []]);
		deepStrictEqual(await opening(undefined, { refusal: "RT" }), ["RT", [["LP", "caller", true, "id"]], []]);
		const link = { context: "C" };
		deepStrictEqual(await opening(undefined, { transfer: link }), [{ g: "OPENED", zgwX: { transfer: link } }, [["LP", "caller", true, "id"]], [[{ a: 1, context: { zgw_child_authority: "C" }, tail: 1 }]]]);
		deepStrictEqual((await opening(undefined, {}))[2], [[{ a: 1, tail: 1 }]]);
		const confirm = wired(m, `if(void 0===n)throw t;g=n}if("error"===g.kind)return g;c=g.thread;`);
		const confirming = async (opened: unknown, answer: unknown) => {
			let closed = 0;
			const transfer = { close: () => { closed++; } };
			const helper = recorder(() => answer);
			const result = await rejection(evaluate(`let g,c;{try{throw failure}catch(t){let n=fallback;${confirm}return {c};`, { failure, fallback: opened, zgwX: { transfer },
				zgwT16: { confirmed: async (...a: unknown[]) => helper.fn(...a) }, LP: "LP" }));
			return [result, closed, helper.calls.map((call) => [call[0], call[1] === transfer, call[2]])];
		};
		deepStrictEqual(await confirming(undefined, undefined), [failure, 0, []]);
		deepStrictEqual(await confirming({ kind: "error" }, undefined), ["resolved", 1, []]);
		const thread = { kind: "ok", thread: "T" };
		deepStrictEqual(await confirming(thread, "RC"), ["resolved", 0, [["LP", true, thread]]]);
		const confirmedResult = await evaluate(`let g,c;{try{throw failure}catch(t){let n=fallback;${confirm}return {c};`, { failure, fallback: thread, zgwX: {}, zgwT16: { confirmed: async () => undefined }, LP: "LP" });
		const refusedResult = await evaluate(`let g,c;{try{throw failure}catch(t){let n=fallback;${confirm}return {c};`, { failure, fallback: { kind: "error", why: "E" }, zgwX: {}, zgwT16: { confirmed: async () => "RC" }, LP: "LP" });
		const unconfirmed = await evaluate(`let g,c;{try{throw failure}catch(t){let n=fallback;${confirm}return {c};`, { failure, fallback: thread, zgwX: {}, zgwT16: { confirmed: async () => "RC" }, LP: "LP" });
		deepStrictEqual([confirmedResult, refusedResult, unconfirmed], [{ c: "T" }, { kind: "error", why: "E" }, "RC"]);
	} },
	{ name: "T16 omo.js wiring: report, outbox and ack check the caller's binding first; nothing is read or acknowledged after a refusal", run: async (m) => {
		const handler = async (minus: string, tail: string, value: Json, refusal: unknown) => {
			const helper = recorder(() => refusal);
			const stock = recorder(() => "STOCK");
			const [, fn] = await evaluate(`let handler;const o=(name,fn)=>{handler=[name,fn]};${wired(m, minus)}${tail}return handler;`, { zgwT16: { binding: async (...a: unknown[]) => helper.fn(...a) },
				r: "LP", n: { bindings: "B", outbox: async (...a: unknown[]) => stock.fn(...a), ack: async (...a: unknown[]) => stock.fn(...a) } }) as [string, (input: Json) => Promise<unknown>];
			const result = await fn({ value, callerId: "caller", key: "k" });
			return [result, helper.calls.map((call) => call.slice(0, 4)), stock.calls];
		};
		const report = `o("thread_report",async({value:e,callerId:o,key:a})=>{let s=e;`;
		deepStrictEqual(await handler(report, "return {reported:s}});", { text: "x" }, "RB"), [{ reported: { text: "x" } }, [], []]);
		deepStrictEqual(await handler(report, "return {reported:s}});", { binding_id: "b" }, "RB"), ["RB", [["LP", "caller", "b", "B"]], []]);
		deepStrictEqual((await handler(report, "return {reported:s}});", { binding_id: "b" }, undefined))[0], { reported: { binding_id: "b" } });
		for (const minus of [`o("thread_outbox",async({value:e})=>{let t=e;return await n.outbox(`, `o("thread_outbox_ack",async({value:e})=>{let t=e;return await n.ack(`]) {
			deepStrictEqual(await handler(minus, "t)});", { binding_id: "b" }, "RB"), ["RB", [["LP", "caller", "b", "B"]], []]);
			deepStrictEqual(await handler(minus, "t)});", { binding_id: "b" }, undefined), ["STOCK", [["LP", "caller", "b", "B"]], [[{ binding_id: "b" }]]]);
		}
	} },
	{ name: "T16 thread client: the authority hand-over context survives next to the initial-skills context", run: (m) => {
		const line = wired(m, `void 0===t?{}:{context:{[xe]:JSON.stringify(t)}}`);
		const context = (t: unknown, n: Json) => new Function("t", "n", "xe", `return ${line};`)(t, n, "K") as Json;
		deepStrictEqual([context(undefined, { context: { zgw_child_authority: "A" } }), context({ s: 1 }, { context: { zgw_child_authority: "A" } }), context({ s: 1 }, {})],
			[{}, { context: { zgw_child_authority: "A", K: "{\"s\":1}" } }, { context: { K: "{\"s\":1}" } }]);
	} },
	{ name: "T16 relocate-session: a governed session lists and moves only to granted destinations; the app is never asked about another", run: async (m) => {
		const e = await engine(m);
		const named = session(e, [{ toolName: "relocate_session", resources: ["relocation:t16-dest"] }, { toolName: "list_relocation_targets", resources: [] }]);
		const { tools, asked } = await relocationTools(m, ["t16-dest", "t16-other"]);
		const ctx = { sessionManager: named.manager };
		const list = await tools.get("list_relocation_targets")!.execute("c1", {}, undefined, undefined, ctx);
		deepStrictEqual((list.details.targets as { name: string }[]).map((target) => target.name), ["t16-dest"]);
		const other = await tools.get("relocate_session")!.execute("c2", { target: "t16-other", reason: "r" }, undefined, undefined, ctx);
		const dest = await tools.get("relocate_session")!.execute("c3", { target: "t16-dest", reason: "r" }, undefined, undefined, ctx);
		deepStrictEqual([other.details.status, other.details.reason, dest.details.status, asked], ["refused", "agent_relocation_target_not_granted", "scheduled", ["t16-dest"]]);
		const plain = { sessionManager: session(e).manager };
		const open = await tools.get("list_relocation_targets")!.execute("c4", {}, undefined, undefined, plain);
		deepStrictEqual((open.details.targets as { name: string }[]).map((target) => target.name), ["t16-dest", "t16-other"]);
		strictEqual((await tools.get("relocate_session")!.execute("c5", { target: "t16-other", reason: "r" }, undefined, undefined, plain)).details.status, "scheduled");
	} },
];

const HUB_CAPABILITIES = { capabilities: ["multi_session", "agent_tool_authority_binding"] };
export const HUB_GUARDS: readonly Guard<Modules>[] = [
	{ name: "T16 Hub identity (F14, F15): a new file gets the id the Hub chose and recorded before the open; a file planted in that gap, an edited file and a pre-change file are refused; a rotation recovers without opening the refused file", run: async (m) => {
		const modules = await loadHubModules(join(m.root, "src"), m.root);
		const mismatch = "Error: agent_session_identity_mismatch", unrecorded = "Error: agent_session_identity_unrecorded";
		let handles = 0, plant: { path: string; id: string } | null = null;
		const recordAtOpen: unknown[] = [];
		let hub: Parameters<Parameters<typeof withHub>[3]>[0] | undefined;
		/** The engine's open: an existing file keeps its header id; a new one is created with the requested durableSessionId. */
		const engineOpen = (params: Record<string, unknown>) => {
			const path = String(params.sessionPath);
			recordAtOpen.push(hub?.store.getLedger(hub.convId)?.durableId ?? null);
			if (plant?.path === path) writeFileSync(path, `${JSON.stringify({ id: plant.id })}\n`);
			plant = null;
			if (!existsSync(path)) {
				mkdirSync(dirname(path), { recursive: true });
				writeFileSync(path, `${JSON.stringify({ id: typeof params.durableSessionId === "string" ? params.durableSessionId : `engine-${handles}` })}\n`);
			}
			return { sessionId: `rpc-${++handles}`, state: { sessionId: (JSON.parse(readFileSync(path, "utf8")) as { id: string }).id } };
		};
		await withHub(modules, HUB_CAPABILITIES, () => ({}), async (h) => {
			hub = h;
			const opens = () => h.calls.filter((call) => call.type === "open_session");
			const attempt = async (convId: string) => {
				await h.hub.onOmoStatus("disconnected");
				await h.hub.onOmoStatus("ready");
				const from = h.calls.length;
				const out = await h.hub.commands(convId).then(() => "opened", (error: unknown) => String(error));
				const calls = h.calls.slice(from);
				return [out, bindCalls(calls).length, calls.filter((call) => call.type === "close_session").length];
			};
			// No ledger row exists: the first open asks the engine to create the session with the id the Hub recorded just before.
			strictEqual(h.store.getLedger(h.convId), null);
			await h.hub.commands(h.convId);
			const first = opens()[0]!.params;
			const path = String(first.sessionPath);
			deepStrictEqual([typeof first.durableSessionId, recordAtOpen[0], h.store.getLedger(h.convId)?.durableId, h.store.getLedger(h.convId)?.sessionPath === path, bindCalls(h.calls).length],
				["string", first.durableSessionId, first.durableSessionId, true, 1]);
			deepStrictEqual(await attempt(h.convId), ["opened", 1, 0]);
			// A rotation's new file, with a copy of another session's file planted between the Hub's check and the engine's open: refused.
			const rotated = join(dirname(path), "t16-rotated.jsonl");
			h.store.setThread(h.convId, rotated);
			plant = { path: rotated, id: "durable-x" };
			deepStrictEqual(await attempt(h.convId), [mismatch, 0, 1]);
			const claimed = h.store.getLedger(h.convId);
			deepStrictEqual([claimed?.sessionPath === rotated, typeof claimed?.durableId, claimed?.durableId === "durable-x"], [true, "string", false]);
			const refusals = (code: string) => h.store.eventsAfter(h.convId, 0).filter((event) => event.type === "error" && (event.data as { code?: string }).code === code);
			ok(String((refusals("agent_session_identity_mismatch")[0]?.data as { message?: string })?.message).includes("another identity"));
			// Recovery: the rotation starts a new file without opening the refused one again; the planted id never becomes an identity.
			const opened = opens().length;
			await h.hub.rotateSession(h.convId, "manual");
			deepStrictEqual([opens().length, h.store.getConversation(h.convId)?.threadId === rotated, existsSync(rotated)], [opened, false, true]);
			deepStrictEqual(await attempt(h.convId), ["opened", 1, 0]);
			ok(h.store.getLedger(h.convId)?.durableId !== "durable-x");
			// A file from before the check (it exists, no identity record): refused as unrecorded, with a message saying so.
			const old = join(dirname(path), "t16-pre-change.jsonl");
			writeFileSync(old, `${JSON.stringify({ id: "durable-old" })}\n`);
			h.store.setThread(h.convId, old);
			deepStrictEqual(await attempt(h.convId), [unrecorded, 0, 1]);
			ok(String((refusals("agent_session_identity_unrecorded")[0]?.data as { message?: string })?.message).includes("no identity record"));
			// Its recovery never opens the old file: one open of it (the refused one) before and after the rotation.
			const oldOpens = () => opens().filter((call) => call.params.sessionPath === old).length;
			await h.hub.rotateSession(h.convId, "manual");
			deepStrictEqual([oldOpens(), h.store.getConversation(h.convId)?.threadId === old], [1, false]);
			deepStrictEqual(await attempt(h.convId), ["opened", 1, 0]);
			deepStrictEqual([oldOpens(), h.store.getLedger(h.convId)?.durableId === "durable-old"], [1, false]);
			// An ordinary conversation (main, work) is not checked: no chosen id, no record, its open is unchanged.
			const main = h.hub.createConversation("Main");
			writeFileSync(join(dirname(path), `zgw-${main.id}.jsonl`), `${JSON.stringify({ id: "durable-main" })}\n`);
			deepStrictEqual(await attempt(main.id), ["opened", 0, 0]);
			deepStrictEqual([opens().at(-1)?.params.durableSessionId, h.store.getLedger(main.id)], [undefined, null]);
		}, engineOpen);
	} },
	{ name: "T16 Hub recovery (F15): an unrecorded file is retired without any open; a mismatched one through its refused open; a genuine file and other failures are never retired", run: async (m) => {
		const modules = await loadHubModules(join(m.root, "src"), m.root);
		/** The engine's open over real files: an existing file keeps its id; a new one takes the requested durableSessionId. */
		let handles = 0;
		const fileEngine = (params: Record<string, unknown>) => {
			const path = String(params.sessionPath);
			if (!existsSync(path)) {
				mkdirSync(dirname(path), { recursive: true });
				writeFileSync(path, `${JSON.stringify({ id: typeof params.durableSessionId === "string" ? params.durableSessionId : `engine-${handles}` })}\n`);
			}
			return { sessionId: `rpc-${++handles}`, state: { sessionId: (JSON.parse(readFileSync(path, "utf8")) as { id: string }).id } };
		};
		const opensOf = (calls: Call[], path: string) => calls.filter((call) => call.type === "open_session" && call.params.sessionPath === path).length;
		const sessionDir = (h: { hub: unknown }) => (h.hub as { options: { sessionDir: string } }).options.sessionDir;
		const reconnect = async (h: { hub: { onOmoStatus(status: "ready" | "disconnected"): Promise<unknown> } }) => { await h.hub.onOmoStatus("disconnected"); await h.hub.onOmoStatus("ready"); };
		// Unrecorded (a file from before the check), never opened by this gateway: the rotation retires it with no open at all.
		await withHub(modules, HUB_CAPABILITIES, () => ({}), async (h) => {
			const old = join(sessionDir(h), "t16-pre-change.jsonl");
			mkdirSync(dirname(old), { recursive: true });
			writeFileSync(old, `${JSON.stringify({ id: "durable-old" })}\n`);
			h.store.setThread(h.convId, old);
			await h.hub.rotateSession(h.convId, "manual");
			deepStrictEqual([opensOf(h.calls, old), h.store.getConversation(h.convId)?.threadId === old], [0, false]);
			await h.hub.commands(h.convId);
			deepStrictEqual([opensOf(h.calls, old), bindCalls(h.calls).length, h.store.getLedger(h.convId)?.durableId === "durable-old"], [0, 1, false]);
		}, fileEngine);
		// Mismatch found by the rotation's own open (no earlier refusal known): refused, then retired; the tampered id gains nothing.
		await withHub(modules, HUB_CAPABILITIES, () => ({}), async (h) => {
			await h.hub.commands(h.convId);
			const path = String(h.store.getConversation(h.convId)?.threadId);
			writeFileSync(path, `${JSON.stringify({ id: "durable-x" })}\n`);
			await reconnect(h);
			await h.hub.rotateSession(h.convId, "manual");
			deepStrictEqual([opensOf(h.calls, path), h.store.getConversation(h.convId)?.threadId === path, h.store.getLedger(h.convId)?.durableId === "durable-x"], [2, false, false]);
		}, fileEngine);
		// A genuine file: the identity recovery never retires it (this scripted engine is not ready to rotate, so the rotation fails as before).
		await withHub(modules, HUB_CAPABILITIES, () => ({}), async (h) => {
			await h.hub.commands(h.convId);
			const path = String(h.store.getConversation(h.convId)?.threadId);
			await reconnect(h);
			const out = await h.hub.rotateSession(h.convId, "manual").then(() => "rotated", (error: unknown) => String(error));
			deepStrictEqual([out.startsWith("Error: session_ownership_unknown"), h.store.getConversation(h.convId)?.threadId === path], [true, true]);
			// Its next file chosen but not created yet (the record still names the old one): opened and created, never retired.
			const next = join(dirname(path), "t16-next.jsonl");
			h.store.setThread(h.convId, next);
			await reconnect(h);
			const nextOut = await h.hub.rotateSession(h.convId, "manual").then(() => "rotated", (error: unknown) => String(error));
			deepStrictEqual([nextOut.startsWith("Error: session_ownership_unknown"), h.store.getConversation(h.convId)?.threadId === next, opensOf(h.calls, next)], [true, true, 1]);
			// An ordinary conversation (main, work) with a file and no record is never retired by the identity recovery.
			const main = h.hub.createConversation("Main");
			const mainFile = join(dirname(path), "t16-main.jsonl");
			writeFileSync(mainFile, `${JSON.stringify({ id: "durable-main" })}\n`);
			h.store.setThread(main.id, mainFile);
			const mainOut = await h.hub.rotateSession(main.id, "manual").then(() => "rotated", (error: unknown) => String(error));
			deepStrictEqual([mainOut.startsWith("Error: session_ownership_unknown"), h.store.getConversation(main.id)?.threadId === mainFile], [true, true]);
		}, fileEngine);
		// Another failure of the rotation's open is reported, never turned into a retirement.
		await withHub(modules, { capabilities: ["multi_session"] }, () => ({}), async (h) => {
			const before = h.store.getConversation(h.convId)?.threadId ?? null;
			const out = await h.hub.rotateSession(h.convId, "manual").then(() => "rotated", (error: unknown) => String(error));
			deepStrictEqual([out, h.store.getConversation(h.convId)?.threadId ?? null], ["Error: agent_authority_unsupported", before]);
		}, fileEngine);
	} },
	{ name: "T16 Hub identity (F14, F15): the recorded id is the one the gateway chose; admission names unrecorded and mismatched files apart", run: async (m) => {
		const { hub } = await (await loadHubModules(join(m.root, "src"), m.root)).hub();
		const rows = new Map<string, { sessionPath: string; durableId: string }>();
		const store = { getLedger: (conv: string) => rows.get(conv) ?? null,
			rebuildLedger: (conv: string, sessionPath: string, durableId: string) => { rows.set(conv, { sessionPath, durableId }); } } as never;
		const admit = (conv: string, path: string, id: string) => hub.admitAgentSessionIdentity(store, conv, path, id);
		const U = "agent_session_identity_unrecorded", M = "agent_session_identity_mismatch";
		deepStrictEqual(admit("c-a", "/s/a.jsonl", "id-a"), U);
		const id = hub.claimAgentSessionIdentity(store, "c-a", "/s/a.jsonl");
		ok(/^[0-9a-f-]{36}$/.test(id));
		// The same file keeps the id already chosen for it (a reopen before the engine wrote it, an attach to its live session).
		strictEqual(hub.claimAgentSessionIdentity(store, "c-a", "/s/a.jsonl"), id);
		deepStrictEqual([rows.get("c-a"), admit("c-a", "/s/a.jsonl", id), admit("c-a", "/s/a.jsonl", "id-planted"), admit("c-a", "/s/other.jsonl", id), admit("c-b", "/s/a.jsonl", id)],
			[{ sessionPath: "/s/a.jsonl", durableId: id }, null, M, U, U]);
		const next = hub.claimAgentSessionIdentity(store, "c-a", "/s/a2.jsonl");
		deepStrictEqual([next === id, admit("c-a", "/s/a.jsonl", id), admit("c-a", "/s/a2.jsonl", id), admit("c-a", "/s/a2.jsonl", next)], [false, U, M, null]);
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "T16 adapters: thread controls reach self and owned sessions only, close and archive never the agent itself, and a grant naming no session covers them", run: (m) => {
		const s = setup(m);
		const why = (outcome: { decision: string; reason?: string; resources?: readonly string[] }) => outcome.decision === "allow" ? `allow:${outcome.resources?.join(",")}` : outcome.reason;
		for (const name of ["thread_close", "thread_archive", "thread_rename", "thread_read"]) {
			const ctx = s.ctx([s.grant(meta(name), ["control_owned"], [])]);
			const call = (args: Record<string, unknown>) => why(s.adapters.authorize(ctx, { tool: meta(name), operation: "control_owned", args }));
			// Operator decision 3755c9bf: close and archive refuse the agent's own session (omitted, "self" or its id); rename may act on it.
			const closing = name === "thread_close" || name === "thread_archive";
			const self = closing ? "self_refused" : `allow:session:${ctx.sessionId}`;
			// F10: close and archive read only `thread`, as the engine does; a `thread_id` alone names nothing, so the target is the agent itself.
			deepStrictEqual([name, call({}), call({ thread: "self" }), call({ thread: "thr-1" }), call({ thread_id: "thr-1" }), call({ thread: "thr-2" }), call({ thread: ctx.sessionId }),
				call({ thread: "main" })], [name, name === "thread_read" ? "invalid_target" : self, self, "allow:session:thr-1",
				closing ? "self_refused" : "allow:session:thr-1", "not_owned", self, "not_owned"]);
		}
		const list = s.ctx([s.grant(meta("thread_list"), ["control_owned"], [])]);
		strictEqual(why(s.adapters.authorize(list, { tool: meta("thread_list"), operation: "control_owned", args: { all_scope: true } })), "allow:session:thread_list");
		const answer = s.ctx([s.grant(meta("thread_answer"), ["control_owned"], [])]);
		strictEqual(why(s.adapters.authorize(answer, { tool: meta("thread_answer"), operation: "control_owned", args: { thread: "self" } })), "user_answer_proxy");
		const scoped = s.ctx([s.grant(meta("thread_read"), ["control_owned"], ["session:thr-1"])]);
		strictEqual(why(s.adapters.authorize(scoped, { tool: meta("thread_read"), operation: "control_owned", args: { thread: "self" } })), "scope_not_granted");
	} },
	{ name: "T16 adapters: thread_set_model and a thread_create model must be one of the agent's own models; without them in context they are refused", run: (m) => {
		const s = setup(m);
		const models = ["openai/agent-model", "openai/agent-fallback"];
		const why = (outcome: { decision: string; reason?: string }) => outcome.decision === "allow" ? "allow" : outcome.reason;
		const set = (ctx: ReturnType<typeof s.ctx>, model: unknown) => why(s.adapters.authorize(ctx, { tool: meta("thread_set_model"), operation: "control_owned", args: { thread: "self", model } }));
		const create = (ctx: ReturnType<typeof s.ctx>, args: Record<string, unknown>) => why(s.adapters.authorize(ctx, { tool: meta("thread_create"), operation: "control_owned", args }));
		const withModels = { ...s.ctx([s.grant(meta("thread_set_model"), ["control_owned"], []), s.grant(meta("thread_create"), ["control_owned"], [])]), models };
		const without = s.ctx([s.grant(meta("thread_set_model"), ["control_owned"], []), s.grant(meta("thread_create"), ["control_owned"], [])]);
		deepStrictEqual([set(withModels, "openai/agent-fallback"), set(withModels, "openai/other"), set(withModels, "agent-model"), set(without, "openai/agent-model")],
			["allow", "model_outside_ceiling", "model_outside_ceiling", "model_outside_ceiling"]);
		deepStrictEqual([create(withModels, { name: "n" }), create(withModels, { name: "n", model: "openai/agent-model" }), create(withModels, { name: "n", model: "openai/other" }),
			create(without, { name: "n" }), create(withModels, { thread: "thr-2" }), create(withModels, { thread: "thr-1" })],
			["allow", "allow", "model_outside_ceiling", "allow", "not_owned", "allow"]);
	} },
	{ name: "T16 adapters: relocation lists without a scope and moves only to a destination the grant names", run: (m) => {
		const s = setup(m);
		const why = (outcome: { decision: string; reason?: string; resources?: readonly string[] }) => outcome.decision === "allow" ? `allow:${outcome.resources?.join(",")}` : outcome.reason;
		const move = (resources: string[], target: unknown) => why(s.adapters.authorize(s.ctx([s.grant(meta("relocate_session"), ["relocate"], resources)]),
			{ tool: meta("relocate_session"), operation: "relocate", args: { target, reason: "r" } }));
		deepStrictEqual([move(["relocation:t16-dest"], "t16-dest"), move(["relocation:t16-dest"], "t16-other"), move([], "t16-dest"), move(["relocation:t16-dest"], undefined)],
			["allow:relocation:t16-dest", "scope_not_granted", "scope_not_granted", "invalid_target"]);
		strictEqual(why(s.adapters.authorize(s.ctx([s.grant(meta("list_relocation_targets"), ["relocate"], [])]), { tool: meta("list_relocation_targets"), operation: "relocate", args: {} })), "allow:");
	} },
	{ name: "T16 catalog: thread_close, thread_archive and the relocation tools have their adapter and reach the engine policy", run: (m) => {
		const c = m.catalog;
		const rows = c.toolContract().filter((row) => ["thread_close", "thread_archive", "list_relocation_targets", "relocate_session", "computer", "thread_bind"].includes(row.name));
		deepStrictEqual(Object.fromEntries(rows.map((row) => [row.name, row.adapterReady])),
			{ thread_close: true, thread_archive: true, list_relocation_targets: true, relocate_session: true, computer: false, thread_bind: false });
		const key = (name: string) => ({ sourceKind: "builtin", ownerId: "engine", originalName: name });
		deepStrictEqual(["thread_close", "thread_archive", "relocate_session", "thread_bind", "js_kernel_guard"].map((name) => c.policyExclusion(key(name))),
			[null, null, null, "not_provided", "role_only"]);
		ok(!c.toolContract().some((row) => row.restrictionAdapter === "owned_thread" && !row.adapterReady));
	} },
];
