/**
 * 294 item 5: the host side of a granted agent tool operation (plan C4/C5/C6/C10).
 *
 * - enginePolicy: the exact policy the engine applies (zgw.agent_tool_policy). Blocked access or no grant never allows.
 * - deliverGrantedOperation: policy ACK -> reserve -> start CAS -> one engine execute -> stored result -> one resume.
 *   A start without a result, a lost execute response and outcome_unknown are never executed again (C5).
 *   A collaboration request only stores the owner outcome; the 292 dispatcher owns that continuation (292 N6).
 * - authorizeRecipientTool: the recipient check 292 calls at start/dispatch/helper start and final release.
 *   Sender grants never transfer: only the recipient's own active grant of the current epoch counts.
 * - agentToolGatewayClient: the signed /internal/agent-tools/* client, using the shared managed-call proof.
 * - execSessionSpawn: item 6 runRestricted over the engine's exec-session handle.
 */
import { createHash, createSecretKey, randomBytes, type KeyObject } from "node:crypto";
import type { AgentAccessView } from "../../src/agent/tool-permission-types.ts";
import { parseManagedCallIdentity, type ManagedCallIdentity } from "../../src/agent/managed-call.ts";
import { runRestricted, type ExecHandle, type RestrictedResult, type Shell, type Spawn } from "./agent-execution.ts";
import { buildManagedCallProof, type ManagedCallContext } from "./managed-call.ts";

export const AGENT_TOOL_ROUTES = {
	request: "/internal/agent-tools/request",
	reserve: "/internal/agent-tools/reserve",
	start: "/internal/agent-tools/start",
	result: "/internal/agent-tools/result",
	policy: "/internal/agent-tools/policy",
	policyAck: "/internal/agent-tools/policy-ack",
} as const;
export type AgentToolRoute = keyof typeof AGENT_TOOL_ROUTES;
export const agentToolCall = (toolCallId: string) => `agent-tool:${toolCallId}`;

export interface GrantView {
	readonly id: string;
	readonly agentId: string;
	readonly incarnation: number;
	readonly authorityEpoch: number;
	readonly toolKey: { readonly sourceKind: string; readonly ownerId: string; readonly originalName: string; readonly registrationDigest: string };
	readonly operations: readonly string[];
	readonly state: "active" | "revoked" | "suspended";
	readonly revision: number;
	/** Approved resources from the ledger; null for a legacy grant without stored resources. */
	readonly resources?: readonly string[] | null;
}

export interface EnginePolicy {
	readonly revision: number;
	/** `resources` is informational for the engine (it matches by name); the adapters enforce it at the tool boundary. */
	readonly grants: readonly { readonly toolName: string; readonly owner?: string; readonly operation?: string; readonly resources: readonly string[] }[];
	readonly missing: "hold" | "deny";
}

const usable = (view: AgentAccessView, grant: GrantView, agentId: string) =>
	grant.agentId === agentId && grant.state === "active" && grant.authorityEpoch === view.authorityEpoch && grant.incarnation === view.lifecycleEpoch;

/** The policy for one agent. Blocked access pushes no grant and refuses instead of holding (C10). */
export function enginePolicy(view: AgentAccessView, grants: readonly GrantView[]): EnginePolicy {
	if (view.accessState === "blocked") return { revision: Math.max(view.policyRevision, 1), grants: [], missing: "deny" };
	const out: { toolName: string; owner?: string; operation?: string; resources: readonly string[] }[] = [];
	for (const grant of grants) {
		if (!usable(view, grant, view.agentId)) continue;
		const resources = grant.resources ?? [];
		if (grant.toolKey.sourceKind === "mcp") for (const operation of grant.operations) out.push({ toolName: grant.toolKey.originalName, owner: grant.toolKey.ownerId, operation, resources });
		else out.push({ toolName: grant.toolKey.originalName, resources });
	}
	return { revision: Math.max(view.policyRevision, 1), grants: out, missing: "hold" };
}

