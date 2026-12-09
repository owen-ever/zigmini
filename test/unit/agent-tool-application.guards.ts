import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { OWNER, withWorld } from "./agent-tool-permissions.guards.ts";

// Mutation guard tests for agent isolation todo 25: the policy ACK state of an agent's live sessions (BC2/BC12), the catalog state of
// every catalogued tool, and the owner list fields that carry them. They take the modules as a parameter so the mutation run can execute
// them against a mutated copy of src/.

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly decisions: typeof import("../../src/decisions.ts");
	readonly tools: typeof import("../../src/agent/tool-permissions.ts");
	readonly delivery: typeof import("../../src/agent/tool-delivery.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/tool-delivery.ts", anchor: "function sessionApplication(" },
	{ file: "src/agent/tool-delivery.ts", anchor: "export function policyApplication(" },
	{ file: "src/agent/tool-permissions.ts", anchor: "export function catalogState(" },
	{ file: "src/agent/tool-permissions.ts", anchor: "const mode = this.mode(agentId);", lines: 2 },
	{ file: "src/agent/tool-permissions.ts", anchor: "const page = deps.ledger.list(agentId, url.searchParams.get(\"cursor\"));", lines: 5 },
	{ file: "src/agent/tool-permissions.ts", anchor: "granted: grantedOperations(view, grants.filter(({ toolKey }) =>", lines: 2 },
];

type Delivery = Modules["delivery"];
type Ack = { state: "unknown" | "installed" | "applied"; revision: number | null; digest: string | null; binding: string | null };

const AGENT = "agent-a";
const view = (policyRevision: number, accessState: "open" | "blocked" = "open") =>
	({ agentId: AGENT, lifecycleEpoch: 1, accessState, authorityEpoch: 1, policyRevision });
const binding = (incarnation: string) => ({ role: "agent" as const, agentId: AGENT, convId: "agent-conv", convEpoch: 1, lifecycleEpoch: 1,
	durableSessionId: "durable-1", sessionIncarnation: incarnation, gatewayGeneration: "gen-1" });

/** The digest the engine names the content by for the policy of `revision` with no grants (managed unless said). */
const digestOf = (d: Delivery, revision: number, mode: "legacy" | "managed" = "managed") =>
	d.enginePolicyDigest(d.withSessionBaseline(d.enginePolicy(view(revision), [], mode)));

/** An activated (or installed) ACK of `revision` under the binding of `incarnation`. */
const ack = (d: Delivery, revision: number, incarnation = "inc-1", state: Ack["state"] = "applied", digest = digestOf(d, revision)): Ack =>
	({ state, revision, digest, binding: d.bindingDigest(binding(incarnation)) });

const session = (over: { convId?: string; incarnation?: string | null; ack?: Ack | null; rotating?: boolean } = {}) => ({
	convId: over.convId ?? "agent-conv",
	binding: over.incarnation === null ? null : binding(over.incarnation ?? "inc-1"),
	ack: over.ack ?? null,
	rotating: over.rotating ?? false,
});

const apply = (d: Delivery, revision: number, sessions: ReturnType<typeof session>[], mode: "legacy" | "managed" = "managed") =>
	d.policyApplication({ view: view(revision), grants: [], mode, sessions });

