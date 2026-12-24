import { deepStrictEqual, match, ok, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { proveCapabilities } from "../../src/engine/install.ts";
import { type Agent, AGENT_ENTRIES, DISPATCH_METADATA, HOST_ENTRIES, type Host, TOOL, withAgents, withHost } from "../fixtures/engine-source-agent-session.ts";
import { call, fn, loadConnection, type Loose, type Modules as Connected, within } from "../fixtures/engine-source-connection.ts";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import { type Guard, type MutationOperator, type MutationRegion, NUMBER_SHIFT, RELATIONAL_FLIP } from "../fixtures/mutation.ts";

// Agent isolation todo 2: a session the host marks managed before it is created refuses every tool start (pending-deny) until the
// host installs a policy bound to that session's durable id and managed identity and then activates exactly that install; a reopen
// of its file stays managed through the marker a policy left in it. The guards run the patched dispatch.ts, a real session behind
// the engine's RPC connection handler, and the engine's multi-session host over the CLI's own runtime factory.
const NAME = "agent-isolation-t02";
const DISPATCH = "packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts";
const SESSION = "packages/coding-agent/src/core/agent-session.ts";
const MAIN = "packages/coding-agent/src/main.ts";
const HANDLER = "packages/coding-agent/src/modes/rpc/connection-handler.ts";
const HOST_CAPABILITIES = "packages/coding-agent/src/modes/rpc/host-capabilities.ts";
const TARGETS = [SESSION, DISPATCH, MAIN, HANDLER, HOST_CAPABILITIES];

type Binding = Record<string, unknown>;
interface Fence {
	readonly bindings: Set<string>;
	readonly generations: Set<string>;
}
interface Authority {
	describe(): unknown;
	request(call?: unknown): unknown;
	checkStart(call?: unknown): unknown;
}
interface Reducer {
	initial(): readonly unknown[];
	add(state: readonly unknown[], entry: unknown): readonly unknown[];
	mayMatchLine(line: string): boolean;
}
interface Dispatch {
	createPolicyPermissionAuthority(policy: unknown): Authority;
	createPendingPermissionAuthority(): Authority;
	agentToolBinding(value: unknown, required: unknown, durableSessionId: string): Binding;
	agentBindingDigest(binding: unknown): string;
	agentPolicyDigest(policy: unknown): string;
	agentPolicyFence(state: unknown, push: unknown, fence: Fence): string;
	retireAgentBinding(state: unknown, binding: unknown, fence: Fence): void;
	agentPolicyActivation(state: unknown, activate: unknown): string;
	managedAgentAuthority(context: unknown, entries: unknown): unknown;
	requireExternalPermissionAuthority(session: object, constraint: unknown): void;
	requiredExternalPermissionAuthority(session: object): unknown;
	checkExternalToolStart(session: object, call: unknown): unknown;
	hasExternalPermissionAuthority(session: object): boolean;
}
export interface Modules extends Connected {
	readonly dispatch: Loose;
	readonly src: string;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const dispatch = (await importPlaced(source, [DISPATCH]))[DISPATCH]!;
	return { ...await loadConnection(src, root, NAME, [...AGENT_ENTRIES, ...HOST_ENTRIES], options), dispatch, src };
}

const FUNCTIONS = ["createPolicyPermissionAuthority", "createPendingPermissionAuthority", "agentToolBinding", "agentBindingDigest",
	"agentPolicyDigest", "agentPolicyFence", "retireAgentBinding", "agentPolicyActivation", "managedAgentAuthority",
	"requireExternalPermissionAuthority", "requiredExternalPermissionAuthority", "checkExternalToolStart", "hasExternalPermissionAuthority"];
/** The patched exports; a missing one fails the guard (the engine without the patch has none of the todo 2 functions). */
function engine(m: Modules): Dispatch {
	for (const name of FUNCTIONS) ok(typeof m.dispatch[name] === "function", `engine source export missing: ${name}`);
	return m.dispatch as unknown as Dispatch;
}
function markers(m: Modules): Reducer {
	const reducer = m.dispatch.AGENT_AUTHORITY_MARKERS as Reducer | undefined;
	ok(typeof reducer?.add === "function", "engine source export missing: AGENT_AUTHORITY_MARKERS");
	return reducer;
}

const E_BINDING = { role: "agent", agentId: "a", convId: "c", convEpoch: 1, lifecycleEpoch: 2, durableSessionId: "s", sessionIncarnation: "i1", gatewayGeneration: "g1" };
const REQUIRED = { role: "agent", agentId: "a", convId: "c" };
const fence = (): Fence => ({ bindings: new Set<string>(), generations: new Set<string>() });
const thrown = (run: () => unknown): unknown => {
	try {
		return run();
	} catch (error) {
		return error instanceof Error ? error.message : String(error);
	}
};
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
function stateOf(e: Dispatch, extra: Loose = {}): Loose {
	return { binding: E_BINDING, bindingDigest: e.agentBindingDigest(E_BINDING), sequence: 4, revision: 3, digest: "d3", active: true, ...extra };
}
const pushOf = (e: Dispatch): Loose => ({ binding: E_BINDING, bindingDigest: e.agentBindingDigest(E_BINDING), revision: 3, digest: "d3", rebind: false });
/** A rebind push of another incarnation of E_BINDING (revision 0 of a new open). */
function reopen(e: Dispatch, extra: Loose, change: Loose = {}): Loose {
	const binding = { ...E_BINDING, sessionIncarnation: "i2", ...change };
	return { binding, bindingDigest: e.agentBindingDigest(binding), revision: 0, digest: "d0", rebind: true, ...extra };
}

const PENDING = "agent_tool_denied: agent_authority_pending";
const CONTEXT = { zgw_tool_binding: JSON.stringify(REQUIRED) };
const allow = (revision: number) => ({ revision, grants: [{ toolName: TOOL }] });
const deny = (revision: number) => ({ revision, grants: [], missing: "deny" });
const bindingOf = (durableSessionId: unknown, change: Loose = {}): Binding => ({ ...REQUIRED, convEpoch: 1, lifecycleEpoch: 1, durableSessionId, sessionIncarnation: "i1", gatewayGeneration: "g1", ...change });
/** Marks a session managed as main.ts does before it creates the session. */
const managed = (m: Connected) => ({
	prepare(manager: object) {
		const dispatch = m.at("core/extensions/builtin/permission-system/dispatch.ts");
		fn(dispatch, "requireExternalPermissionAuthority")(manager, fn(dispatch, "managedAgentAuthority")(CONTEXT, []));
	},
});
const activate = (binding: Binding, ack: Loose): Loose => ({ type: "zgw.agent_tool_activate", binding, revision: ack.revision, digest: ack.digest });
/** Installs a policy and activates exactly that install, as the gateway does. */
async function apply(a: Agent, policy: Loose, binding: Binding, more: Loose = {}): Promise<void> {
	const ack = await a.policy(policy, { binding, ...more });
	strictEqual(ack.phase, "installed");
	strictEqual((await a.c.data(activate(binding, ack))).phase, "active");
}
const toolRefusal = (session: Loose): Promise<string> => (call(session, "executeTool", TOOL, { path: "refused.txt" }) as Promise<unknown>)
	.then(() => "ran", (error: unknown) => error instanceof Error ? error.message : String(error));

/** The patch in a real session behind the engine's RPC connection handler. */
const SESSION_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a managed session refuses a model call, executeTool, a nested call and raw bash until exactly its installed policy is activated",
		run: withAgents(async (open, m) => {
			const a = await open(managed(m));
			strictEqual(await a.turn("a.txt", "call-1"), PENDING);
			match(await toolRefusal(a.session), /agent_authority_pending/);
			match(JSON.stringify(await call(a.session, "_executeNestedToolCall", "parent-1", TOOL, { path: "b.txt" }, {})), /agent_authority_pending/);
			strictEqual(await a.refusal({ type: "bash", command: "true" }), PENDING);
			strictEqual(await a.refusal({ type: "zgw.agent_tool_policy", policy: allow(1) }), "agent_policy_binding_required");
			const binding = bindingOf(a.sessionId);
			strictEqual(await a.refusal(activate(binding, { revision: 1, digest: "x" })), "agent_policy_not_installed");
			const ack = await a.policy(allow(1), { binding });
			deepStrictEqual(ack, { revision: 1, grants: 1, missing: "hold", digest: sha(`{"revision":1,"missing":"hold","grants":[{"toolName":"${TOOL}"}]}`),
				binding: sha(JSON.stringify(binding)), phase: "installed" });
			strictEqual(await a.turn("c.txt", "call-2"), PENDING);
			for (const wrong of [activate(binding, { ...ack, digest: "x" }), activate(binding, { ...ack, revision: 2 }), activate(bindingOf(a.sessionId, { sessionIncarnation: "i2" }), ack)])
				strictEqual(await a.refusal(wrong), "agent_policy_activate_mismatch");
			strictEqual(await a.refusal({ type: "zgw.agent_tool_activate", revision: 1, digest: ack.digest }), "agent_policy_binding_required");
			strictEqual(await a.turn("d.txt", "call-3"), PENDING);
			deepStrictEqual([a.runs, a.hooks, await a.custom("agent_tool_operation")], [[], [], []]);
			deepStrictEqual(await a.c.data(activate(binding, ack)), { ...ack, phase: "active" });
			strictEqual(await a.turn("e.txt", "call-4"), "wrote e.txt");
			deepStrictEqual(await a.policy(allow(1), { binding }), { ...ack, phase: "active", duplicate: true });
			deepStrictEqual(await a.c.data(activate(binding, ack)), { ...ack, phase: "active", duplicate: true });
			strictEqual(await a.turn("f.txt", "call-5"), "wrote f.txt");
		}),
	},
	{
		name: "an older policy, another content of the same revision, and a binding of another session, open, agent or conversation change nothing",
		run: withAgents(async (open, m) => {
			const a = await open(managed(m));
			const binding = bindingOf(a.sessionId);
			await apply(a, deny(3), binding);
			const push = (policy: Loose, more: Loose) => a.refusal({ type: "zgw.agent_tool_policy", policy, ...more });
			strictEqual(await push(allow(2), { binding }), "agent_policy_revision_stale");
			strictEqual(await push(allow(3), { binding }), "agent_policy_revision_conflict");
			strictEqual(await push(allow(4), { binding: bindingOf("another-session"), rebind: true, bindSequence: 9 }), "agent_policy_session_mismatch");
			strictEqual(await push(allow(4), { binding: bindingOf(a.sessionId, { sessionIncarnation: "i2" }), bindSequence: 9 }), "agent_policy_binding_mismatch");
			for (const change of [{ role: "main" }, { agentId: "b" }, { convId: "d" }])
				strictEqual(await push(allow(4), { binding: bindingOf(a.sessionId, change), rebind: true, bindSequence: 9 }), "agent_policy_binding_mismatch", JSON.stringify(change));
			strictEqual(await a.turn("a.txt", "call-1"), "agent_tool_denied: no_grant");
			deepStrictEqual(a.runs, []);
		}),
	},
	{
		name: "a changed binding refuses every tool until its own activation, and the replaced or an older open never comes back",
		run: withAgents(async (open, m) => {
			const a = await open(managed(m));
			const [first, second, third] = ["i1", "i2", "i3"].map((sessionIncarnation) => bindingOf(a.sessionId, { sessionIncarnation })) as [Binding, Binding, Binding];
			await apply(a, allow(1), first, { rebind: true, bindSequence: 1 });
			strictEqual(await a.turn("a.txt", "call-1"), "wrote a.txt");
			const ack = await a.policy(allow(0), { binding: second, rebind: true, bindSequence: 2 });
			strictEqual(await a.turn("b.txt", "call-2"), PENDING);
			strictEqual(await a.refusal(activate(first, ack)), "agent_policy_activate_mismatch");
			const push = (binding: Binding, bindSequence: number) => a.refusal({ type: "zgw.agent_tool_policy", policy: allow(5), binding, rebind: true, bindSequence });
			strictEqual(await push(first, 9), "agent_policy_binding_stale");
			await a.c.data(activate(second, ack));
			strictEqual(await a.turn("c.txt", "call-3"), "wrote c.txt");
			// A refresh of the current open carries no sequence; the open keeps the one it was bound with.
			await apply(a, allow(1), second);
			strictEqual(await push(third, 2), "agent_policy_binding_stale");
			strictEqual((await a.policy(allow(0), { binding: third, rebind: true, bindSequence: 3 })).phase, "installed");
			deepStrictEqual(a.runs, [{ path: "a.txt" }, { path: "c.txt" }]);
		}),
	},
	{
		name: "a rebind that arrives while the held call is read from the session starts nothing",
		run: withAgents(async (open, m) => {
			const a = await open(managed(m));
			const binding = bindingOf(a.sessionId);
			await apply(a, { revision: 1, grants: [] }, binding, { rebind: true, bindSequence: 1 });
			const operationId = await a.hold("a.txt", "call-1");
			await apply(a, allow(2), binding);
			const read = a.pauseRead();
			const answer = a.execute(operationId);
			await read.entered();
			// Not awaited: the install takes effect at once, and its marker waits behind the paused read.
			const installed = call(a.session, "applyAgentToolPolicy", allow(0), { binding: bindingOf(a.sessionId, { sessionIncarnation: "i2" }), rebind: true, bindSequence: 2 }) as Promise<Loose>;
			read.release();
			deepStrictEqual(await answer, { operationId, executed: false, state: "not_granted", reason: "agent_authority_pending" });
			strictEqual((await installed).phase, "installed");
			deepStrictEqual([a.runs, await a.custom("agent_tool_started")], [[], []]);
		}),
	},
	{
		name: "a binding makes an unmanaged session managed for good and leaves one marker in its file",
		run: withAgents(async (open) => {
			const a = await open();
			const binding = bindingOf(a.sessionId);
			await apply(a, allow(1), binding, { rebind: true, bindSequence: 1 });
			strictEqual(await a.refusal({ type: "zgw.agent_tool_policy", policy: allow(2) }), "agent_policy_binding_required");
			await apply(a, deny(0), bindingOf(a.sessionId, { sessionIncarnation: "i2" }), { rebind: true, bindSequence: 2 });
			deepStrictEqual(await a.custom("agent_tool_authority"), [REQUIRED]);
			strictEqual(await a.turn("a.txt", "call-1"), "agent_tool_denied: no_grant");
		}),
	},
	{
		name: "a repeated push writes the managed marker that an earlier push could not write",
		run: withAgents(async (open) => {
			const a = await open();
			const push = { binding: bindingOf(a.sessionId), rebind: true, bindSequence: 1 };
			a.manager.appendCustomEntry = () => {
				delete a.manager.appendCustomEntry;
				throw new Error("disk full");
			};
			strictEqual(await a.refusal({ type: "zgw.agent_tool_policy", policy: allow(1), ...push }), "disk full");
			deepStrictEqual(await a.custom("agent_tool_authority"), []);
			strictEqual((await a.policy(allow(1), push)).duplicate, true);
			await a.policy(allow(1), push);
			deepStrictEqual(await a.custom("agent_tool_authority"), [REQUIRED]);
		}),
	},
	{
		name: "a held call keeps the dispatch identity its card is made from",
		run: withAgents(async (open, m) => {
			const a = await open();
			fn(m.at(DISPATCH_METADATA), "registerDispatchIdentity")(a.parameters, () => ({ owner: "server-a", metadata: "v1", operation: "search" }));
			await a.policy({ revision: 1, grants: [] });
			await a.hold("a.txt", "call-1");
			deepStrictEqual((await a.custom("agent_tool_operation")).map(({ identity }) => identity), [{ owner: "server-a", operation: "search" }]);
		}),
	},
];

