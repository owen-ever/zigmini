import { existsSync } from "node:fs";
import type { AsidePermission } from "../../src/agent/aside-targets.ts";
import { ASIDE_OPERATIONS } from "../../src/agent/tool-catalog.ts";
import { agentToolOperationId } from "../../src/agent/tool-delivery.ts";

// 294 D1/D2: the session-side pieces agent-control wires for the zgw_aside tool and for calls the engine authority held.

export const ASIDE_TOOL = "zgw_aside";

/** C7 input: a closed union checked again by parseAsideRequest. No code, selector, account or host option. */
export const ASIDE_PARAMETERS = {
	type: "object", additionalProperties: false, required: ["operation"],
	properties: {
		operation: { type: "string", enum: Object.keys(ASIDE_OPERATIONS) },
		targetHandle: { type: "string", minLength: 1, maxLength: 2048 },
		url: { type: "string", minLength: 1, maxLength: 2048 },
		snapshotRevision: { type: "string", minLength: 1, maxLength: 2048 },
		ref: { type: "string", minLength: 1, maxLength: 2048 },
		text: { type: "string", minLength: 1, maxLength: 4000 },
	},
} as const;

export const ASIDE_DESCRIPTION = "Use the Aside browser through fixed operations. open_owned {url} opens a new work tab and returns its targetHandle; " +
	"read/screenshot/close_owned {targetHandle}; navigate_owned {targetHandle,url}; click {targetHandle,snapshotRevision,ref}; " +
	"fill {targetHandle,snapshotRevision,ref,text}. Refs and snapshotRevision come from the latest read of that tab.";

const CONTROL = ["open_owned", "navigate", "click", "fill", "close"];

/** The adapter's permission class against the catalog operations the current grant names. */
export function asidePermits(operations: readonly string[], permission: AsidePermission): boolean {
	if (permission === "browser.aside.read") return operations.includes("read") || operations.includes("view");
	return CONTROL.some((operation) => operations.includes(operation));
}

/** The zgw_aside operations a policy read (/internal/agent-tools/policy) grants; anything malformed grants nothing. */
export function asideGrantedOperations(policy: unknown): string[] {
	const operations = (policy as { operations?: unknown } | null)?.operations;
	const listed = operations !== null && typeof operations === "object" ? (operations as Record<string, unknown>)[ASIDE_TOOL] : undefined;
	return Array.isArray(listed) ? listed.filter((operation): operation is string => typeof operation === "string") : [];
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
