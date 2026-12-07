/**
 * 294 item 5: the gateway side of a granted agent tool operation (plan C4/C5/C6/C10). src/main.ts runs it in the gateway
 * process, so it lives under src/ (the Docker image and the packaged gateway ship src/ without host/).
 *
 * - enginePolicy: the exact policy the engine applies (zgw.agent_tool_policy). Blocked access or no grant never allows.
 * - deliverGrantedOperation: binding check -> policy ACK -> reserve -> start CAS -> one engine execute -> stored result -> one resume.
 *   A start without a result, a lost execute response and outcome_unknown are never executed again (C5). The held call must be the
 *   card's call in the card's durable session and on the active branch, and the input that turn consumed is bound first (BC10).
 *   A collaboration request only stores the owner outcome; the 292 dispatcher owns that continuation (292 N6).
 * - authorizeRecipientTool: the recipient check 292 calls at start/dispatch/helper start and final release.
 *   Sender grants never transfer: only the recipient's own active grant of the current epoch counts.
 * - createAgentToolDeliverer: the production trigger over the Store ledger.
 */
import { createHash } from "node:crypto";
import type { ManagedCallIdentity } from "./managed-call.ts";
import { policyExclusion, toolExposure } from "./tool-catalog.ts";
import type { AgentAccessView, PolicyApplication, SessionApplicationState } from "./tool-permission-types.ts";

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
	/**
	 * `resources` scope the engine's network and MCP resource checks (agent isolation todo 8): a webfetch/web_search or MCP resource
	 * grant that names none covers the public targets / the servers of the agent's MCP tool grants. The adapters enforce the same rule.
	 */
	readonly grants: readonly { readonly toolName: string; readonly owner?: string; readonly operation?: string; readonly resources: readonly string[] }[];
	readonly missing: "hold" | "deny";
	/** A legacy agent's own tools (LEGACY_SESSION_TOOLS), allowed by name next to its grants; absent for a managed agent. */
	readonly legacy?: readonly string[];
}

/**
 * A grant in force for the agent: its own, active, of the current epochs, and of a tool that may run for a registered agent. The
 * engine allows by name alone, so a grant of a tool that must not run (src/agent/tool-catalog.ts policyExclusion) never reaches
 * the policy, the granted operations or a recipient check, whatever its stored state.
 */
const usable = (view: AgentAccessView, grant: GrantView, agentId: string) =>
	grant.agentId === agentId && grant.state === "active" && grant.authorityEpoch === view.authorityEpoch && grant.incarnation === view.lifecycleEpoch
	&& policyExclusion(grant.toolKey) === null;

/** The engine's operation id of a held direct call (agent-session.js `agent-op:${toolCall.id}`). The ledger stores it as the logical call. */
export const agentToolOperationId = (toolCallId: string) => `agent-op:${toolCallId}`;

/**
 * Tools an agent session runs without a persistent grant: ask_user_question (bootstrap communication, C1) and
 * zgw_attachment_read (its own 293 selection grant is checked per call by the gateway route, C10), and the collaboration
 * tools host/omo-bridge/agent-collaboration.ts registers (COLLABORATION_TOOLS; F3 D2: the gateway's collaboration routes
 * check targets, artifacts and the recipient's grants per call, so a card would only stall the request). Added to every
 * policy the engine applies, so a pushed policy never holds them; a blocked agent (missing: "deny") gets none.
 */
export const SESSION_BASELINE_TOOLS: readonly string[] = ["ask_user_question", "zgw_attachment_read", "zgw_agent_request", "zgw_agent_result", "zgw_agent_requests", "zgw_agent_cancel", "zgw_agent_files",
	// The agent's own permission tools (TOOL_REQUEST_TOOLS): they read or ask for permissions; an allowed request runs zgw_tool_status once.
	"zgw_tool_catalog", "zgw_tool_request", "zgw_tool_status"];
/**
 * The tools a legacy agent had before 294 (host/omo-bridge/agent-control.ts BASE_TOOLS and the web setting). A legacy agent
 * (the owner never answered its migration card) gets the engine authority too, so a new tool is held for a card, while
 * these keep working by name as before. The session still exposes web tools only when its web setting is on.
 */
export const LEGACY_SESSION_TOOLS: readonly string[] = ["read", "write", "edit", "zgw_agent_history_search", "web_search", "webfetch"];
export function withSessionBaseline(policy: EnginePolicy): EnginePolicy {
	const { legacy, ...rest } = policy;
	// A blocked legacy agent keeps its pre-294 tools (revoke-all never reached them before) but gets no card for anything else.
	if (policy.missing === "deny" && !legacy) return rest;
	return { ...rest, grants: [...policy.grants, ...[...legacy ?? [], ...SESSION_BASELINE_TOOLS].map((toolName) => ({ toolName, resources: [] }))] };
}