const turnOf = async (h: Host, sessionId: unknown): Promise<void> => {
	h.answer("hello");
	await h.client.data("prompt", { sessionId, message: "hi" });
	await within("the idle session", h.session(sessionId).waitForIdle());
};

/** The patch in the engine's multi-session host, which creates and reopens the sessions through main.ts. */
const HOST_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the host creates a managed session under the refusal, and a reopen of its file without the context stays managed; another agent cannot open it",
		run: withHost(async (h) => {
			const { sessionId, durableSessionId } = await h.client.data("open_session", { cwd: h.cwd, context: CONTEXT });
			deepStrictEqual([...new Set(h.governedAtStart)], [true]);
			match(await toolRefusal(h.session(sessionId)), /agent_authority_pending/);
			await turnOf(h, sessionId);
			const binding = bindingOf(durableSessionId);
			const ack = await h.client.data("zgw.agent_tool_policy", { sessionId, policy: allow(1), binding });
			await h.client.data("zgw.agent_tool_activate", { sessionId, ...activate(binding, ack) });
			await call(h.session(sessionId), "executeTool", TOOL, { path: "a.txt" });
			deepStrictEqual(h.runs, [{ path: "a.txt" }]);
			const sessionPath = (await h.client.data("get_state", { sessionId })).sessionFile;
			await h.client.data("close_session", { sessionId });
			const again = await h.client.data("open_session", { cwd: h.cwd, sessionPath });
			strictEqual(again.durableSessionId, durableSessionId);
			deepStrictEqual([...new Set(h.governedAtStart)], [true]);
			match(await toolRefusal(h.session(again.sessionId)), /agent_authority_pending/);
			const unbound = await h.client.send("zgw.agent_tool_policy", { sessionId: again.sessionId, policy: allow(9) });
			deepStrictEqual([unbound.success, unbound.error], [false, "agent_policy_binding_required"]);
			await h.client.data("close_session", { sessionId: again.sessionId });
			const other = await h.client.send("open_session", { cwd: h.cwd, sessionPath, context: { zgw_tool_binding: JSON.stringify({ ...REQUIRED, agentId: "b" }) } });
			strictEqual(other.success, false);
			deepStrictEqual(h.runs, [{ path: "a.txt" }]);
		}),
	},
	{
		name: "the host advertises the managed boundary and passes the installer's own probe of it",
		run: withHost(async (h) => {
			ok(((await h.client.data("get_protocol_info")).capabilities as unknown[]).includes("agent_tool_authority_binding"), "not advertised");
			const proven = await proveCapabilities((type, params) => h.client.data(type, params), "probe", "", ["agent_tool_authority_binding"], h.cwd)
				.then(() => "proven", (error: unknown) => String(error));
			strictEqual(proven, "proven");
		}),
	},
];

