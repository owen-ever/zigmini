import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { OmoRpc } from "./omo/generations.ts";
import { say, type Text } from "./server-text.ts";

/**
 * `/usage` (improvements 30 and 422): the gateway answers it with a notice and never forwards it to omo. It lists the
 * accounts of the agent folder's `auth.json` (names and pins only) and reads `credential-pool-state.json` for the last
 * use. Claude and ChatGPT subscription values come from omo's subscription limit store (`get_subscription_limits`, an
 * observing read), the record the engine's `/claude-account` and `/gpt-account` lists show; since engine 5.1.79 the
 * Claude tokens are no longer in auth.json. Providers the engine does not track (xAI, Kimi) are still asked directly
 * with their auth.json token, the way omo-usage 0.1.0 (MIT, orientpine) does. Tokens, emails and account ids never leave
 * this module: the report names an account by its slot name only.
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
	resetSince: { en: "{label} reset since this reading", ko: "{label} 읽은 뒤 초기화됨" },
	period: { en: "Period", ko: "기간" },
	reset: { en: " (resets {time})", ko: " (초기화 {time})" },
	lastUsed: { en: " · Last used {time}", ko: " · 최근 사용 {time}" },
	readAt: { en: " · Read {time}", ko: " · 읽은 시각 {time}" },
	lastFailed: { en: " · Last check failed ({detail})", ko: " · 마지막 확인 실패 ({detail})" },
	failed: { en: "Lookup failed ({detail})", ko: "조회 실패 ({detail})" },
	limited: { en: " · Limit reached ({detail})", ko: " · 한도 도달 ({detail})" },
	unknown: { en: "Unknown", ko: "알 수 없음" },
	expired: { en: "Token expired (the engine will refresh it on next use)", ko: "토큰 만료 (엔진이 다음 사용 때 갱신)" },
	unsupported: { en: "Usage API unavailable", ko: "사용량 API 없음" },
	noToken: { en: "No token", ko: "토큰 없음" },
	noEngineValue: { en: "No value from the engine yet", ko: "엔진에 아직 값 없음" },
	engineStatus: { en: "engine connection status {status}", ko: "엔진 연결 상태 {status}" },
	http: { en: "HTTP {status}", ko: "HTTP {status}" },
	noUsage: { en: "No usage in response", ko: "응답에 사용량 없음" },
	timeout: { en: "Timed out", ko: "시간 초과" },
	connection: { en: "Connection failed", ko: "연결 실패" },
} satisfies Record<string, Text>;

export function isUsageCommand(text: string): boolean {
	return /^\/usage$/i.test(text.trim());
}

/** `engine`: omo's subscription limit store has the values; `direct`: the gateway asks the provider's usage API. */
export type UsageSource = { readonly via: "engine" } | { readonly via: "direct"; readonly kind: DirectKind };
export type DirectKind = "xai" | "kimi";

/** Providers with usage. senpi 2026.9.22 renamed the first two ids; the old ids stay for older installs. */
export const USAGE_PROVIDERS: Readonly<Record<string, UsageSource>> = {
	"anthropic-subscription": { via: "engine" },
	"claude-sdk-oauth": { via: "engine" },
	"chatgpt-subscription": { via: "engine" },
	"openai-codex": { via: "engine" },
	xai: { via: "direct", kind: "xai" },
	"kimi-coding": { via: "direct", kind: "kimi" },
};

export const USAGE_ENDPOINTS: Readonly<Record<DirectKind, string>> = {
	xai: "https://cli-chat-proxy.grok.com/v1/billing?format=credits",
	kimi: "https://api.kimi.com/coding/v1/usages",
};

export interface UsageWindow {
	readonly label: string;
	readonly remaining: number;
	readonly resetsAt: number | null;
	/** The engine read this window before its reset time passed, so its share is no longer current. */
	readonly resetPassed?: true;
}

export interface UsageRow {
	readonly provider: string;
	readonly slot: string;
	readonly pinned: boolean;
	/** limited: HTTP 429; the windows are the last ones seen for this slot, as omo-usage keeps them. */
	readonly status: "ok" | "limited" | "failed" | "expired" | "unsupported";
	/** Why a lookup failed: an HTTP status, an engine phrase or a fixed phrase, never a provider server message. */
	readonly detail?: string;
	readonly windows: readonly UsageWindow[];
	readonly lastUsedAt?: number;
	/** When the engine read the windows of an engine row. */
	readonly readAt?: number;
	/** The engine's last poll failed (for example `auth stale - run /login`); its windows are the last ones it read. */
	readonly engineError?: string;
}