/** The catalog operations each usable grant allows, by tool name; adapters check one operation against it (C7). */
export function grantedOperations(view: AgentAccessView, grants: readonly GrantView[]): Record<string, string[]> {
	const out: Record<string, string[]> = {};
	if (view.accessState === "blocked") return out;
	for (const grant of grants) {
		if (!usable(view, grant, view.agentId)) continue;
		const name = grant.toolKey.originalName;
		out[name] = [...new Set([...(out[name] ?? []), ...grant.operations])].sort();
	}
	return out;
}

/**
 * The policy for one agent. Blocked access pushes no grant and refuses instead of holding (C10). Its revision is the store's
 * revision itself, from 0 (no change yet): one store revision is one engine revision, so two contents never share a number (BC2).
 */
export function enginePolicy(view: AgentAccessView, grants: readonly GrantView[], mode: "legacy" | "managed" = "managed"): EnginePolicy {
	const legacy = mode === "legacy" ? { legacy: LEGACY_SESSION_TOOLS } : {};
	if (view.accessState === "blocked") return { revision: view.policyRevision, grants: [], missing: "deny", ...legacy };
	const out: { toolName: string; owner?: string; operation?: string; resources: readonly string[] }[] = [];
	for (const grant of grants) {
		if (!usable(view, grant, view.agentId)) continue;
		const resources = grant.resources ?? [];
		// An MCP server tool reaches the engine as its dispatch identity (mcp/invocation.js: operation JSON [server, tool]), never its
		// registered name; a permission is per tool, so one grant per tool and the catalog operations stay on the gateway side. Which
		// registration the grant holds is agent-control's exposure (grantedToolNames, toolExposure).
		const { sourceKind, ownerId, originalName } = grant.toolKey;
		if (sourceKind === "mcp") out.push({ toolName: originalName, owner: ownerId, operation: JSON.stringify([ownerId, originalName]), resources });
		else out.push({ toolName: originalName, resources });
	}
	return { revision: view.policyRevision, grants: out, missing: "hold", ...legacy };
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
 * 292 recipient check. Order (C10): access state -> authority epoch -> the recipient's own grant of the exact tool (a permission is
 * per tool, so the operation is not compared). Read the view and
 * grants in the same Store transaction as the start or release; the result is a snapshot, not a lease.
 */
export function authorizeRecipientTool(view: AgentAccessView, grants: readonly GrantView[], call: RecipientToolCall): RecipientToolOutcome {
	if (view.agentId !== call.recipientAgentId) return { decision: "deny", reason: "agent_mismatch" };
	if (view.accessState === "blocked") return { decision: "deny", reason: "agent_access_blocked" };
	if (view.authorityEpoch !== call.authorityEpoch) return { decision: "deny", reason: "authority_epoch_mismatch" };
	const grant = grants.find((g) => usable(view, g, call.recipientAgentId) &&
		g.toolKey.originalName === call.toolKey.originalName && g.toolKey.registrationDigest === call.toolKey.registrationDigest &&
		g.toolKey.ownerId === call.toolKey.ownerId && g.toolKey.sourceKind === call.toolKey.sourceKind);
	return grant ? { decision: "allow", grantId: grant.id, grantRevision: grant.revision, authorityEpoch: grant.authorityEpoch }
		: { decision: "deny", reason: "no_recipient_grant" };
}

/** The access view, the active grants and the agent's mode (a legacy agent keeps LEGACY_SESSION_TOOLS). */
export interface AgentPolicyRead { readonly view: AgentAccessView; readonly grants: readonly GrantView[]; readonly mode?: "legacy" | "managed" }

export interface LedgerInvocation {
	readonly state: "ready" | "reserved" | "started" | "succeeded" | "failed" | "outcome_unknown" | "cancelled";
	readonly agentId: string;
	readonly executorGeneration: number;
	readonly resultRef: string | null;
}
/** The gateway ledger, in process (Store) or over the signed internal routes. */
export interface AgentToolLedgerPort {
	invocation(id: string): LedgerInvocation | null | Promise<LedgerInvocation | null>;
	/**
	 * BC10: binds an unbound request to the native input the engine recorded for the held call (Store.bindOrigin). False when this
	 * conversation cannot map that input to an owner message or continuation, or the request is bound to another input; nothing starts then.
	 */
	bindOrigin(invocationId: string, clientInputId: string): boolean | Promise<boolean>;
	policy(agentId: string): AgentPolicyRead | Promise<AgentPolicyRead>;
	/** The engine's ACK of `revision`: a one-step revision ACK, or (with `ack.phase`) a managed session's install ACK. */
	policyAck(revision: number, ack?: PolicyAck): void | Promise<void>;
	/** A managed session's activate ACK of the install recorded by policyAck. */
	policyActive?(ack: PolicyAck): void | Promise<void>;
	reserve(id: string, generation: number): unknown;
	start(id: string, generation: number): { state: "started" } | { state: "cancelled"; reason: string } | Promise<{ state: "started" } | { state: "cancelled"; reason: string }>;
	result(id: string, generation: number, outcome: { state: "succeeded" | "failed" | "outcome_unknown"; resultRef: string }): { continuationId: string } | Promise<{ continuationId: string }>;
}
/**
 * An engine policy ACK. A managed session answers in two steps (BC2): the install ACK (`phase` "installed", or "active" for an
 * idempotent re-send) names the content `digest` and the `binding` digest; the activate ACK (`phase` "active") names the same. An
 * unmanaged session applies at once and answers the revision only.
 */