export interface RecipientToolCall {
	readonly recipientAgentId: string;
	readonly toolKey: GrantView["toolKey"];
	readonly operation: string;
	/** The recipient authority epoch bound when 292 admitted the request. */
	readonly authorityEpoch: number;
}
export type RecipientToolOutcome =
	| { readonly decision: "allow"; readonly grantId: string; readonly grantRevision: number; readonly authorityEpoch: number }
	| { readonly decision: "deny"; readonly reason: "agent_access_blocked" | "authority_epoch_mismatch" | "agent_mismatch" | "no_recipient_grant" };

/**
 * 292 recipient check. Order (C10): access state -> authority epoch -> the recipient's own exact grant. Read the view and
 * grants in the same Store transaction as the start or release; the result is a snapshot, not a lease.
 */
export function authorizeRecipientTool(view: AgentAccessView, grants: readonly GrantView[], call: RecipientToolCall): RecipientToolOutcome {
	if (view.agentId !== call.recipientAgentId) return { decision: "deny", reason: "agent_mismatch" };
	if (view.accessState === "blocked") return { decision: "deny", reason: "agent_access_blocked" };
	if (view.authorityEpoch !== call.authorityEpoch) return { decision: "deny", reason: "authority_epoch_mismatch" };
	const grant = grants.find((g) => usable(view, g, call.recipientAgentId) &&
		g.toolKey.originalName === call.toolKey.originalName && g.toolKey.registrationDigest === call.toolKey.registrationDigest &&
		g.toolKey.ownerId === call.toolKey.ownerId && g.toolKey.sourceKind === call.toolKey.sourceKind && g.operations.includes(call.operation));
	return grant ? { decision: "allow", grantId: grant.id, grantRevision: grant.revision, authorityEpoch: grant.authorityEpoch }
		: { decision: "deny", reason: "no_recipient_grant" };
}

export interface LedgerInvocation {
	readonly state: "ready" | "reserved" | "started" | "succeeded" | "failed" | "outcome_unknown" | "cancelled";
	readonly agentId: string;
	readonly executorGeneration: number;
	readonly resultRef: string | null;
}
/** The gateway ledger, in process (Store) or over the signed internal routes. */
export interface AgentToolLedgerPort {
	invocation(id: string): LedgerInvocation | null | Promise<LedgerInvocation | null>;
	policy(agentId: string): { view: AgentAccessView; grants: readonly GrantView[] } | Promise<{ view: AgentAccessView; grants: readonly GrantView[] }>;
	policyAck(revision: number): void | Promise<void>;
	reserve(id: string, generation: number): unknown;
	start(id: string, generation: number): { state: "started" } | { state: "cancelled"; reason: string } | Promise<{ state: "started" } | { state: "cancelled"; reason: string }>;
	result(id: string, generation: number, outcome: { state: "succeeded" | "failed" | "outcome_unknown"; resultRef: string }): { continuationId: string } | Promise<{ continuationId: string }>;
}
/** The engine's host-only RPC commands (item 3 patch). */
export interface AgentToolEnginePort {
	policy(policy: EnginePolicy): Promise<{ revision: number }>;
	execute(operationId: string): Promise<{ executed: boolean; state: string; result?: unknown }>;
	resume(operationId: string, continuationId: string): Promise<{ accepted: boolean; duplicate: boolean }>;
	/** agent-control exposes the granted schemas only after the ACK (zgw.agent_tool_tools). */
	expose?(revision: number, names: readonly string[]): Promise<unknown>;
}

export type DeliveryOutcome =
	| { readonly state: "resumed" | "duplicate"; readonly continuationId: string }
	| { readonly state: "stored"; readonly continuationId: string }
	| { readonly state: "cancelled"; readonly reason: string }
	| { readonly state: "policy_unacknowledged"; readonly revision: number }
	| { readonly state: "outcome_unknown"; readonly reason: "started_without_result" | "execute_response_lost" | "engine_unknown" }
	| { readonly state: "not_deliverable"; readonly reason: string };

export const resultRef = (result: unknown) => `sha256:${createHash("sha256").update(JSON.stringify(result ?? null)).digest("hex")}`;

