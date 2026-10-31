/** Runtime-only contract. Repository and release scanners never import this module. */
export type HeldStatus = "pending" | "processing" | "sent" | "cancelled" | "failed" | "unconfirmed";
export type SecurityErrorCode = "allowlist_persist_failed" | "state_persist_failed" | "payload_lost" | "dispatch_failed" | "dispatch_unknown" | "original_decision_conflict";
export interface HeldState {
	readonly id: string;
	readonly decisionId: string;
	readonly revision: number;
	readonly conv: string;
	readonly source: "message" | "answer";
	readonly createdAt: string;
	readonly originalDecisionId: string | null;
	readonly status: HeldStatus;
	readonly submissionId: string | null;
	readonly remembered: boolean;
	readonly allowlistRevision: number;
	readonly errorCode: SecurityErrorCode | null;
}
export interface SecurityApprover {
	readonly client: "web" | "android";
	readonly deviceId: string | null;
}
export interface AllowedValue {
	readonly scopes?: readonly ("transport" | "repo")[];
	readonly id: string;
	readonly value: string;
	readonly kind: string;
	readonly label: string;
	readonly approvedAt: string;
	readonly approvedBy: SecurityApprover;
	readonly heldId: string;
}
export interface SecurityIntent {
	readonly send: boolean;
	readonly remember: boolean;
	readonly expectedRevision: number | null;
	readonly submissionId: string | null;
}
export type SecurityReceipt =
	| { readonly kind: "message"; readonly conv: string; readonly messageSeq: number }
	| { readonly kind: "answer"; readonly decisionId: string; readonly submissionId: string };
export interface SecurityHoldRecord {
	readonly state: HeldState;
	readonly key: string | null;
	readonly intent: SecurityIntent | null;
	readonly dispatchReserved: boolean;
	readonly receipt: SecurityReceipt | null;
}
export class SecurityRuntimeError extends Error {
	constructor(
		readonly code: "held_conflict" | "allowlist_conflict" | SecurityErrorCode,
		readonly held?: HeldState,
		readonly revision?: number,
	) { super(code); }
}
export const securityDecision = (decision: { readonly payload: unknown }): boolean =>
	typeof decision.payload === "object" && decision.payload !== null &&
	"kind" in decision.payload && decision.payload.kind === "security-check";

/** A delimiter is meaningful only if its matching quote can be proved. No decoding or normalization. */
function quotedEnd(text: string, start: number, quote: string): number | null {
	for (let i = start; i < text.length; i++) {
		if (text[i] === "\\") { i++; continue; }
		if (text[i] === quote) return i;
	}
	return null;
}

/** Expand an existing detector hit; this function never decides whether a hit exists. */
export function canonicalSecurityValue(text: string, rule: string, start: number, end: number): string {
	const lineStart = text.lastIndexOf("\n", start - 1) + 1;
	const nextLine = text.indexOf("\n", end);
	const lineEnd = nextLine < 0 ? text.length : nextLine;
	// A PEM or SSH record owns every nested hit, including an address in its comment.
	for (const match of text.matchAll(/-----BEGIN ([A-Z0-9 ]*PRIVATE KEY)-----/g)) {
		const begin = match.index;
		const closing = `-----END ${match[1]}-----`;
		const at = text.indexOf(closing, begin + match[0].length);
		const finish = at < 0 ? text.length : at + closing.length;
		if (start >= begin && start < finish) return text.slice(begin, finish);
	}
	const line = text.slice(lineStart, lineEnd).replace(/\r$/, "");
	if (/(?:ssh-(?:rsa|ed25519|dss)|ecdsa-sha2-[A-Za-z0-9-]+|sk-(?:ssh-ed25519|ecdsa-sha2-nistp256)@openssh\.com)[ \t]+[A-Za-z0-9+/]{20,}/.test(line)) return line;
	// Locate quoted units and keep their original escape bytes.
	let enclosing: { start: number; end: number | null } | undefined;
	for (let i = lineStart; i < start; i++) {
		const ch = text[i];
		if (ch !== "'" && ch !== '"' && ch !== "`") continue;
		const finish = quotedEnd(text, i + 1, ch);
		if (finish === null || finish >= end) { enclosing = { start: i + 1, end: finish }; break; }
		i = finish;
	}
	if (enclosing?.end === null) return text.slice(enclosing.start);
	const header = /\b(?:authorization["']?\s*[:=]\s*["']?(?:Bearer|Basic)\s+|(?:set-cookie|cookie)["']?\s*[:=]\s*["']?)/i.exec(line);
	if (header) {
		const valueStart = lineStart + header.index + header[0].length;
		if (start >= valueStart) return text.slice(valueStart, enclosing?.end ?? lineEnd).replace(/\r$/, "");
	}
	if (enclosing && enclosing.end !== null && /[:=]\s*$/.test(text.slice(lineStart, enclosing.start - 1))) {
		return text.slice(enclosing.start, enclosing.end);
	}
	// URLs take precedence over addresses, token fragments and assignment captures inside them.
	for (const match of text.matchAll(/[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s"'`<>]+/g)) {
		if (start >= match.index && start < match.index + match[0].length) {
			if (enclosing && enclosing.end !== null) return text.slice(match.index, enclosing.end);
			return match[0];
		}
	}
	// A path owns nested host/token captures. Quoted paths may contain spaces.
	for (const match of text.matchAll(/\/(?:Users|home)\/[^\s"'`<>]*/g)) {
		const finish = enclosing && enclosing.end !== null && match.index >= enclosing.start ?
			enclosing.end : match.index + match[0].length;
		if (start >= match.index && start < finish) return text.slice(match.index, finish);
	}
	if (["high-entropy-assignment", "credential-assignment", "device-serial", "authorization", "cookie-header"].includes(rule)) {
		if (enclosing && enclosing.end !== null) return text.slice(start, enclosing.end);
		if (rule === "authorization" || rule === "cookie-header") return text.slice(start, lineEnd).replace(/\r$/, "");
		let finish = end;
		while (finish < text.length && !/[\s,;}]/.test(text[finish] ?? "")) finish++;
		return text.slice(start, finish);
	}
	if (["github-token", "npm-token", "anthropic-key", "openai-key", "notion-token", "slack-token", "aws-access-key", "gcp-api-key", "tailscale-key", "jwt"].includes(rule)) {
		let finish = end;
		while (finish < text.length && /[A-Za-z0-9_+/.=-]/.test(text[finish] ?? "")) finish++;
		return text.slice(start, finish);
	}
	return text.slice(start, end);
}
