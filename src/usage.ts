import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { userInfo } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { NEWER_WAY_OPEN } from "./accounts/engine-methods.ts";
import { say, type Text } from "./server-text.ts";

/**
 * `/usage` (improvement 30, bug 433): the gateway answers it with a notice and never forwards it to omo. It lists the
 * accounts of the agent folder's `auth.json` (names and pins only), reads `credential-pool-state.json` for the last use,
 * and asks each provider's usage API itself, the way omo-usage 0.1.0 (MIT, orientpine) does. The token comes from
 * `auth.json`, or, for a Claude account signed in through the Claude CLI (`store: "claude-cli"`, engine 5.1.79), from the
 * CLI's own credential store for that account's config dir. Tokens are read as they stand and never refreshed: a refresh
 * would replace the token the CLI holds. For an expired one the engine is asked, which renews it where it is kept (bugs 796
 * and 799). Tokens, emails and account ids never leave this module: the report names an account by its slot name only.
 */
const USAGE_DESCRIPTION: Text = { en: "View usage for signed-in model accounts (answered by the gateway)", ko: "로그인한 모델 계정 사용량 보기 (게이트웨이가 바로 답함)" };
export const USAGE_COMMAND = { name: "usage", get description() { return say(USAGE_DESCRIPTION); }, source: "extension" };

const USAGE_UNAVAILABLE_TEXT: Text = { en: "Unavailable in this run mode (use after migration)", ko: "이 실행 방식에서는 쓸 수 없습니다(이전 뒤 사용)" };
export const USAGE_UNAVAILABLE: Text = USAGE_UNAVAILABLE_TEXT;

const USAGE_TEXT = {
	title: { en: "Account usage", ko: "계정 사용량" },
	noAccounts: { en: "No signed-in model accounts.", ko: "로그인한 모델 계정이 없습니다." },
	emptyAuth: { en: "No signed-in model accounts (auth.json is missing from the agent folder).", ko: "로그인한 모델 계정이 없습니다 (에이전트 폴더에 auth.json 없음)." },
	brokenAuth: { en: "Could not read auth.json (invalid JSON).", ko: "auth.json을 읽지 못했습니다 (JSON 형식 오류)." },
	account: { en: "· {slot} ({provider}){pinned}", ko: "· {slot} ({provider}){pinned}" },
	pinned: { en: " [pinned]", ko: " [고정]" },
	remaining: { en: "{label} remaining {percent}%", ko: "{label} 남음 {percent}%" },
	period: { en: "Period", ko: "기간" },
	reset: { en: " (resets {time})", ko: " (초기화 {time})" },
	lastUsed: { en: " · Last used {time}", ko: " · 최근 사용 {time}" },
	failed: { en: "Lookup failed ({detail})", ko: "조회 실패 ({detail})" },
	limited: { en: " · Limit reached ({detail})", ko: " · 한도 도달 ({detail})" },
	unknown: { en: "Unknown", ko: "알 수 없음" },
	expired: { en: "Token expired (the engine will refresh it on next use)", ko: "토큰 만료 (엔진이 다음 사용 때 갱신)" },
	unsupported: { en: "Usage API unavailable", ko: "사용량 API 없음" },
	notShared: {
		en: "This sign-in doesn't report the remaining limit. You can see it on the usage page in the ChatGPT settings: https://chatgpt.com/settings/usage",
		ko: "이 로그인 방식은 남은 한도를 알려 주지 않습니다. ChatGPT 설정의 사용량 페이지에서 볼 수 있습니다: https://chatgpt.com/settings/usage",
	},
	notSharedAgain: {
		en: "This sign-in doesn't report the remaining limit. Sign in to this account again under Settings > Model accounts to see it here. It is also on the usage page in the ChatGPT settings: https://chatgpt.com/settings/usage",
		ko: "이 로그인 방식은 남은 한도를 알려 주지 않습니다. 설정 > 모델 계정에서 이 계정에 다시 로그인하면 여기에 나옵니다. ChatGPT 설정의 사용량 페이지에서도 볼 수 있습니다: https://chatgpt.com/settings/usage",
	},
	signInEnded: {
		en: "the sign-in has ended; sign in again under Settings > Model accounts",
		ko: "로그인이 끝났습니다. 설정 > 모델 계정에서 다시 로그인하세요",
	},
	notRenewed: {
		en: "couldn't renew the sign-in; if this keeps happening, sign in again under Settings > Model accounts",
		ko: "로그인을 갱신하지 못함. 계속되면 설정 > 모델 계정에서 다시 로그인하세요",
	},
	noToken: { en: "No token", ko: "토큰 없음" },
	http: { en: "HTTP {status}", ko: "HTTP {status}" },
	noUsage: { en: "No usage in response", ko: "응답에 사용량 없음" },
	timeout: { en: "Timed out", ko: "시간 초과" },
	connection: { en: "Connection failed", ko: "연결 실패" },
} satisfies Record<string, Text>;

