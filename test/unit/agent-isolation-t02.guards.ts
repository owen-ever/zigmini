import { deepStrictEqual, notStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import type * as Control from "../../host/omo-bridge/agent-control.ts";
import type * as Catalog from "../../src/agent/tool-catalog.ts";
import type * as Delivery from "../../src/agent/tool-delivery.ts";
import type * as Permissions from "../../src/agent/tool-permissions.ts";
import type * as StoreModule from "../../src/store.ts";
import type * as Decisions from "../../src/decisions.ts";
import type * as Definition from "../../src/agent/definition.ts";
import type * as HubModule from "../../src/hub.ts";
import type * as Approvals from "../../src/approvals.ts";
import type * as Files from "../../src/agent/files.ts";
import type * as ApplyPatch from "../../src/engine/apply-patch.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeExtension, fakeSdk, withAgent } from "../fixtures/agent-control.ts";
import { contractEngineRoot } from "../fixtures/contract-engine.ts";
import { OWNER, withWorld } from "./agent-tool-permissions.guards.ts";

// Guards for plan agent-isolation-review-20261114 todo 2 (managed session pending-deny and the policy receiving boundary).
// The modules are parameters so the mutation run loads mutated copies of src/, host/omo-bridge/ and the t02 engine patch.
// Agent-control guards go through its real registration (the rpc handlers and hooks agentControl installs); Hub guards go through
// a real Hub with a scripted engine connection; engine guards import the E2 dispatch.js with the t02 patch applied by the
// gateway's own applier. No guard copies a helper.
export interface Modules {
	readonly delivery: typeof Delivery;
	readonly control: typeof Control;
	readonly catalog: typeof Catalog;
	readonly tools: typeof Permissions;
	readonly store: typeof StoreModule;
	readonly decisions: typeof Decisions;
	readonly definition: typeof Definition;
	/** Loaded on first use: the Hub module graph is only needed by HUB_GUARDS. */
	readonly hub: () => Promise<{ readonly hub: typeof HubModule; readonly approvals: typeof Approvals; readonly files: typeof Files }>;
	/** Loaded on first use: E2 permission-system/dispatch.js with this tree's t02 patch applied (ENGINE_GUARDS). */
	readonly engine: () => Promise<EngineDispatch>;
}

const DELIVERY = "src/agent/tool-delivery.ts";
const CONTROL = "host/omo-bridge/agent-control.ts";
const PERMISSIONS = "src/agent/tool-permissions.ts";
const HUB = "src/hub.ts";
const PATCH = "host/omo-check/patches/omo-5.1.79-agent-isolation-t02.patch";
const DISPATCH = "@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/dispatch.js";

/** Gateway regions killed by GUARDS: the policy boundary in tool-delivery, the ledger ACK in tool-permissions, agent-control's exposure. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: DELIVERY, anchor: "\tif (view.accessState === \"blocked\") return { revision: view.policyRevision, grants: [], missing: \"deny\", ...legacy };", lines: 1 },
	{ file: DELIVERY, anchor: "\treturn { revision: view.policyRevision, grants: out, missing: \"hold\", ...legacy };", lines: 1 },
	{ file: DELIVERY, anchor: "async function applyEnginePolicy(" },
	{ file: DELIVERY, anchor: "export function boundEngineCommand(" },
	{ file: DELIVERY, anchor: "export async function pushSessionPolicy(" },
	{ file: DELIVERY, anchor: "\t\tactivate: async (ack) => command(\"zgw.agent_tool_activate\"", lines: 1 },
	{ file: PERMISSIONS, anchor: "\tprivate currentRevision(agentId: string): number {" },
	{ file: PERMISSIONS, anchor: "\tinstallPolicy(durableSessionId: string, agentId: string, ack: ManagedPolicyAck)" },
	{ file: PERMISSIONS, anchor: "\tactivatePolicy(durableSessionId: string, agentId: string, ack: ManagedPolicyAck)" },
	{ file: PERMISSIONS, anchor: "\tappliedRevision(durableSessionId: string, agentId: string): number | null {" },
	{ file: PERMISSIONS, anchor: "\tprivate writeSessionPolicy(" },
	{ file: PERMISSIONS, anchor: "\tsessionPolicyAck(durableSessionId: string, agentId: string): SessionPolicyAck | null {" },
	{ file: PERMISSIONS, anchor: "The engine policy loses the legacy tools here, so it is a new revision", lines: 2 },
	{ file: CONTROL, anchor: "\t(pi.rpc as unknown as { handle(name: string, handler: (data: unknown) => unknown): void }).handle(\"zgw.agent_tool_tools\"" },
	{ file: CONTROL, anchor: "function exposeBindingMatches(" },
];
/** Hub regions killed by HUB_GUARDS: the capability gate, the open's bind sequence and the stale-open re-check before the push. */
export const HUB_MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: HUB, anchor: "\t\tif (managed) {" },
	{ file: HUB, anchor: "\t\t\tif (agentTools.bindings.isCurrent(conv.id, issued.identity.sessionIncarnation)) agentTools.bindings.retire(conv.id);", lines: 1 },
	{ file: HUB, anchor: "\t\tif (!agentTools.bindings.isLive(conv.id, issued.identity.sessionIncarnation)) return;", lines: 1 },
	{ file: HUB, anchor: "\t\t\tconst bound = boundEngineCommand((type, params) => omo.command(type, { ...params, sessionId }), binding, { rebind: true, sequence: issued.sequence });", lines: 1 },
	{ file: HUB, anchor: "\tbind(session: ManagedSession, live: () => boolean)" },
	{ file: HUB, anchor: "\tisCurrent(convId: string, incarnation: string): boolean {", lines: 1 },
	{ file: HUB, anchor: "\tisLive(convId: string, incarnation: string): boolean {", lines: 1 },
];
/** Engine regions killed by ENGINE_GUARDS: the '+' lines of the t02 patch's dispatch.js decisions (pending-deny, binding, fence, activation). */
export const ENGINE_MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+    if (!Number.isSafeInteger(policy?.revision) || policy.revision < 0)", lines: 1 },
	{ file: PATCH, anchor: "+export function createPendingPermissionAuthority() {" },
	{ file: PATCH, anchor: "+export function agentToolBinding(value, required, durableSessionId) {" },
	{ file: PATCH, anchor: "+export function agentPolicyFence(state, push, fence) {" },
	{ file: PATCH, anchor: "+export function retireAgentBinding(state, binding, fence) {" },
	{ file: PATCH, anchor: "+export function agentPolicyActivation(state, activate) {" },
	{ file: PATCH, anchor: "+export function managedAgentAuthority(sessionContext, entries) {" },
];

/** The E2 engine source (the 5.1.79 revision-1 build, read only). */
export const engineSource = () => process.env.AGENT_TOOL_ENGINE_SOURCE ?? contractEngineRoot();

export interface EngineDispatch {
	createPolicyPermissionAuthority(policy: unknown): { describe(): Record<string, unknown> };
	createPendingPermissionAuthority(): { describe(): unknown; request(): unknown; checkStart(): unknown; settle(): unknown };
	agentToolBinding(value: unknown, required: unknown, durableSessionId: string): Record<string, unknown>;
	agentBindingDigest(binding: unknown): string;
	agentPolicyDigest(policy: unknown): string;
	agentPolicyFence(state: unknown, push: unknown, fence: unknown): "install" | "duplicate";
	retireAgentBinding(state: unknown, binding: unknown, fence: { bindings: Set<string>; generations: Set<string> }): void;
	agentPolicyActivation(state: unknown, activate: unknown): "activate" | "duplicate";
	managedAgentAuthority(context: unknown, entries: unknown): unknown;
}

/** E2 dispatch.js with `root`'s t02 patch applied by `root`'s applier, after the E2 file hash matches the candidate's original hash. */
async function loadEngine(root: string, applier: typeof ApplyPatch): Promise<EngineDispatch> {
	const source = engineSource();
	const candidate = JSON.parse(readFileSync(join(root, "test/fixtures/agent-isolation-candidate.manifest.json"), "utf8")) as
		{ files: { path: string; originalSha256: string }[] };
	const dir = join(source, "node_modules", DISPATCH, "..");
	const base = readFileSync(join(source, "node_modules", DISPATCH));
	strictEqual(createHash("sha256").update(base).digest("hex"), candidate.files.find((file) => file.path === `node_modules/${DISPATCH}`)?.originalSha256, "E2 dispatch.js");
	const patched = applier.applyPatch(readFileSync(join(root, PATCH), "utf8"), (path) => readFileSync(join(source, "node_modules", path), "utf8")).get(DISPATCH);
	if (patched === undefined) throw new Error("t02_patch_dispatch_missing");
	const temp = mkdtempSync(join(tmpdir(), "zgw-t02-engine-"));
	try {
		writeFileSync(join(temp, "dispatch.js"), patched);
		copyFileSync(join(dir, "types.js"), join(temp, "types.js"));
		return await import(join(temp, "dispatch.js")) as EngineDispatch;
	} finally { rmSync(temp, { recursive: true, force: true }); }
}