/**
 * Runs one granted operation at most once and continues the original work at most once. Calling it again after a
 * success only re-delivers the stored continuation (the engine deduplicates by continuation id); nothing re-runs.
 */
export async function deliverGrantedOperation(
	ports: { ledger: AgentToolLedgerPort; engine: AgentToolEnginePort },
	input: { invocationId: string; operationId: string; generation: number; collaboration: boolean },
): Promise<DeliveryOutcome> {
	const { ledger, engine } = ports;
	const current = await ledger.invocation(input.invocationId);
	if (!current) return { state: "not_deliverable", reason: "invocation_not_found" };
	if (current.state === "succeeded" || current.state === "failed") {
		const { continuationId } = await ledger.result(input.invocationId, current.executorGeneration, { state: current.state, resultRef: current.resultRef ?? "" });
		return continueOnce(engine, input, continuationId);
	}
	if (current.state === "started") return { state: "outcome_unknown", reason: "started_without_result" };
	if (current.state !== "ready" && current.state !== "reserved") return { state: "not_deliverable", reason: current.state };
	// Grant first, then the engine's ACK of that exact revision, then the start CAS (C4 steps 3-5, C5).
	const { view, grants } = await ledger.policy(current.agentId);
	const policy = enginePolicy(view, grants);
	const ack = await engine.policy(policy);
	if (ack.revision !== policy.revision) return { state: "policy_unacknowledged", revision: policy.revision };
	try {
		await ledger.policyAck(policy.revision);
	} catch (error) {
		// A revoke between the engine ACK and its record raised the revision and cancelled the row: the cancelled row wins (C5).
		if ((await ledger.invocation(input.invocationId))?.state === "cancelled") return { state: "cancelled", reason: "cancelled" };
		throw error;
	}
	await engine.expose?.(policy.revision, grantedToolNames(policy));
	await ledger.reserve(input.invocationId, input.generation);
	const started = await ledger.start(input.invocationId, input.generation);
	if (started.state === "cancelled") return { state: "cancelled", reason: started.reason };
	let executed: Awaited<ReturnType<AgentToolEnginePort["execute"]>>;
	try {
		executed = await engine.execute(input.operationId);
	} catch {
		// The request may have run. A lost answer is never a reason to run again; the row stays started for review.
		return { state: "outcome_unknown", reason: "execute_response_lost" };
	}
	const state = executed.state === "succeeded" ? "succeeded" : executed.state === "failed" || executed.state === "not_granted" ? "failed" : "outcome_unknown";
	const { continuationId } = await ledger.result(input.invocationId, input.generation, { state, resultRef: resultRef(executed.result ?? executed.state) });
	if (state === "outcome_unknown") return { state: "outcome_unknown", reason: "engine_unknown" };
	return continueOnce(engine, input, continuationId);
}

async function continueOnce(engine: AgentToolEnginePort, input: { operationId: string; collaboration: boolean }, continuationId: string): Promise<DeliveryOutcome> {
	// 292 N6: the collaboration continuation belongs to the 292 dispatcher alone; 294 does not prompt.
	if (input.collaboration) return { state: "stored", continuationId };
	const resumed = await engine.resume(input.operationId, continuationId);
	return { state: resumed.accepted ? "resumed" : "duplicate", continuationId };
}

/** Engine port over an RPC command function (OmoClient.command with the session id, or a direct handler). */
export function engineCommands(command: (type: string, params: Record<string, unknown>) => Promise<unknown>): AgentToolEnginePort {
	return {
		policy: async (policy) => command("zgw.agent_tool_policy", { policy }) as Promise<{ revision: number }>,
		execute: async (operationId) => command("zgw.agent_tool_execute", { operationId }) as Promise<{ executed: boolean; state: string; result?: unknown }>,
		resume: async (operationId, continuationId) => command("zgw.agent_tool_resume", { operationId, continuationId }) as Promise<{ accepted: boolean; duplicate: boolean }>,
		expose: async (revision, names) => command("extension_request", { name: "zgw.agent_tool_tools", data: { revision, names } }),
	};
}