const states = (result: { sessions: readonly { state: string }[] }) => result.sessions.map((row) => row.state);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "no open session is no_session, never applied", run: (m) => {
		deepStrictEqual(apply(m.delivery, 3, []), { policyRevision: 3, state: "no_session", appliedRevision: null, sessions: [] });
	} },
	{ name: "the activate ACK of this revision, digest and binding is applied", run: (m) => {
		const out = apply(m.delivery, 3, [session({ ack: ack(m.delivery, 3) })]);
		deepStrictEqual(out, { policyRevision: 3, state: "applied", appliedRevision: 3, sessions: [{ convId: "agent-conv", state: "applied", revision: 3 }] });
	} },
	{ name: "an install ACK without the activate waits (pending), nothing applied", run: (m) => {
		const out = apply(m.delivery, 3, [session({ ack: ack(m.delivery, 3, "inc-1", "installed") })]);
		deepStrictEqual([out.state, out.appliedRevision, out.sessions[0]], ["pending", null, { convId: "agent-conv", state: "installed", revision: 3 }]);
	} },
	{ name: "an ACK under another incarnation's binding is stale and the agent's state unknown", run: (m) => {
		const out = apply(m.delivery, 3, [session({ incarnation: "inc-2", ack: ack(m.delivery, 3, "inc-1") })]);
		deepStrictEqual([out.state, out.appliedRevision, states(out)], ["unknown", null, ["stale"]]);
	} },
	{ name: "an older applied revision is pending with that revision as appliedRevision", run: (m) => {
		const out = apply(m.delivery, 3, [session({ ack: ack(m.delivery, 2) })]);
		deepStrictEqual([out.state, out.appliedRevision, out.sessions[0]], ["pending", 2, { convId: "agent-conv", state: "pending", revision: 2 }]);
	} },
	{ name: "this revision with other content (digest) is not applied", run: (m) => {
		const out = apply(m.delivery, 3, [session({ ack: ack(m.delivery, 3, "inc-1", "applied", "f".repeat(64)) })]);
		deepStrictEqual([out.state, out.appliedRevision, states(out)], ["pending", null, ["pending"]]);
	} },
	{ name: "a row an earlier gateway wrote is unknown", run: (m) => {
		const out = apply(m.delivery, 3, [session({ ack: { state: "unknown", revision: null, digest: null, binding: null } })]);
		deepStrictEqual([out.state, out.appliedRevision, states(out)], ["unknown", null, ["unknown"]]);
	} },
	{ name: "an open session without a live binding (no bind, disconnected) is unbound and the agent's state unknown", run: (m) => {
		const out = apply(m.delivery, 3, [session({ incarnation: null, ack: ack(m.delivery, 3) })]);
		deepStrictEqual([out.state, out.appliedRevision, states(out)], ["unknown", null, ["unbound"]]);
	} },
	{ name: "a rotating conversation is pending even with an applied ACK of its old file", run: (m) => {
		const out = apply(m.delivery, 3, [session({ ack: ack(m.delivery, 3), rotating: true })]);
		deepStrictEqual([out.state, out.appliedRevision, states(out)], ["pending", null, ["pending"]]);
	} },
	{ name: "a bound session without any ACK is pending", run: (m) => {
		const out = apply(m.delivery, 3, [session()]);
		deepStrictEqual(out.sessions, [{ convId: "agent-conv", state: "pending", revision: null }]);
		strictEqual(out.state, "pending");
	} },
	{ name: "one applied and one older session: pending, appliedRevision is the lowest applied", run: (m) => {
		const out = apply(m.delivery, 3, [session({ ack: ack(m.delivery, 3) }), session({ convId: "agent-conv-2", ack: ack(m.delivery, 1) })]);
		deepStrictEqual([out.state, out.appliedRevision, states(out)], ["pending", 1, ["applied", "pending"]]);
	} },
	{ name: "the expected digest follows the mode: a managed digest does not apply a legacy agent's policy", run: (m) => {
		strictEqual(apply(m.delivery, 3, [session({ ack: ack(m.delivery, 3) })], "legacy").state, "pending");
		strictEqual(apply(m.delivery, 3, [session({ ack: ack(m.delivery, 3, "inc-1", "applied", digestOf(m.delivery, 3, "legacy")) })], "legacy").state, "applied");
	} },
	{ name: "catalog states: addable, not offered, unsupported, blocked and baseline", run: (m) => withWorld(m, (t) => {
		const all = t.store.toolPermissions.catalog(AGENT).all;
		const byName = (name: string) => all.find((row) => row.toolName === name && row.sourceKind !== "mcp")?.state;
		deepStrictEqual(["read", "bash", "thread_bind", "zgw_work_report", "js_kernel_guard", "web_search_exa", "zgw_tool_catalog", "ask_user_question"].map(byName),
			["addable", "not_offered", "unsupported", "blocked", "blocked", "blocked", "baseline", "baseline"]);
	}) },
	{ name: "the owner list names the mode and the legacy baseline, never as grants", run: (m) => withWorld(m, (t) => {
		const legacy = t.store.toolPermissions.list(AGENT, null);
		deepStrictEqual([legacy.mode, legacy.baseline, legacy.items.length], ["legacy", [...m.delivery.LEGACY_SESSION_TOOLS], 0]);
		t.store.toolPermissions.startManaged(AGENT);
		const managed = t.store.toolPermissions.list(AGENT, null);
		deepStrictEqual([managed.mode, managed.baseline], ["managed", []]);
	}) },
	{ name: "the owner list carries the live application and its appliedRevision; without one nothing is applied", run: (m) => withWorld(m, async (t) => {
		const clients = new m.tools.AgentToolClients({ webOrigins: [ORIGIN], generation: "gen-1", currentDevice: () => null, deviceRevision: () => "r" });
		const issued = clients.issue(new Request(`${ORIGIN}/api/agent-tool-client`, { method: "POST", headers: { host: HOST, origin: ORIGIN, [m.tools.AGENT_TOOL_CLIENT_HEADER]: "1" } }),
			{ trusted: true, device: null });
		const cookie = issued.headers.get("set-cookie")!.split(";")[0]!;
		const { pageNonce } = await issued.json() as { pageNonce: string };
		const get = async (application?: () => ReturnType<Delivery["policyApplication"]>) => await (await m.tools.agentToolHttp(new Request(`${ORIGIN}/api/agents/${AGENT}/tool-permissions`, {
			headers: { host: HOST, origin: ORIGIN, cookie, [m.tools.AGENT_TOOL_CLIENT_HEADER]: "1", [m.tools.AGENT_TOOL_NONCE_HEADER]: pageNonce } }), { trusted: true, device: null },
		{ ledger: t.store.toolPermissions, clients, changed: () => {}, ...(application ? { application } : {}) })).json() as Record<string, unknown>;
		const applied = apply(m.delivery, 0, [session({ ack: ack(m.delivery, 0) })]);
		const withApplication = await get(() => applied);
		deepStrictEqual([withApplication.application, (withApplication.policy as { appliedRevision: unknown }).appliedRevision], [applied, 0]);
		const without = await get();
		deepStrictEqual([Object.hasOwn(without, "application"), (without.policy as { appliedRevision: unknown }).appliedRevision], [false, null]);
	}) },
	{ name: "a grant the owner added shows in the full catalog row of that tool only", run: (m) => withWorld(m, (t) => {
		t.store.toolPermissions.startManaged(AGENT);
		const before = t.store.toolPermissions.catalog(AGENT).all.find((row) => row.toolName === "read")!;
		deepStrictEqual([before.state, before.granted], ["addable", []]);
		t.store.toolPermissions.ownerGrant(AGENT, { operationId: crypto.randomUUID(), toolName: "read", operations: ["read", "list"] }, OWNER);
		const other = t.request({ toolKey: { sourceKind: "mcp", ownerId: "other_server", originalName: "scan", registrationDigest: "d".repeat(64) }, operation: "read" });
		t.store.answerAgentToolDecision(other.decisionId, t.allow(other.decisionId, other.proposalDigest) as never, OWNER);
		const all = t.store.toolPermissions.catalog(AGENT).all;
		deepStrictEqual(all.find((row) => row.toolName === "read")!.granted, ["list", "read"]);
		deepStrictEqual(all.filter((row) => row.granted.length > 0).map((row) => row.toolName), ["read"]);
	}) },
];

const ORIGIN = "http://127.0.0.1:8700";
const HOST = "127.0.0.1:8700";

export const load = async (src: string, _root: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")), decisions: await import(join(src, "decisions.ts")),
	tools: await import(join(src, "agent/tool-permissions.ts")), delivery: await import(join(src, "agent/tool-delivery.ts")),
});