export async function load(_src: string, root: string): Promise<Modules> {
	let hub: ReturnType<Modules["hub"]> | undefined, engine: Promise<EngineDispatch> | undefined;
	return {
		delivery: await import(join(root, DELIVERY)), control: await import(join(root, CONTROL)), catalog: await import(join(root, "src/agent/tool-catalog.ts")),
		tools: await import(join(root, PERMISSIONS)), store: await import(join(root, "src/store.ts")), decisions: await import(join(root, "src/decisions.ts")),
		definition: await import(join(root, "src/agent/definition.ts")),
		hub: () => hub ??= (async () => ({ hub: await import(join(root, HUB)), approvals: await import(join(root, "src/approvals.ts")), files: await import(join(root, "src/agent/files.ts")) }))(),
		engine: () => engine ??= (async () => loadEngine(root, await import(join(root, "src/engine/apply-patch.ts"))))(),
	};
}

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
export const BINDING = { role: "agent", agentId: "fixture", convId: "conv-1", convEpoch: 1, lifecycleEpoch: 2, durableSessionId: "session-a",
	sessionIncarnation: "inc-1", gatewayGeneration: "gen-1" } as const;
const POLICY = { revision: 3, missing: "hold" as const, grants: [{ toolName: "edit", resources: [] }, { toolName: "mcp_x", owner: "srv", operation: "q", resources: ["origin:https://a"] }] };
/** The engine's canonical policy form, written out by hand: revision, missing, then each grant's set fields in a fixed order. */
const POLICY_TEXT = '{"revision":3,"missing":"hold","grants":[{"toolName":"edit","resources":[]},{"toolName":"mcp_x","owner":"srv","operation":"q","resources":["origin:https://a"]}]}';
const BINDING_TEXT = '{"role":"agent","agentId":"fixture","convId":"conv-1","convEpoch":1,"lifecycleEpoch":2,"durableSessionId":"session-a","sessionIncarnation":"inc-1","gatewayGeneration":"gen-1"}';
const NONE = { revision: -1 };

type Sent = { type: string; params: Record<string, unknown> };
/** An engine command that answers like the t02 engine: install with the digest of what it received, activate with the same digest. */
function engine(m: Modules, over: { install?: (sent: Sent) => unknown; activate?: (sent: Sent) => unknown } = {}) {
	const sent: Sent[] = [];
	const install = over.install ?? ((s: Sent) => ({ revision: (s.params.policy as { revision: number }).revision, grants: 0, missing: "hold",
		digest: m.delivery.enginePolicyDigest(s.params.policy as never), binding: sha(BINDING_TEXT), phase: "installed" }));
	const activate = over.activate ?? ((s: Sent) => ({ revision: s.params.revision, digest: s.params.digest, binding: sha(BINDING_TEXT), phase: "active" }));
	return { sent, command: async (type: string, params: Record<string, unknown>) => {
		sent.push({ type, params });
		if (type === "zgw.agent_tool_policy") return install({ type, params });
		if (type === "zgw.agent_tool_activate") return activate({ type, params });
		return { ok: true };
	} };
}
const view = (policyRevision = 3) => ({ agentId: "fixture", lifecycleEpoch: 2, accessState: "open" as const, authorityEpoch: 1, policyRevision });
const GRANT = { id: "g", agentId: "fixture", incarnation: 2, authorityEpoch: 1, state: "active" as const, revision: 1, operations: ["write"],
	toolKey: { sourceKind: "builtin", ownerId: "engine", originalName: "edit", registrationDigest: "legacy:unbound" } };

type Handler = (data: unknown) => unknown;
export const CONTEXT = { zgw_role: "agent", zgw_agent: "fixture", zgw_conv: "conv-1", zgw_tool_authority: "managed",
	zgw_tool_binding: JSON.stringify({ role: "agent", agentId: "fixture", convId: "conv-1" }) };
/** Like the engine runner, every handler of an event runs (agent-control and its tool binding both listen to session_start). */
export class Api extends FakeExtension {
	private readonly all = new Map<string, unknown[]>();
	sessionEntries: { type: string; customType: string; data: Record<string, unknown> }[] = [];
	override on: FakeExtension["on"] = (event, handler) => { this.all.set(event, [...this.all.get(event) ?? [], handler]); };
	override async emit(name: string, data: unknown = {}): Promise<unknown> {
		let out: unknown;
		for (const handler of this.all.get(name) ?? []) {
			this.handlers.set(name, handler);
			const result = await super.emit(name, data);
			if (result !== undefined) out = result;
		}
		return out;
	}
}
/** A managed agent session inside withAgent's isolated home and definition server, started through agentControl itself. */
export async function managed(m: Pick<Modules, "control">, home: string, knowledge: string): Promise<Api> {
	const manager = { getSessionId: () => "session-a", getSessionFile: () => join(home, "session-a.jsonl"), getEntries: () => api.sessionEntries };
	const api: Api = new Api({ cwd: knowledge, sessionManager: manager }, "interactive", CONTEXT);
	m.control.default(api, async () => fakeSdk);
	await api.emit("session_start");
	return api;
}
/** zgw.agent_tool_bind as the Hub sends it for this open (AgentToolBindings.bind identity). */
export function bind(api: Api, home: string, identity: Record<string, unknown> = {}) {
	const handler = api.rpcHandlers.get("zgw.agent_tool_bind") as Handler;
	handler({ secret: "a".repeat(64), identity: { ...BINDING, sessionPath: join(home, "session-a.jsonl"), ...identity } });
}
export const tools = (api: Api) => api.rpcHandlers.get("zgw.agent_tool_tools") as Handler;
const refused = (run: () => unknown) => { try { run(); return "accepted"; } catch (error) { return error instanceof Error ? error.message : String(error); } };
/** A getAllTools row as the engine reports it (sourceInfo of the winning registration). */
export const row = (name: string, source: string, path: string, parameters: unknown = { type: "object", properties: {} }) =>
	({ name, parameters, sourceInfo: { source, path, scope: source === "builtin" ? "system" : "user" } });