/** Signed client for the internal routes. Identity comes from the trusted binding, never from the body. */
export function agentToolGatewayClient(input: {
	context: (toolCallId: string) => ManagedCallContext;
	base: string;
	token: () => string;
	fetch?: typeof fetch;
}) {
	const send = async (route: AgentToolRoute, toolCallId: string, body: unknown): Promise<unknown> => {
		const path = AGENT_TOOL_ROUTES[route];
		const method = route === "policy" ? "GET" : "POST";
		const bytes = new TextEncoder().encode(method === "GET" ? "" : JSON.stringify(body));
		const proof = buildManagedCallProof(input.context(toolCallId), { method, route: path, operation: `agent_tool.${route}`, body: bytes, nonce: randomBytes(32).toString("hex") });
		const response = await (input.fetch ?? fetch)(new URL(path, input.base), {
			method, redirect: "error", ...(method === "GET" ? {} : { body: bytes }),
			headers: { authorization: `Bearer ${input.token()}`, "content-type": "application/json", "x-zigmini-managed-call": Buffer.from(JSON.stringify(proof)).toString("base64") },
		});
		const result: unknown = await response.json();
		if (!response.ok) throw new Error(typeof (result as { error?: unknown })?.error === "string" ? (result as { error: string }).error : `agent_tool_http_${response.status}`);
		return result;
	};
	return { send };
}
export type { ManagedCallIdentity };

/** The engine's process-session handle (bash/monitor). Item 6 runs the confined command through it. */
export interface EngineExecSessions {
	spawn(argv: readonly string[], options: { cwd: string; env: Record<string, string>; stdin: "ignore" }): ExecHandle;
}
export function execSessionSpawn(sessions: EngineExecSessions): Spawn {
	return (argv, options) => sessions.spawn(argv, { cwd: options.cwd, env: options.env, stdin: "ignore" });
}
export function runConfined(sessions: EngineExecSessions, input: { root: string; shell: Shell; script: string; signal?: AbortSignal; timeoutMs?: number }): Promise<RestrictedResult> {
	return runRestricted({ ...input, spawn: execSessionSpawn(sessions) });
}

/** The ledger calls the production deliverer uses (src/agent/tool-permissions.ts AgentToolPermissionStore). */
export interface DeliveryLedger {
	deliveryTarget(invocationId: string): { invocationId: string; operationId: string; agentId: string; convId: string; durableSessionId: string; collaboration: boolean } | null;
	readyInvocations(convId: string): string[];
	invocation(id: string): LedgerInvocation | null;
	policyGrants(agentId: string): { view: AgentAccessView; grants: readonly GrantView[] };
	ackPolicy(durableSessionId: string, agentId: string, revision: number): unknown;
	reserve(id: string, generation: number): unknown;
	start(id: string, generation: number, ack: { durableSessionId: string }): { state: "started" } | { state: "cancelled"; reason: string };
	result(id: string, generation: number, outcome: { state: "succeeded" | "failed" | "outcome_unknown"; resultRef: string }): { continuationId: string };
}
export type ProductionDelivery = DeliveryOutcome | { readonly state: "collaboration_owned" } | { readonly state: "engine_unavailable" } | { readonly state: "in_flight" };

/**
 * The production trigger after an owner allow and after a session opens. One delivery per execution at a time; the ACK is
 * persisted for the target session and start requires it. A collaboration request is never run here (292 N6), and a
 * conversation without a live session keeps its execution ready until that session opens.
 */
