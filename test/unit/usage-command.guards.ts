import { deepStrictEqual, ok } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as UsageModule from "../../src/usage.ts";
import { setServerLanguage } from "../../src/server-text.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export interface Modules {
	readonly usage: typeof UsageModule;
}

const NOW = Date.parse("2026-10-15T09:00:00Z");
const XAI_BODY = { config: { creditUsagePercent: 30, currentPeriod: { type: "USAGE_PERIOD_TYPE_WEEKLY", end: "2026-10-19T00:00:00Z" } } };
const XAI_WINDOW = { label: "7d", remaining: 70, resetsAt: Date.parse("2026-10-19T00:00:00Z"), seconds: null, model: null };
/** Windows of a Claude account: the session, and a week of the account or of one model. */
const session = (remaining: number, resetsAt: number | null = null) => ({ label: "5h", remaining, resetsAt, seconds: 18_000, model: null });
const week = (remaining: number, resetsAt: number | null = null, model: string | null = null) =>
	({ label: model === null ? "7d" : `7d ${model}`, remaining, resetsAt, seconds: 604_800, model });

type Call = { url: string; headers: Record<string, string> };

function fake(respond: (url: string) => Response | Promise<Response> = () => Response.json(XAI_BODY)): { fetch: typeof fetch; calls: Call[] } {
	const calls: Call[] = [];
	const impl = (async (url: string, init: RequestInit) => {
		calls.push({ url, headers: { ...(init.headers as Record<string, string>) } });
		return respond(url);
	}) as unknown as typeof fetch;
	return { fetch: impl, calls };
}

const ENDPOINTS = { claude: "fake://claude", codex: "fake://codex", xai: "fake://xai", kimi: "fake://kimi" };

const DIR_ID = "0123456789abcdef0123456789abcdef";
/** Fixed vectors of the Claude CLI rule: SHA-256 of the NFC dir path, first 8 hex digits. */
const AGENT = "/tmp/zgw-agent";
const SERVICE = "Claude Code-credentials-77e83214";
const ACCENT_AGENT = "/tmp/caf\u00e9";
const ACCENT_SERVICE = "Claude Code-credentials-38ef8b39";

function secret(oauth: unknown): string {
	return JSON.stringify({ claudeAiOauth: oauth });
}

function cliAuth(...accounts: Record<string, unknown>[]) {
	return { "anthropic-subscription": { type: "oauth", accounts: accounts.map((account, index) => ({ name: `c${index}`, store: "claude-cli", dirId: DIR_ID, ...account })) } };
}

function keychain(items: Record<string, string | null>): { read: (service: string) => Promise<string | null>; asked: string[] } {
	const asked: string[] = [];
	return { asked, read: async (service) => { asked.push(service); return items[service] ?? null; } };
}