export function registry(api: Api, rows: readonly ReturnType<typeof row>[]) {
	(api as unknown as { getAllTools: () => readonly ReturnType<typeof row>[] }).getAllTools = () => rows;
}
const ledgerModules = (m: Modules) => ({ store: m.store, decisions: m.decisions, tools: m.tools });
const errorCode = (m: Modules, run: () => unknown) => {
	try { run(); return "no_error"; } catch (error) { if (error instanceof m.tools.AgentToolPermissionError) return error.code; throw error; }
};

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "T02 binding: the engine binding keeps exactly the eight identity fields (the session path is not identity) in a fixed order", run: (m) => {
		const binding = m.delivery.engineBinding({ ...BINDING, sessionPath: "/s/x.jsonl" } as never);
		deepStrictEqual(Object.keys(binding), ["role", "agentId", "convId", "convEpoch", "lifecycleEpoch", "durableSessionId", "sessionIncarnation", "gatewayGeneration"]);
		strictEqual(m.delivery.bindingDigest(binding), sha(BINDING_TEXT));
		for (const [key, value] of Object.entries({ convEpoch: 2, lifecycleEpoch: 3, durableSessionId: "other", sessionIncarnation: "inc-2", gatewayGeneration: "gen-2", agentId: "x" }))
			notStrictEqual(m.delivery.bindingDigest({ ...binding, [key]: value } as never), sha(BINDING_TEXT), key);
	} },
	{ name: "T02 digest: the policy digest is the engine's canonical form; a revision, missing or grant change gives another digest", run: (m) => {
		strictEqual(m.delivery.enginePolicyDigest(POLICY), sha(POLICY_TEXT));
		const variants = [{ ...POLICY, revision: 4 }, { ...POLICY, missing: "deny" as const }, { ...POLICY, grants: POLICY.grants.slice(1) },
			{ ...POLICY, grants: [{ toolName: "write", resources: [] }, POLICY.grants[1]!] }, { ...POLICY, grants: [POLICY.grants[0]!, { ...POLICY.grants[1]!, operation: "r" }] }];
		for (const variant of variants) notStrictEqual(m.delivery.enginePolicyDigest(variant), sha(POLICY_TEXT));
	} },
	{ name: "T02 revision: the store's revision is the engine's revision, from 0 (no change yet) on; 0 and 1 are two policies, never one", run: (m) => withWorld(ledgerModules(m), (t) => {
		deepStrictEqual([m.delivery.enginePolicy(view(0), []).revision, m.delivery.enginePolicy({ ...view(0), accessState: "blocked" }, []).revision,
			m.delivery.enginePolicy(view(1), []).revision, m.delivery.enginePolicy({ ...view(4), accessState: "blocked" }, []).revision], [0, 0, 1, 4]);
		deepStrictEqual([m.delivery.enginePolicy({ ...view(4), accessState: "blocked" }, [GRANT]), m.delivery.enginePolicy(view(4), [GRANT])],
			[{ revision: 4, grants: [], missing: "deny" }, { revision: 4, grants: [{ toolName: "edit", resources: [] }], missing: "hold" }]);
		const ledger = t.store.toolPermissions;
		strictEqual(ledger.policyGrants("agent-a").view.policyRevision, 0);
		strictEqual(errorCode(m, () => ledger.ackPolicy("durable-1", "agent-a", 1)), "policy_conflict");
		deepStrictEqual(ledger.ackPolicy("durable-1", "agent-a", 0), { revision: 0 });
		strictEqual(ledger.appliedRevision("durable-1", "agent-a"), 0);
	}) },
	{ name: "T02 bound install: the push carries the binding (rebind and the open's sequence only when asked); only an install ACK of this content, revision and binding counts", run: async (m) => {
		const good = engine(m);
		const bound = m.delivery.boundEngineCommand(good.command, BINDING, { rebind: true, sequence: 7 });
		deepStrictEqual(await bound("zgw.agent_tool_policy", { policy: POLICY }), { revision: 3, grants: 0, missing: "hold", digest: sha(POLICY_TEXT), binding: sha(BINDING_TEXT), phase: "installed" });
		deepStrictEqual(good.sent[0]!.params, { policy: POLICY, binding: BINDING, rebind: true, bindSequence: 7 });
		await m.delivery.boundEngineCommand(good.command, BINDING)("zgw.agent_tool_policy", { policy: POLICY });
		deepStrictEqual(good.sent[1]!.params, { policy: POLICY, binding: BINDING });
		// An answer without the two-phase boundary, of other content, revision or binding, or with an unknown phase is no ACK of this policy.
		const ack = { revision: 3, digest: sha(POLICY_TEXT), binding: sha(BINDING_TEXT), phase: "installed" };
		for (const answer of [{ revision: 3, grants: 0, missing: "hold" }, { ...ack, phase: undefined }, { ...ack, phase: "applied" }, { ...ack, digest: sha("other") },
			{ ...ack, binding: sha("other") }, { ...ack, revision: 4 }, null]) {
			const other = engine(m, { install: () => answer });
			deepStrictEqual(await m.delivery.boundEngineCommand(other.command, BINDING)("zgw.agent_tool_policy", { policy: POLICY }), NONE, JSON.stringify(answer));
		}
		// An install ACK that reports the policy already active (an idempotent re-send) also counts.
		const again = engine(m, { install: () => ({ ...ack, phase: "active", duplicate: true }) });
		deepStrictEqual(await m.delivery.boundEngineCommand(again.command, BINDING)("zgw.agent_tool_policy", { policy: POLICY }), { ...ack, phase: "active", duplicate: true });
	} },
	{ name: "T02 bound activate: activate carries the binding and counts only as an active ACK of the same revision, digest and binding; expose carries the binding", run: async (m) => {
		const good = engine(m);
		const bound = m.delivery.boundEngineCommand(good.command, BINDING);
		const port = m.delivery.engineCommands(bound);
		deepStrictEqual(await port.activate!({ revision: 3, digest: sha(POLICY_TEXT), binding: sha(BINDING_TEXT), phase: "installed" }),
			{ revision: 3, digest: sha(POLICY_TEXT), binding: sha(BINDING_TEXT), phase: "active" });
		deepStrictEqual(good.sent[0], { type: "zgw.agent_tool_activate", params: { revision: 3, digest: sha(POLICY_TEXT), binding: BINDING } });
		const ok = { revision: 3, digest: sha(POLICY_TEXT), binding: sha(BINDING_TEXT), phase: "active" };
		for (const answer of [{ ...ok, phase: "installed" }, { ...ok, digest: sha("x") }, { ...ok, revision: 2 }, { ...ok, binding: sha("x") }, { revision: 3 }, null]) {
			const other = engine(m, { activate: () => answer });
			deepStrictEqual(await m.delivery.boundEngineCommand(other.command, BINDING)("zgw.agent_tool_activate", { revision: 3, digest: sha(POLICY_TEXT) }), NONE, JSON.stringify(answer));
		}
		await bound("extension_request", { name: "zgw.agent_tool_tools", data: { revision: 3, names: ["edit"] } });
		await bound("zgw.agent_tool_execute", { operationId: "op-1" });
		await bound("extension_request", { name: "zgw.agent_warnings" });
		deepStrictEqual(good.sent.slice(1).map((s) => s.params), [{ name: "zgw.agent_tool_tools", data: { revision: 3, names: ["edit"], binding: BINDING } },
			{ operationId: "op-1" }, { name: "zgw.agent_warnings" }]);
	} },
	{ name: "T02 session policy: install ACK stored first, then activate, then its record, then expose; a lost or mismatched activate leaves only the install and exposes nothing", run: async (m) => {
		const run = async (command: (type: string, params: Record<string, unknown>) => Promise<unknown>) => {
			const steps: unknown[] = [];
			const ledger = { mode: () => "managed" as const, policyGrants: () => ({ view: view(), grants: [GRANT] }),
				ackPolicy: (...args: unknown[]) => { steps.push(["ack", ...args]); },
				installPolicy: (...args: unknown[]) => { steps.push(["install", ...args]); }, activatePolicy: (...args: unknown[]) => { steps.push(["active", ...args]); } };
			const traced = async (type: string, params: Record<string, unknown>) => { steps.push([type]); return command(type, params); };
			let outcome: unknown;
			try { outcome = await m.delivery.pushSessionPolicy({ ledger, engine: m.delivery.engineCommands(m.delivery.boundEngineCommand(traced, BINDING)) },
				{ agentId: "fixture", durableSessionId: "session-a" }); } catch (error) { outcome = String(error); }
			return { outcome, steps };
		};
		const digest = m.delivery.enginePolicyDigest(m.delivery.withSessionBaseline(m.delivery.enginePolicy(view(), [GRANT])));
		const ack = { revision: 3, digest, binding: sha(BINDING_TEXT) };
		deepStrictEqual(await run(engine(m).command), { outcome: { state: "applied", revision: 3 }, steps: [["zgw.agent_tool_policy"], ["install", "session-a", "fixture", ack],
			["zgw.agent_tool_activate"], ["active", "session-a", "fixture", ack], ["extension_request"]] });
		deepStrictEqual(await run(engine(m, { activate: () => ({ ...ack, digest: sha("x"), phase: "active" }) }).command), { outcome: { state: "policy_unacknowledged", revision: 3 },
			steps: [["zgw.agent_tool_policy"], ["install", "session-a", "fixture", ack], ["zgw.agent_tool_activate"]] });
		deepStrictEqual(await run(engine(m, { activate: () => { throw new Error("activate_lost"); } }).command), { outcome: "Error: activate_lost",
			steps: [["zgw.agent_tool_policy"], ["install", "session-a", "fixture", ack], ["zgw.agent_tool_activate"]] });
		deepStrictEqual(await run(engine(m, { install: () => ({ ...ack, binding: sha("another-open"), phase: "installed" }) }).command),
			{ outcome: { state: "policy_unacknowledged", revision: 3 }, steps: [["zgw.agent_tool_policy"]] });
		// An unmanaged single-phase engine (no binding, no phase) records a revision ACK once and never activates.
		const single = await (async () => {
			const steps: unknown[] = [];
			const ledger = { mode: () => "managed" as const, policyGrants: () => ({ view: view(), grants: [GRANT] }), ackPolicy: (...args: unknown[]) => { steps.push(["ack", ...args]); } };
			const out = await m.delivery.pushSessionPolicy({ ledger, engine: m.delivery.engineCommands(async (type, params) => { steps.push([type]); return type === "zgw.agent_tool_policy" ? { revision: 3 } : {}; }) },
				{ agentId: "fixture", durableSessionId: "session-a" });
			return { out, steps };
		})();
		deepStrictEqual(single, { out: { state: "applied", revision: 3 }, steps: [["zgw.agent_tool_policy"], ["ack", "session-a", "fixture", 3], ["extension_request"]] });
		// A two-step install ACK with no way to activate it (an engine port or a ledger without activate) applies and exposes nothing.
		const installOnly = { revision: 3, digest, binding: sha(BINDING_TEXT), phase: "installed" as const };
		const partial = async (port: { activate?: boolean }, ledgerActivate: boolean) => {
			const steps: string[] = [];
			const ledger = { mode: () => "managed" as const, policyGrants: () => ({ view: view(), grants: [GRANT] }), ackPolicy: () => { steps.push("ack"); },
				installPolicy: () => { steps.push("install"); }, ...(ledgerActivate ? { activatePolicy: () => { steps.push("active"); } } : {}) };
			const engine = { policy: async () => installOnly, execute: async () => ({ executed: false, state: "x" }), resume: async () => ({ accepted: false, duplicate: false }),
				expose: async () => { steps.push("expose"); }, ...(port.activate ? { activate: async () => { steps.push("activate"); return { ...installOnly, phase: "active" as const }; } } : {}) };
			return { out: await m.delivery.pushSessionPolicy({ ledger, engine }, { agentId: "fixture", durableSessionId: "session-a" }), steps };
		};
		deepStrictEqual(await partial({}, true), { out: { state: "policy_unacknowledged", revision: 3 }, steps: ["install"] });
		deepStrictEqual(await partial({ activate: true }, false), { out: { state: "policy_unacknowledged", revision: 3 }, steps: ["install"] });
		deepStrictEqual(await partial({ activate: true }, true), { out: { state: "applied", revision: 3 }, steps: ["install", "activate", "active", "expose"] });
	} },
	{ name: "T02 apply: the delivery itself counts an activate ACK only when it is active and names the install's revision, digest and binding", run: async (m) => {
		const installed = { revision: 3, digest: "d".repeat(64), binding: "b".repeat(64), phase: "installed" };
		const outcome = async (active: unknown) => {
			const steps: string[] = [];
			const ledger = { mode: () => "managed" as const, policyGrants: () => ({ view: view(), grants: [] }), ackPolicy: () => { steps.push("ack"); },
				installPolicy: () => { steps.push("install"); }, activatePolicy: () => { steps.push("active"); } };
			const port = m.delivery.engineCommands(async (type) => type === "zgw.agent_tool_policy" ? installed : type === "zgw.agent_tool_activate" ? active : {});
			return { out: (await m.delivery.pushSessionPolicy({ ledger, engine: port }, { agentId: "fixture", durableSessionId: "session-a" })).state, steps };
		};
		const exact = { revision: 3, digest: installed.digest, binding: installed.binding, phase: "active" };
		deepStrictEqual(await outcome(exact), { out: "applied", steps: ["install", "active"] });
		for (const wrong of [{ ...exact, phase: "installed" }, { ...exact, revision: 2 }, { ...exact, digest: "e".repeat(64) }, { ...exact, binding: "c".repeat(64) }])
			deepStrictEqual(await outcome(wrong), { out: "policy_unacknowledged", steps: ["install"] }, JSON.stringify(wrong));
	} },
	{ name: "T02 delivery: another open's install ACK or a refused activate reserves, starts and executes nothing; the matching pair records install then active, then starts", run: async (m) => {
		const deliver = async (command: (type: string, params: Record<string, unknown>) => Promise<unknown>) => {
			const calls: unknown[] = [];
			const ledger = { invocation: () => ({ state: "ready" as const, agentId: "fixture", executorGeneration: 1, resultRef: null }), policy: () => ({ view: view(), grants: [] }),
				policyAck: (revision: number, ack?: { phase?: string }) => { calls.push(["ack", revision, ack?.phase ?? null]); },
				policyActive: (ack: { phase?: string }) => { calls.push(["active", ack.phase]); },
				reserve: () => { calls.push("reserve"); }, start: () => { calls.push("start"); return { state: "cancelled" as const, reason: "fixture_stop" }; },
				result: () => { calls.push("result"); return { continuationId: "c" }; } };
			// Agent isolation todo 3: the held call is the card's call from the card's input (the t03 engine's inspection), so the policy steps run.
			const held = { operationId: "agent-op:t", toolCallId: "t", toolName: "edit", input: null, sessionId: "session-a", onBranch: true, state: "held",
				origin: { clientInputId: "input-t", userEntryId: "u", assistantEntryId: "a" } };
			const inspected = async (type: string, params: Record<string, unknown>) => type === "zgw.agent_tool_inspect" ? held : command(type, params);
			const out = await m.delivery.deliverGrantedOperation({ ledger: { ...ledger, bindOrigin: () => true }, engine: m.delivery.engineCommands(m.delivery.boundEngineCommand(inspected, BINDING)) },
				{ invocationId: "i", operationId: "agent-op:t", generation: 1, collaboration: false,
					binding: { toolCallId: "t", toolName: "edit", args: null, durableSessionId: "session-a", originClientInputId: "input-t" } });
			return { out, calls };
		};
		const other = engine(m, { install: (s) => ({ revision: 3, digest: m.delivery.enginePolicyDigest(s.params.policy as never), binding: sha("gen-old"), phase: "installed" }) });
		deepStrictEqual(await deliver(other.command), { out: { state: "policy_unacknowledged", revision: 3 }, calls: [] });
		deepStrictEqual(other.sent.map((s) => s.type), ["zgw.agent_tool_policy"]);
		deepStrictEqual(await deliver(engine(m, { activate: () => ({ revision: 2, phase: "active" }) }).command), { out: { state: "policy_unacknowledged", revision: 3 }, calls: [["ack", 3, "installed"]] });
		deepStrictEqual(await deliver(engine(m).command), { out: { state: "cancelled", reason: "fixture_stop" }, calls: [["ack", 3, "installed"], ["active", "active"], "reserve", "start"] });
	} },
	{ name: "T02 ledger: an install ACK is stored with binding, revision and digest but is not applied; only the exact activate applies it; same revision with other content conflicts", run: (m) => withWorld(ledgerModules(m), (t) => {
		const ledger = t.store.toolPermissions;
		const ack = { revision: 0, digest: "d".repeat(64), binding: "b".repeat(64) };
		deepStrictEqual(ledger.installPolicy("durable-1", "agent-a", ack), { revision: 0, state: "installed" });
		deepStrictEqual([ledger.appliedRevision("durable-1", "agent-a"), ledger.sessionPolicyAck("durable-1", "agent-a")],
			[null, { state: "installed", revision: 0, digest: ack.digest, binding: ack.binding }]);
		const row = () => t.db().query("SELECT status, executor_generation, desired_revision, applied_revision, ack_kind FROM agent_tool_session_policy WHERE durable_session_id = 'durable-1'").get();
		deepStrictEqual(row(), { status: "installed", executor_generation: 0, desired_revision: 0, applied_revision: null, ack_kind: "installed" });
		strictEqual(errorCode(m, () => ledger.installPolicy("durable-2", "agent-a", { ...ack, binding: "not-a-digest" })), "policy_conflict");
		strictEqual(errorCode(m, () => ledger.installPolicy("durable-2", "agent-a", { ...ack, digest: "not-a-digest" })), "policy_conflict");
		strictEqual(errorCode(m, () => ledger.activatePolicy("durable-1", "agent-z", ack)), "policy_conflict");
		for (const wrong of [{ ...ack, digest: "e".repeat(64) }, { ...ack, binding: "c".repeat(64) }, { ...ack, revision: 1 }])
			strictEqual(errorCode(m, () => ledger.activatePolicy("durable-1", "agent-a", wrong)), "policy_conflict", JSON.stringify(wrong));
		strictEqual(errorCode(m, () => ledger.activatePolicy("durable-2", "agent-a", ack)), "policy_conflict");
		strictEqual(ledger.appliedRevision("durable-1", "agent-a"), null);
		deepStrictEqual(ledger.activatePolicy("durable-1", "agent-a", ack), { revision: 0, state: "applied" });
		deepStrictEqual([ledger.appliedRevision("durable-1", "agent-a"), ledger.sessionPolicyAck("durable-1", "agent-a")], [0, { state: "applied", revision: 0, digest: ack.digest, binding: ack.binding }]);
		deepStrictEqual(row(), { status: "applied", executor_generation: 0, desired_revision: 0, applied_revision: 0, ack_kind: "active" });
		strictEqual(ledger.sessionPolicyAck("durable-1", "agent-b"), null);
		// The same install again (an ACK lost on the way back) is idempotent and keeps the policy applied; other content is a conflict.
		deepStrictEqual(ledger.installPolicy("durable-1", "agent-a", ack), { revision: 0, state: "applied" });
		strictEqual(ledger.appliedRevision("durable-1", "agent-a"), 0);
		strictEqual(errorCode(m, () => ledger.installPolicy("durable-1", "agent-a", { ...ack, digest: "f".repeat(64) })), "policy_conflict");
		// An install of a revision that is not the current one is refused.
		strictEqual(errorCode(m, () => ledger.installPolicy("durable-1", "agent-a", { ...ack, revision: 1 })), "policy_conflict");
		// Another binding (a new open) replaces the record and is not applied until its own activate.
		const next = { ...ack, binding: "c".repeat(64) };
		deepStrictEqual(ledger.installPolicy("durable-1", "agent-a", next), { revision: 0, state: "installed" });
		strictEqual(ledger.appliedRevision("durable-1", "agent-a"), null);
		// After the store moves to revision 1 an install of revision 0 can never be activated as revision 1.
		const req = t.request();
		t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as never, OWNER);
		strictEqual(ledger.policyGrants("agent-a").view.policyRevision, 1);
		strictEqual(errorCode(m, () => ledger.activatePolicy("durable-1", "agent-a", { ...next, revision: 1 })), "policy_conflict");
		strictEqual(errorCode(m, () => ledger.activatePolicy("durable-1", "agent-a", next)), "policy_conflict");
		strictEqual(ledger.appliedRevision("durable-1", "agent-a"), null);
	}) },
	{ name: "T02 ledger: a session ACK written before the two-phase ledger is unknown (never applied) until a new ACK replaces it", run: (m) => withWorld(ledgerModules(m), (t) => {
		const ledger = t.store.toolPermissions;
		ledger.ackPolicy("durable-1", "agent-a", 0);
		strictEqual(ledger.appliedRevision("durable-1", "agent-a"), 0);
		// The columns of the two-phase ledger are empty on a row an earlier gateway wrote.
		t.db().query("UPDATE agent_tool_session_policy SET ack_kind = NULL, policy_digest = NULL, binding_digest = NULL WHERE durable_session_id = 'durable-1'").run();
		deepStrictEqual([ledger.appliedRevision("durable-1", "agent-a"), ledger.sessionPolicyAck("durable-1", "agent-a")?.state], [null, "unknown"]);
		ledger.ackPolicy("durable-1", "agent-a", 0);
		strictEqual(ledger.appliedRevision("durable-1", "agent-a"), 0);
		// A row of unknown kind is never activated, even when its digests name the ACK; a new install records it again.
		const ack = { revision: 0, digest: "d".repeat(64), binding: "b".repeat(64) };
		ledger.installPolicy("durable-1", "agent-a", ack);
		t.db().query("UPDATE agent_tool_session_policy SET ack_kind = NULL WHERE durable_session_id = 'durable-1'").run();
		strictEqual(errorCode(m, () => ledger.activatePolicy("durable-1", "agent-a", ack)), "policy_conflict");
		deepStrictEqual([ledger.appliedRevision("durable-1", "agent-a"), ledger.sessionPolicyAck("durable-1", "agent-a")?.state], [null, "unknown"]);
		deepStrictEqual(ledger.installPolicy("durable-1", "agent-a", ack), { revision: 0, state: "installed" });
		strictEqual(ledger.sessionPolicyAck("durable-1", "agent-a")?.state, "installed");
	}) },
	{ name: "T02 ledger: switching a legacy agent to managed changes the engine policy, so it is a new revision (one revision never names two contents)", run: (m) => withWorld(ledgerModules(m), (t) => {
		const items = m.definition.legacyToolScopes({ fields: { name: "A", description: "d", tools: { web: false } }, origins: {} }, "/agents/agent-a/knowledge");
		const card = t.store.createAgentToolMigration("agent-a", "agent-conv", items)!;
		const before = t.store.toolPermissions.policyGrants("agent-a");
		const legacy = m.delivery.enginePolicy(before.view, before.grants, before.mode);
		t.store.answerAgentToolDecision(card.decisionId, { expectedRevision: t.store.getDecision(card.decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer",
			response: { toolMigration: { proposalDigest: card.proposalDigest, items: Object.fromEntries(items.map((item) => [item.id, "deny"])) } } } as never, OWNER);
		strictEqual(t.store.toolPermissions.policyGrants("agent-a").view.policyRevision, before.view.policyRevision);
		strictEqual(t.store.toolPermissions.applyMigrationAtIdle("agent-a"), true);
		const after = t.store.toolPermissions.policyGrants("agent-a");
		const managedPolicy = m.delivery.enginePolicy(after.view, after.grants, after.mode);
		deepStrictEqual([after.mode, after.view.policyRevision, managedPolicy.revision], ["managed", before.view.policyRevision + 1, legacy.revision + 1]);
		notStrictEqual(m.delivery.enginePolicyDigest(managedPolicy), m.delivery.enginePolicyDigest(legacy));
	}) },
	{ name: "T02 expose: a managed session applies a tool push only with this open's exact binding; revisions from 0 rise within one binding; a new open starts its own order", run: async (m) => withAgent(m.control, async (w) => {
		const f = { home: w.home, api: await managed(m, w.home, w.knowledge) };
		registry(f.api, [row("generate_image", "builtin", "builtin:generate_image"), row("lsp_symbols", "builtin", "builtin:lsp_symbols")]);
		// Malformed pushes are refused before anything else is read.
		for (const data of [null, [], { revision: -1, names: [] }, { revision: 1.5, names: [] }, { revision: "1", names: [] }, { revision: 1, names: "edit" },
			{ revision: 1, names: [""] }, { revision: 1, names: [7] }, { revision: 1 }])
			strictEqual(refused(() => tools(f.api)(data)), "agent_tool_tools_invalid", JSON.stringify(data));
		// Before the Hub bound this open, no exposure is applied.
		strictEqual(refused(() => tools(f.api)({ revision: 0, names: ["generate_image"], binding: BINDING })), "agent_tool_tools_binding_mismatch");
		bind(f.api, f.home);
		for (const change of [{ durableSessionId: "session-b" }, { sessionIncarnation: "inc-0" }, { lifecycleEpoch: 1 }, { gatewayGeneration: "gen-0" }, { convId: "conv-2" }])
			strictEqual(refused(() => tools(f.api)({ revision: 1, names: ["generate_image"], binding: { ...BINDING, ...change } })), "agent_tool_tools_binding_mismatch");
		strictEqual(refused(() => tools(f.api)({ revision: 1, names: ["generate_image"] })), "agent_tool_tools_binding_mismatch");
		// The store's first state is revision 0: an empty exposure, then revision 1 adds a tool.
		deepStrictEqual(tools(f.api)({ revision: 0, names: [], binding: BINDING }), { revision: 0, applied: true });
		ok(!f.api.active.includes("generate_image"));
		deepStrictEqual(tools(f.api)({ revision: 1, names: ["generate_image"], binding: BINDING }), { revision: 1, applied: true });
		ok(f.api.active.includes("generate_image"));
		deepStrictEqual(tools(f.api)({ revision: 1, names: ["generate_image"], binding: BINDING }), { revision: 1, applied: true });
		strictEqual(refused(() => tools(f.api)({ revision: 1, names: ["lsp_symbols"], binding: BINDING })), "agent_tool_tools_revision_conflict");
		// A marker of the old provisional push has no meaning: the same revision with other names is still a conflict.
		strictEqual(refused(() => tools(f.api)({ revision: 1, names: [], binding: BINDING, provisional: true })), "agent_tool_tools_revision_conflict");
		deepStrictEqual(tools(f.api)({ revision: 0, names: ["lsp_symbols"], binding: BINDING }), { revision: 1, applied: false });
		ok(f.api.active.includes("generate_image") && !f.api.active.includes("lsp_symbols"));
		// A new open (the Hub rebinds) is a new binding: its revisions are not compared with the old open's.
		const reopened = { ...BINDING, sessionIncarnation: "inc-2" };
		bind(f.api, f.home, { sessionIncarnation: "inc-2" });
		strictEqual(refused(() => tools(f.api)({ revision: 5, names: ["generate_image"], binding: BINDING })), "agent_tool_tools_binding_mismatch");
		deepStrictEqual(tools(f.api)({ revision: 0, names: ["lsp_symbols"], binding: reopened }), { revision: 0, applied: true });
		ok(f.api.active.includes("lsp_symbols") && !f.api.active.includes("generate_image"));
		await f.api.emit("session_shutdown");
	}, { context: CONTEXT }) },
	{ name: "T02 expose: a granted name is exposed only when its winning registration is the catalogued owner and the agent role may hold it", run: async (m) => withAgent(m.control, async (w) => {
		const f = { home: w.home, api: await managed(m, w.home, w.knowledge) };
		bind(f.api, f.home);
		registry(f.api, [row("generate_image", "builtin", "builtin:generate_image"), row("lsp_symbols", "user", "/opt/other/ext.js"),
			row("zgw_work_report", "local", join(m.catalog.GATEWAY_EXTENSION_DIR, "work-tools.ts"))]);
		deepStrictEqual(tools(f.api)({ revision: 4, names: ["generate_image", "lsp_symbols", "zgw_work_report", "not_registered"], binding: BINDING }), { revision: 4, applied: true });
		// The catalogued builtin is exposed; a foreign extension's same-name tool, a work-only tool and an unregistered name are not.
		deepStrictEqual(["generate_image", "lsp_symbols", "zgw_work_report", "not_registered"].map((name) => f.api.active.includes(name)), [true, false, false, false]);
		// Without the engine registry nothing granted is exposed (an unknown winner never borrows the grant).
		registry(f.api, []);
		deepStrictEqual(tools(f.api)({ revision: 5, names: ["generate_image"], binding: BINDING }), { revision: 5, applied: true });
		ok(!f.api.active.includes("generate_image"));
		await f.api.emit("session_shutdown");
	}, { context: CONTEXT }) },
	{ name: "T02 held request: the card names the winning registration's key with the engine's dispatch identity; a role-only tool gets no card", run: async (m) => withAgent(m.control, async (w) => {
		const f = { home: w.home, api: await managed(m, w.home, w.knowledge) };
		bind(f.api, f.home);
		const mcpParams = { type: "object", properties: { server: { type: "string" } } };
		registry(f.api, [row("generate_image", "builtin", "builtin:generate_image"), row("mcp_grep_app_searchGitHub", "builtin", m.catalog.MCP_EXTENSION_PATH, mcpParams),
			row("zgw_work_report", "local", join(m.catalog.GATEWAY_EXTENSION_DIR, "work-tools.ts"))]);
		const entries = f.api.sessionEntries;
		const bodies: Record<string, unknown>[] = [];
		const realFetch = globalThis.fetch;
		globalThis.fetch = Object.assign(async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
			if (String(input).endsWith("/internal/agent-tools/request")) { bodies.push(JSON.parse(new TextDecoder().decode(init?.body as Uint8Array))); return Response.json({ requestId: "r" }); }
			return realFetch(input, init);
		}, { preconnect: realFetch.preconnect });
		try {
			const hold = async (toolName: string, toolCallId: string, input: Record<string, unknown>, identity?: Record<string, unknown>) => {
				const operationId = `agent-op:${toolCallId}`;
				entries.push({ type: "custom", customType: "agent_tool_operation", data: { operationId, requestId: `agent-tool-request:${operationId}`, toolName, toolCallId, input, path: "direct",
					...(identity ? { identity } : {}) } });
				await f.api.emit("tool_execution_end", { toolCallId, toolName, isError: true,
					result: { content: [{ type: "text", text: JSON.stringify({ state: "permission_pending", requestId: `agent-tool-request:${operationId}`, operationId }) }] } });
			};
			await hold("generate_image", "tc-1", { prompt: "x" });
			await hold("mcp_grep_app_searchGitHub", "tc-2", { query: "q" }, { owner: "mcp", operation: JSON.stringify(["grep_app", "searchGitHub"]) });
			await hold("zgw_work_report", "tc-3", { summary: "x" });
			// A held tool the engine registry does not list keeps the catalog row of its name as the key (legacy).
			await hold("write", "tc-4", { path: "notes/a.md", content: "x" });
		} finally { globalThis.fetch = realFetch; }
		const keyOf = (name: string, parameters: unknown, sourceInfo: Record<string, string>, identity?: Record<string, unknown>) =>
			m.catalog.describeTool(m.catalog.registrationOf({ name, parameters, sourceInfo, ...(identity ? { identity } : {}) })).key;
		deepStrictEqual(bodies.map((body) => body.toolKey), [
			keyOf("generate_image", { type: "object", properties: {} }, { source: "builtin", path: "builtin:generate_image", scope: "system" }),
			keyOf("mcp_grep_app_searchGitHub", mcpParams, { source: "builtin", path: m.catalog.MCP_EXTENSION_PATH, scope: "system" }, { operation: JSON.stringify(["grep_app", "searchGitHub"]) }),
			m.catalog.describeTool({ name: "write", sourceKind: "builtin", ownerId: "engine", originalName: "write", parameters: null }).key,
		]);
		deepStrictEqual(bodies.map((body) => (body.toolKey as { sourceKind: string; ownerId: string }).sourceKind + "/" + (body.toolKey as { ownerId: string }).ownerId), ["builtin/engine", "mcp/grep_app", "builtin/engine"]);
		ok(f.api.emitted.some((event) => JSON.stringify(event.data).includes("agent_tool_request_refused:role_only")));
		await f.api.emit("session_shutdown");
	}, { context: CONTEXT }) },
];