interface Account {
	readonly provider: string;
	/** The slot name in auth.json; used for the pool and engine lookups only, never shown when it looks like an email. */
	readonly name: string;
	readonly slot: string;
	readonly pinned: boolean;
	readonly source: UsageSource | null;
	/** Read for direct providers only: the engine keeps the Claude and ChatGPT tokens. */
	readonly access: string | null;
	readonly expires: number | null;
}

type Json = Record<string, unknown>;

function record(value: unknown): Json | null {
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

/** One account per slot: a provider entry with `accounts[]` is a pool, any other entry is the single slot `default`. */
function readAccounts(auth: unknown): Account[] {
	const accounts: Account[] = [];
	for (const [provider, value] of Object.entries(record(auth) ?? {})) {
		const entry = record(value);
		if (!entry) continue;
		const source = Object.hasOwn(USAGE_PROVIDERS, provider) ? USAGE_PROVIDERS[provider]! : null;
		const pool = Array.isArray(entry.accounts) && entry.accounts.length > 0 ? entry.accounts : [{ ...entry, name: "default" }];
		pool.forEach((raw, index) => {
			const account = record(raw);
			if (!account) return;
			const name = text(account.name) ?? "default";
			const direct = source?.via === "direct";
			accounts.push({
				provider,
				name,
				slot: name.includes("@") ? say({ en: "Account {number}", ko: "계정 {number}" }, { number: index + 1 }) : name,
				pinned: text(entry.pinned) === name,
				source,
				access: direct ? text(account.access) : null,
				expires: direct ? finite(account.expires) : null,
			});
		});
	}
	return accounts;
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

function windowOf(label: string, usedPercent: unknown, resetsAt: number | null): UsageWindow[] {
	const remaining = left(usedPercent);
	return remaining === null ? [] : [{ label, remaining, resetsAt }];
}

function spanLabel(seconds: number): string {
	if (seconds === 18_000) return "5h";
	if (seconds === 604_800) return "7d";
	return seconds >= 86_400 ? `${Math.round(seconds / 86_400)}d` : `${Math.round(seconds / 3_600)}h`;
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
		if (!windows.some((window) => window.label === label)) windows.push({ label, remaining, resetsAt: epoch(detail?.resetTime) });
	}
	const usage = record(root?.usage);
	const weekly = usage ? kimiRemaining(usage) : null;
	if (weekly !== null && !windows.some((window) => window.label === "7d")) windows.push({ label: "7d", remaining: weekly, resetsAt: epoch(usage?.resetTime) });
	return windows;
}

export interface UsageDeps {
	readonly fetch?: typeof fetch;
	readonly endpoints?: Readonly<Record<DirectKind, string>>;
	readonly timeoutMs?: number;
	/** omo's `get_subscription_limits` answer, or why it could not be read. */
	readonly limits?: EngineLimits;
}

export type EngineLimits = { readonly data: unknown } | { readonly failed: string };

type Base = Pick<UsageRow, "provider" | "slot" | "pinned" | "windows">;

async function lookupDirect(account: Account, kind: DirectKind, base: Base, now: number, deps: UsageDeps): Promise<UsageRow> {
	if (account.expires !== null && account.expires <= now) return { ...base, status: "expired" };
	if (account.access === null) return { ...base, status: "failed", detail: say(USAGE_TEXT.noToken) };
	try {
		const response = await (deps.fetch ?? fetch)((deps.endpoints ?? USAGE_ENDPOINTS)[kind], {
			headers: { Authorization: `Bearer ${account.access}`, "User-Agent": "zigmini-gateway" },
			redirect: "error",
			signal: AbortSignal.timeout(deps.timeoutMs ?? 10_000),
		});
		if (!response.ok) return { ...base, status: response.status === 429 ? "limited" : "failed", detail: say(USAGE_TEXT.http, { status: response.status }) };
		const payload = await response.json().catch(() => undefined);
		const windows = kind === "xai" ? xaiWindows(payload) : kimiWindows(payload);
		return windows.length > 0 ? { ...base, status: "ok", windows } : { ...base, status: "failed", detail: say(USAGE_TEXT.noUsage) };
	} catch (error) {
		const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
		return { ...base, status: "failed", detail: say(timedOut ? USAGE_TEXT.timeout : USAGE_TEXT.connection) };
	}
}

/** The engine store's record for one account: its windows as remaining shares, rounded the way the engine's lists round. */
function engineRow(account: Account, base: Base, now: number, limits: EngineLimits | undefined): UsageRow {
	if (!limits || "failed" in limits) return { ...base, status: "failed", detail: limits?.failed ?? say(USAGE_TEXT.unknown) };
	const accounts = record(limits.data)?.accounts;
	const found = (Array.isArray(accounts) ? accounts : []).map(record)
		.find((entry) => entry?.provider === account.provider && entry?.account === account.name);
	if (!found) return { ...base, status: "failed", detail: say(USAGE_TEXT.noEngineValue) };
	const windows: UsageWindow[] = [];
	for (const raw of Array.isArray(found.windows) ? found.windows : []) {
		const window = record(raw);
		const label = text(window?.label);
		const used = finite(window?.usedPercent);
		if (!label || used === null) continue;
		const resetsAt = epoch(window?.resetsAt);
		windows.push({ label, remaining: 100 - Math.round(Math.min(100, Math.max(0, used))), resetsAt, ...(resetsAt !== null && resetsAt <= now ? { resetPassed: true as const } : {}) });
	}
	const readAt = epoch(found.reportedAt);
	const engineError = text(found.error);
	const extra = { ...(readAt === null ? {} : { readAt }), ...(engineError ? { engineError } : {}) };
	if (windows.length > 0) return { ...base, status: "ok", windows, ...extra };
	return { ...base, status: "failed", detail: engineError ?? say(USAGE_TEXT.noEngineValue), ...(readAt === null ? {} : { readAt }) };
}

/** `last` holds each direct slot's newest windows (key provider/name); a 429 shows them, and without them the slot failed. */
export async function collectUsage(auth: unknown, poolState: unknown, now: number, deps: UsageDeps = {}, last = new Map<string, readonly UsageWindow[]>()): Promise<UsageRow[]> {
	const used = lastUsed(poolState);
	return Promise.all(readAccounts(auth).map(async (account) => {
		const key = `${account.provider}/${account.name}`;
		const base: Base = { provider: account.provider, slot: account.slot, pinned: account.pinned, windows: [] };
		let row: UsageRow;
		if (account.source === null) row = { ...base, status: "unsupported" };
		else if (account.source.via === "engine") row = engineRow(account, base, now, deps.limits);
		else {
			row = await lookupDirect(account, account.source.kind, base, now, deps);
			if (row.status === "ok") last.set(key, row.windows);
			if (row.status === "limited") {
				const windows = last.get(key);
				row = windows ? { ...row, windows } : { ...row, status: "failed" };
			}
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
	const label = window.label === "기간" ? say(USAGE_TEXT.period) : window.label;
	if (window.resetPassed) return say(USAGE_TEXT.resetSince, { label });
	const remaining = say(USAGE_TEXT.remaining, { label, percent: window.remaining });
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
		else body = say(USAGE_TEXT[row.status]);
		const failed = row.engineError === undefined ? "" : say(USAGE_TEXT.lastFailed, { detail: row.engineError });
		const read = row.readAt === undefined ? "" : say(USAGE_TEXT.readAt, { time: stamp(row.readAt, timeZone) });
		const recent = row.lastUsedAt === undefined ? "" : say(USAGE_TEXT.lastUsed, { time: stamp(row.lastUsedAt, timeZone) });
		lines.push(`${name}: ${body}${failed}${read}${recent}`);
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

/** omo's limit store, or the reason it is unavailable: a status other than ready, or the failed request's error. */
async function engineLimits(omo: Pick<OmoRpc, "currentStatus" | "command">): Promise<EngineLimits> {
	if (omo.currentStatus !== "ready") return { failed: say(USAGE_TEXT.engineStatus, { status: omo.currentStatus }) };
	try {
		return { data: await omo.command("get_subscription_limits", { observe: true }) };
	} catch (error) {
		return { failed: error instanceof Error ? error.message : String(error) };
	}
}

export function createUsageReport(deps: Omit<UsageDeps, "limits"> & {
	dir: string;
	inContainer: boolean;
	/** Read on each request: main.ts builds the Hub before the omo router exists. */
	omo: () => Pick<OmoRpc, "currentStatus" | "command">;
	now?: () => number;
	timeZone?: string;
}): () => Promise<string> {
	const last = new Map<string, readonly UsageWindow[]>();
	return async () => {
		if (deps.inContainer) return `${say(USAGE_TEXT.title)}\n${say(USAGE_UNAVAILABLE)}`;
		const auth = readJson(join(deps.dir, "auth.json"));
		if ("missing" in auth) return `${say(USAGE_TEXT.title)}\n${say(USAGE_TEXT.emptyAuth)}`;
		if ("broken" in auth) return `${say(USAGE_TEXT.title)}\n${say(USAGE_TEXT.brokenAuth)}`;
		const pool = readJson(join(deps.dir, "credential-pool-state.json"));
		const needsEngine = readAccounts(auth.value).some((account) => account.source?.via === "engine");
		const limits = needsEngine ? await engineLimits(deps.omo()) : undefined;
		const rows = await collectUsage(auth.value, "value" in pool ? pool.value : null, (deps.now ?? Date.now)(), { ...deps, limits }, last);
		return formatUsageReport(rows, deps.timeZone);
	};
}