export interface PolicyAck {
	readonly revision: number;
	readonly digest?: string;
	readonly binding?: string;
	readonly phase?: "installed" | "active";
	readonly duplicate?: boolean;
}
/**
 * Agent isolation todo 3: the engine's record of one held call (zgw.agent_tool_inspect). `origin` is the user input the turn that made
 * the call consumed (walked from the held entry on the session tree), `onBranch` whether the held entry is on the active branch.
 * A session that holds no such call answers its own `sessionId` with state "unknown" and nothing else.
 */
export interface HeldOperation {
	readonly operationId: string;
	readonly toolCallId: string;
	readonly toolName: string;
	readonly input: unknown;
	readonly sessionId: string;
	readonly onBranch: boolean;
	readonly origin: { readonly clientInputId?: string; readonly userEntryId: string; readonly assistantEntryId: string } | null;
	readonly state: "held" | "started" | "result_known" | "unknown";
	readonly continuationId?: string;
}
/** What the engine re-checks at the execution point before it runs the held call (zgw.agent_tool_execute `expect`). */
export interface OperationExpectation { readonly toolCallId: string; readonly input: unknown; readonly clientInputId: string }
/** The request a delivery stays bound to (Store.deliveryTarget `binding`). */
export interface DeliveryBinding {
	/** The native tool call the card was signed for (the request's source tool call). */
	readonly toolCallId: string;
	/** The card's tool (its ToolKey originalName). */
	readonly toolName: string;
	readonly args: unknown;
	readonly durableSessionId: string;
	/** The native input the request is bound to; null only for a card an earlier gateway wrote, which delivery must bind first. */
	readonly originClientInputId: string | null;
}
/** What the production deliverer delivers: the execution's operation, conversation and session, and the request it stays bound to. */
export interface DeliveryTarget {
	readonly invocationId: string;
	readonly operationId: string;
	readonly agentId: string;
	readonly convId: string;
	readonly durableSessionId: string;
	readonly collaboration: boolean;
	readonly binding: DeliveryBinding;
}
/** Why delivery refused to start or continue a held call: the engine's record is not the card's call from the card's input (BC10). */
export type BindingRefusal = "inspection_invalid" | "session_mismatch" | "operation_unknown" | "tool_call_mismatch" | "branch_mismatch" | "args_mismatch"
	| "origin_unknown" | "origin_unbound" | "origin_mismatch";

/** The engine's host-only RPC commands (item 3 patch). */
export interface AgentToolEnginePort {
	policy(policy: EnginePolicy): Promise<PolicyAck>;
	/** A managed session's trusted activate of an install ACK the Hub stored (zgw.agent_tool_activate). */
	activate?(ack: PolicyAck): Promise<PolicyAck>;
	inspect(operationId: string): Promise<HeldOperation>;
	execute(operationId: string, expectation?: OperationExpectation): Promise<{ executed: boolean; state: string; result?: unknown }>;
	/** With `expectation`, the engine refuses a continuation in any other durable session (a fork that copied the entries included). */
	resume(operationId: string, continuationId: string, expectation?: { readonly sessionId: string }): Promise<{ accepted: boolean; duplicate: boolean }>;
	/** agent-control exposes the granted schemas only after the ACK (zgw.agent_tool_tools). */
	expose?(revision: number, names: readonly string[]): Promise<unknown>;
}

export type DeliveryOutcome =
	| { readonly state: "resumed" | "duplicate"; readonly continuationId: string }
	| { readonly state: "stored"; readonly continuationId: string }
	/** The engine answered neither an admission nor a duplicate of it: the continuation stays pending (never a duplicate success). */
	| { readonly state: "continuation_refused"; readonly continuationId: string }
	/** Nothing started: the engine's held call is not proven to be the card's call from the card's input. The execution stays ready. */
	| { readonly state: "binding_refused"; readonly reason: BindingRefusal }
	| { readonly state: "cancelled"; readonly reason: string }
	| { readonly state: "policy_unacknowledged"; readonly revision: number }
	| { readonly state: "outcome_unknown"; readonly reason: "started_without_result" | "execute_response_lost" | "engine_unknown" }
	| { readonly state: "not_deliverable"; readonly reason: string };

/**
 * Applies `policy` and records each ACK before the next step: one revision ACK from an unmanaged session, or a managed session's
 * install ACK, then the trusted activate of exactly that install, then its activate ACK (BC2). True only when the engine ACKed
 * this revision (and, managed, activated the same digest and binding) and every record was written.
 */