const CAPABILITY = "agent_tool_authority_binding";
/** Reject after `ms`; clears its timer either way. */
function within<T>(promise: Promise<T>, label: string, ms = 10_000): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	return Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`timeout:${label}`)), ms); })]).finally(() => clearTimeout(timer));
}
export type Call = { type: string; params: Record<string, unknown> };
/**
 * A real Hub over a scripted engine connection; `answer` may hold a command (it returns a promise) to build an exact interleaving.
 * `opened` is the engine's open_session answer for the command's params (todo 16 reuses this with the durable id the opened file reports).
 * By default it creates the session as the engine does: with the `durableSessionId` the open asks for, else "durable-1".
 */
export async function withHub(m: Modules, protocolInfo: unknown, answer: (call: Call, calls: Call[]) => unknown,
	run: (h: { hub: InstanceType<typeof HubModule.Hub>; store: InstanceType<typeof StoreModule.Store>; agentId: string; convId: string; calls: Call[];
		bindings: InstanceType<typeof HubModule.AgentToolBindings> }) => Promise<void>,
	opened: (params: Record<string, unknown>) => unknown = (params) => ({ sessionId: "rpc-1", state: { sessionId: typeof params.durableSessionId === "string" ? params.durableSessionId : "durable-1" } })): Promise<void> {
	const { hub: hubModule, approvals, files: filesModule } = await m.hub();
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t02-hub-")));
	const store = new m.store.Store(join(home, "data"));
	const files = new filesModule.AgentFileStore({ ZIGMINI_HOME: home });
	const calls: Call[] = [];
	const omo = { protocolInfo, command: async (type: string, params: Record<string, unknown>) => {
		const call = { type, params };
		calls.push(call);
		if (type === "open_session") return opened(params);
		if (type === "get_commands") return { commands: [] };
		return await answer(call, calls) ?? {};
	} };
	const bindings = new hubModule.AgentToolBindings();
	const hub = new hubModule.Hub(store, new approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" } as never, { cwd: join(home, "work"), sessionDir: join(home, "sessions"),
		permissionPreset: "read-only", sttLanguage: "ko", agents: files, agentTools: { bindings, ready: () => {} } }, () => {});
	try {
		hub.attachOmo(omo as never);
		await hub.onOmoStatus("ready");
		const agentId = files.create("---\nname: Coach\ndescription: Practice\n---\nROLE_FIXTURE\n");
		const conv = hub.createConversation("Coach", agentId);
		await run({ hub, store, agentId, convId: conv.id, calls, bindings });
	} finally {
		await hub.onOmoStatus("disconnected");
		store.close();
		rmSync(home, { recursive: true, force: true });
	}
}
const policies = (calls: Call[]) => calls.filter((call) => call.type === "zgw.agent_tool_policy");
const incarnationOf = (call: Call) => (call.params.binding as { sessionIncarnation?: string } | undefined)?.sessionIncarnation;
export const bindCalls = (calls: Call[]) => calls.filter((call) => call.type === "extension_request" && call.params.name === "zgw.agent_tool_bind");
const boundIncarnation = (call: Call) => ((call.params.data as { identity: { sessionIncarnation: string } }).identity.sessionIncarnation);

