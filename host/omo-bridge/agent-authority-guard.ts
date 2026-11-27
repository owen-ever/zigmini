/**
 * Improvement 474: the second safety net of the registered-agent tool authority (294).
 *
 * A managed agent session runs under the native full-access preset (src/hub.ts agentSessionPreset); what limits it is the
 * engine authority the Hub registers when the session opens (zgw.agent_tool_policy, src/agent/tool-delivery.ts
 * pushSessionPolicy). The engine asks that authority before every tool hook, but a session without a registration is not
 * checked at all (agent-session.js _checkAgentToolStart returns undefined), and the Hub only logs a failed bind or policy push
 * (src/hub.ts bindAgentTools). This PreToolUse hook refuses every tool call of a managed agent session that has no live
 * authority registration, right before the call runs. A call the authority allowed passes unchanged; a call it held or
 * refused never reaches this hook. A fault while checking refuses too. Main, work and legacy agent sessions are not touched.
 */

/** The engine's per-process registry of agent authorities (permission-system/dispatch.js), keyed by the session manager. */
export const AUTHORITY_REGISTRY = Symbol.for("senpi.externalPermissionAuthority");
export const AUTHORITY_MISSING = "agent_authority_missing";
export const AUTHORITY_RETIRED = "agent_authority_retired";
export const GUARD_FAILED = "agent_authority_guard_failed";

type ToolCall = { readonly toolName: string; readonly toolCallId: string };
type Context = { readonly sessionManager?: unknown };
interface ExtensionApi {
	readonly sessionKind: string;
	readonly sessionContext: Readonly<Record<string, string>>;
	on(event: "tool_call", handler: (event: ToolCall, ctx: Context) => unknown): void;
}

export function guardedSession(pi: Pick<ExtensionApi, "sessionKind" | "sessionContext">): boolean {
	const context = pi.sessionContext;
	return context.zgw_role === "agent" && pi.sessionKind === "interactive" && Boolean(context.zgw_agent) && context.zgw_tool_authority === "managed";
}

/**
 * The refusal reason for one call, or null when a live authority governs the session. Anything that cannot be read as a live
 * registration ({ retired: false }) refuses; an unreadable registry or session throws, and the hook turns that into a refusal.
 */
export function refusal(registry: unknown, session: unknown): string | null {
	if (!(registry instanceof WeakMap)) throw new Error("agent_authority_registry_unavailable");
	if (typeof session !== "object" || session === null) throw new Error("agent_authority_session_unavailable");
	const registration: unknown = registry.get(session);
	if (registration === undefined) return AUTHORITY_MISSING;
	return typeof registration === "object" && registration !== null && (registration as { retired?: unknown }).retired === false ? null : AUTHORITY_RETIRED;
}

export default function agentAuthorityGuard(pi: ExtensionApi, log: (line: string) => void = console.error): void {
	if (!guardedSession(pi)) return;
	const agent = pi.sessionContext.zgw_agent, conv = pi.sessionContext.zgw_conv ?? "-";
	pi.on("tool_call", (event, ctx) => {
		let reason: string | null;
		try { reason = refusal((globalThis as Record<symbol, unknown>)[AUTHORITY_REGISTRY], ctx.sessionManager); }
		catch { reason = GUARD_FAILED; }
		if (reason === null) return undefined;
		// One line in the bridge log (the engine's stderr): who, which tool, why.
		log(`agent authority guard: refused agent=${agent} conv=${conv} tool=${event.toolName} call=${event.toolCallId} reason=${reason}`);
		return { block: true, reason: `${reason}: this agent session has no tool permission authority, so the gateway refused the call` };
	});
}