async function applyEnginePolicy(engine: Pick<AgentToolEnginePort, "policy" | "activate">, policy: EnginePolicy, record: {
	readonly installed: (ack: PolicyAck) => unknown; readonly active?: (ack: PolicyAck) => unknown }): Promise<boolean> {
	const ack = await engine.policy(policy);
	if (ack.revision !== policy.revision) return false;
	await record.installed(ack);
	if (ack.phase === undefined) return true;
	if (!engine.activate || !record.active) return false;
	const active = await engine.activate(ack);
	if (active.phase !== "active" || active.revision !== policy.revision || active.digest !== ack.digest || active.binding !== ack.binding) return false;
	await record.active(active);
	return true;
}

export const resultRef = (result: unknown) => `sha256:${createHash("sha256").update(JSON.stringify(result ?? null)).digest("hex")}`;

const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical)
	: value !== null && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical((value as Record<string, unknown>)[key])]))
		: value;
const sameJson = (left: unknown, right: unknown) => JSON.stringify(canonical(left ?? null)) === JSON.stringify(canonical(right ?? null));
/** host/omo-bridge/agent-tool-request.ts records a zgw_tool_request call as a held call of this tool with input `{ tool }`. */
const REQUEST_STATUS_TOOL = "zgw_tool_status";

/**
 * BC10: the held call is the call the card approved: the same input, or (a zgw_tool_request card) its own held status call `{ tool }`
 * for the requested tool. Anything else is another call, whatever its id.
 */
export function heldInputMatches(held: Pick<HeldOperation, "toolName" | "input">, card: { readonly toolName: string; readonly args: unknown }): boolean {
	if (sameJson(held.input, card.args)) return true;
	const tool = (card.args as { tool?: unknown } | null)?.tool;
	return held.toolName === REQUEST_STATUS_TOOL && typeof tool === "string" && tool === card.toolName && sameJson(held.input, { tool });
}

type Refusal = { readonly state: "binding_refused"; readonly reason: BindingRefusal };
const HELD_STATES: readonly unknown[] = ["held", "started", "result_known", "unknown"];
/**
 * BC10, before anything starts or continues, and fail closed: the engine's held call must be the card's operation and tool call in the
 * card's durable session, on the active branch, with the approved input, made in a turn whose input carried a native id. That id must
 * be the one the card is bound to, or (a card an earlier gateway wrote) one the ledger binds now; an id this conversation cannot map
 * is refused. An answer that is not an inspection is refused too. Returns what the engine re-checks at execution, or the refusal.
 */
async function bindHeldOperation(engine: AgentToolEnginePort, ledger: AgentToolLedgerPort,
	input: { readonly invocationId: string; readonly operationId: string; readonly binding: DeliveryBinding }): Promise<OperationExpectation | Refusal> {
	const { binding } = input;
	const refuse = (reason: BindingRefusal): Refusal => ({ state: "binding_refused", reason });
	const held: Partial<HeldOperation> | null = await engine.inspect(input.operationId);
	if (typeof held?.sessionId !== "string" || !HELD_STATES.includes(held.state) || typeof held.onBranch !== "boolean") return refuse("inspection_invalid");
	if (held.sessionId !== binding.durableSessionId) return refuse("session_mismatch");
	if (held.state === "unknown") return refuse("operation_unknown");
	if (typeof held.operationId !== "string" || typeof held.toolCallId !== "string" || typeof held.toolName !== "string") return refuse("inspection_invalid");
	if (held.operationId !== input.operationId || held.toolCallId !== binding.toolCallId) return refuse("tool_call_mismatch");
	if (!held.onBranch) return refuse("branch_mismatch");
	if (!heldInputMatches({ toolName: held.toolName, input: held.input }, binding)) return refuse("args_mismatch");
	if (held.origin === null || typeof held.origin !== "object") return refuse("origin_unknown");
	const clientInputId = held.origin.clientInputId;
	if (typeof clientInputId !== "string") return refuse("origin_unbound");
	if (binding.originClientInputId !== null ? binding.originClientInputId !== clientInputId : !(await ledger.bindOrigin(input.invocationId, clientInputId))) return refuse("origin_mismatch");
	return { toolCallId: held.toolCallId, input: held.input, clientInputId };
}

/**
 * Runs one granted operation at most once and continues the original work at most once. Calling it again after a
 * success only re-delivers the stored continuation (the engine deduplicates by continuation id); nothing re-runs.
 */