export const HUB_GUARDS: readonly Guard<Modules>[] = [
	{ name: "T02 Hub gate: an engine whose capabilities are missing, not a list, or without the managed boundary never opens an agent session", run: async (m) => {
		for (const protocolInfo of [null, {}, { capabilities: "agent_tool_authority_binding" }, { capabilities: { agent_tool_authority_binding: true } }, { capabilities: ["multi_session"] }]) {
			await withHub(m, protocolInfo, () => ({}), async (h) => {
				const out = await h.hub.commands(h.convId).then(() => "opened", (error: unknown) => String(error));
				deepStrictEqual([out, h.calls.filter((call) => call.type === "open_session").length], ["Error: agent_authority_unsupported", 0], JSON.stringify(protocolInfo));
				ok(h.store.eventsAfter(h.convId, 0).some((event) => event.type === "error" && JSON.stringify(event.data).includes("agent_authority_unsupported")));
			});
		}
	} },
	{ name: "T02 Hub gate: an engine with the boundary opens the session managed and its first policy is this open's rebind with its bind sequence", run: async (m) => {
		await withHub(m, { capabilities: ["multi_session", CAPABILITY] }, () => ({}), async (h) => {
			await h.hub.commands(h.convId).catch(() => undefined);
			const opened = h.calls.find((call) => call.type === "open_session");
			// Todo 16 (F14): the new file's identity is the one the Hub chose for the open; the scripted engine created the session with it.
			const minted = opened?.params.durableSessionId;
			strictEqual(typeof minted, "string");
			strictEqual((opened?.params.context as Record<string, string> | undefined)?.zgw_tool_binding, m.delivery.bindingContext({ role: "agent", agentId: h.agentId, convId: h.convId }));
			const [bound] = bindCalls(h.calls);
			const [policy] = policies(h.calls);
			deepStrictEqual([policy?.params.rebind, policy?.params.bindSequence, policy?.params.binding], [true, 1, { role: "agent", agentId: h.agentId, convId: h.convId, convEpoch: 1,
				lifecycleEpoch: h.store.toolPermissions.policyGrants(h.agentId).view.lifecycleEpoch, durableSessionId: minted, sessionIncarnation: boundIncarnation(bound!),
				gatewayGeneration: h.bindings.generation }]);
			strictEqual(JSON.stringify((bound!.params.data as { identity: unknown }).identity), JSON.stringify({ role: "agent", agentId: h.agentId, convId: h.convId, convEpoch: 1,
				lifecycleEpoch: h.store.toolPermissions.policyGrants(h.agentId).view.lifecycleEpoch, sessionPath: (bound!.params.data as { identity: { sessionPath: string } }).identity.sessionPath,
				durableSessionId: minted, sessionIncarnation: boundIncarnation(bound!), gatewayGeneration: h.bindings.generation }));
			// The scripted engine answered without the boundary's ACK, so nothing is recorded or applied for the session.
			deepStrictEqual([h.store.toolPermissions.appliedRevision(String(minted), h.agentId), h.store.toolPermissions.sessionPolicyAck(String(minted), h.agentId)], [null, null]);
		});
	} },
	{ name: "T02 Hub stale open: an open whose bind answer arrives after a newer open never pushes its binding and never replaces the newer open's binding", run: async (m) => {
		const firstBind = Promise.withResolvers<void>(), releaseFirst = Promise.withResolvers<void>();
		let binds = 0;
		await withHub(m, { capabilities: [CAPABILITY] }, async (call) => {
			if (call.type === "extension_request" && call.params.name === "zgw.agent_tool_bind" && ++binds === 1) {
				firstBind.resolve();
				await releaseFirst.promise;
			}
			return {};
		}, async (h) => {
			// Open A reaches the bind and waits there; the engine connection drops and comes back; open B binds and pushes.
			const openA = h.hub.commands(h.convId).then(() => "opened", (error: unknown) => String(error));
			await within(firstBind.promise, "first_bind");
			await h.hub.onOmoStatus("disconnected");
			await h.hub.onOmoStatus("ready");
			await within(h.hub.commands(h.convId), "open_b");
			const [bindA, bindB] = bindCalls(h.calls);
			const a = boundIncarnation(bindA!), b = boundIncarnation(bindB!);
			notStrictEqual(a, b);
			deepStrictEqual(policies(h.calls).map(incarnationOf), [b]);
			// When A's bind answer finally arrives, A is stale: it pushes nothing and the session keeps B's binding.
			releaseFirst.resolve();
			strictEqual(await within(openA, "open_a"), "Error: stale_open_session");
			deepStrictEqual(policies(h.calls).map(incarnationOf), [b]);
			await h.hub.refreshAgentToolPolicy(h.agentId);
			deepStrictEqual(policies(h.calls).map(incarnationOf), [b, b]);
			deepStrictEqual(policies(h.calls).map((call) => call.params.rebind ?? false), [true, false]);
			deepStrictEqual([h.bindings.isCurrent(h.convId, a), h.bindings.isCurrent(h.convId, b)], [false, true]);
		});
	} },
	{ name: "T02 Hub stale open: an open whose bind answer arrives after the connection dropped and came back (no newer open) pushes nothing", run: async (m) => {
		const firstBind = Promise.withResolvers<void>(), releaseFirst = Promise.withResolvers<void>();
		await withHub(m, { capabilities: [CAPABILITY] }, async (call) => {
			if (call.type === "extension_request" && call.params.name === "zgw.agent_tool_bind") {
				firstBind.resolve();
				await releaseFirst.promise;
			}
			return {};
		}, async (h) => {
			const openA = h.hub.commands(h.convId).then(() => "opened", (error: unknown) => String(error));
			await within(firstBind.promise, "first_bind");
			await h.hub.onOmoStatus("disconnected");
			await h.hub.onOmoStatus("ready");
			const [bindA] = bindCalls(h.calls);
			strictEqual(h.bindings.isCurrent(h.convId, boundIncarnation(bindA!)), true);
			releaseFirst.resolve();
			strictEqual(await within(openA, "open_a"), "Error: stale_open_session");
			deepStrictEqual(policies(h.calls), []);
		});
	} },
	{ name: "T02 Hub stale open: a stale open's failed bind never retires the newer open's binding", run: async (m) => {
		const firstBind = Promise.withResolvers<void>(), releaseFirst = Promise.withResolvers<void>();
		let binds = 0;
		await withHub(m, { capabilities: [CAPABILITY] }, async (call) => {
			if (call.type === "extension_request" && call.params.name === "zgw.agent_tool_bind" && ++binds === 1) {
				firstBind.resolve();
				await releaseFirst.promise;
				throw new Error("bind_lost");
			}
			return {};
		}, async (h) => {
			const openA = h.hub.commands(h.convId).then(() => "opened", (error: unknown) => String(error));
			await within(firstBind.promise, "first_bind");
			await h.hub.onOmoStatus("disconnected");
			await h.hub.onOmoStatus("ready");
			await within(h.hub.commands(h.convId), "open_b");
			const b = boundIncarnation(bindCalls(h.calls)[1]!);
			releaseFirst.resolve();
			await within(openA, "open_a");
			strictEqual(h.bindings.isCurrent(h.convId, b), true);
			await h.hub.refreshAgentToolPolicy(h.agentId);
			deepStrictEqual(policies(h.calls).map(incarnationOf), [b, b]);
		});
	} },
	{ name: "T02 Hub bindings: every bind of this gateway has a larger sequence and a fresh 32-byte secret; only the latest live incarnation of a conversation is current; retire clears it", run: async (m) => {
		const { hub } = await m.hub();
		const bindings = new hub.AgentToolBindings();
		const session = { role: "agent" as const, agentId: "a", convId: "c", convEpoch: 1, lifecycleEpoch: 1, sessionPath: "/s.jsonl", durableSessionId: "d" };
		let live = true;
		const first = bindings.bind(session, () => true), second = bindings.bind(session, () => live), other = bindings.bind({ ...session, convId: "c2" }, () => true);
		deepStrictEqual([first.sequence, second.sequence, other.sequence], [1, 2, 3]);
		ok([first, second, other].every((issued) => /^[0-9a-f]{64}$/.test(issued.secret)) && first.secret !== second.secret);
		deepStrictEqual([bindings.isCurrent("c", first.identity.sessionIncarnation), bindings.isCurrent("c", second.identity.sessionIncarnation),
			bindings.isCurrent("c2", other.identity.sessionIncarnation), bindings.isCurrent("c2", second.identity.sessionIncarnation)], [false, true, true, false]);
		deepStrictEqual([bindings.isLive("c", first.identity.sessionIncarnation), bindings.isLive("c", second.identity.sessionIncarnation)], [false, true]);
		live = false;
		deepStrictEqual([bindings.isLive("c", second.identity.sessionIncarnation), bindings.isCurrent("c", second.identity.sessionIncarnation)], [false, true]);
		bindings.retire("c");
		deepStrictEqual([bindings.isCurrent("c", second.identity.sessionIncarnation), bindings.isLive("c", second.identity.sessionIncarnation)], [false, false]);
	} },
];

