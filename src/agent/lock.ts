/**
 * Improvement 592: the registered-agent feature (create, open, edit, talk to an agent, and new collaboration requests to
 * agents) is closed until the operator gives a separate instruction to open it. The agent isolation audit (work 8a5b5044) and the
 * agent work after it must be done before that; finishing them does not open the lock by itself.
 *
 * Reopen: set AGENT_FEATURE_LOCKED to false. Nothing else changes: agent files, conversations, knowledge files and tool
 * grants are never touched by the lock, so every agent is usable again as it was.
 *
 * While locked, work already running finishes: a turn an agent session is in, and collaboration requests accepted before
 * the lock (their delivery, answer and reply). Only new use is refused, with HTTP 423 / error code `agents_locked`.
 */
export const AGENT_FEATURE_LOCKED = true;

export const AGENTS_LOCKED = "agents_locked";

let openForTests = false;

/**
 * Only the test gateway entry test/fixtures/agent-open-gateway.ts calls this, in its own process before it imports main.ts,
 * to check the unlocked behaviour. The npm package does not ship test/, and no environment value or file reaches it.
 */
export function openAgentFeatureForTests(): void {
	openForTests = true;
}

/** The lock of this gateway process. */
export function agentFeatureLocked(): boolean {
	return AGENT_FEATURE_LOCKED && !openForTests;
}

/**
 * The HTTP routes the lock refuses: the agent API (list, create, detail, edit, defaults, drafts, archive, files) and the
 * main session's agent list tool. The tool-permission owner routes under /api/agents/<id>/tool-permissions are routed
 * before this check and stay open: open inbox cards and the revoke of a grant still work. The agent session's own
 * history search (/internal/agent-history) stays open so a turn that is already running can finish.
 */
export function agentRouteLocked(pathname: string): boolean {
	return pathname === "/api/agents" || pathname.startsWith("/api/agents/") || pathname === "/internal/agent-list";
}

/** Collaboration operations that start new agent use: a new request and the file staged for one. */
export function collaborationLocked(operation: string): boolean {
	return operation === "request" || operation === "files.stage";
}

export function agentsLockedResponse(): Response {
	return Response.json({ error: AGENTS_LOCKED }, { status: 423 });
}
