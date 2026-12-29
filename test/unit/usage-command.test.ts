import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as usage from "../../src/usage.ts";
import { collectUsage, createUsageReport, formatUsageReport, isUsageCommand, USAGE_UNAVAILABLE, type UsageKind, UsageReader } from "../../src/usage.ts";
import { setServerLanguage, textIn } from "../../src/server-text.ts";
import { GUARDS } from "./usage-command.guards.ts";

for (const guard of GUARDS) test(`usage guard: ${guard.name}`, () => guard.run({ usage }));

const NOW = Date.parse("2026-10-15T09:00:00Z");
const EMAIL = "someone@example.com";
const CODEX_ACCOUNT = "acct-7f3a91";

function jwt(claims: object): string {
	return `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.y`;
}
const CLAUDE_TOKEN = "fake-claude-token-one";
const CLAUDE_TOKEN_2 = "fake-claude-token-two";
const CODEX_TOKEN = jwt({ "https://api.openai.com/auth": { chatgpt_account_id: CODEX_ACCOUNT }, email: EMAIL });

const AUTH = {
	"anthropic-subscription": {
		type: "oauth",
		pinned: "work",
		accounts: [
			{ name: "work", access: CLAUDE_TOKEN, refresh: "r1", expires: NOW + 3_600_000 },
			{ name: EMAIL, access: CLAUDE_TOKEN_2, refresh: "r2", expires: NOW + 3_600_000, displayName: EMAIL },
		],
	},
	"chatgpt-subscription": { type: "oauth", access: CODEX_TOKEN, refresh: "r3", expires: NOW + 3_600_000, accountId: CODEX_ACCOUNT },
};

const DIR_1 = "0123456789abcdef0123456789abcdef";
const DIR_2 = "fedcba9876543210fedcba9876543210";
/** auth.json of engine 5.1.79: Claude accounts are Claude CLI sign-ins with a config dir and no token (bug 433). */
const AUTH_CLI = {
	"anthropic-subscription": { type: "oauth", access: "placeholder", expires: NOW + 3_600_000, accounts: [
		{ name: "work", source: "login", store: "claude-cli", dirId: DIR_1, profile: { email: EMAIL }, check: {}, signedInAt: NOW },
		{ name: "home", source: "login", store: "claude-cli", dirId: DIR_2, profile: {}, check: {}, signedInAt: NOW },
	] },
};

function cliSecret(accessToken: string, expiresAt: number): string {
	return JSON.stringify({ claudeAiOauth: { accessToken, refreshToken: "fake-cli-refresh", expiresAt, scopes: ["user:inference"], subscriptionType: "max" } });
}

/** Claude Code 2.1.x names the Keychain item of a `CLAUDE_CONFIG_DIR` login after the first 8 hex digits of the dir's SHA-256. */
function cliService(configDir: string): string {
	return `Claude Code-credentials-${createHash("sha256").update(configDir).digest("hex").slice(0, 8)}`;
}

const POOL = { providers: { "anthropic-subscription": { lanes: { main: { slots: { work: { lastSuccessAt: Date.parse("2026-10-15T08:30:00Z") } } } } } } };

const CLAUDE_BODY = {
	five_hour: { utilization: 28, resets_at: "2026-10-15T12:00:00Z" },
	seven_day: { utilization: 60, resets_at: "2026-10-20T00:00:00Z" },
	seven_day_opus: { utilization: 10, resets_at: "2026-10-20T00:00:00Z" },
	seven_day_sonnet: null,
};
const CODEX_BODY = { rate_limit: {
	primary_window: { used_percent: 75, limit_window_seconds: 604_800, reset_at: Date.parse("2026-10-18T00:00:00Z") / 1000 },
	secondary_window: { used_percent: 5, limit_window_seconds: 18_000, reset_after_seconds: 3_600 },
} };

interface Seen { kind: string; auth: string | null; beta: string | null; account: string | null }
const seen: Seen[] = [];
let server: ReturnType<typeof Bun.serve>;
let endpoints: Record<UsageKind, string>;

beforeAll(() => {
	server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch(req) {
			const kind = new URL(req.url).pathname.slice(1);
			seen.push({ kind, auth: req.headers.get("authorization"), beta: req.headers.get("anthropic-beta"), account: req.headers.get("chatgpt-account-id") });
			if (kind === "claude") return Response.json(CLAUDE_BODY);
			if (kind === "codex") return Response.json(CODEX_BODY);
			if (kind === "xai") return Response.json({ config: { currentPeriod: { type: "USAGE_PERIOD_TYPE_WEEKLY", end: "2026-10-19T00:00:00Z" } } });
			return Response.json({
				limits: [{ window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" }, detail: { limit: "100", remaining: "40", resetTime: "2026-10-15T10:00:00Z" } }],
				usage: { limit: 1000, used: 250, resetTime: "2026-10-21T00:00:00Z" },
			});
		},
	});
	const base = `http://127.0.0.1:${server.port}`;
	endpoints = { claude: `${base}/claude`, codex: `${base}/codex`, xai: `${base}/xai`, kimi: `${base}/kimi` };
});
afterAll(() => server.stop(true));
beforeEach(() => setServerLanguage(() => "ko"));
afterEach(() => setServerLanguage(() => "en"));

