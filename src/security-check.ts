import { entropy, isAllowed, type AllowEntry, type Rule } from "../scripts/secret-rules.ts";
import ruleConfig from "../scripts/secret-scan.rules.json";
import allowConfig from "../scripts/secret-scan.allow.json";
import { readVoiceSetting, writeVoiceSetting } from "./voice-setting.ts";

// Improvement 165: every user text bound for the engine passes one security check first (work 779e5b0e).
// The rules, the allow list and the matching helpers are the repository security check's own (scripts/secret-rules.ts,
// scripts/secret-scan.rules.json, scripts/secret-scan.allow.json; docs/security-check.md); this module only compiles them
// once and runs them in memory. No network, disk or process call happens per message.

export type SecurityRule = Rule;
export type SecurityAllow = AllowEntry;
/** One kind of finding and its count; the form that may reach logs. */
export interface SecurityFinding { readonly kind: string; readonly label: string; readonly count: number }
/** One matched value and where it is (1-based line and column of text `text`). Only the user's own screens get these. */
export interface SecurityOccurrence {
	readonly kind: string;
	readonly label: string;
	readonly value: string;
	readonly text: number;
	readonly line: number;
	readonly column: number;
}
/** A message held back by the check until the user sends or drops it; kept in gateway memory only. */
export interface HeldMessage {
	readonly id: string;
	readonly conv: string;
	readonly source: "message" | "answer";
	readonly createdAt: string;
	readonly findings: readonly SecurityFinding[];
	readonly occurrences: readonly SecurityOccurrence[];
	/** The user's own text, so the screen can put it back into the composer when the message is dropped or lost. */
	readonly draft?: string;
}

export const SECURITY_CHECK_PATH = "/api/settings/security-check";
export const SECURITY_BLOCKED = "security_check_blocked";
export const SECURITY_HELD_PATH = "/api/security-check/held";

/** User-facing names of the finding kinds; rule ids without an entry fall back to "기타 보안 값". */
const KIND_OF_RULE: Readonly<Record<string, string>> = {
	"private-key": "private-key",
	"ssh-public-key": "private-key",
	"github-token": "token", "npm-token": "token", "anthropic-key": "token", "openai-key": "token", "notion-token": "token",
	"slack-token": "token", "slack-webhook": "token", "aws-access-key": "token", "gcp-api-key": "token", "tailscale-key": "token",
	"jwt": "token", "high-entropy-assignment": "token",
	"credential-assignment": "credential", "authorization": "credential", "cookie-header": "credential",
	"user-home-path": "home-path",
	"ipv4": "internal-address", "ipv6-internal": "internal-address", "internal-host": "internal-address", "internal-url": "internal-address",
	"email": "email", "phone-number": "phone",
	"adb-device": "device-id", "device-serial": "device-id",
};
export const KIND_LABELS: Readonly<Record<string, string>> = {
	"private-key": "비밀키",
	"token": "토큰·API 키",
	"credential": "비밀번호·인증·쿠키 값",
	"home-path": "홈 폴더 경로",
	"internal-address": "내부 IP·호스트",
	"email": "이메일 주소",
	"phone": "전화번호",
	"device-id": "기기 식별값",
	"other": "기타 보안 값",
};

interface Compiled { readonly id: string; readonly kind: string; readonly regex: RegExp; readonly group: number; readonly minEntropy?: number }

/** The repository rules and allow list, as shipped in the package. */
export function defaultChecker(): SecurityChecker {
	return new SecurityChecker(ruleConfig.rules as Rule[], allowConfig.allow as AllowEntry[]);
}

/** Compiles every rule once; scan() reuses the compiled expressions for every message. */
export class SecurityChecker {
	private readonly rules: readonly Compiled[];

	constructor(rules: readonly SecurityRule[], private readonly allow: readonly SecurityAllow[] = []) {
		this.rules = rules.map((rule) => ({
			id: rule.id,
			kind: KIND_OF_RULE[rule.id] ?? "other",
			regex: new RegExp(rule.pattern, `${(rule.flags ?? "").replace(/[gy]/g, "")}g`),
			group: rule.group ?? 0,
			...(rule.minEntropy === undefined ? {} : { minEntropy: rule.minEntropy }),
		}));
	}

	/** Counts per kind over all texts, in KIND_LABELS order; empty when nothing matched. */
	scan(texts: readonly string[]): SecurityFinding[] {
		return countFindings(this.occurrences(texts));
	}

	/** Every matched value with its place, in text order then rule order. */
	occurrences(texts: readonly string[]): SecurityOccurrence[] {
		const found: SecurityOccurrence[] = [];
		for (const [index, text] of texts.entries()) {
			if (!text) continue;
			for (const rule of this.rules) {
				const regex = rule.regex;
				regex.lastIndex = 0;
				let match: RegExpExecArray | null;
				while ((match = regex.exec(text)) !== null) {
					if (match[0].length === 0) regex.lastIndex += 1;
					const value = match[rule.group];
					if (!value) continue;
					if (rule.minEntropy !== undefined && entropy(value) < rule.minEntropy) continue;
					if (isAllowed(rule.id, value, this.allow)) continue;
					const at = match.index + (rule.group === 0 ? 0 : match[0].indexOf(value));
					const before = text.slice(0, at);
					const line = before.split("\n").length;
					found.push({ kind: rule.kind, label: KIND_LABELS[rule.kind]!, value, text: index, line, column: at - before.lastIndexOf("\n") });
				}
			}
		}
		return found;
	}
}