export async function deliverGrantedOperation(
	ports: { ledger: AgentToolLedgerPort; engine: AgentToolEnginePort },
	input: { invocationId: string; operationId: string; generation: number; collaboration: boolean; binding: DeliveryBinding },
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
	const expectation = await bindHeldOperation(engine, ledger, input);
	if ("state" in expectation) return expectation;
	// Grant first, then the engine's ACK of that exact revision (managed: install, its record, activate), then the start CAS (C4 steps 3-5, C5).
	const { view, grants, mode } = await ledger.policy(current.agentId);
	const policy = enginePolicy(view, grants, mode);
	let applied: boolean;
	try {
		applied = await applyEnginePolicy(engine, policy, { installed: (ack) => ledger.policyAck(policy.revision, ack.phase === undefined ? undefined : ack),
			...(ledger.policyActive ? { active: (ack: PolicyAck) => ledger.policyActive!(ack) } : {}) });
	} catch (error) {
		// A revoke between the engine ACK and its record raised the revision and cancelled the row: the cancelled row wins (C5).
		if ((await ledger.invocation(input.invocationId))?.state === "cancelled") return { state: "cancelled", reason: "cancelled" };
		throw error;
	}
	if (!applied) return { state: "policy_unacknowledged", revision: policy.revision };
	await engine.expose?.(policy.revision, grantedToolNames(view, grants));
	await ledger.reserve(input.invocationId, input.generation);
	const started = await ledger.start(input.invocationId, input.generation);
	if (started.state === "cancelled") return { state: "cancelled", reason: started.reason };
	let executed: Awaited<ReturnType<AgentToolEnginePort["execute"]>>;
	try {
		executed = await engine.execute(input.operationId, expectation);
	} catch {
		// The request may have run. A lost answer is never a reason to run again; the row stays started for review.
		return { state: "outcome_unknown", reason: "execute_response_lost" };
	}
	// not_granted and binding_mismatch: the engine refused before running anything, so the stored result is that refusal.
	const state = executed.state === "succeeded" ? "succeeded"
		: executed.state === "failed" || executed.state === "not_granted" || executed.state === "binding_mismatch" ? "failed" : "outcome_unknown";
	const { continuationId } = await ledger.result(input.invocationId, input.generation, { state, resultRef: resultRef(executed.result ?? executed.state) });
	if (state === "outcome_unknown") return { state: "outcome_unknown", reason: "engine_unknown" };
	return continueOnce(engine, input, continuationId);
}

async function continueOnce(engine: AgentToolEnginePort, input: { operationId: string; collaboration: boolean; binding: DeliveryBinding }, continuationId: string): Promise<DeliveryOutcome> {
	// 292 N6: the collaboration continuation belongs to the 292 dispatcher alone; 294 does not prompt.
	if (input.collaboration) return { state: "stored", continuationId };
	// BC10: a stored result continues only in the durable session that holds the request, never in a new or forked one.
	const resumed = await engine.resume(input.operationId, continuationId, { sessionId: input.binding.durableSessionId });
	// BC10: only an admission (or the engine's repeat of the same admitted continuation) continues the work; a bare refusal is no duplicate.
	if (resumed.duplicate) return { state: "duplicate", continuationId };
	if (resumed.accepted) return { state: "resumed", continuationId };
	return { state: "continuation_refused", continuationId };
}

/**
 * The engine answers an accepted continuation through its prompt admission (`{disposition, clientInputId, admission?}`,
 * connection-handler.js zgw.agent_tool_resume -> handleClientInput), not with `accepted`; a repeat of a continuation the durable
 * client admissions already hold answers `{accepted:false, duplicate:true, admission}`. With `continuationId`, an answer that names
 * another admitted input (admission.clientMessageId or clientInputId) is refused: it is not this continuation's admission.
 * Anything else is not an answer the delivery can classify.
 */
export function resumeAnswer(answer: unknown, continuationId?: string): { accepted: boolean; duplicate: boolean } {
	const value = answer as { accepted?: unknown; duplicate?: unknown; disposition?: unknown; clientInputId?: unknown; admission?: { clientMessageId?: unknown } | null } | null | undefined;
	const named = typeof value?.admission?.clientMessageId === "string" ? value.admission.clientMessageId : typeof value?.clientInputId === "string" ? value.clientInputId : undefined;
	if (continuationId !== undefined && named !== undefined && named !== continuationId) throw new Error("agent_tool_resume_admission_mismatch");
	if (value?.duplicate === true) return { accepted: false, duplicate: true };
	if (value?.accepted === false) return { accepted: false, duplicate: false };
	if (value?.accepted === true || typeof value?.disposition === "string") return { accepted: true, duplicate: false };
	throw new Error("agent_tool_resume_answer_invalid");
}

/** Engine port over an RPC command function (OmoClient.command with the session id, or a direct handler). */
export function engineCommands(command: (type: string, params: Record<string, unknown>) => Promise<unknown>): AgentToolEnginePort {
	return {
		policy: async (policy) => command("zgw.agent_tool_policy", { policy: withSessionBaseline(policy) }) as Promise<PolicyAck>,
		activate: async (ack) => command("zgw.agent_tool_activate", { revision: ack.revision, digest: ack.digest }) as Promise<PolicyAck>,
		inspect: async (operationId) => command("zgw.agent_tool_inspect", { operationId }) as Promise<HeldOperation>,
		execute: async (operationId, expectation) => command("zgw.agent_tool_execute", { operationId, ...(expectation === undefined ? {} : { expect: expectation }) }) as
			Promise<{ executed: boolean; state: string; result?: unknown }>,
		resume: async (operationId, continuationId, expectation) =>
			resumeAnswer(await command("zgw.agent_tool_resume", { operationId, continuationId, ...(expectation === undefined ? {} : { expect: expectation }) }), continuationId),
		expose: async (revision, names) => command("extension_request", { name: "zgw.agent_tool_tools", data: { revision, names } }),
	};
}