const E_BINDING = { role: "agent", agentId: "a", convId: "c", convEpoch: 1, lifecycleEpoch: 2, durableSessionId: "s", sessionIncarnation: "i1", gatewayGeneration: "g1" };
const fence = () => ({ bindings: new Set<string>(), generations: new Set<string>() });
async function engineState(m: Modules, binding: Record<string, unknown> = E_BINDING, extra: Record<string, unknown> = {}) {
	const e = await m.engine();
	return { binding, bindingDigest: e.agentBindingDigest(binding), sequence: 4, revision: 3, digest: "d3", active: true, ...extra };
}
async function push(m: Modules, binding: Record<string, unknown>) {
	const e = await m.engine();
	return { binding, bindingDigest: e.agentBindingDigest(binding), revision: 3, digest: "d3", rebind: false };
}
const thrown = (run: () => unknown) => { try { return run(); } catch (error) { return error instanceof Error ? error.message : String(error); } };

export const ENGINE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "T02 engine: a policy revision is a whole number from 0 (the store's first state); anything else is refused", run: async (m) => {
		const e = await m.engine();
		deepStrictEqual(e.createPolicyPermissionAuthority({ revision: 0, grants: [] }).describe(), { revision: 0, grants: 0, missing: "hold" });
		strictEqual((e.createPolicyPermissionAuthority({ revision: 1, grants: [] }).describe() as { revision: number }).revision, 1);
		for (const revision of [-1, 1.5, "1", null]) strictEqual(thrown(() => e.createPolicyPermissionAuthority({ revision, grants: [] })), "agent_policy_revision_invalid", String(revision));
	} },
	{ name: "T02 engine: the pending authority refuses every start and records no held call", run: async (m) => {
		const pending = (await m.engine()).createPendingPermissionAuthority();
		deepStrictEqual([pending.describe(), pending.checkStart(), thrown(() => pending.request())], [{ state: "pending" }, { action: "deny", reason: "agent_authority_pending" }, "agent_authority_pending"]);
	} },
	{ name: "T02 engine: a policy binding has exactly the eight fields of its own durable session and managed identity", run: async (m) => {
		const e = await m.engine();
		const required = { role: "agent", agentId: "a", convId: "c" };
		deepStrictEqual(Object.keys(e.agentToolBinding({ ...E_BINDING }, required, "s")), Object.keys(E_BINDING));
		strictEqual(thrown(() => e.agentToolBinding(undefined, required, "s")), "agent_policy_binding_required");
		const { role: _role, ...noRole } = E_BINDING;
		for (const value of [[], "binding", { ...E_BINDING, extra: 1 }, noRole, { ...noRole, other: "agent" }, { ...E_BINDING, role: "" }, { ...E_BINDING, agentId: 7 }, { ...E_BINDING, convId: "" },
			{ ...E_BINDING, convEpoch: -1 }, { ...E_BINDING, lifecycleEpoch: 1.5 }, { ...E_BINDING, durableSessionId: "" }, { ...E_BINDING, sessionIncarnation: "" },
			{ ...E_BINDING, gatewayGeneration: 7 }, { ...E_BINDING, agentId: "a".repeat(513) }, Object.assign(() => 0, E_BINDING)])
			strictEqual(thrown(() => e.agentToolBinding(value, required, "s")), "agent_policy_binding_invalid", JSON.stringify(value));
		strictEqual(thrown(() => e.agentToolBinding(E_BINDING, required, "other")), "agent_policy_session_mismatch");
		for (const key of ["role", "agentId", "convId"]) strictEqual(thrown(() => e.agentToolBinding({ ...E_BINDING, [key]: "x" }, required, "s")), "agent_policy_binding_mismatch", key);
		deepStrictEqual(Object.keys(e.agentToolBinding({ ...E_BINDING, role: "x" }, undefined, "s")), Object.keys(E_BINDING));
	} },
	{ name: "T02 engine fence: within one binding revisions only rise; the same revision is idempotent only with the same content", run: async (m) => {
		const e = await m.engine();
		const state = await engineState(m);
		strictEqual(e.agentPolicyFence(undefined, await push(m, E_BINDING), fence()), "install");
		strictEqual(e.agentPolicyFence(state, await push(m, E_BINDING), fence()), "duplicate");
		strictEqual(thrown(() => e.agentPolicyFence(state, { ...state, digest: "other" }, fence())), "agent_policy_revision_conflict");
		strictEqual(thrown(() => e.agentPolicyFence(state, { ...state, revision: 2 }, fence())), "agent_policy_revision_stale");
		strictEqual(e.agentPolicyFence(state, { ...state, revision: 4, digest: "d4" }, fence()), "install");
	} },
	{ name: "T02 engine fence: another binding replaces only as an explicit rebind of a newer open; an older or retired open is stale", run: async (m) => {
		const e = await m.engine();
		const state = await engineState(m);
		strictEqual(thrown(() => e.agentPolicyFence(state, reopenSync(e, { rebind: false, sequence: 5 }), fence())), "agent_policy_binding_mismatch");
		// Same gateway generation: the open's bind sequence orders it; missing, equal or lower is an older open.
		for (const sequence of [undefined, 4, 3, 1.5, "5"]) strictEqual(thrown(() => e.agentPolicyFence(state, reopenSync(e, { sequence }), fence())), "agent_policy_binding_stale", String(sequence));
		strictEqual(e.agentPolicyFence(state, reopenSync(e, { sequence: 5 }), fence()), "install");
		strictEqual(e.agentPolicyFence({ ...state, sequence: undefined }, reopenSync(e, { sequence: 1 }), fence()), "install");
		// Epochs are the store's monotonic numbers: a lower one is an older open, an equal or higher one may replace.
		strictEqual(thrown(() => e.agentPolicyFence(state, reopenSync(e, { sequence: 5 }, { lifecycleEpoch: 1 }), fence())), "agent_policy_binding_stale");
		strictEqual(thrown(() => e.agentPolicyFence(state, reopenSync(e, { sequence: 5 }, { convEpoch: 0 }), fence())), "agent_policy_binding_stale");
		strictEqual(e.agentPolicyFence(state, reopenSync(e, { sequence: 5 }, { lifecycleEpoch: 3, convEpoch: 2 }), fence()), "install");
		// Another gateway generation (a restarted gateway) is not ordered by number: its sequence starts again.
		strictEqual(e.agentPolicyFence(state, reopenSync(e, { sequence: 1 }, { gatewayGeneration: "g2" }), fence()), "install");
		// A binding or gateway generation this session already replaced never comes back.
		const retired = fence();
		retired.bindings.add(e.agentBindingDigest({ ...E_BINDING, sessionIncarnation: "i2" }));
		strictEqual(thrown(() => e.agentPolicyFence(state, reopenSync(e, { sequence: 9 }), retired)), "agent_policy_binding_stale");
		const oldGeneration = fence();
		oldGeneration.generations.add("g0");
		strictEqual(thrown(() => e.agentPolicyFence(state, reopenSync(e, { sequence: 9 }, { gatewayGeneration: "g0" }), oldGeneration)), "agent_policy_binding_stale");
		strictEqual(thrown(() => e.agentPolicyFence(undefined, reopenSync(e, { sequence: 9 }, { gatewayGeneration: "g0" }), oldGeneration)), "agent_policy_binding_stale");
	} },
	{ name: "T02 engine fence: a replaced binding is retired for good, and its gateway generation too when the new open has another", run: async (m) => {
		const e = await m.engine();
		const state = await engineState(m);
		const f1 = fence();
		e.retireAgentBinding(state, { ...E_BINDING, sessionIncarnation: "i2" }, f1);
		deepStrictEqual([[...f1.bindings], [...f1.generations]], [[state.bindingDigest], []]);
		const f2 = fence();
		e.retireAgentBinding(state, { ...E_BINDING, sessionIncarnation: "i2", gatewayGeneration: "g2" }, f2);
		deepStrictEqual([[...f2.bindings], [...f2.generations]], [[state.bindingDigest], ["g1"]]);
		const f3 = fence();
		e.retireAgentBinding(state, E_BINDING, f3);
		e.retireAgentBinding(undefined, E_BINDING, f3);
		deepStrictEqual([f3.bindings.size, f3.generations.size], [0, 0]);
	} },
	{ name: "T02 engine activation: only the installed policy's exact binding, revision and digest activates it; an active one is idempotent", run: async (m) => {
		const e = await m.engine();
		const installed = await engineState(m, E_BINDING, { active: false });
		const exact = { bindingDigest: installed.bindingDigest, revision: 3, digest: "d3" };
		strictEqual(thrown(() => e.agentPolicyActivation(undefined, exact)), "agent_policy_not_installed");
		for (const wrong of [{ ...exact, bindingDigest: "x" }, { ...exact, revision: 2 }, { ...exact, revision: 4 }, { ...exact, digest: "d4" }])
			strictEqual(thrown(() => e.agentPolicyActivation(installed, wrong)), "agent_policy_activate_mismatch", JSON.stringify(wrong));
		strictEqual(e.agentPolicyActivation(installed, exact), "activate");
		strictEqual(e.agentPolicyActivation({ ...installed, active: true }, exact), "duplicate");
	} },
	{ name: "T02 engine digests: the engine's binding and policy digests equal the gateway's, so an ACK names exactly what the Hub pushed", run: async (m) => {
		const e = await m.engine();
		strictEqual(e.agentBindingDigest(m.delivery.engineBinding(BINDING as never)), m.delivery.bindingDigest(BINDING as never));
		const pushed = m.delivery.withSessionBaseline(POLICY);
		strictEqual(e.agentPolicyDigest(pushed), m.delivery.enginePolicyDigest(pushed));
		strictEqual(e.agentPolicyDigest({ revision: 0, grants: [] }), m.delivery.enginePolicyDigest({ revision: 0, grants: [], missing: "hold" }));
	} },
	{ name: "T02 engine: a session is managed by its host's creation context or by the marker a policy left in its file; a conflict or a malformed one refuses", run: async (m) => {
		const e = await m.engine();
		const identity = { role: "agent", agentId: "a", convId: "c" };
		const marker = (data: unknown) => ({ type: "custom", customType: "agent_tool_authority", data });
		deepStrictEqual(e.managedAgentAuthority({ zgw_tool_binding: JSON.stringify(identity) }, []), identity);
		deepStrictEqual(e.managedAgentAuthority(undefined, [marker(identity)]), identity);
		deepStrictEqual(e.managedAgentAuthority(undefined, [marker(identity), { type: "custom", customType: "agent_tool_operation", data: { operationId: "x" } }, { type: "message" }]), identity);
		deepStrictEqual(e.managedAgentAuthority({ zgw_tool_binding: JSON.stringify(identity) }, [marker(identity)]), identity);
		strictEqual(e.managedAgentAuthority({}, []), undefined);
		strictEqual(thrown(() => e.managedAgentAuthority({ zgw_tool_binding: "{" }, [])), "agent_authority_binding_invalid");
		strictEqual(thrown(() => e.managedAgentAuthority({ zgw_tool_binding: JSON.stringify({ role: "agent" }) }, [])), "agent_authority_binding_invalid");
		strictEqual(thrown(() => e.managedAgentAuthority(undefined, [marker({ role: "agent" })])), "agent_authority_marker_invalid");
		strictEqual(thrown(() => e.managedAgentAuthority({ zgw_tool_binding: JSON.stringify(identity) }, [marker({ ...identity, agentId: "b" })])), "agent_authority_binding_conflict");
	} },
];

/** A rebind push of another incarnation of E_BINDING (revision 0 of a new open). */
function reopenSync(e: EngineDispatch, extra: Record<string, unknown>, change: Record<string, unknown> = {}) {
	const binding = { ...E_BINDING, sessionIncarnation: "i2", ...change };
	return { binding, bindingDigest: e.agentBindingDigest(binding), revision: 0, digest: "d0", rebind: true, ...extra };
}