export function createAgentToolDeliverer(deps: {
	ledger: DeliveryLedger;
	engine: (convId: string) => ((type: string, params: Record<string, unknown>) => Promise<unknown>) | null;
	generation: number;
}) {
	const flying = new Set<string>();
	const deliver = async (invocationId: string): Promise<ProductionDelivery> => {
		const target = deps.ledger.deliveryTarget(invocationId);
		if (!target) return { state: "not_deliverable", reason: "invocation_not_found" };
		if (target.collaboration) return { state: "collaboration_owned" };
		const command = deps.engine(target.convId);
		if (!command) return { state: "engine_unavailable" };
		if (flying.has(invocationId)) return { state: "in_flight" };
		flying.add(invocationId);
		try {
			const { ledger } = deps;
			return await deliverGrantedOperation({
				engine: engineCommands(command),
				ledger: {
					invocation: (id) => ledger.invocation(id),
					policy: (agentId) => ledger.policyGrants(agentId),
					policyAck: (revision) => { ledger.ackPolicy(target.durableSessionId, target.agentId, revision); },
					reserve: (id, generation) => ledger.reserve(id, generation),
					start: (id, generation) => ledger.start(id, generation, { durableSessionId: target.durableSessionId }),
					result: (id, generation, outcome) => ledger.result(id, generation, outcome),
				},
			}, { invocationId, operationId: target.operationId, generation: deps.generation, collaboration: false });
		} finally {
			flying.delete(invocationId);
		}
	};
	const deliverReady = async (convId: string): Promise<ProductionDelivery[]> => {
		const out: ProductionDelivery[] = [];
		for (const id of deps.ledger.readyInvocations(convId)) out.push(await deliver(id));
		return out;
	};
	return { deliver, deliverReady };
}

/** Session side of the Hub bind (zgw.agent_tool_bind): keeps the rotated secret to sign /internal/agent-tools calls. */
export interface AgentToolBindExtension {
	readonly sessionContext: Readonly<Record<string, string>>;
	readonly rpc: { handle(name: string, handler: (data: unknown) => unknown): void };
	on(event: "session_start" | "session_shutdown", handler: (event: unknown, ctx: { readonly sessionManager: ManagedCallContext["nativeInstance"] }) => unknown): void;
}
export function installAgentToolBinding(pi: AgentToolBindExtension): { context(toolCallId: string, inputId: string): ManagedCallContext | null } {
	let manager: ManagedCallContext["nativeInstance"] | undefined;
	let bound: { identity: Omit<ManagedCallIdentity, "inputId" | "toolCallId" | "logicalCallId" | "activationId">; secret: KeyObject } | null = null;
	pi.on("session_start", (_event, ctx) => { manager = ctx.sessionManager; bound = null; });
	pi.on("session_shutdown", () => { manager = undefined; bound = null; });
	pi.rpc.handle("zgw.agent_tool_bind", (data) => {
		const value = data as { secret?: unknown; identity?: Record<string, unknown> } | null;
		if (!value || typeof value.secret !== "string" || !/^[a-f0-9]{64}$/.test(value.secret) || !value.identity || !manager) throw new Error("agent_tool_bind_invalid");
		const identity = parseManagedCallIdentity({ ...value.identity, inputId: "pending", toolCallId: "pending", logicalCallId: "pending", activationId: null });
		if (identity.role !== "agent" || identity.agentId !== pi.sessionContext.zgw_agent || identity.convId !== pi.sessionContext.zgw_conv ||
			identity.durableSessionId !== manager.getSessionId() || identity.sessionPath !== manager.getSessionFile()) throw new Error("agent_tool_bind_mismatch");
		const { inputId: _i, toolCallId: _t, logicalCallId: _l, activationId: _a, ...rest } = identity;
		bound = { identity: rest, secret: createSecretKey(Buffer.from(value.secret, "hex")) };
		return { ok: true };
	});
	return {
		context(toolCallId, inputId) {
			const current = bound, native = manager;
			if (!current || !native) return null;
			const identity = parseManagedCallIdentity({ ...current.identity, inputId, toolCallId, logicalCallId: agentToolCall(toolCallId), activationId: null });
			return { native: { sessionManager: native }, nativeInstance: native, identity, secret: current.secret,
				currentIdentity: () => (bound === current ? identity : null) };
		},
	};
}

/** Tools the agent session exposes after the engine ACKed a grant (C5: schema after save and ACK). */
export function grantedToolNames(policy: EnginePolicy): string[] {
	return policy.missing === "deny" && policy.grants.length === 0 ? [] : [...new Set(policy.grants.map((grant) => grant.toolName))];
}