/**
 * BC1/BC2: the trusted identity a managed agent session's policy is bound to, from the Hub's bind of this open
 * (AgentToolBindings.bind). The engine accepts a policy only for its own durable session and this exact binding; a new open
 * (another incarnation or gateway generation) replaces the binding explicitly, and revisions are never compared across bindings.
 */
export type EngineBinding = Pick<ManagedCallIdentity, "role" | "agentId" | "convId" | "convEpoch" | "lifecycleEpoch" | "durableSessionId" |
	"sessionIncarnation" | "gatewayGeneration">;

/** The binding fields in the engine's canonical order. The session path is a location, not identity, and stays out. */
export function engineBinding(identity: EngineBinding): EngineBinding {
	return { role: identity.role, agentId: identity.agentId, convId: identity.convId, convEpoch: identity.convEpoch, lifecycleEpoch: identity.lifecycleEpoch,
		durableSessionId: identity.durableSessionId, sessionIncarnation: identity.sessionIncarnation, gatewayGeneration: identity.gatewayGeneration };
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** The digest the engine's policy ACK names its binding by (permission-system/dispatch.js agentBindingDigest). */
export const bindingDigest = (binding: EngineBinding): string => sha256(JSON.stringify(engineBinding(binding)));

/**
 * The digest the engine's policy ACK names the applied content by (permission-system/dispatch.js agentPolicyDigest): revision,
 * missing, then each grant's set fields in the order toolName, owner, operation, resources.
 */
export function enginePolicyDigest(policy: Pick<EnginePolicy, "revision" | "missing" | "grants">): string {
	return sha256(JSON.stringify({ revision: policy.revision, missing: policy.missing, grants: policy.grants.map((grant) => ({ toolName: grant.toolName,
		...(grant.owner === undefined ? {} : { owner: grant.owner }), ...(grant.operation === undefined ? {} : { operation: grant.operation }),
		...(grant.resources === undefined ? {} : { resources: grant.resources }) })) }));
}

/** The immutable part of a managed session's binding, which the Hub installs as open_session `context.zgw_tool_binding` before the engine creates it. */
export const bindingContext = (binding: Pick<EngineBinding, "role" | "agentId" | "convId">): string =>
	JSON.stringify({ role: binding.role, agentId: binding.agentId, convId: binding.convId });

/** The answer a bound command gives for an ACK that is not this policy's: revisions start at 0, so it never equals a pushed one. */
const UNACKNOWLEDGED = { revision: -1 } as const;

/**
 * The engine command of a managed session (Hub.agentToolEngine). A policy install carries the binding (`rebind` and the open's bind
 * `sequence` only on the first push of the open that issued it); an activate carries the same binding. An ACK counts only when it
 * is the two-step boundary's ACK of this revision, this content digest and this binding: an engine without the boundary, another
 * open's binding or other content answers UNACKNOWLEDGED, so nothing is recorded, activated, exposed or started. The tool exposure
 * carries the same binding so a stale push cannot expose another open's tools.
 */
export function boundEngineCommand(command: (type: string, params: Record<string, unknown>) => Promise<unknown>, binding: EngineBinding,
	options: { readonly rebind?: boolean; readonly sequence?: number } = {}): (type: string, params: Record<string, unknown>) => Promise<unknown> {
	const bound = engineBinding(binding);
	const digest = bindingDigest(bound);
	return async (type, params) => {
		if (type === "extension_request" && params.name === "zgw.agent_tool_tools") return command(type, { ...params, data: { ...(params.data as object), binding: bound } });
		if (type === "zgw.agent_tool_policy") {
			const policy = params.policy as EnginePolicy;
			const ack = await command(type, { ...params, binding: bound, ...(options.rebind === true ? { rebind: true, bindSequence: options.sequence } : {}) }) as PolicyAck | null;
			if (ack?.revision !== policy.revision || ack.digest !== enginePolicyDigest(policy) || ack.binding !== digest ||
				(ack.phase !== "installed" && ack.phase !== "active")) return UNACKNOWLEDGED;
			return ack;
		}
		if (type === "zgw.agent_tool_activate") {
			const ack = await command(type, { ...params, binding: bound }) as PolicyAck | null;
			if (ack?.phase !== "active" || ack.revision !== params.revision || ack.digest !== params.digest || ack.binding !== digest) return UNACKNOWLEDGED;
			return ack;
		}
		return command(type, params);
	};
}

export type SessionPolicyOutcome =
	| { readonly state: "applied"; readonly revision: number }
	| { readonly state: "policy_unacknowledged"; readonly revision: number };

/**
 * D2: an agent session gets the authority when it opens, before any turn, and again whenever the owner changes its
 * permissions: the current policy is applied, its ACK persisted for that durable session, and the granted schemas exposed.
 * A held call then waits for consent instead of being refused, and a later allow starts without a new ACK race. A legacy
 * agent's policy also allows its pre-294 tools by name (C9), so only a new tool is held.
 */
export async function pushSessionPolicy(
	ports: { ledger: Pick<DeliveryLedger, "policyGrants" | "ackPolicy" | "installPolicy" | "activatePolicy"> & { mode(agentId: string): "legacy" | "managed" };
		engine: Pick<AgentToolEnginePort, "policy" | "activate" | "expose"> },
	input: { agentId: string; durableSessionId: string },
): Promise<SessionPolicyOutcome> {
	const { ledger } = ports;
	const { view, grants } = ledger.policyGrants(input.agentId);
	const policy = enginePolicy(view, grants, ledger.mode(input.agentId));
	const managed = (ack: PolicyAck) => ({ revision: ack.revision, digest: String(ack.digest), binding: String(ack.binding) });
	const applied = await applyEnginePolicy(ports.engine, policy, {
		installed: (ack) => {
			if (ack.phase === undefined) return ledger.ackPolicy(input.durableSessionId, input.agentId, policy.revision);
			if (!ledger.installPolicy) throw new Error("agent_tool_policy_install_unrecorded");
			return ledger.installPolicy(input.durableSessionId, input.agentId, managed(ack));
		},
		...(ledger.activatePolicy ? { active: (ack: PolicyAck) => ledger.activatePolicy!(input.durableSessionId, input.agentId, managed(ack)) } : {}),
	});
	if (!applied) return { state: "policy_unacknowledged", revision: policy.revision };
	await ports.engine.expose?.(policy.revision, grantedToolNames(view, grants));
	return { state: "applied", revision: policy.revision };
}

/** One open session of an agent: its live binding (null when this open has none) and the ledger's ACK row of its durable session. */
export interface ApplicationSession {
	readonly convId: string;
	readonly binding: EngineBinding | null;
	readonly ack: { readonly state: "unknown" | "installed" | "applied"; readonly revision: number | null; readonly digest: string | null; readonly binding: string | null } | null;
	readonly rotating: boolean;
}

function sessionApplication(session: ApplicationSession, revision: number, digest: string): { state: SessionApplicationState; revision: number | null; applied: number | null } {
	const { ack } = session;
	if (session.rotating) return { state: "pending", revision: null, applied: null };
	if (session.binding === null) return { state: "unbound", revision: null, applied: null };
	if (ack === null) return { state: "pending", revision: null, applied: null };
	if (ack.state === "unknown") return { state: "unknown", revision: null, applied: null };
	if (ack.binding !== bindingDigest(session.binding)) return { state: "stale", revision: ack.revision, applied: null };
	if (ack.state === "installed") return { state: "installed", revision: ack.revision, applied: null };
	if (ack.revision === revision && ack.digest === digest) return { state: "applied", revision, applied: revision };
	return { state: "pending", revision: ack.revision, applied: ack.revision === revision ? null : ack.revision };
}

/**
 * BC2/BC12: what the agent's open sessions applied of its current policy. A session counts only with the activate ACK of exactly the
 * policy pushSessionPolicy pushes now (this revision, this content digest) under the binding of its live open; an install, another open's
 * ACK, a row without a digest, a missing binding and a rotation never count.
 */
export function policyApplication(input: { readonly view: AgentAccessView; readonly grants: readonly GrantView[]; readonly mode: "legacy" | "managed";
	readonly sessions: readonly ApplicationSession[] }): PolicyApplication {
	const revision = input.view.policyRevision;
	const digest = enginePolicyDigest(withSessionBaseline(enginePolicy(input.view, input.grants, input.mode)));
	const rows = input.sessions.map((session) => ({ convId: session.convId, ...sessionApplication(session, revision, digest) }));
	const sessions = rows.map(({ convId, state, revision: acked }) => ({ convId, state, revision: acked }));
	if (rows.length === 0) return { policyRevision: revision, state: "no_session", appliedRevision: null, sessions };
	const appliedRevision = rows.every((row) => row.applied !== null) ? Math.min(...rows.map((row) => row.applied!)) : null;
	const state = rows.every((row) => row.state === "applied") ? "applied"
		: rows.some((row) => row.state === "stale" || row.state === "unknown" || row.state === "unbound") ? "unknown" : "pending";
	return { policyRevision: revision, state, appliedRevision, sessions };
}

/** The ledger calls the production deliverer uses (src/agent/tool-permissions.ts AgentToolPermissionStore). */
export interface DeliveryLedger {
	/** The execution's operation, conversation and session, and (BC10) the request it is bound to: its tool call, card and native input. */
	deliveryTarget(invocationId: string): DeliveryTarget | null;
	bindOrigin(invocationId: string, clientInputId: string): boolean;
	readyInvocations(convId: string): string[];
	invocation(id: string): LedgerInvocation | null;
	policyGrants(agentId: string): AgentPolicyRead;
	ackPolicy(durableSessionId: string, agentId: string, revision: number): unknown;
	/**
	 * A managed session's install ACK (binding, revision, digest), stored before the activate is sent, and the activate ACK of exactly
	 * that install. A ledger without them records only one-step ACKs: a managed ACK then refuses (nothing is activated or started).
	 */
	installPolicy?(durableSessionId: string, agentId: string, ack: { readonly revision: number; readonly digest: string; readonly binding: string }): unknown;
	activatePolicy?(durableSessionId: string, agentId: string, ack: { readonly revision: number; readonly digest: string; readonly binding: string }): unknown;
	reserve(id: string, generation: number): unknown;
	start(id: string, generation: number, ack: { durableSessionId: string }): { state: "started" } | { state: "cancelled"; reason: string };
	result(id: string, generation: number, outcome: { state: "succeeded" | "failed" | "outcome_unknown"; resultRef: string }): { continuationId: string };
	/** C4 queued -> continued, persisted once the engine accepted the continuation or already had it. */
	continued(continuationId: string): unknown;
	/** Started executions a generation that is not live in this process left without a result (C5: outcome unknown). */
	staleStarted(convId: string): string[];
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
	/** C5: an outcome that cannot be proven goes to the owner's needs_review surface (Store.reviewAgentToolOutcome). */
	review?: (invocationId: string, reason: string) => void;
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
			const outcome = await deliverOnce(invocationId, target, command);
			// C4/BC10: the admitted continuation (or the engine's repeat of that admission) is persisted with its exact id, so a restart
			// never delivers it again; a refused one stays pending.
			if (outcome.state === "resumed" || outcome.state === "duplicate") deps.ledger.continued(outcome.continuationId);
			if (outcome.state === "outcome_unknown") deps.review?.(invocationId, outcome.reason);
			return outcome;
		} finally {
			flying.delete(invocationId);
		}
	};
	const deliverOnce = async (invocationId: string, target: NonNullable<ReturnType<DeliveryLedger["deliveryTarget"]>>,
		command: (type: string, params: Record<string, unknown>) => Promise<unknown>): Promise<ProductionDelivery> => {
		const { ledger } = deps;
		return await deliverGrantedOperation({
			engine: engineCommands(command),
			ledger: {
				invocation: (id) => ledger.invocation(id),
				bindOrigin: (id, clientInputId) => ledger.bindOrigin(id, clientInputId),
				policy: (agentId) => ledger.policyGrants(agentId),
				policyAck: (revision, ack) => {
					if (ack === undefined) ledger.ackPolicy(target.durableSessionId, target.agentId, revision);
					else if (ledger.installPolicy) ledger.installPolicy(target.durableSessionId, target.agentId, { revision, digest: String(ack.digest), binding: String(ack.binding) });
					else throw new Error("agent_tool_policy_install_unrecorded");
				},
				...(ledger.activatePolicy ? { policyActive: (ack: PolicyAck) => { ledger.activatePolicy!(target.durableSessionId, target.agentId,
					{ revision: ack.revision, digest: String(ack.digest), binding: String(ack.binding) }); } } : {}),
				reserve: (id, generation) => ledger.reserve(id, generation),
				start: (id, generation) => ledger.start(id, generation, { durableSessionId: target.durableSessionId }),
				result: (id, generation, outcome) => ledger.result(id, generation, outcome),
			},
		}, { invocationId, operationId: target.operationId, generation: deps.generation, collaboration: false, binding: target.binding });
	};
	/**
	 * When the conversation's session opens: every execution still owed a delivery (ready, a dead reservation, a stored
	 * result whose continuation is queued) is delivered once; a dead generation's start without a result goes to review.
	 */
	const deliverReady = async (convId: string): Promise<ProductionDelivery[]> => {
		const out: ProductionDelivery[] = [];
		for (const id of deps.ledger.staleStarted(convId)) {
			deps.review?.(id, "started_without_result");
			out.push({ state: "outcome_unknown", reason: "started_without_result" });
		}
		for (const id of deps.ledger.readyInvocations(convId)) out.push(await deliver(id));
		return out;
	};
	return { deliver, deliverReady };
}

/**
 * What the agent session exposes after the engine ACKed a grant (C5: schema after save and ACK): the toolExposure of each grant
 * enginePolicy pushes, which for an MCP grant also names the granted registration digest (BC3). agent-control resolves it to
 * registrations. Blocked access exposes nothing.
 */
export function grantedToolNames(view: AgentAccessView, grants: readonly GrantView[]): string[] {
	if (view.accessState === "blocked") return [];
	return [...new Set(grants.filter((grant) => usable(view, grant, view.agentId)).map((grant) => toolExposure(grant.toolKey)))];
}
