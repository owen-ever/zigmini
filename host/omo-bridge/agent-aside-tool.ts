import { existsSync } from "node:fs";
import type { AsidePermission } from "../../src/agent/aside-targets.ts";
import { ASIDE_OPERATIONS, ASIDE_PARAMETERS } from "../../src/agent/tool-catalog.ts";
import { agentToolOperationId } from "../../src/agent/tool-delivery.ts";

// 294 D1/D2: the session-side pieces agent-control wires for the zgw_aside tool and for calls the engine authority held.

export const ASIDE_TOOL = "zgw_aside";

/** C7 input; the gateway digests the same schema for an owner grant (src/agent/tool-catalog.ts agentToolKey). */
export { ASIDE_PARAMETERS };

export const ASIDE_DESCRIPTION = "Use the Aside browser through fixed operations. list_tabs {} lists the open tabs you may use, each with a targetHandle; " +
	"open_owned {url} opens a new work tab and returns its targetHandle; " +
	"read/screenshot/close_owned {targetHandle}; navigate_owned {targetHandle,url}; click {targetHandle,snapshotRevision,ref}; " +
	"fill {targetHandle,snapshotRevision,ref,text}. Refs and snapshotRevision come from the latest read of that tab.";

/**
 * The adapter's permission class against the operations the current policy names for zgw_aside. A permission is per tool
 * (owner decision 2026-11-13): any granted zgw_aside operation means the whole tool, so every class is allowed.
 */
export function asidePermits(operations: readonly string[], _permission: AsidePermission): boolean {
	return operations.length > 0;
}

/** The zgw_aside operations a policy read (/internal/agent-tools/policy) grants; anything malformed grants nothing. */
export function asideGrantedOperations(policy: unknown): string[] {
	const operations = (policy as { operations?: unknown } | null)?.operations;
	const listed = operations !== null && typeof operations === "object" ? (operations as Record<string, unknown>)[ASIDE_TOOL] : undefined;
	return Array.isArray(listed) ? listed.filter((operation): operation is string => typeof operation === "string") : [];
}

/**
 * C1/C7: what the session does with one zgw_aside call. When the agent holds the tool (any zgw_aside operation in the
 * policy), every operation runs; without it the call is held for one tool card (the engine allows zgw_aside by name, so
 * the session holds it itself); a blocked policy (missing: "deny") or an unknown operation is refused.
 */
export function asideCallDecision(policy: unknown, operation: unknown): "run" | "hold" | "refuse" {
	if (typeof operation !== "string" || !Object.hasOwn(ASIDE_OPERATIONS, operation)) return "refuse";
	if (asideGrantedOperations(policy).length > 0) return "run";
	return (policy as { missing?: unknown } | null)?.missing === "hold" ? "hold" : "refuse";
}

/**
 * `aside account status` marks the active account with "*". The host confirms an account only when exactly one line is
 * marked and signed in; otherwise it cannot tell and the adapter refuses (target_identity_unclear).
 */
export function parseAsideAccount(stdout: string): string | null {
	const marked = stdout.split("\n").map((line) => /^\*\s+(u\d+)\s.*\bsigned in\b/.exec(line)?.[1]).filter((id): id is string => id !== undefined);
	return marked.length === 1 ? marked[0]! : null;
}

export async function asideAccount(bin: string, exists: (path: string) => boolean = existsSync): Promise<string | null> {
	if (!exists(bin)) return null;
	const child = Bun.spawn([bin, "account", "status"], { stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: 10_000 });
	const [stdout, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
	return code === 0 ? parseAsideAccount(stdout) : null;
}

/**
 * The engine authority ended a call with one pending result: `{"state":"permission_pending","requestId","operationId"}`.
 * Only a result whose operation id is this call's own direct operation counts; anything else is not a held call.
 */
export function heldOperation(event: { readonly toolCallId: string; readonly isError: boolean; readonly result: unknown }): { operationId: string; requestId: string } | null {
	if (!event.isError) return null;
	const content = (event.result as { content?: unknown } | null)?.content;
	const text = Array.isArray(content) && content.length === 1 && (content[0] as { type?: unknown })?.type === "text" ? (content[0] as { text?: unknown }).text : undefined;
	let parsed: unknown;
	try { parsed = JSON.parse(String(text)); } catch { return null; }
	const value = parsed as { state?: unknown; requestId?: unknown; operationId?: unknown } | null;
	if (value?.state !== "permission_pending" || typeof value.requestId !== "string" || value.operationId !== agentToolOperationId(event.toolCallId)) return null;
	return { operationId: value.operationId, requestId: value.requestId };
}