function jwt(claims: object): string {
	return `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.y`;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "pool-slots-pin-and-email-redaction", run: async ({ usage }) => {
		const { fetch } = fake();
		const rows = await usage.collectUsage({
			xai: { pinned: "work", accounts: ["junk", { name: "work", access: "a", expires: NOW + 1 }, { name: "me@example.com", access: "b" }] },
			"kimi-coding": null,
		}, null, NOW, { fetch, endpoints: ENDPOINTS });
		deepStrictEqual(rows.map((row) => [row.slot, row.pinned, row.status]), [["work", true, "ok"], ["계정 3", false, "ok"]]);
		const single = await usage.collectUsage({ xai: { accounts: [], access: "c" } }, null, NOW, { fetch, endpoints: ENDPOINTS });
		deepStrictEqual(single, [{ provider: "xai", slot: "default", pinned: false, status: "ok", windows: [XAI_WINDOW] }]);
	} },
	{ name: "expiry-boundary-missing-token-and-unsupported", run: async ({ usage }) => {
		const { fetch, calls } = fake();
		const rows = await usage.collectUsage({
			xai: { accounts: [{ name: "a", access: "t", expires: NOW }, { name: "b", access: "t", expires: NOW + 1 }, { name: "c" }] },
			google: { type: "api", key: "k" },
		}, null, NOW, { fetch, endpoints: ENDPOINTS });
		deepStrictEqual(rows.map((row) => [row.slot, row.status, row.detail]), [["a", "expired", undefined], ["b", "ok", undefined], ["c", "failed", "토큰 없음"], ["default", "unsupported", undefined]]);
		deepStrictEqual(calls.map((call) => call.url), ["fake://xai"]);
	} },
	{ name: "provider-headers-and-chatgpt-account-id", run: async ({ usage }) => {
		const CODEX = jwt({ "https://api.openai.com/auth": { chatgpt_account_id: "from-jwt" } });
		const FLAT = jwt({ chatgpt_account_id: "flat-claim" });
		const CLAUDE = "claude-token";
		const PLAIN = "plain";
		const XAI = "xai-token";
		const KIMI = "kimi-token";
		const { fetch, calls } = fake(() => Response.json({}));
		await usage.collectUsage({
			"anthropic-subscription": { access: CLAUDE },
			"chatgpt-subscription": { access: CODEX, accountId: "from-entry" },
			"openai-codex": { access: PLAIN, accountId: "from-entry" },
			"chatgpt-x": { access: FLAT },
			"claude-sdk-oauth": { access: FLAT },
			xai: { access: XAI },
			"kimi-coding": { access: KIMI },
		}, null, NOW, { fetch, endpoints: ENDPOINTS });
		const agent = "zigmini-gateway";
		deepStrictEqual(calls, [
			{ url: "fake://claude", headers: { Authorization: `Bearer ${CLAUDE}`, "User-Agent": agent, "anthropic-beta": "oauth-2025-04-20" } },
			{ url: "fake://codex", headers: { Authorization: `Bearer ${CODEX}`, "User-Agent": agent, "ChatGPT-Account-Id": "from-jwt" } },
			{ url: "fake://codex", headers: { Authorization: `Bearer ${PLAIN}`, "User-Agent": agent, "ChatGPT-Account-Id": "from-entry" } },
			{ url: "fake://claude", headers: { Authorization: `Bearer ${FLAT}`, "User-Agent": agent, "anthropic-beta": "oauth-2025-04-20" } },
			{ url: "fake://xai", headers: { Authorization: `Bearer ${XAI}`, "User-Agent": agent } },
			{ url: "fake://kimi", headers: { Authorization: `Bearer ${KIMI}`, "User-Agent": agent } },
		]);
		const flat = fake(() => Response.json({}));
		await usage.collectUsage({ "openai-codex": { access: FLAT } }, null, NOW, { fetch: flat.fetch, endpoints: ENDPOINTS });
		deepStrictEqual(flat.calls[0]?.headers["ChatGPT-Account-Id"], "flat-claim");
		const noClaim = fake(() => Response.json({}));
		await usage.collectUsage({ "openai-codex": { access: jwt({}), accountId: "configured" } }, null, NOW, { fetch: noClaim.fetch, endpoints: ENDPOINTS });
		deepStrictEqual(noClaim.calls[0]?.headers["ChatGPT-Account-Id"], "configured");
	} },
	{ name: "claude-cli-account-reads-its-own-keychain-item", run: async ({ usage }) => {
		deepStrictEqual(usage.claudeCliKeychainService(join(AGENT, "anthropic-subscription-claude", DIR_ID)), SERVICE);
		deepStrictEqual(usage.claudeCliKeychainService(join(ACCENT_AGENT, "anthropic-subscription-claude", DIR_ID).normalize("NFD")), ACCENT_SERVICE);
		const { fetch, calls } = fake(() => Response.json({ seven_day: { utilization: 40 } }));
		const store = keychain({ [SERVICE]: secret({ accessToken: "cli-token", expiresAt: NOW + 1 }) });
		const rows = await usage.collectUsage(cliAuth({}, { dirId: "../escape" }, { dirId: DIR_ID.toUpperCase() }, { store: "file", access: "legacy" }),
			null, NOW, { fetch, endpoints: ENDPOINTS, dir: AGENT, platform: "darwin", keychain: store.read });
		deepStrictEqual(rows.map((row) => [row.slot, row.status, row.detail]), [["c0", "ok", undefined], ["c1", "failed", "토큰 없음"], ["c2", "failed", "토큰 없음"], ["c3", "ok", undefined]]);
		deepStrictEqual(store.asked, [SERVICE]);
		deepStrictEqual(calls.map((call) => call.headers.Authorization).sort(), ["Bearer cli-token", "Bearer legacy"]);
		const elsewhere = keychain({ [SERVICE]: secret({ accessToken: "cli-token" }) });
		const [noDir] = await usage.collectUsage(cliAuth({ access: "ignored" }), null, NOW, { fetch, endpoints: ENDPOINTS, platform: "darwin", keychain: elsewhere.read });
		deepStrictEqual([noDir?.status, noDir?.detail, elsewhere.asked], ["failed", "토큰 없음", []]);
		const [codex] = await usage.collectUsage({ "chatgpt-subscription": { accounts: [{ name: "g", store: "claude-cli", dirId: DIR_ID, access: "gpt" }] } }, null, NOW,
			{ fetch, endpoints: ENDPOINTS, dir: AGENT, platform: "darwin", keychain: elsewhere.read });
		deepStrictEqual([codex?.status, elsewhere.asked, calls.at(-1)?.headers.Authorization], ["failed", [], "Bearer gpt"]);
	} },
	{ name: "claude-cli-credential-expiry-and-malformed-items", run: async ({ usage }) => {
		const { fetch, calls } = fake(() => Response.json({ seven_day: { utilization: 40 } }));
		const one = async (item: string | null) => (await usage.collectUsage(cliAuth({}), null, NOW,
			{ fetch, endpoints: ENDPOINTS, dir: AGENT, platform: "darwin", keychain: keychain({ [SERVICE]: item }).read }))[0];
		const states = [];
		for (const item of [
			secret({ accessToken: "t", expiresAt: NOW }), secret({ accessToken: "t", expiresAt: NOW + 1 }), secret({ accessToken: "t" }),
			secret({ accessToken: "", expiresAt: NOW + 1 }), secret({ expiresAt: NOW + 1 }), secret("text"), JSON.stringify({ other: {} }), "{broken", "", null,
		]) {
			const row = await one(item);
			states.push([row?.status, row?.detail]);
		}
		deepStrictEqual(states, [
			["expired", undefined], ["ok", undefined], ["ok", undefined],
			["failed", "토큰 없음"], ["failed", "토큰 없음"], ["failed", "토큰 없음"], ["failed", "토큰 없음"], ["failed", "토큰 없음"], ["failed", "토큰 없음"], ["failed", "토큰 없음"],
		]);
		deepStrictEqual(calls.length, 2);
	} },
	{ name: "expired-claude-login-shows-what-the-engine-holds-after-a-look", run: async ({ usage }) => {
		const { fetch, calls } = fake();
		const expired = keychain({ [SERVICE]: secret({ accessToken: "t", expiresAt: NOW }) }).read;
		const at = "2026-10-19T00:00:00.000Z";
		const looks: string[] = [];
		const rows = async (accounts: readonly UsageModule.EngineLimits[], item = expired, auth: object = cliAuth({}, {})) => usage.collectUsage(auth, null, NOW,
			{ fetch, endpoints: ENDPOINTS, dir: AGENT, platform: "darwin", keychain: item, engineLook: async (provider) => { looks.push(provider); return { accounts }; }, readAuth: () => auth });
		const limits = (account: string, more: Partial<UsageModule.EngineLimits> = {}): UsageModule.EngineLimits =>
			({ provider: "anthropic-subscription", account, windows: [{ label: "5h", usedPercent: 0 }, { label: "7d fable", usedPercent: 91.6, resetsAt: at }], ...more });
		const shown = [session(100), week(8, Date.parse(at), "fable")];
		deepStrictEqual((await rows([limits("c1"), limits("c0", { windows: [{ label: "7d", usedPercent: 3 }] }), { ...limits("c0"), provider: "chatgpt-subscription" }])).map((row) => [row.status, row.windows]),
			[["ok", [week(97)]], ["ok", shown]]);
		deepStrictEqual([looks, calls.length], [["anthropic-subscription"], 0], "one look for all accounts, and the expired token is sent nowhere");
		const notRenewed = "로그인을 갱신하지 못함. 계속되면 설정 > 모델 계정에서 다시 로그인하세요";
		deepStrictEqual((await rows([limits("c0", { error: "old numbers" }), limits("c1", { windows: [] })], expired, cliAuth({}, {}, {}))).map((row) => [row.status, row.detail, row.windows]),
			Array.from({ length: 3 }, () => ["failed", notRenewed, []]));
		looks.length = 0;
		await rows([], keychain({ [SERVICE]: secret({ accessToken: "t", expiresAt: NOW + 1 }) }).read);
		deepStrictEqual(looks, [], "a login that is still good needs no look");
		const [unanswered] = await usage.collectUsage(cliAuth({}), null, NOW, { fetch, endpoints: ENDPOINTS, dir: AGENT, platform: "darwin", keychain: expired, engineLook: () => Promise.reject(new Error("runtime_lost")) });
		deepStrictEqual([unanswered?.status, unanswered?.detail], ["expired", undefined]);
	} },
	{ name: "expired-chatgpt-login-keeps-the-length-of-each-window-the-engine-names", run: async ({ usage }) => {
		const { fetch, calls } = fake();
		const at = "2026-10-19T00:00:00.000Z", provider = "chatgpt-subscription";
		const windows = [{ label: "30d", usedPercent: 25, resetsAt: at, windowMinutes: 43_200 }, { label: "7d", usedPercent: 6 }];
		const [row] = await usage.collectUsage({ [provider]: { accounts: [{ name: "a", access: "old", expires: NOW }] } }, null, NOW,
			{ fetch, endpoints: ENDPOINTS, engineLook: async () => ({ accounts: [{ provider, account: "a", windows }] }) });
		deepStrictEqual([row?.status, row?.windows, calls.length], ["ok", [
			{ label: "30d", remaining: 75, resetsAt: Date.parse(at), seconds: 2_592_000, model: null },
			{ label: "7d", remaining: 94, resetsAt: null, seconds: null, model: null },
		], 0]);
	} },
	{ name: "expired-token-that-the-engine-renewed-is-read-again-and-asked-with", run: async ({ usage }) => {
		const entry = (access: string, expires: number, name = "a") => ({ name, access, expires });
		const answer = async (after: unknown, look: Partial<UsageModule.EngineLook> = {}, before: object = { xai: { accounts: [entry("old", NOW), entry("good", NOW + 1, "b")] } }) => {
			const { fetch, calls } = fake();
			const looks: string[] = [];
			const rows = await usage.collectUsage(before, null, NOW, {
				fetch, endpoints: ENDPOINTS, engineLook: async (provider) => { looks.push(provider); return { accounts: [], ...look }; }, readAuth: () => after,
			});
			return { rows: rows.map((row) => [row.slot, row.status, row.detail]), tokens: calls.map((call) => call.headers.Authorization).sort(), looks };
		};
		const renewed = { xai: { accounts: [entry("new", NOW + 1), entry("good", NOW + 1, "b")] } };
		deepStrictEqual(await answer(renewed), { rows: [["a", "ok", undefined], ["b", "ok", undefined]], tokens: ["Bearer good", "Bearer new"], looks: ["xai"] });
		deepStrictEqual((await answer({ xai: { accounts: [entry("new", NOW + 1)] } }, {}, { "kimi-coding": { accounts: [entry("old", NOW)] }, xai: { accounts: [entry("old", NOW)] } })).rows.map((row) => row[1]),
			["failed", "ok"], "a token of another provider is no renewed one");
		const ended = "로그인이 끝났습니다. 설정 > 모델 계정에서 다시 로그인하세요", notRenewed = "로그인을 갱신하지 못함. 계속되면 설정 > 모델 계정에서 다시 로그인하세요";
		deepStrictEqual((await answer(renewed, { signInNeeded: ["a"] })).rows[0], ["a", "failed", ended]);
		deepStrictEqual((await answer(renewed, { signInNeeded: ["b"] })).rows[0], ["a", "ok", undefined]);
		for (const after of [{ xai: { accounts: [entry("old", NOW)] } }, { xai: { accounts: [entry("", NOW + 1)] } }, { xai: { accounts: [entry("good", NOW + 1, "b")] } }, null])
			deepStrictEqual(await answer(after), { rows: [["a", "failed", notRenewed], ["b", "ok", undefined]], tokens: ["Bearer good"], looks: ["xai"] });
	} },
	{ name: "claude-cli-credential-file-off-macos", run: async ({ usage }) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-usage-guard-"));
		try {
			const { fetch, calls } = fake(() => Response.json({ seven_day: { utilization: 40 } }));
			const store = keychain({});
			const run = async () => (await usage.collectUsage(cliAuth({}), null, NOW, { fetch, endpoints: ENDPOINTS, dir, platform: "linux", keychain: store.read }))[0];
			deepStrictEqual((await run())?.detail, "토큰 없음");
			mkdirSync(join(dir, "anthropic-subscription-claude", DIR_ID), { recursive: true });
			writeFileSync(join(dir, "anthropic-subscription-claude", DIR_ID, ".credentials.json"), secret({ accessToken: "file-token", expiresAt: NOW + 1 }));
			deepStrictEqual((await run())?.status, "ok");
			deepStrictEqual([store.asked, calls.map((call) => call.headers.Authorization)], [[], ["Bearer file-token"]]);
			const mac = keychain({});
			const [onMac] = await usage.collectUsage(cliAuth({}), null, NOW, { fetch, endpoints: ENDPOINTS, dir, platform: "darwin", keychain: mac.read });
			deepStrictEqual([onMac?.detail, mac.asked.length, calls.length], ["토큰 없음", 1, 1]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "claude-windows-from-limits-or-fields", run: async ({ usage }) => {
		const at = "2026-10-20T00:00:00Z";
		let body: unknown;
		const { fetch } = fake(() => Response.json(body));
		const windows = async (payload: unknown) => { body = payload; return (await usage.collectUsage({ "anthropic-subscription": { access: "t" } }, null, NOW, { fetch, endpoints: ENDPOINTS }))[0]; };
		deepStrictEqual((await windows({ limits: [{ kind: "session", percent: 28 }], five_hour: { utilization: 1 } }))?.windows,
			[session(72)], "even one current window takes precedence over legacy fields");
		deepStrictEqual((await windows({ limits: [
			{ kind: "session", percent: 28, resets_at: at }, { kind: "weekly_all", percent: 150 }, { kind: "weekly_scoped", percent: -5, scope: { model: { display_name: "Fable" } } },
			{ kind: "weekly_scoped", percent: 1 }, { kind: "toString", percent: 1 }, { kind: "monthly", percent: 1 }, { kind: "session", percent: "9" }, null,
		], five_hour: { utilization: 1 } }))?.windows, [
			session(72, Date.parse(at)), week(0), week(100, null, "fable"),
		]);
		deepStrictEqual((await windows({ limits: [{ kind: "monthly", percent: 1 }], five_hour: { utilization: 0.4, resets_at: at },
			seven_day_opus: { utilization: 10 }, seven_day_sonnet: null, seven_day_cowork: { utilization: null }, other: { utilization: 5 } }))?.windows, [
			session(100, Date.parse(at)), week(90, null, "opus"),
		]);
		deepStrictEqual((await windows({ seven_day: { utilization: 99.5 } }))?.windows, [week(1)]);
		const empty = await windows({ limits: [], seven_day_sonnet: null });
		deepStrictEqual([empty?.status, empty?.detail], ["failed", "응답에 사용량 없음"]);
	} },
	{ name: "codex-windows-sorted-by-span-with-reset-sources", run: async ({ usage }) => {
		let body: unknown;
		const { fetch } = fake(() => Response.json(body));
		const windows = async (payload: unknown) => { body = payload; return (await usage.collectUsage({ "chatgpt-subscription": { access: "t" } }, null, NOW, { fetch, endpoints: ENDPOINTS }))[0]?.windows; };
		deepStrictEqual(await windows({ rate_limit: {
			primary_window: { used_percent: 75, limit_window_seconds: 604_800, reset_at: 1_000, reset_after_seconds: 5 },
			secondary_window: { used_percent: 5, limit_window_seconds: 18_000, reset_after_seconds: 60 },
		} }), [session(95, NOW + 60_000), week(25, 1_000_000)]);
		deepStrictEqual(await windows({ rate_limit: {
			primary_window: { used_percent: 10, limit_window_seconds: 2_592_000 }, secondary_window: { used_percent: 1, limit_window_seconds: 7_200 },
		} }), [{ label: "2h", remaining: 99, resetsAt: null, seconds: 7_200, model: null }, { label: "30d", remaining: 90, resetsAt: null, seconds: 2_592_000, model: null }]);
		deepStrictEqual(await windows({ rate_limit: { primary_window: { used_percent: 10 }, secondary_window: null } }), []);
	} },
	{ name: "http-error-and-empty-body", run: async ({ usage }) => {
		const failing = fake(() => Response.json(XAI_BODY, { status: 500 }));
		const empty = fake(() => Response.json({}));
		const [failed] = await usage.collectUsage({ xai: { access: "t" } }, null, NOW, { fetch: failing.fetch, endpoints: ENDPOINTS });
		const [blank] = await usage.collectUsage({ xai: { access: "t" } }, null, NOW, { fetch: empty.fetch, endpoints: ENDPOINTS });
		deepStrictEqual([failed?.status, failed?.detail, failed?.windows], ["failed", "HTTP 500", []]);
		deepStrictEqual([blank?.status, blank?.detail], ["failed", "응답에 사용량 없음"]);
	} },
	{ name: "rate-limited-keeps-last-windows", run: async ({ usage }) => {
		let status = 200;
		const { fetch } = fake(() => Response.json(XAI_BODY, { status }));
		const last = new Map();
		const auth = { xai: { accounts: [{ name: "a", access: "t" }, { name: "b", access: "t" }] } };
		await usage.collectUsage({ xai: { accounts: [{ name: "a", access: "t" }] } }, null, NOW, { fetch, endpoints: ENDPOINTS }, last);
		status = 429;
		const rows = await usage.collectUsage(auth, null, NOW, { fetch, endpoints: ENDPOINTS }, last);
		deepStrictEqual(rows.map((row) => [row.slot, row.status, row.detail, row.windows]), [["a", "limited", "HTTP 429", [XAI_WINDOW]], ["b", "failed", "HTTP 429", []]]);
		deepStrictEqual(usage.formatUsageReport(rows, "UTC").split("\n").slice(1), ["· a (xai): 7d 남음 70% (초기화 10/19 00:00) · 한도 도달 (HTTP 429)", "· b (xai): 조회 실패 (HTTP 429)"]);
		const [again] = await usage.collectUsage(auth, null, NOW, { fetch, endpoints: ENDPOINTS }, last);
		deepStrictEqual(again?.windows, [XAI_WINDOW]);
	} },
	{ name: "continue-with-chatgpt-account-is-asked-nothing", run: async ({ usage }) => {
		const { fetch, calls } = fake();
		const rows = await usage.collectUsage({ "chatgpt-subscription": { accounts: [{ name: "a", route: "siwc", access: "t" }, { name: "b", route: "siwc" }, { name: "c", route: "siwc", access: "t", clientId: "stays" }] } }, null, NOW,
			{ fetch, endpoints: ENDPOINTS, staysNewer: (clientId) => clientId === "stays" });
		// Improvement 1061: a new sign-in brings the limit of `a`; `c` needs the sign-in it has.
		deepStrictEqual([rows.map((row) => [row.status, row.signInAgain]), calls], [[["notShared", true], ["failed", undefined], ["notShared", undefined]], []]);
	} },
	{ name: "timeout-abort-and-connection-errors", run: async ({ usage }) => {
		const details: (string | undefined)[] = [];
		for (const error of [new DOMException("t", "TimeoutError"), new DOMException("a", "AbortError"), new TypeError("refused"), "plain string"]) {
			const thrower = (async () => { throw error; }) as unknown as typeof fetch;
			const [row] = await usage.collectUsage({ xai: { access: "t" } }, null, NOW, { fetch: thrower, endpoints: ENDPOINTS });
			details.push(row?.detail);
		}
		deepStrictEqual(details, ["시간 초과", "시간 초과", "연결 실패", "연결 실패"]);
	} },
	{ name: "pool-last-use-is-the-newest-positive-stamp", run: async ({ usage }) => {
		const { fetch } = fake();
		const pool = { providers: {
			xai: { lanes: { one: { slots: { a: { lastSuccessAt: 200 }, b: { lastSuccessAt: 0 }, d: { lastSuccessAt: 1 } } }, two: { slots: { a: { lastSuccessAt: 100 }, c: "x" } }, three: null } },
			kimi: null,
		} };
		const rows = await usage.collectUsage({ xai: { accounts: [{ name: "a", access: "t" }, { name: "b", access: "t" }, { name: "d", access: "t" }] } }, pool, NOW, { fetch, endpoints: ENDPOINTS });
		deepStrictEqual(rows.map((row) => row.lastUsedAt), [200, undefined, 1]);
	} },
	{ name: "report-lines", run: ({ usage }) => {
		const text = usage.formatUsageReport([
			{ provider: "xai", slot: "a", pinned: true, status: "ok", windows: [session(7, Date.parse("2026-10-15T10:05:00Z")), week(0)], lastUsedAt: Date.parse("2026-10-15T08:00:00Z") },
			{ provider: "xai", slot: "b", pinned: false, status: "failed", detail: "HTTP 503", windows: [] },
			{ provider: "xai", slot: "c", pinned: false, status: "failed", windows: [] },
			{ provider: "openai-codex", slot: "d", pinned: false, status: "expired", windows: [] },
			{ provider: "google", slot: "default", pinned: false, status: "unsupported", windows: [] },
			{ provider: "p", slot: "e", pinned: false, status: "limited", windows: [{ label: "기간", remaining: 3, resetsAt: null, seconds: null, model: null }], lastUsedAt: NOW },
		], "UTC");
		deepStrictEqual(text.split("\n"), [
			"계정 사용량",
			"· a (xai) [고정]: 5h 남음 7% (초기화 10/15 10:05) · 7d 남음 0% · 최근 사용 10/15 08:00",
			"· b (xai): 조회 실패 (HTTP 503)",
			"· c (xai): 조회 실패 (알 수 없음)",
			"· d (openai-codex): 토큰 만료 (엔진이 다음 사용 때 갱신)",
			"· default (google): 사용량 API 없음",
			"· e (p): 기간 남음 3% · 한도 도달 (알 수 없음) · 최근 사용 10/15 09:00",
		]);
		deepStrictEqual(usage.formatUsageReport([]), "계정 사용량\n로그인한 모델 계정이 없습니다.");
		const notShared = { provider: "chatgpt-subscription", slot: "a", pinned: false, status: "notShared", windows: [] } as const;
		deepStrictEqual([{ ...notShared, signInAgain: true as const }, notShared].map((row) => usage.formatUsageReport([row]).includes("다시 로그인")), [true, false]);
	} },
	{ name: "report-modes-read-the-agent-folder", run: async ({ usage }) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-usage-guard-"));
		try {
			setServerLanguage(() => "ko");
			const { fetch } = fake();
			const store = keychain({ [usage.claudeCliKeychainService(join(dir, "anthropic-subscription-claude", DIR_ID))]: secret({ accessToken: "cli", expiresAt: NOW + 1 }) });
			const run = (inContainer: boolean) => usage.createUsageReport(new usage.UsageReader({ dir, inContainer, fetch, endpoints: ENDPOINTS, platform: "darwin", keychain: store.read, now: () => NOW }), "UTC")();
			ok((await run(false)).includes("auth.json 없음"));
			writeFileSync(join(dir, "auth.json"), "{");
			ok((await run(false)).includes("JSON 형식 오류"));
			writeFileSync(join(dir, "auth.json"), JSON.stringify({ xai: { access: "t" } }));
			deepStrictEqual(await run(false), "계정 사용량\n· default (xai): 7d 남음 70% (초기화 10/19 00:00)");
			deepStrictEqual(await run(true), "계정 사용량\n이 실행 방식에서는 쓸 수 없습니다(이전 뒤 사용)");
			writeFileSync(join(dir, "credential-pool-state.json"), JSON.stringify({ providers: { xai: { lanes: { l: { slots: { default: { lastSuccessAt: NOW } } } } } } }));
			deepStrictEqual(await run(false), "계정 사용량\n· default (xai): 7d 남음 70% (초기화 10/19 00:00) · 최근 사용 10/15 09:00");
			deepStrictEqual(store.asked, []);
			writeFileSync(join(dir, "auth.json"), JSON.stringify(cliAuth({})));
			deepStrictEqual(await run(false), "계정 사용량\n· c0 (anthropic-subscription): 조회 실패 (응답에 사용량 없음)");
			deepStrictEqual(store.asked.length, 1);
			const xai = (access: string, expires: number) => writeFileSync(join(dir, "auth.json"), JSON.stringify({ xai: { access, expires } }));
			xai("old", NOW);
			const renewing = usage.createUsageReport(new usage.UsageReader({ dir, inContainer: false, fetch, endpoints: ENDPOINTS, now: () => NOW,
				engineLook: async () => { xai("new", NOW + 1); return { accounts: [] }; } }), "UTC");
			deepStrictEqual(await renewing(), "계정 사용량\n· default (xai): 7d 남음 70% (초기화 10/19 00:00) · 최근 사용 10/15 09:00");
		} finally {
			setServerLanguage(() => "en");
			rmSync(dir, { recursive: true, force: true });
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/usage.ts", anchor: "function jwtAccountId(" },
	{ file: "src/usage.ts", anchor: "function readAccounts(" },
	{ file: "src/usage.ts", anchor: "export function claudeCliKeychainService(" },
	{ file: "src/usage.ts", anchor: "async function cliCredential(" },
	{ file: "src/usage.ts", anchor: "function lastUsed(" },
	{ file: "src/usage.ts", anchor: "function claudeWindows(" },
	{ file: "src/usage.ts", anchor: "function codexWindows(" },
	{ file: "src/usage.ts", anchor: "function headersFor(" },
	{ file: "src/usage.ts", anchor: "async function lookupExpired(" },
	{ file: "src/usage.ts", anchor: "async function lookup(" },
	{ file: "src/usage.ts", anchor: "async function request(" },
	{ file: "src/usage.ts", anchor: "export async function collectUsage(" },
	{ file: "src/usage.ts", anchor: "function describeWindow(" },
	{ file: "src/usage.ts", anchor: "export function formatUsageReport(" },
	{ file: "src/usage.ts", anchor: "export function createUsageReport(" },
];

/**
 * Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). The guards expect
 * Korean, as test/unit/usage-command.test.ts sets it before each test; the mutant tree has its own server-text module.
 */
export const load = async (src: string, _root: string): Promise<Modules> => {
	(await import(join(src, "server-text.ts")) as typeof import("../../src/server-text.ts")).setServerLanguage(() => "ko");
	return { usage: await import(join(src, "usage.ts")) } as Modules;
};