export function isUsageCommand(text: string): boolean {
	return /^\/usage$/i.test(text.trim());
}

export type UsageKind = "claude" | "codex" | "xai" | "kimi";

/** Providers with a usage API. senpi 2026.9.22 renamed the first two ids; the old ids stay for older installs. */
export const USAGE_PROVIDERS: Readonly<Record<string, UsageKind>> = {
	"anthropic-subscription": "claude",
	"claude-sdk-oauth": "claude",
	"chatgpt-subscription": "codex",
	"openai-codex": "codex",
	xai: "xai",
	"kimi-coding": "kimi",
};

export const USAGE_ENDPOINTS: Readonly<Record<UsageKind, string>> = {
	claude: "https://api.anthropic.com/api/oauth/usage",
	codex: "https://chatgpt.com/backend-api/wham/usage",
	xai: "https://cli-chat-proxy.grok.com/v1/billing?format=credits",
	kimi: "https://api.kimi.com/coding/v1/usages",
};

export interface UsageWindow {
	readonly label: string;
	readonly remaining: number;
	readonly resetsAt: number | null;
	/** The length of the window, for Claude and ChatGPT; null when it is not known. */
	readonly seconds: number | null;
	/** The model a Claude weekly window is for; null for a window of the whole account. */
	readonly model: string | null;
}

/** The newest windows of an account and when they were read (ms). */
export interface SeenWindows {
	readonly windows: readonly UsageWindow[];
	readonly at: number;
}

export interface UsageRow {
	readonly provider: string;
	readonly slot: string;
	readonly pinned: boolean;
	/**
	 * limited: HTTP 429; the windows are the last ones seen for this slot's account, as omo-usage keeps them.
	 * notShared: the provider gives this kind of sign-in no usage, so nothing was asked (bug 763).
	 */
	readonly status: "ok" | "limited" | "failed" | "expired" | "unsupported" | "notShared";
	/** Why a lookup failed: an HTTP status or a fixed phrase, never a provider server message. */
	readonly detail?: string;
	/** notShared only: a new sign-in to this account brings its limits (improvement 1061). */
	readonly signInAgain?: true;
	/** For code, since `detail` is translated: only a new sign-in brings this account back. */
	readonly cause?: "sign_in";
	readonly windows: readonly UsageWindow[];
	/** limited only: when the shown windows were read. The windows of an ok row are from this look. */
	readonly readAt?: number;
	readonly lastUsedAt?: number;
}

interface Credential {
	readonly access: string | null;
	readonly expires: number | null;
}

interface Account {
	readonly provider: string;
	/** The slot name in auth.json; used for the pool lookup only, never shown when it looks like an email. */
	readonly name: string;
	readonly slot: string;
	readonly pinned: boolean;
	readonly kind: UsageKind | null;
	/** The auth.json token, or the Claude CLI config dir whose credential store holds it. */
	readonly credential: Credential | { readonly cliDir: string };
	readonly accountId: string | null;
	/** Signed in with "Continue with ChatGPT" (auth.json `route`); chatgpt.com refuses the usage request of its token. */
	readonly siwc: boolean;
	/** The client ID OpenAI issued for such an account. */
	readonly clientId: string | null;
}

type Json = Record<string, unknown>;

export function record(value: unknown): Json | null {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : null;
}