export function countFindings(occurrences: readonly SecurityOccurrence[]): SecurityFinding[] {
	const counts = new Map<string, number>();
	for (const occurrence of occurrences) counts.set(occurrence.kind, (counts.get(occurrence.kind) ?? 0) + 1);
	return Object.keys(KIND_LABELS).filter((kind) => counts.has(kind))
		.map((kind) => ({ kind, label: KIND_LABELS[kind]!, count: counts.get(kind)! }));
}

/** "토큰·API 키 2건, 홈 폴더 경로 1건" */
export function findingSummary(findings: readonly SecurityFinding[]): string {
	return findings.map((finding) => `${finding.label} ${finding.count}건`).join(", ");
}

export function blockedMessage(findings: readonly SecurityFinding[]): string {
	return `보안검사에 걸려 엔진에 보내지 않고 보류했습니다: ${findingSummary(findings)}.`;
}

/** Thrown for a held decision answer; `held` (with the values) goes only to the user's screen that sent it. */
export class SecurityCheckError extends Error {
	readonly code = SECURITY_BLOCKED;
	constructor(readonly held: HeldMessage) {
		super(blockedMessage(held.findings));
	}
}

/**
 * The on/off setting (default on) and the checker. The setting file uses the voice setting format ("off" means off,
 * anything else or a missing file means on); it is read once at start and kept in memory, so a check reads no disk.
 */
export class MessageGuard {
	private on: boolean;
	private readonly held = new Map<string, { info: HeldMessage; send: () => Promise<void> }>();

	/** `onHold` sends each new held entry (with its values) straight to the user's screens; never to omo or the store. */
	constructor(private readonly checker: SecurityChecker, readonly file: string | null, private readonly onHold: (held: HeldMessage) => void = () => {}) {
		this.on = file === null ? true : readVoiceSetting(file);
	}

	enabled(): boolean {
		return this.on;
	}

	set(enabled: boolean): boolean {
		if (this.file !== null) writeVoiceSetting(this.file, enabled);
		this.on = enabled;
		return enabled;
	}

	/** Matched values of the texts, or null when the check is off or nothing matched. */
	check(texts: readonly string[]): SecurityOccurrence[] | null {
		if (!this.on) return null;
		const found = this.checker.occurrences(texts);
		return found.length > 0 ? found : null;
	}

	/** Keeps `send` until the user decides; nothing is written to disk. */
	hold(conv: string, source: HeldMessage["source"], occurrences: readonly SecurityOccurrence[], send: () => Promise<void>, draft?: string): HeldMessage {
		const info: HeldMessage = {
			id: crypto.randomUUID(), conv, source, createdAt: new Date().toISOString(),
			findings: countFindings(occurrences), occurrences, ...(draft === undefined ? {} : { draft }),
		};
		this.held.set(info.id, { info, send });
		this.onHold(info);
		return info;
	}

	/** Held when check() finds anything: throws SecurityCheckError with the held entry. */
	holdOrPass(conv: string, source: HeldMessage["source"], texts: readonly string[], send: () => Promise<void>): void {
		const found = this.check(texts);
		if (found) throw new SecurityCheckError(this.hold(conv, source, found, send));
	}

	list(): HeldMessage[] {
		return [...this.held.values()].map((entry) => entry.info);
	}

	/** Removes the entry; "sent" runs its send. null when the id is unknown (already decided, or lost by a restart). */
	async decide(id: string, send: boolean): Promise<"sent" | "dropped" | null> {
		const entry = this.held.get(id);
		if (!entry) return null;
		this.held.delete(id);
		if (!send) return "dropped";
		await entry.send();
		return "sent";
	}
}

/** GET (both ports) and PUT (trusted web port) of SECURITY_CHECK_PATH. */
export async function handleSecurityCheckSetting(
	req: Request,
	trusted: boolean,
	guard: Pick<MessageGuard, "enabled" | "set">,
	publish: (enabled: boolean) => void,
): Promise<Response | null> {
	if (req.method === "GET") return Response.json({ enabled: guard.enabled() });
	if (req.method !== "PUT") return null;
	if (!trusted) return Response.json({ error: "forbidden" }, { status: 403 });
	const body = (await req.json().catch(() => null)) as { enabled?: unknown } | null;
	if (typeof body?.enabled !== "boolean") return Response.json({ error: "enabled_required" }, { status: 400 });
	const enabled = guard.set(body.enabled);
	publish(enabled);
	return Response.json({ enabled });
}

/** GET SECURITY_HELD_PATH lists held messages; POST SECURITY_HELD_PATH/<id> {send} sends or drops one. */
export async function handleHeld(
	req: Request,
	url: URL,
	guard: Pick<MessageGuard, "list" | "decide">,
	resolved: (id: string, outcome: "sent" | "dropped") => void,
): Promise<Response | null> {
	if (url.pathname === SECURITY_HELD_PATH) return req.method === "GET" ? Response.json({ held: guard.list() }) : null;
	if (!url.pathname.startsWith(`${SECURITY_HELD_PATH}/`) || req.method !== "POST") return null;
	const id = decodeURIComponent(url.pathname.slice(SECURITY_HELD_PATH.length + 1));
	const body = (await req.json().catch(() => null)) as { send?: unknown } | null;
	if (typeof body?.send !== "boolean") return Response.json({ error: "send_required" }, { status: 400 });
	let outcome: "sent" | "dropped" | null;
	try {
		outcome = await guard.decide(id, body.send);
	} catch (error) {
		return Response.json({ error: "send_failed", message: error instanceof Error ? error.message : String(error) }, { status: 502 });
	}
	if (outcome === null) return Response.json({ error: "held_not_found" }, { status: 404 });
	resolved(id, outcome);
	return Response.json({ id, outcome });
}