function agentDir(auth: unknown, pool?: unknown): string {
	const dir = mkdtempSync(join(tmpdir(), "zgw-usage-"));
	writeFileSync(join(dir, "auth.json"), typeof auth === "string" ? auth : JSON.stringify(auth));
	if (pool !== undefined) writeFileSync(join(dir, "credential-pool-state.json"), JSON.stringify(pool));
	return dir;
}

function keychain(items: Record<string, string>): { read: (service: string) => Promise<string | null>; asked: string[] } {
	const asked: string[] = [];
	return { asked, read: async (service) => { asked.push(service); return items[service] ?? null; } };
}

function report(dir: string, inContainer = false, store = keychain({})): Promise<string> {
	return createUsageReport(new UsageReader({ dir, inContainer, endpoints, platform: "darwin", keychain: store.read, now: () => NOW }), "UTC")();
}

describe("/usage command", () => {
	test("only the bare command matches", () => {
		expect(isUsageCommand(" /usage ")).toBe(true);
		expect(isUsageCommand("/USAGE")).toBe(true);
		expect(isUsageCommand("/usage now")).toBe(false);
		expect(isUsageCommand("/usages")).toBe(false);
	});

	test("every slot is listed with remaining percent, reset time, pin and last use, without tokens, emails or account ids", async () => {
		seen.length = 0;
		const dir = agentDir(AUTH, POOL);
		const text = await report(dir);
		expect(text.split("\n")).toEqual([
			"계정 사용량",
			"· work (anthropic-subscription) [고정]: 5h 남음 72% (초기화 10/15 12:00) · 7d 남음 40% (초기화 10/20 00:00) · 7d opus 남음 90% (초기화 10/20 00:00) · 최근 사용 10/15 08:30",
			"· 계정 2 (anthropic-subscription): 5h 남음 72% (초기화 10/15 12:00) · 7d 남음 40% (초기화 10/20 00:00) · 7d opus 남음 90% (초기화 10/20 00:00)",
			"· default (chatgpt-subscription): 5h 남음 95% (초기화 10/15 10:00) · 7d 남음 25% (초기화 10/18 00:00)",
		]);
		for (const secret of [EMAIL, CODEX_ACCOUNT, CLAUDE_TOKEN, CLAUDE_TOKEN_2, CODEX_TOKEN, "r1", "acct"]) expect(text).not.toContain(secret);
		expect(seen.map((request) => [request.kind, request.auth, request.beta, request.account]).sort()).toEqual([
			["claude", `Bearer ${CLAUDE_TOKEN}`, "oauth-2025-04-20", null],
			["claude", `Bearer ${CLAUDE_TOKEN_2}`, "oauth-2025-04-20", null],
			["codex", `Bearer ${CODEX_TOKEN}`, null, CODEX_ACCOUNT],
		]);
		rmSync(dir, { recursive: true });
	});

	test("Claude CLI accounts of engine 5.1.79 are asked with the token from their own Keychain item instead of 'No token' (bug 433)", async () => {
		seen.length = 0;
		const dir = agentDir(AUTH_CLI);
		const configDir = (id: string) => join(dir, "anthropic-subscription-claude", id);
		const store = keychain({ [cliService(configDir(DIR_1))]: cliSecret(CLAUDE_TOKEN, NOW + 60_000), [cliService(configDir(DIR_2))]: cliSecret(CLAUDE_TOKEN_2, NOW) });
		const text = await report(dir, false, store);
		expect(text.split("\n")).toEqual([
			"계정 사용량",
			"· work (anthropic-subscription): 5h 남음 72% (초기화 10/15 12:00) · 7d 남음 40% (초기화 10/20 00:00) · 7d opus 남음 90% (초기화 10/20 00:00)",
			"· home (anthropic-subscription): 토큰 만료 (엔진이 다음 사용 때 갱신)",
		]);
		expect(store.asked.sort()).toEqual([cliService(configDir(DIR_1)), cliService(configDir(DIR_2))].sort());
		expect(seen.map((request) => [request.kind, request.auth])).toEqual([["claude", `Bearer ${CLAUDE_TOKEN}`]]);
		for (const secret of [EMAIL, CLAUDE_TOKEN, CLAUDE_TOKEN_2, "fake-cli-refresh", "placeholder"]) expect(text).not.toContain(secret);
		rmSync(dir, { recursive: true });
	});

	test("off macOS a Claude CLI account's token comes from its config dir's .credentials.json, and the Keychain is never asked", async () => {
		seen.length = 0;
		const dir = agentDir(AUTH_CLI);
		mkdirSync(join(dir, "anthropic-subscription-claude", DIR_1), { recursive: true });
		writeFileSync(join(dir, "anthropic-subscription-claude", DIR_1, ".credentials.json"), cliSecret(CLAUDE_TOKEN, NOW + 60_000));
		const store = keychain({});
		const rows = await collectUsage(AUTH_CLI, null, NOW, { dir, endpoints, platform: "linux", keychain: store.read });
		expect(rows.map((row) => [row.slot, row.status, row.detail ?? null])).toEqual([["work", "ok", null], ["home", "failed", "토큰 없음"]]);
		expect(store.asked).toEqual([]);
		expect(seen.map((request) => request.auth)).toEqual([`Bearer ${CLAUDE_TOKEN}`]);
		rmSync(dir, { recursive: true });
	});

	test("auth.json, the pool file and the Claude CLI credential file are only read, never written", async () => {
		const dir = agentDir(AUTH_CLI, POOL);
		mkdirSync(join(dir, "anthropic-subscription-claude", DIR_1), { recursive: true });
		const credential = join(dir, "anthropic-subscription-claude", DIR_1, ".credentials.json");
		writeFileSync(credential, cliSecret(CLAUDE_TOKEN, NOW - 1));
		const files = [join(dir, "auth.json"), join(dir, "credential-pool-state.json"), credential];
		const before = files.map((file) => [readFileSync(file, "utf8"), statSync(file).mtimeMs]);
		await createUsageReport(new UsageReader({ dir, inContainer: false, endpoints, platform: "linux", now: () => NOW }))();
		expect(files.map((file) => [readFileSync(file, "utf8"), statSync(file).mtimeMs])).toEqual(before);
		rmSync(dir, { recursive: true });
	});

	test("Grok and Kimi slots, an expired token, an API-key provider and a missing token", async () => {
		seen.length = 0;
		const dir = agentDir({
			xai: { type: "oauth", access: "xai-token", expires: NOW + 1 },
			"kimi-coding": { type: "oauth", access: "kimi-token" },
			"openai-codex": { type: "oauth", access: "old-token", expires: NOW },
			google: { type: "api", key: "fake-google-key" },
			"claude-sdk-oauth": { type: "oauth", refresh: "only-refresh" },
		});
		const text = await report(dir);
		expect(text.split("\n").slice(1)).toEqual([
			"· default (xai): 7d 남음 100% (초기화 10/19 00:00)",
			"· default (kimi-coding): 5h 남음 40% (초기화 10/15 10:00) · 7d 남음 75% (초기화 10/21 00:00)",
			"· default (openai-codex): 토큰 만료 (엔진이 다음 사용 때 갱신)",
			"· default (google): 사용량 API 없음",
			"· default (claude-sdk-oauth): 조회 실패 (토큰 없음)",
		]);
		expect(seen.map((request) => request.kind).sort()).toEqual(["kimi", "xai"]);
		expect(text).not.toContain("fake-google-key");
		rmSync(dir, { recursive: true });
	});

	test("Docker mode answers that the command is unavailable without reading the agent folder", async () => {
		const dir = agentDir(AUTH);
		expect(await report(dir, true)).toBe("계정 사용량\n이 실행 방식에서는 쓸 수 없습니다(이전 뒤 사용)");
		expect(textIn("ko", USAGE_UNAVAILABLE)).toBe("이 실행 방식에서는 쓸 수 없습니다(이전 뒤 사용)");
		rmSync(dir, { recursive: true });
	});

	test("a missing, broken or empty auth.json gets its own answer", async () => {
		const empty = mkdtempSync(join(tmpdir(), "zgw-usage-"));
		expect(await report(empty)).toContain("auth.json 없음");
		const broken = agentDir("{not json");
		expect(await report(broken)).toContain("JSON 형식 오류");
		const none = agentDir({});
		expect(await report(none)).toBe("계정 사용량\n로그인한 모델 계정이 없습니다.");
		for (const dir of [empty, broken, none]) rmSync(dir, { recursive: true });
	});

	test("a hung provider times out as one failed slot", async () => {
		const hang: typeof fetch = ((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
			init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
		})) as typeof fetch;
		const rows = await collectUsage({ xai: { access: "t" } }, null, NOW, { fetch: hang, timeoutMs: 20 });
		expect(formatUsageReport(rows)).toBe("계정 사용량\n· default (xai): 조회 실패 (시간 초과)");
	});

	test("an unreadable provider response and a refused connection are reported without the server text", async () => {
		const html: typeof fetch = (async () => new Response("<html>login</html>", { status: 200 })) as unknown as typeof fetch;
		const refused: typeof fetch = (async () => { throw new TypeError("connect ECONNREFUSED 10.0.0.1 token=abc"); }) as unknown as typeof fetch;
		expect(formatUsageReport(await collectUsage({ xai: { access: "t" } }, null, NOW, { fetch: html }))).toContain("조회 실패 (응답에 사용량 없음)");
		const text = formatUsageReport(await collectUsage({ xai: { access: "t" } }, null, NOW, { fetch: refused }));
		expect(text).toBe("계정 사용량\n· default (xai): 조회 실패 (연결 실패)");
	});

	test("malformed auth.json shapes yield no rows instead of throwing", async () => {
		for (const auth of [null, [], "text", { a: null }, { a: [1, 2] }, { a: { accounts: ["junk", 3] } }]) {
			expect(await collectUsage(auth, { providers: [] }, NOW, { endpoints })).toEqual([]);
		}
	});
});