function finite(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function text(value: unknown): string | null {
	return typeof value === "string" && value.length > 0 ? value : null;
}

function epoch(value: unknown): number | null {
	const parsed = typeof value === "string" ? Date.parse(value) : NaN;
	return Number.isFinite(parsed) ? parsed : null;
}

export function jwtClaims(token: string): Json | null {
	try {
		return record(JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")));
	} catch {
		return null;
	}
}

/** Prefer the account ID in a JWT; a missing claim or non-JWT uses the configured ID. */
function jwtAccountId(token: string, fallback: string | null): string | null {
	const claims = jwtClaims(token);
	return text(record(claims?.["https://api.openai.com/auth"])?.chatgpt_account_id) ?? text(claims?.chatgpt_account_id) ?? fallback;
}

/**
 * Bug 763: whose windows a lookup returned, for the remembered ones only. A slot name outlives its account. The members of a
 * ChatGPT Team workspace share its account ID, so the member goes with it, as the engine tells saved accounts apart. The token
 * of an xAI or Kimi account names nobody here, so its windows still belong to the slot.
 */
function ownerOf({ credential, accountId }: Account): string {
	if ("cliDir" in credential) return credential.cliDir;
	const token = credential.access ?? "";
	const auth = record(jwtClaims(token)?.["https://api.openai.com/auth"]);
	const member = text(auth?.chatgpt_account_user_id) ?? text(auth?.chatgpt_user_id) ?? text(auth?.user_id);
	return `${member}/${jwtAccountId(token, accountId)}`;
}

/** The engine keeps a Claude CLI account in `<agent dir>/anthropic-subscription-claude/<dirId>` and refuses any other id shape. */
const CLAUDE_CLI_DIR_ID = /^[0-9a-f]{32}$/;

/**
 * Bug 966: the accounts of a pool in the order of the settings, which their numbers follow. The engine keeps a move in the entry's
 * `order` and leaves `accounts` as they are; the accounts `order` does not name come after the named ones (engine auth/pool/select
 * applyAccountOrder).
 */
function inOrder(pool: readonly unknown[], order: unknown): unknown[] {
	const names: readonly unknown[] = Array.isArray(order) ? order : [];
	const place = (account: unknown) => {
		const at = names.indexOf(record(account)?.name);
		return at < 0 ? names.length : at;
	};
	return [...pool].sort((a, b) => place(a) - place(b));
}

/** One account per slot: a provider entry with `accounts[]` is a pool, any other entry is the single slot `default`. */
function readAccounts(auth: unknown, agentDir: string | undefined): Account[] {
	const accounts: Account[] = [];
	for (const [provider, value] of Object.entries(record(auth) ?? {})) {
		const entry = record(value);
		if (!entry) continue;
		const kind = Object.hasOwn(USAGE_PROVIDERS, provider) ? USAGE_PROVIDERS[provider]! : null;
		const pool = Array.isArray(entry.accounts) && entry.accounts.length > 0 ? inOrder(entry.accounts, entry.order) : [{ ...entry, name: "default" }];
		pool.forEach((raw, index) => {
			const account = record(raw);
			if (!account) return;
			const name = text(account.name) ?? "default";
			const dirId = kind === "claude" && account.store === "claude-cli" ? text(account.dirId) : null;
			const cliDir = dirId !== null && CLAUDE_CLI_DIR_ID.test(dirId) && agentDir !== undefined ? join(agentDir, "anthropic-subscription-claude", dirId) : null;
			accounts.push({
				provider,
				name,
				slot: name.includes("@") ? say({ en: "Account {number}", ko: "계정 {number}" }, { number: index + 1 }) : name,
				pinned: text(entry.pinned) === name,
				kind,
				credential: cliDir !== null ? { cliDir } : dirId !== null ? { access: null, expires: null } : { access: text(account.access), expires: finite(account.expires) },
				accountId: text(entry.accountId),
				siwc: account.route === "siwc",
				clientId: text(account.clientId),
			});
		});
	}
	return accounts;
}

/** Whether two readings of auth.json show the same account with the same sign-in, whatever its place and its pin. */
function sameSignIn(a: Account, b: Account): boolean {
	return isDeepStrictEqual({ ...a, slot: "", pinned: false }, { ...b, slot: "", pinned: false });
}

/** The Keychain item Claude Code (2.1.x) keeps a `CLAUDE_CONFIG_DIR=<dir>` login in: the first 8 hex digits of the dir's SHA-256. */
export function claudeCliKeychainService(configDir: string): string {
	return `Claude Code-credentials-${createHash("sha256").update(configDir.normalize("NFC")).digest("hex").slice(0, 8)}`;
}

/** Claude Code's Keychain account: `$USER`, else the OS user name; a name with other characters becomes its fixed fallback. */
function keychainAccount(): string {
	let name: string;
	try {
		name = process.env.USER || userInfo().username;
	} catch {
		name = "claude-code-user";
	}
	return /^[a-zA-Z0-9._-]+$/.test(name) ? name : "claude-code-user";
}

/**
 * Reads one generic password with `/usr/bin/security`, the tool Claude Code itself writes and reads its items with, so the
 * item's access list already allows it and macOS asks nothing. The value goes to the caller only; errors are dropped.
 */
function readKeychain(service: string): Promise<string | null> {
	return new Promise((resolve) => {
		execFile("/usr/bin/security", ["find-generic-password", "-a", keychainAccount(), "-w", "-s", service], { encoding: "utf8", timeout: 5_000, windowsHide: true },
			(error, stdout) => resolve(error ? null : stdout.trim() || null));
	});
}

/** The Claude CLI keeps a login in the macOS Keychain and in `<config dir>/.credentials.json` elsewhere. */
async function cliCredential(configDir: string, deps: UsageDeps): Promise<Credential> {
	const raw = (deps.platform ?? process.platform) === "darwin"
		? await (deps.keychain ?? readKeychain)(claudeCliKeychainService(configDir))
		: await readFile(join(configDir, ".credentials.json"), "utf8").catch(() => null);
	let oauth: Json | null = null;
	try {
		oauth = record(record(JSON.parse(raw ?? ""))?.claudeAiOauth);
	} catch {
		oauth = null;
	}
	return { access: text(oauth?.accessToken), expires: finite(oauth?.expiresAt) };
}

/** `providers.<p>.lanes.<lane>.slots.<slot>.lastSuccessAt`, newest per provider/slot. */
function lastUsed(poolState: unknown): Map<string, number> {
	const used = new Map<string, number>();
	for (const [provider, value] of Object.entries(record(record(poolState)?.providers) ?? {})) {
		for (const lane of Object.values(record(record(value)?.lanes) ?? {})) {
			for (const [slot, state] of Object.entries(record(record(lane)?.slots) ?? {})) {
				const at = finite(record(state)?.lastSuccessAt);
				const key = `${provider}/${slot}`;
				if (at !== null && at > (used.get(key) ?? 0)) used.set(key, at);
			}
		}
	}
	return used;
}

function left(usedPercent: unknown): number | null {
	const used = finite(usedPercent);
	return used === null ? null : Math.round(100 - Math.min(100, Math.max(0, used)));
}

function windowOf(label: string, usedPercent: unknown, resetsAt: number | null, seconds: number | null = null, model: string | null = null): UsageWindow[] {
	const remaining = left(usedPercent);
	return remaining === null ? [] : [{ label, remaining, resetsAt, seconds, model }];
}

const SESSION_SECONDS = 18_000;
const WEEK_SECONDS = 604_800;

/** Claude's API sends no window length, so the label gives it: `5h` is the session, `7d` and `7d <model>` are weeks. */
function claudeWindow(label: string, usedPercent: unknown, resetsAt: number | null): UsageWindow[] {
	const weekly = label.startsWith("7d");
	return windowOf(label, usedPercent, resetsAt, weekly ? WEEK_SECONDS : label === "5h" ? SESSION_SECONDS : null, weekly ? label.slice("7d ".length) || null : null);
}

function spanLabel(seconds: number): string {
	if (seconds === SESSION_SECONDS) return "5h";
	if (seconds === WEEK_SECONDS) return "7d";
	return seconds >= 86_400 ? `${Math.round(seconds / 86_400)}d` : `${Math.round(seconds / 3_600)}h`;
}

const CLAUDE_LIMIT_LABELS: Readonly<Record<string, string>> = { session: "5h", weekly_all: "7d" };

/**
 * `limits[]` when the API sends it, else the `five_hour`, `seven_day` and `seven_day_<model>` fields. A model window is
 * `7d <model>`, the label the engine's `/claude-account` list uses for it.
 */
function claudeWindows(payload: unknown): UsageWindow[] {
	const root = record(payload);
	const windows: UsageWindow[] = [];
	for (const raw of Array.isArray(root?.limits) ? root.limits : []) {
		const limit = record(raw);
		const kind = text(limit?.kind);
		const model = text(record(record(limit?.scope)?.model)?.display_name);
		const label = kind !== null && Object.hasOwn(CLAUDE_LIMIT_LABELS, kind) ? CLAUDE_LIMIT_LABELS[kind]! : kind === "weekly_scoped" && model ? `7d ${model.toLowerCase()}` : null;
		if (label) windows.push(...claudeWindow(label, limit?.percent, epoch(limit?.resets_at)));
	}
	if (windows.length > 0) return windows;
	for (const [key, value] of Object.entries(root ?? {})) {
		const label = key === "five_hour" ? "5h" : key === "seven_day" ? "7d" : key.startsWith("seven_day_") ? `7d ${key.slice("seven_day_".length)}` : null;
		const win = record(value);
		if (label && win) windows.push(...claudeWindow(label, win.utilization, epoch(win.resets_at)));
	}
	return windows;
}

/** primary/secondary mean different spans per plan, so the window length names each one. */
function codexWindows(payload: unknown, now: number): UsageWindow[] {
	const limits = record(record(payload)?.rate_limit);
	const windows: { seconds: number; window: UsageWindow }[] = [];
	for (const key of ["primary_window", "secondary_window"]) {
		const win = record(limits?.[key]);
		const seconds = finite(win?.limit_window_seconds);
		if (!win || seconds === null) continue;
		const at = finite(win.reset_at);
		const after = finite(win.reset_after_seconds);
		const resetsAt = at !== null ? at * 1000 : after !== null ? now + after * 1000 : null;
		for (const window of windowOf(spanLabel(seconds), win.used_percent, resetsAt, seconds)) windows.push({ seconds, window });
	}
	return windows.sort((a, b) => a.seconds - b.seconds).map((entry) => entry.window);
}

/** proto3 JSON drops a zero field, so a credits period without `creditUsagePercent` has used nothing. */
function xaiWindows(payload: unknown): UsageWindow[] {
	const config = record(record(payload)?.config);
	const period = record(config?.currentPeriod);
	if (!config || !period) return [];
	const label = period.type === "USAGE_PERIOD_TYPE_WEEKLY" ? "7d" : "기간";
	return windowOf(label, "creditUsagePercent" in config ? config.creditUsagePercent : 0, epoch(period.end) ?? epoch(config.billingPeriodEnd));
}

function count(value: unknown): number | null {
	const parsed = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
	return finite(parsed);
}

function kimiRemaining(detail: Json): number | null {
	const limit = count(detail.limit);
	const remaining = count(detail.remaining);
	const used = count(detail.used);
	const rest = remaining ?? (used === null ? null : (limit ?? 0) - used);
	if (limit === null || limit <= 0 || rest === null) return null;
	return Math.round((Math.min(limit, Math.max(0, rest)) / limit) * 100);
}

const UNIT_SECONDS: Readonly<Record<string, number>> = { TIME_UNIT_SECOND: 1, TIME_UNIT_MINUTE: 60, TIME_UNIT_HOUR: 3_600, TIME_UNIT_DAY: 86_400 };

/** Kimi sends counts (limit, remaining or used); its rounded ratios are wrong, so only the counts are read. */
function kimiWindows(payload: unknown): UsageWindow[] {
	const root = record(payload);
	const windows: UsageWindow[] = [];
	for (const raw of Array.isArray(root?.limits) ? root.limits : []) {
		const detail = record(record(raw)?.detail);
		const win = record(record(raw)?.window);
		const unit = typeof win?.timeUnit === "string" && Object.hasOwn(UNIT_SECONDS, win.timeUnit) ? UNIT_SECONDS[win.timeUnit]! : null;
		const duration = count(win?.duration);
		const remaining = detail ? kimiRemaining(detail) : null;
		if (unit === null || duration === null || duration <= 0 || remaining === null) continue;
		const label = spanLabel(duration * unit);
		if (!windows.some((window) => window.label === label)) windows.push({ label, remaining, resetsAt: epoch(detail?.resetTime), seconds: null, model: null });
	}
	const usage = record(root?.usage);
	const weekly = usage ? kimiRemaining(usage) : null;
	if (weekly !== null && !windows.some((window) => window.label === "7d")) windows.push({ label: "7d", remaining: weekly, resetsAt: epoch(usage?.resetTime), seconds: null, model: null });
	return windows;
}

function windowsOf(kind: UsageKind, payload: unknown, now: number): UsageWindow[] {
	if (kind === "claude") return claudeWindows(payload);
	if (kind === "codex") return codexWindows(payload, now);
	if (kind === "xai") return xaiWindows(payload);
	return kimiWindows(payload);
}

function headersFor(account: Account, kind: UsageKind, access: string): Record<string, string> {
	const headers: Record<string, string> = { Authorization: `Bearer ${access}`, "User-Agent": "zigmini-gateway" };
	if (kind === "claude") headers["anthropic-beta"] = "oauth-2025-04-20";
	const accountId = kind === "codex" ? jwtAccountId(access, account.accountId) : null;
	if (accountId) headers["ChatGPT-Account-Id"] = accountId;
	return headers;
}

/** One account in the engine's answer to `get_subscription_limits`; `error` says why its last look brought nothing newer. */
export interface EngineLimits {
	readonly provider: string;
	readonly account: string;
	readonly windows: readonly { readonly label: string; readonly usedPercent: number; readonly resetsAt?: string; readonly windowMinutes?: number }[];
	readonly error?: string;
}

/** The engine's answer after a look at the accounts of a provider; `signInNeeded` names those that only a new sign-in brings back. */
export interface EngineLook {
	readonly accounts: readonly EngineLimits[];
	readonly signInNeeded?: readonly string[];
}

export interface UsageDeps {
	readonly fetch?: typeof fetch;
	readonly endpoints?: Readonly<Record<UsageKind, string>>;
	readonly timeoutMs?: number;
	/** The agent folder; a Claude CLI account's config dir sits in it. Without it such an account has no token. */
	readonly dir?: string;
	/** Picks the Claude CLI credential store: the Keychain on `darwin`, the config dir's file elsewhere. */
	readonly platform?: string;
	readonly keychain?: (service: string) => Promise<string | null>;
	/** Has the engine renew the expired sign-ins of a provider and look at its accounts. */
	readonly engineLook?: (provider: string) => Promise<EngineLook>;
	/** `auth.json` as it stands after that look. */
	readonly readAuth?: () => unknown;
	/** Improvement 1061: a "Continue with ChatGPT" account whose plan needs that sign-in, so no other one brings its limits. */
	readonly staysNewer?: (clientId: string | null) => boolean;
	/** Runs `run` after `ms`; returns a cancel. Injected so tests drive the engine's deadline without waiting. */
	readonly schedule?: (ms: number, run: () => void) => () => void;
}

/** The engine ends its own look after 20 seconds; a command to it has no limit here, so an engine that says nothing is left after this. */
export const ENGINE_LOOK_DEADLINE_MS = 25_000;

function timer(ms: number, run: () => void): () => void {
	const handle = setTimeout(run, ms);
	return () => clearTimeout(handle);
}

/** The engine's answer, or a rejection at the deadline: its accounts then stay expired and the others keep their rows. */
function beforeDeadline(look: Promise<EngineLook>, schedule = timer): Promise<EngineLook> {
	const late = Promise.withResolvers<never>();
	const cancel = schedule(ENGINE_LOOK_DEADLINE_MS, () => late.reject(new Error("engine_look_deadline")));
	return Promise.race([look, late.promise]).finally(cancel);
}

type EmptyRow = Pick<UsageRow, "provider" | "slot" | "pinned" | "windows">;

async function credentialOf({ credential }: Account, deps: UsageDeps): Promise<Credential> {
	return "cliDir" in credential ? cliCredential(credential.cliDir, deps) : credential;
}

/**
 * Bugs 796 and 799: an account whose token has expired. The engine's values come first; it reads the limits of Claude and ChatGPT
 * accounts itself. Of xAI and Kimi it only renews the token, so those are asked with it here. An engine that does not answer
 * leaves the account expired.
 */
async function lookupExpired(base: EmptyRow, account: Account, kind: UsageKind, now: number, deps: UsageDeps, engineLook: NonNullable<UsageDeps["engineLook"]>): Promise<UsageRow> {
	const look = await engineLook(account.provider).catch(() => null);
	if (look === null) return { ...base, status: "expired" };
	if (look.signInNeeded?.includes(account.name)) return { ...base, status: "failed", cause: "sign_in", detail: say(USAGE_TEXT.signInEnded) };
	const same = (entry: { readonly provider: string }, name: string) => entry.provider === account.provider && name === account.name;
	const limits = look.accounts.find((entry) => same(entry, entry.account));
	const windows = limits === undefined || limits.error !== undefined ? [] : limits.windows.flatMap(({ label, usedPercent, resetsAt, windowMinutes }) =>
		kind === "claude" ? claudeWindow(label, usedPercent, epoch(resetsAt)) : windowOf(label, usedPercent, epoch(resetsAt), windowMinutes === undefined ? null : windowMinutes * 60));
	if (windows.length > 0) return { ...base, status: "ok", windows };
	const renewed = readAccounts(deps.readAuth?.(), deps.dir).find((entry) => same(entry, entry.name));
	if (renewed !== undefined) {
		const { access, expires } = await credentialOf(renewed, deps);
		if (access !== null && (expires === null || expires > now)) return request(base, renewed, kind, access, now, deps);
	}
	return { ...base, status: "failed", detail: say(USAGE_TEXT.notRenewed) };
}

async function lookup(account: Account, now: number, deps: UsageDeps): Promise<UsageRow> {
	const base = { provider: account.provider, slot: account.slot, pinned: account.pinned, windows: [] };
	if (account.kind === null) return { ...base, status: "unsupported" };
	const { access, expires } = await credentialOf(account, deps);
	// Bug 763: before the expiry, because a renewed token would not bring the limit either.
	if (account.siwc && access !== null) return { ...base, status: "notShared", ...(NEWER_WAY_OPEN || deps.staysNewer?.(account.clientId) === true ? {} : { signInAgain: true as const }) };
	if (expires !== null && expires <= now)
		return deps.engineLook === undefined ? { ...base, status: "expired" } : lookupExpired(base, account, account.kind, now, deps, deps.engineLook);
	if (access === null) return { ...base, status: "failed", detail: say(USAGE_TEXT.noToken) };
	return request(base, account, account.kind, access, now, deps);
}

async function request(base: EmptyRow, account: Account, kind: UsageKind, access: string, now: number, deps: UsageDeps): Promise<UsageRow> {
	try {
		const response = await (deps.fetch ?? fetch)((deps.endpoints ?? USAGE_ENDPOINTS)[kind], {
			headers: headersFor(account, kind, access),
			redirect: "error",
			signal: AbortSignal.timeout(deps.timeoutMs ?? 10_000),
		});
		if (!response.ok) return { ...base, status: response.status === 429 ? "limited" : "failed", detail: say(USAGE_TEXT.http, { status: response.status }) };
		const windows = windowsOf(kind, await response.json().catch(() => undefined), now);
		return windows.length > 0 ? { ...base, status: "ok", windows } : { ...base, status: "failed", detail: say(USAGE_TEXT.noUsage) };
	} catch (error) {
		const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
		return { ...base, status: "failed", detail: say(timedOut ? USAGE_TEXT.timeout : USAGE_TEXT.connection) };
	}
}

/** `last` holds the newest windows of each account in its slot (key provider/name/owner); a 429 shows them, and without them the slot failed. */
export async function collectUsage(auth: unknown, poolState: unknown, now: number, deps: UsageDeps = {}, last = new Map<string, SeenWindows>()): Promise<UsageRow[]> {
	const used = lastUsed(poolState);
	const look = deps.engineLook;
	const looks = new Map<string, Promise<EngineLook>>();
	const own: UsageDeps = look === undefined ? deps : { ...deps, engineLook: (provider) => looks.get(provider) ?? looks.set(provider, beforeDeadline(look(provider), deps.schedule)).get(provider)! };
	return Promise.all(readAccounts(auth, deps.dir).map(async (account) => {
		const key = `${account.provider}/${account.name}`;
		const owned = `${key}/${ownerOf(account)}`;
		let row = await lookup(account, now, own);
		if (row.status === "ok") last.set(owned, { windows: row.windows, at: now });
		if (row.status === "limited") {
			const seen = last.get(owned);
			row = seen ? { ...row, windows: seen.windows, readAt: seen.at } : { ...row, status: "failed" };
		}
		const at = used.get(key);
		return at === undefined ? row : { ...row, lastUsedAt: at };
	}));
}

function stamp(ms: number, timeZone: string | undefined): string {
	const parts = new Intl.DateTimeFormat("en-US", { timeZone, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(ms);
	const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? "";
	return `${part("month")}/${part("day")} ${part("hour")}:${part("minute")}`;
}

function describeWindow(window: UsageWindow, timeZone: string | undefined): string {
	const remaining = say(USAGE_TEXT.remaining, { label: window.label === "기간" ? say(USAGE_TEXT.period) : window.label, percent: window.remaining });
	return window.resetsAt === null ? remaining : `${remaining}${say(USAGE_TEXT.reset, { time: stamp(window.resetsAt, timeZone) })}`;
}

export function formatUsageReport(rows: readonly UsageRow[], timeZone?: string): string {
	if (rows.length === 0) return `${say(USAGE_TEXT.title)}\n${say(USAGE_TEXT.noAccounts)}`;
	const lines = [say(USAGE_TEXT.title)];
	for (const row of rows) {
		const name = say(USAGE_TEXT.account, { slot: row.slot, provider: row.provider, pinned: row.pinned ? say(USAGE_TEXT.pinned) : "" });
		let body: string;
		if (row.status === "ok" || row.status === "limited") {
			body = row.windows.map((window) => describeWindow(window, timeZone)).join(" · ");
			if (row.status === "limited") body += say(USAGE_TEXT.limited, { detail: row.detail ?? say(USAGE_TEXT.unknown) });
		} else if (row.status === "failed") body = say(USAGE_TEXT.failed, { detail: row.detail ?? say(USAGE_TEXT.unknown) });
		else body = say(USAGE_TEXT[row.signInAgain === true ? "notSharedAgain" : row.status]);
		const recent = row.lastUsedAt === undefined ? "" : say(USAGE_TEXT.lastUsed, { time: stamp(row.lastUsedAt, timeZone) });
		lines.push(`${name}: ${body}${recent}`);
	}
	return lines.join("\n");
}

function readJson(path: string): { value: unknown } | { missing: true } | { broken: true } {
	let raw: string;
	try {
		raw = readFileSync(path, "utf8");
	} catch {
		return { missing: true };
	}
	try {
		return { value: JSON.parse(raw) };
	} catch {
		return { broken: true };
	}
}

/** The engine's auth.json; null when it is missing or can't be read. */
export function readAuth(agentDir: string): unknown {
	const auth = readJson(join(agentDir, "auth.json"));
	return "value" in auth ? auth.value : null;
}

/** One look at every account. `problem` says why there was nothing to look at; `at` is when the look began (ms). */
export interface UsageLook {
	readonly problem: "container" | "missing" | "broken" | null;
	readonly rows: readonly UsageRow[];
	readonly at: number;
}

/** A look and the accounts it was about, in the order of its rows. `changed`: something about the accounts changed since then. */
interface Known {
	readonly look: UsageLook;
	readonly accounts: readonly Account[];
	changed: boolean;
}

/** How old an answer recent() may give again: weekly limits move slowly, and the providers refuse frequent looks with 429. */
export const USAGE_REUSE_MS = 10 * 60_000;

/**
 * How old a look must be before a limit that has reset since then makes recent() look again (bug 1065). Every page and phone reads through the one
 * reader, so this is what protects the providers: whatever reset times they name, a reset never brings more than one look a minute.
 */
export const RESET_LOOK_MS = 60_000;

/**
 * Whether recent() may give `look` again at `now`: not after USAGE_REUSE_MS, and not once one of its limits has reset since it was read. A look
 * from after the reset names no reset later than itself, so an old value that is given again, a failed read or a 429 brings no further look.
 */
function reusable({ at, rows }: UsageLook, now: number): boolean {
	if (now - at > USAGE_REUSE_MS) return false;
	return !rows.some(({ windows }) => windows.some(({ resetsAt }) => resetsAt !== null && resetsAt > at && now >= Math.max(resetsAt, at + RESET_LOOK_MS)));
}

/** The one reader behind `/usage` and `GET /api/usage`, so that both show the same values and callers at the same moment share a look. */
export class UsageReader {
	private readonly last = new Map<string, SeenWindows>();
	private known: Known | null = null;
	private running: Promise<UsageLook> | null = null;
	/** The accounts in their places, as invalidate() last saw them. */
	private places: string;

	constructor(private readonly deps: Omit<UsageDeps, "readAuth"> & { readonly dir: string; readonly inContainer: boolean; readonly now?: () => number }) {
		this.places = placesOf(this.accounts() ?? []);
	}

	/** A new look, or the one that is running. */
	look(): Promise<UsageLook> {
		if (this.running !== null) return this.running;
		const running = this.read().then(({ look, accounts }) => {
			if (this.running === running && look.problem === null) this.known = { look, accounts, changed: false };
			return look;
		}).finally(() => {
			if (this.running === running) this.running = null;
		});
		this.running = running;
		return running;
	}

	/** The last look while it is reusable(), else a new one. */
	async recent(): Promise<UsageLook> {
		if (this.known === null || !reusable(this.known.look, this.now())) return this.look();
		return this.known.changed ? this.moved(this.known) ?? this.look() : this.known.look;
	}

	/**
	 * The accounts changed: what a running look will bring is about the accounts before, and what is remembered is given again only when
	 * it still holds. True when the accounts or their places are others than at the last change, so whoever shows them reads them again.
	 */
	invalidate(): boolean {
		if (this.known !== null) this.known.changed = true;
		this.running = null;
		const accounts = this.accounts();
		if (accounts === null) return false;
		const before = this.places;
		this.places = placesOf(accounts);
		return this.places !== before;
	}

	/**
	 * A known look for accounts that since then changed only their places or pins: the same values, without asking the providers again.
	 * Null when auth.json shows any other change, or none: a change it does not show may be one of a sign-in.
	 */
	private moved({ look, accounts }: Known): UsageLook | null {
		const now = this.accounts() ?? [];
		const from = now.map((account) => accounts.findIndex((before) => sameSignIn(before, account)));
		if (now.length !== accounts.length || from.includes(-1) || isDeepStrictEqual(now, accounts)) return null;
		return { ...look, rows: now.map(({ slot, pinned }, index) => ({ ...look.rows[from[index]!]!, slot, pinned })) };
	}

	/** The accounts of auth.json as it stands; null when it is missing or cannot be read. */
	private accounts(): Account[] | null {
		const auth = readJson(join(this.deps.dir, "auth.json"));
		return "value" in auth ? readAccounts(auth.value, this.deps.dir) : null;
	}

	private now(): number {
		return (this.deps.now ?? Date.now)();
	}

	private async read(): Promise<Omit<Known, "changed">> {
		const at = this.now();
		const none = (problem: UsageLook["problem"]) => ({ look: { problem, rows: [], at }, accounts: [] });
		if (this.deps.inContainer) return none("container");
		const auth = readJson(join(this.deps.dir, "auth.json"));
		if (!("value" in auth)) return none("missing" in auth ? "missing" : "broken");
		const pool = readJson(join(this.deps.dir, "credential-pool-state.json"));
		const rows = await collectUsage(auth.value, "value" in pool ? pool.value : null, at, {
			...this.deps,
			readAuth: () => readAuth(this.deps.dir),
		}, this.last);
		return { look: { problem: null, rows, at }, accounts: readAccounts(auth.value, this.deps.dir) };
	}
}

function placesOf(accounts: readonly Account[]): string {
	return JSON.stringify(accounts.map(({ provider, name }) => [provider, name]));
}

const PROBLEM_TEXT = { container: USAGE_UNAVAILABLE, missing: USAGE_TEXT.emptyAuth, broken: USAGE_TEXT.brokenAuth };

/** The `/usage` answer; it always looks again. */
export function createUsageReport(reader: UsageReader, timeZone?: string): () => Promise<string> {
	return async () => {
		const { problem, rows } = await reader.look();
		return problem === null ? formatUsageReport(rows, timeZone) : `${say(USAGE_TEXT.title)}\n${say(PROBLEM_TEXT[problem])}`;
	};
}
