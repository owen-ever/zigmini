/** Shared types for 294 agent tool permissions. The ledger (C2) and APIs (C3) build on these shapes. */

/** Collaboration contract (292 contract, AgentAccessView). 294 owns the values; 292 only reads them. */
export interface AgentAccessView {
	readonly agentId: string;
	readonly lifecycleEpoch: number;
	readonly accessState: "open" | "blocked";
	readonly authorityEpoch: number;
	readonly policyRevision: number;
}

export type ToolEffect = "read" | "local_write" | "external_write" | "execution" | "control";
export type ToolSourceKind = "builtin" | "extension" | "mcp" | "gateway";
/**
 * `conditional`: registered only when its extension's own condition holds (x_search). `provider_native`: a provider request transform, not a tool.
 * `not_provided`: an audited engine tool the engine baseline (OMO 5.1.79) no longer registers; never grantable and without an adapter.
 */
export type ToolAvailability = "registered" | "mcp_dynamic" | "gateway_agent" | "gateway_work" | "internal_provider" | "conditional" | "provider_native"
	| "not_provided" | "planned" | "unknown";
export type ToolKind =
	| "file_read" | "file_write" | "exec" | "exec_control" | "web" | "media" | "display" | "lsp" | "mcp_docs" | "mcp_ast"
	| "mcp_resource" | "mcp_proxy" | "browser" | "subtask" | "session" | "self_state" | "memory" | "relocation"
	| "communication" | "discovery" | "work_role" | "agent_history" | "attachment" | "bootstrap" | "unclassified";
export type RestrictionAdapter =
	| "path_scope" | "restricted_exec" | "owned_exec_handle" | "web_origin" | "media_io" | "display_surface" | "browser_target"
	| "owned_child" | "owned_session" | "owned_thread" | "self_state" | "self_identity" | "relocation_target" | "metadata_only" | "role_only"
	| "own_history" | "attachment_selection" | "mcp_resource" | "mcp_proxy" | "not_grantable" | "exact_args";

/** Permission identity. The exposed (display) name is not part of it. */
export interface ToolKey {
	readonly sourceKind: ToolSourceKind;
	readonly ownerId: string;
	readonly originalName: string;
	readonly registrationDigest: string;
}

/** Registration metadata as read from the engine tool list or an MCP registration. Never executes the tool. */
export interface RegisteredToolMeta {
	readonly name: string;
	readonly sourceKind: ToolSourceKind;
	readonly ownerId: string;
	readonly originalName: string;
	readonly parameters: unknown;
	/**
	 * The stable execution origin inside the owner when one owner ships several (the harness: `builtin:read`,
	 * `<builtin:tool-search>`, `plugin/extensions/omo.js`). Part of the registration digest when set; never a
	 * process id, temporary path or session id.
	 */
	readonly origin?: string;
}

export interface ToolDescriptor {
	readonly key: ToolKey;
	readonly exposedName: string;
	readonly kind: ToolKind;
	readonly effect: ToolEffect;
	readonly operations: readonly string[];
	readonly scopeSchema: string;
	readonly availability: ToolAvailability;
	readonly restrictionAdapter: RestrictionAdapter;
	readonly registrationDigest: string;
	readonly opaque: boolean;
	readonly bootstrap: boolean;
	readonly grantable: boolean;
	readonly roleOnly: "work" | null;
	/** An enforcing adapter exists for this tool's class. Separate from discovery, activation and grant. */
	readonly adapterReady: boolean;
}

export type GrantState = "active" | "revoked" | "suspended";

export interface ToolGrant {
	readonly id: string;
	readonly agentId: string;
	/** 292 agent_lifecycle.epoch at grant time. */
	readonly incarnation: number;
	readonly authorityEpoch: number;
	readonly toolKey: ToolKey;
	readonly operations: readonly string[];
	readonly state: GrantState;
	readonly revision: number;
}

export type DenyReason =
	| "agent_access_blocked" | "lifecycle_epoch_mismatch" | "authority_epoch_mismatch" | "not_grantable" | "role_only"
	| "unknown_operation" | "no_grant" | "grant_agent_mismatch" | "grant_not_active" | "grant_tool_mismatch"
	| "operation_not_granted" | "proxy_target_unresolved" | "adapter_not_ready";

export type AuthorizationOutcome =
	| { readonly decision: "allow" }
	| { readonly decision: "deny"; readonly reason: DenyReason }
	| { readonly decision: "hold"; readonly reason: "tool_changed" };

export type GrantReconcile = { readonly state: "active" } | { readonly state: "suspended"; readonly reason: "tool_changed" } | { readonly state: "unrelated" };