/** What the patch changes: each of these fails on the engine without it (patch 294 alone). */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	...SESSION_GUARDS,
	...HOST_GUARDS,
	{
		name: "a policy revision is a whole number from 0 (the store's first state); anything else is refused",
		run(m) {
			const e = engine(m);
			deepStrictEqual(thrown(() => e.createPolicyPermissionAuthority({ revision: 0, grants: [] }).describe()), { revision: 0, grants: 0, missing: "hold" });
			deepStrictEqual(thrown(() => e.createPolicyPermissionAuthority({ revision: 1, grants: [] }).describe()), { revision: 1, grants: 0, missing: "hold" });
			for (const revision of [-1, 1.5, "1", null])
				strictEqual(thrown(() => e.createPolicyPermissionAuthority({ revision, grants: [] })), "agent_policy_revision_invalid", String(revision));
		},
	},
	{
		name: "the pending authority refuses every start and records no held call",
		run(m) {
			const pending = engine(m).createPendingPermissionAuthority();
			deepStrictEqual([pending.describe(), pending.checkStart(), thrown(() => pending.request())],
				[{ state: "pending" }, { action: "deny", reason: "agent_authority_pending" }, "agent_authority_pending"]);
		},
	},
	{
		name: "a session marked managed is pending-deny at once and keeps its managed identity",
		run(m) {
			const e = engine(m);
			const session = {};
			strictEqual(e.requiredExternalPermissionAuthority(session), undefined);
			e.requireExternalPermissionAuthority(session, REQUIRED);
			deepStrictEqual(e.requiredExternalPermissionAuthority(session), REQUIRED);
			strictEqual(e.hasExternalPermissionAuthority(session), true);
			deepStrictEqual(e.checkExternalToolStart(session, { path: "direct", toolName: "read", toolCallId: "c1", input: {} }),
				{ action: "deny", reason: "agent_authority_pending" });
		},
	},
	{
		name: "a policy binding has exactly the eight fields of its own durable session and managed identity, in canonical order",
		run(m) {
			const e = engine(m);
			const keys = Object.keys(E_BINDING);
			deepStrictEqual(Object.keys(e.agentToolBinding({ ...E_BINDING }, REQUIRED, "s")), keys);
			const shuffled = Object.fromEntries(Object.entries(E_BINDING).reverse());
			deepStrictEqual(Object.keys(e.agentToolBinding(shuffled, REQUIRED, "s")), keys);
			deepStrictEqual(e.agentToolBinding(shuffled, REQUIRED, "s"), E_BINDING);
			deepStrictEqual(e.agentToolBinding({ ...E_BINDING, convEpoch: 0, lifecycleEpoch: 0 }, REQUIRED, "s"), { ...E_BINDING, convEpoch: 0, lifecycleEpoch: 0 });
			const long = "x".repeat(512);
			strictEqual(e.agentToolBinding({ ...E_BINDING, sessionIncarnation: long }, REQUIRED, "s").sessionIncarnation, long);
			strictEqual(thrown(() => e.agentToolBinding(undefined, REQUIRED, "s")), "agent_policy_binding_required");
			strictEqual(thrown(() => e.agentToolBinding(null, REQUIRED, "s")), "agent_policy_binding_required");
			const { role: _role, ...noRole } = E_BINDING;
			for (const value of [[], "binding", Object.assign([], E_BINDING), { ...E_BINDING, extra: 1 }, noRole, { ...noRole, other: "agent" },
				{ ...E_BINDING, role: "" }, { ...E_BINDING, agentId: 7 }, { ...E_BINDING, convId: "" }, { ...E_BINDING, convEpoch: -1 },
				{ ...E_BINDING, lifecycleEpoch: 1.5 }, { ...E_BINDING, durableSessionId: "" }, { ...E_BINDING, sessionIncarnation: "" },
				{ ...E_BINDING, gatewayGeneration: 7 }, { ...E_BINDING, agentId: "a".repeat(513) }, Object.assign(() => 0, E_BINDING)])
				strictEqual(thrown(() => e.agentToolBinding(value, REQUIRED, "s")), "agent_policy_binding_invalid", JSON.stringify(value));
			strictEqual(thrown(() => e.agentToolBinding(E_BINDING, REQUIRED, "other")), "agent_policy_session_mismatch");
			for (const key of ["role", "agentId", "convId"])
				strictEqual(thrown(() => e.agentToolBinding({ ...E_BINDING, [key]: "x" }, REQUIRED, "s")), "agent_policy_binding_mismatch", key);
			deepStrictEqual(Object.keys(e.agentToolBinding({ ...E_BINDING, role: "x" }, undefined, "s")), keys);
		},
	},
	{
		name: "the binding and policy digests are sha256 of their canonical JSON; the policy's default missing rule is hold",
		run(m) {
			const e = engine(m);
			strictEqual(e.agentBindingDigest(E_BINDING), sha(JSON.stringify(E_BINDING)));
			const policy = { revision: 3, missing: "deny", grants: [{ operation: "q", owner: "srv", toolName: "mcp_x", resources: ["origin:https://a"] }, { toolName: "edit" }] };
			strictEqual(e.agentPolicyDigest(policy), sha(JSON.stringify({ revision: 3, missing: "deny",
				grants: [{ toolName: "mcp_x", owner: "srv", operation: "q", resources: ["origin:https://a"] }, { toolName: "edit" }] })));
			strictEqual(e.agentPolicyDigest({ revision: 0, grants: [] }), sha('{"revision":0,"missing":"hold","grants":[]}'));
		},
	},
	{
		name: "within one binding revisions only rise; the same revision is idempotent only with the same content",
		run(m) {
			const e = engine(m);
			const state = stateOf(e);
			strictEqual(e.agentPolicyFence(undefined, pushOf(e), fence()), "install");
			strictEqual(e.agentPolicyFence(state, pushOf(e), fence()), "duplicate");
			strictEqual(thrown(() => e.agentPolicyFence(state, { ...pushOf(e), digest: "other" }, fence())), "agent_policy_revision_conflict");
			strictEqual(thrown(() => e.agentPolicyFence(state, { ...pushOf(e), revision: 2 }, fence())), "agent_policy_revision_stale");
			strictEqual(e.agentPolicyFence(state, { ...pushOf(e), revision: 4, digest: "d4" }, fence()), "install");
		},
	},
	{
		name: "another binding replaces only as an explicit rebind of a newer open; an older or retired open is stale",
		run(m) {
			const e = engine(m);
			const state = stateOf(e);
			strictEqual(thrown(() => e.agentPolicyFence(state, reopen(e, { rebind: false, sequence: 5 }), fence())), "agent_policy_binding_mismatch");
			for (const sequence of [undefined, 4, 3, 1.5, "5"])
				strictEqual(thrown(() => e.agentPolicyFence(state, reopen(e, { sequence }), fence())), "agent_policy_binding_stale", String(sequence));
			strictEqual(e.agentPolicyFence(state, reopen(e, { sequence: 5 }), fence()), "install");
			strictEqual(e.agentPolicyFence({ ...state, sequence: undefined }, reopen(e, { sequence: 1 }), fence()), "install");
			strictEqual(thrown(() => e.agentPolicyFence(state, reopen(e, { sequence: 5 }, { lifecycleEpoch: 1 }), fence())), "agent_policy_binding_stale");
			strictEqual(thrown(() => e.agentPolicyFence(state, reopen(e, { sequence: 5 }, { convEpoch: 0 }), fence())), "agent_policy_binding_stale");
			strictEqual(e.agentPolicyFence(state, reopen(e, { sequence: 5 }, { lifecycleEpoch: 3, convEpoch: 2 }), fence()), "install");
			strictEqual(e.agentPolicyFence(state, reopen(e, { sequence: 1 }, { gatewayGeneration: "g2" }), fence()), "install");
			const retired = fence();
			retired.bindings.add(e.agentBindingDigest({ ...E_BINDING, sessionIncarnation: "i2" }));
			strictEqual(thrown(() => e.agentPolicyFence(state, reopen(e, { sequence: 9 }), retired)), "agent_policy_binding_stale");
			const oldGeneration = fence();
			oldGeneration.generations.add("g0");
			strictEqual(thrown(() => e.agentPolicyFence(state, reopen(e, { sequence: 9 }, { gatewayGeneration: "g0" }), oldGeneration)), "agent_policy_binding_stale");
			strictEqual(thrown(() => e.agentPolicyFence(undefined, reopen(e, { sequence: 9 }, { gatewayGeneration: "g0" }), oldGeneration)), "agent_policy_binding_stale");
		},
	},
	{
		name: "a replaced binding is retired for good, and its gateway generation too when the new open has another",
		run(m) {
			const e = engine(m);
			const state = stateOf(e);
			const first = fence();
			e.retireAgentBinding(state, { ...E_BINDING, sessionIncarnation: "i2" }, first);
			deepStrictEqual([[...first.bindings], [...first.generations]], [[state.bindingDigest], []]);
			const second = fence();
			e.retireAgentBinding(state, { ...E_BINDING, sessionIncarnation: "i2", gatewayGeneration: "g2" }, second);
			deepStrictEqual([[...second.bindings], [...second.generations]], [[state.bindingDigest], ["g1"]]);
			const same = fence();
			e.retireAgentBinding(state, E_BINDING, same);
			e.retireAgentBinding(undefined, E_BINDING, same);
			deepStrictEqual([same.bindings.size, same.generations.size], [0, 0]);
		},
	},
	{
		name: "only the installed policy's exact binding, revision and digest activates it; an active one is idempotent",
		run(m) {
			const e = engine(m);
			const installed = stateOf(e, { active: false });
			const exact = { bindingDigest: installed.bindingDigest, revision: 3, digest: "d3" };
			strictEqual(thrown(() => e.agentPolicyActivation(undefined, exact)), "agent_policy_not_installed");
			for (const wrong of [{ ...exact, bindingDigest: "x" }, { ...exact, revision: 2 }, { ...exact, revision: 4 }, { ...exact, revision: "3" }, { ...exact, digest: "d4" }])
				strictEqual(thrown(() => e.agentPolicyActivation(installed, wrong)), "agent_policy_activate_mismatch", JSON.stringify(wrong));
			strictEqual(e.agentPolicyActivation(installed, exact), "activate");
			strictEqual(e.agentPolicyActivation({ ...installed, active: true }, exact), "duplicate");
		},
	},
	{
		name: "a session is managed by its host's creation context or by the marker a policy left in its file; a conflict or a malformed one refuses",
		run(m) {
			const e = engine(m);
			const marker = (data: unknown) => ({ type: "custom", customType: "agent_tool_authority", data });
			deepStrictEqual(e.managedAgentAuthority({ zgw_tool_binding: JSON.stringify(REQUIRED) }, []), REQUIRED);
			deepStrictEqual(e.managedAgentAuthority(undefined, [marker(REQUIRED)]), REQUIRED);
			deepStrictEqual(e.managedAgentAuthority(undefined, [marker(REQUIRED), { type: "custom", customType: "agent_tool_operation", data: { operationId: "x" } }, { type: "message" }]), REQUIRED);
			deepStrictEqual(e.managedAgentAuthority(undefined, [marker({ ...REQUIRED, agentId: "old" }), marker(REQUIRED)]), REQUIRED);
			deepStrictEqual(e.managedAgentAuthority({ zgw_tool_binding: JSON.stringify(REQUIRED) }, [marker(REQUIRED)]), REQUIRED);
			strictEqual(e.managedAgentAuthority({}, []), undefined);
			strictEqual(e.managedAgentAuthority(undefined, undefined), undefined);
			strictEqual(thrown(() => e.managedAgentAuthority({ zgw_tool_binding: "{" }, [])), "agent_authority_binding_invalid");
			for (const partial of [{ role: "agent" }, { role: "agent", agentId: "a" }, { role: "agent", convId: "c" }, { agentId: "a", convId: "c" }])
				strictEqual(thrown(() => e.managedAgentAuthority({ zgw_tool_binding: JSON.stringify(partial) }, [])), "agent_authority_binding_invalid", JSON.stringify(partial));
			strictEqual(thrown(() => e.managedAgentAuthority(undefined, [marker({ role: "agent" })])), "agent_authority_marker_invalid");
			strictEqual(thrown(() => e.managedAgentAuthority({ zgw_tool_binding: JSON.stringify(REQUIRED) }, [marker({ ...REQUIRED, agentId: "b" })])),
				"agent_authority_binding_conflict");
		},
	},
	{
		name: "the marker fold keeps only the file's last managed marker, read while the file loads",
		run(m) {
			const reducer = markers(m);
			const marker = (agentId: string) => ({ type: "custom", customType: "agent_tool_authority", data: { ...REQUIRED, agentId }, id: agentId, parentId: null });
			let state = reducer.initial();
			deepStrictEqual(state, []);
			state = reducer.add(state, marker("first"));
			state = reducer.add(state, { type: "custom", customType: "agent_tool_operation", data: { operationId: "x" } });
			state = reducer.add(state, { type: "message", customType: "agent_tool_authority", data: REQUIRED });
			deepStrictEqual(state, [{ type: "custom", customType: "agent_tool_authority", data: { ...REQUIRED, agentId: "first" } }]);
			state = reducer.add(state, marker("second"));
			deepStrictEqual(state, [{ type: "custom", customType: "agent_tool_authority", data: { ...REQUIRED, agentId: "second" } }]);
			strictEqual(reducer.mayMatchLine('{"type":"custom","customType":"agent_tool_authority","data":{}}'), true);
			strictEqual(reducer.mayMatchLine('{"type":"custom","customType":"agent_tool_operation","data":{}}'), false);
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a session the host opens without the managed context runs its tools, and a host policy without a binding applies at once",
		run: withHost(async (h) => {
			const { sessionId } = await h.client.data("open_session", { cwd: h.cwd });
			deepStrictEqual([...new Set(h.governedAtStart)], [false]);
			await call(h.session(sessionId), "executeTool", TOOL, { path: "a.txt" });
			deepStrictEqual(h.runs, [{ path: "a.txt" }]);
			deepStrictEqual(await h.client.data("zgw.agent_tool_policy", { sessionId, policy: deny(1) }), { revision: 1, grants: 0, missing: "deny" });
			match(await toolRefusal(h.session(sessionId)), /agent_tool_denied: no_grant/);
		}),
	},
	{
		name: "an unmanaged host policy still answers the install probe and holds a call without a grant",
		run(m) {
			const create = m.dispatch.createPolicyPermissionAuthority as Dispatch["createPolicyPermissionAuthority"];
			strictEqual(JSON.stringify(create({ revision: 1, grants: [], missing: "deny" }).describe()), '{"revision":1,"grants":0,"missing":"deny"}');
			deepStrictEqual(create({ revision: 2, grants: [{ toolName: "read" }] }).checkStart({ path: "direct", toolName: "write", toolCallId: "c", input: {} }),
				{ action: "hold", reason: "no_grant" });
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the engine's binding and policy digests equal the gateway's, so an ACK names exactly what the gateway pushed",
		async run(m) {
			const e = engine(m);
			const delivery = (await import(join(m.src, "agent/tool-delivery.ts"))) as {
				engineBinding(identity: unknown): unknown;
				bindingDigest(binding: unknown): string;
				enginePolicyDigest(policy: unknown): string;
			};
			const binding = { role: "agent", agentId: "fixture", convId: "conv-1", convEpoch: 1, lifecycleEpoch: 2, durableSessionId: "session-a",
				sessionIncarnation: "inc-1", gatewayGeneration: "gen-1" };
			strictEqual(e.agentBindingDigest(delivery.engineBinding(binding)), delivery.bindingDigest(binding));
			const policy = { revision: 3, missing: "hold", grants: [{ toolName: "edit", resources: [] }, { toolName: "mcp_x", owner: "srv", operation: "q", resources: ["origin:https://a"] }] };
			strictEqual(e.agentPolicyDigest(policy), delivery.enginePolicyDigest(policy));
			strictEqual(e.agentPolicyDigest({ revision: 0, grants: [] }), delivery.enginePolicyDigest({ revision: 0, grants: [], missing: "hold" }));
		},
	},
	{
		name: "the patch changes the five files of the old patch",
		run: ({ targets }) => deepStrictEqual([...targets].sort(), [...TARGETS].sort()),
	},
];

const PATCH = patchFile("senpi", NAME);
// Each region is a run of added lines only, so every mutant still applies; the guards above run each mutated patch.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+const bindingText = ", lines: 2 },
	{ file: PATCH, anchor: "+function managedConstraint(", lines: 4 },
	{ file: PATCH, anchor: "+export const AGENT_AUTHORITY_MARKERS:", lines: 8 },
	{ file: PATCH, anchor: "+export function managedAgentAuthority(", lines: 25 },
	{ file: PATCH, anchor: "+export function agentToolBinding(", lines: 26 },
	{ file: PATCH, anchor: "+export function agentPolicyFence(", lines: 24 },
	{ file: PATCH, anchor: "+export function retireAgentBinding(", lines: 9 },
	{ file: PATCH, anchor: "+export function agentPolicyActivation(", lines: 9 },
	{ file: PATCH, anchor: "+\tif (!isRecord(policy) || !Number.isSafeInteger(policy.revision) || (policy.revision as number) < 0)", lines: 1 },
	{ file: PATCH, anchor: "+\t\tif (required === undefined && options.binding === undefined) {", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\trebind: options.rebind === true,", lines: 1 },
	{ file: PATCH, anchor: "+\t\tif (agentPolicyFence(state, push, fence) === \"duplicate\")", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\tif (required !== undefined) await keepManaged(required);", lines: 1 },
	{ file: PATCH, anchor: "+\t\tif (required === undefined) {", lines: 1 },
	{ file: PATCH, anchor: "+\t\tconst sequence = state !== undefined &&", lines: 1 },
	{ file: PATCH, anchor: "+\t\tif (step === \"activate\") {", lines: 1 },
	{ file: PATCH, anchor: "+\t\tif (managedAuthority !== undefined) requireExternalPermissionAuthority(", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\t\t\t\t\trebind: record.rebind === true,", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [RELATIONAL_FLIP, NUMBER_SHIFT];
