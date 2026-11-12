import { existsSync } from "node:fs";
import type { AsidePermission } from "../../src/agent/aside-targets.ts";
import type { SessionAsideTarget } from "../../src/agent/aside-target-routes.ts";
import { ASIDE_OPERATIONS } from "../../src/agent/tool-catalog.ts";
import { agentToolOperationId } from "../../src/agent/tool-delivery.ts";
import { canonicalJson } from "../../src/agent/tool-permissions.ts";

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
 * C1/C7: what the session does with one zgw_aside call. An operation the current grant names runs; one it does not name is
 * held for a new owner card (the engine allows zgw_aside by name, so the session holds the rest itself); a blocked policy
 * (missing: "deny") or an unknown operation is refused.
 */
export function asideCallDecision(policy: unknown, operation: unknown): "run" | "hold" | "refuse" {
	const needed = typeof operation === "string" && Object.hasOwn(ASIDE_OPERATIONS, operation) ? ASIDE_OPERATIONS[operation]! : null;
	if (needed === null) return "refuse";
	if (asideGrantedOperations(policy).includes(needed)) return "run";
	return (policy as { missing?: unknown } | null)?.missing === "hold" ? "hold" : "refuse";
}

/**
 * The card scope of a held call on a tab this session knows: an owned work tab stays the session's own target (the gateway
 * never carries it); a borrowed tab the owner designated keeps its gateway handle. Unknown or no handle: no scope.
 */
export function heldAsideScope(target: { readonly handle: string; readonly kind: "borrowed" | "owned"; readonly origin: string } | null): Record<string, string> | null {
	if (!target) return null;
	return { kind: target.kind === "owned" ? "owned_target" : "browser_target", targetHandle: target.handle, targetLabel: target.origin };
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

const text = (value: unknown): value is string => typeof value === "string" && value !== "";
const seq = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value);

/**
 * D4: the tab the gateway carries to this session for one granted call (`zgw.aside_target`), keyed by the call's stored
 * args. `target: null` clears the key. Only a well-formed handle of this session's own agent is accepted.
 */
export function carriedAsideTarget(data: unknown, agentId: string): { key: string; target: SessionAsideTarget | null } {
	const value = data as { args?: unknown; target?: unknown } | null;
	if (!value || typeof value !== "object" || !("args" in value)) throw new Error("aside_target_invalid");
	const key = canonicalJson(value.args);
	if (value.target === null) return { key, target: null };
	const t = (value.target ?? {}) as Record<string, unknown>;
	if (!text(t.handle) || !t.handle.startsWith("ash_") || (t.kind !== "borrowed" && t.kind !== "owned") || !text(t.host) || !text(t.account) ||
		!text(t.targetId) || !text(t.origin) || !text(t.agentId) || !seq(t.incarnation) || !(t.selectionSeq === null || seq(t.selectionSeq))) throw new Error("aside_target_invalid");
	if (t.agentId !== agentId) throw new Error("aside_target_agent_mismatch");
	return { key, target: { handle: t.handle, kind: t.kind, host: t.host, account: t.account, targetId: t.targetId, origin: t.origin,
		agentId: t.agentId, incarnation: t.incarnation, selectionSeq: t.selectionSeq } };
}

/** The stored call with the owner-bound handle; the model's own handle, if any, never overrides the owner's choice. */
export function withCarriedTarget(params: Record<string, unknown>, target: SessionAsideTarget): Record<string, unknown> {
	return { ...params, targetHandle: target.handle };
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
