import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as usage from "../../src/usage.ts";
import { collectUsage, createUsageReport, type DirectKind, formatUsageReport, isUsageCommand, USAGE_UNAVAILABLE } from "../../src/usage.ts";
import { OmoCommandError } from "../../src/omo/client.ts";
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

/** auth.json of engine 5.1.79: Claude accounts are Claude Code CLI sign-ins without a token (improvement 422). */
const AUTH_5179 = {
	"anthropic-subscription": { type: "oauth", accounts: [
		{ name: "work", store: "claude-cli", dirId: "d1", profile: {}, check: {}, signedInAt: NOW },
		{ name: "home", store: "claude-cli", dirId: "d2", profile: {}, check: {}, signedInAt: NOW },
	] },
};

const POOL = { providers: { "anthropic-subscription": { lanes: { main: { slots: { work: { lastSuccessAt: Date.parse("2026-10-15T08:30:00Z") } } } } } } };

const READ = "2026-10-15T08:55:00.000Z";
/** The engine's `get_subscription_limits` answer for AUTH, in the shape engine 5.1.79 sends. */
const LIMITS = { accounts: [
	{ provider: "anthropic-subscription", account: "work", reportedAt: READ, windows: [
		{ id: "claude:5h", label: "5h", windowMinutes: 300, usedPercent: 28, resetsAt: "2026-10-15T12:00:00.000Z" },
		{ id: "claude:7d", label: "7d", windowMinutes: 10080, usedPercent: 60, resetsAt: "2026-10-20T00:00:00.000Z" },
		{ id: "claude:7d_opus", label: "7d opus", windowMinutes: 10080, usedPercent: 10, resetsAt: "2026-10-20T00:00:00.000Z" },
	] },
	{ provider: "anthropic-subscription", account: EMAIL, reportedAt: READ, windows: [
		{ id: "claude:5h", label: "5h", windowMinutes: 300, usedPercent: 28, resetsAt: "2026-10-15T08:00:00.000Z" },
		{ id: "claude:7d", label: "7d", windowMinutes: 10080, usedPercent: 60, resetsAt: "2026-10-20T00:00:00.000Z" },
	] },
	{ provider: "chatgpt-subscription", account: "default", plan: "pro", reportedAt: READ, error: "auth stale - run /login", windows: [
		{ id: "codex:secondary", label: "5h", windowMinutes: 300, usedPercent: 5, resetsAt: "2026-10-15T10:00:00.000Z" },
		{ id: "codex:primary", label: "7d", windowMinutes: 10080, usedPercent: 75, resetsAt: "2026-10-18T00:00:00.000Z" },
	] },
] };

interface Seen { kind: string; auth: string | null }
const seen: Seen[] = [];
let server: ReturnType<typeof Bun.serve>;
let endpoints: Record<DirectKind, string>;

beforeAll(() => {
	server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch(req) {
			const kind = new URL(req.url).pathname.slice(1);
			seen.push({ kind, auth: req.headers.get("authorization") });
			if (kind === "xai") return Response.json({ config: { currentPeriod: { type: "USAGE_PERIOD_TYPE_WEEKLY", end: "2026-10-19T00:00:00Z" } } });
			return Response.json({
				limits: [{ window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" }, detail: { limit: "100", remaining: "40", resetTime: "2026-10-15T10:00:00Z" } }],
				usage: { limit: 1000, used: 250, resetTime: "2026-10-21T00:00:00Z" },
			});
		},
	});
	const base = `http://127.0.0.1:${server.port}`;
	endpoints = { xai: `${base}/xai`, kimi: `${base}/kimi` };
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

type Engine = { calls: [string, unknown][]; currentStatus: string; answer: () => Promise<unknown> };

function engine(answer: () => Promise<unknown> = async () => LIMITS, currentStatus = "ready"): Engine {
	return { calls: [], currentStatus, answer };
}

function report(dir: string, inContainer = false, omo: Engine = engine()): Promise<string> {
	const rpc = { get currentStatus() { return omo.currentStatus; }, command: (type: string, params?: unknown) => { omo.calls.push([type, params]); return omo.answer(); } };
	return createUsageReport({ dir, inContainer, endpoints, omo: () => rpc as never, now: () => NOW, timeZone: "UTC" })();
}

describe("/usage command", () => {
	test("only the bare command matches", () => {
		expect(isUsageCommand(" /usage ")).toBe(true);
		expect(isUsageCommand("/USAGE")).toBe(true);
		expect(isUsageCommand("/usage now")).toBe(false);
		expect(isUsageCommand("/usages")).toBe(false);
	});

	test("every slot is listed with remaining percent, reset time, pin, reading time and last use, without tokens, emails or account ids", async () => {
		seen.length = 0;
		const omo = engine();
		const dir = agentDir(AUTH, POOL);
		const text = await report(dir, false, omo);
		expect(text.split("\n")).toEqual([
			"계정 사용량",
			"· work (anthropic-subscription) [고정]: 5h 남음 72% (초기화 10/15 12:00) · 7d 남음 40% (초기화 10/20 00:00) · 7d opus 남음 90% (초기화 10/20 00:00) · 읽은 시각 10/15 08:55 · 최근 사용 10/15 08:30",
			"· 계정 2 (anthropic-subscription): 5h 읽은 뒤 초기화됨 · 7d 남음 40% (초기화 10/20 00:00) · 읽은 시각 10/15 08:55",
			"· default (chatgpt-subscription): 5h 남음 95% (초기화 10/15 10:00) · 7d 남음 25% (초기화 10/18 00:00) · 마지막 확인 실패 (auth stale - run /login) · 읽은 시각 10/15 08:55",
		]);
		for (const secret of [EMAIL, CODEX_ACCOUNT, CLAUDE_TOKEN, CLAUDE_TOKEN_2, CODEX_TOKEN, "r1", "acct"]) expect(text).not.toContain(secret);
		expect(seen).toEqual([]);
		expect(omo.calls).toEqual([["get_subscription_limits", { observe: true }]]);
		rmSync(dir, { recursive: true });
	});

	test("Claude CLI accounts of engine 5.1.79 get their values from the engine instead of 'No token' (improvement 422)", async () => {
		const dir = agentDir(AUTH_5179);
		const answer = async () => ({ accounts: [{ provider: "anthropic-subscription", account: "work", reportedAt: READ,
			windows: [{ id: "claude:5h", label: "5h", usedPercent: 45, resetsAt: "2026-10-15T12:00:00.000Z" }] }] });
		expect((await report(dir, false, engine(answer))).split("\n")).toEqual([
			"계정 사용량",
			"· work (anthropic-subscription): 5h 남음 55% (초기화 10/15 12:00) · 읽은 시각 10/15 08:55",
			"· home (anthropic-subscription): 조회 실패 (엔진에 아직 값 없음)",
		]);
		rmSync(dir, { recursive: true });
	});

	test("auth.json and the pool file are only read, never written", async () => {
		const dir = agentDir(AUTH, POOL);
		const files = ["auth.json", "credential-pool-state.json"].map((name) => join(dir, name));
		const before = files.map((file) => [readFileSync(file, "utf8"), statSync(file).mtimeMs]);
		await report(dir);
		expect(files.map((file) => [readFileSync(file, "utf8"), statSync(file).mtimeMs])).toEqual(before);
		rmSync(dir, { recursive: true });
	});

	test("an engine account error without windows fails only that slot", async () => {
		const dir = agentDir(AUTH);
		const answer = async () => ({ accounts: [LIMITS.accounts[0], { provider: "anthropic-subscription", account: EMAIL, reportedAt: READ, windows: [], error: "HTTP 500" }] });
		const lines = (await report(dir, false, engine(answer))).split("\n");
		expect(lines[2]).toBe("· 계정 2 (anthropic-subscription): 조회 실패 (HTTP 500) · 읽은 시각 10/15 08:55");
		expect(lines[1]).toStartWith("· work (anthropic-subscription) [고정]: 5h 남음 72%");
		expect(lines[3]).toBe("· default (chatgpt-subscription): 조회 실패 (엔진에 아직 값 없음)");
		rmSync(dir, { recursive: true });
	});

	test("a disconnected or failing engine fails the Claude and ChatGPT slots and leaves the direct providers as they were", async () => {
		const dir = agentDir({ ...AUTH, xai: { type: "oauth", access: "xai-token" } });
		const offline = engine(async () => LIMITS, "disconnected");
		expect((await report(dir, false, offline)).split("\n")).toEqual([
			"계정 사용량",
			"· work (anthropic-subscription) [고정]: 조회 실패 (엔진 연결 상태 disconnected)",
			"· 계정 2 (anthropic-subscription): 조회 실패 (엔진 연결 상태 disconnected)",
			"· default (chatgpt-subscription): 조회 실패 (엔진 연결 상태 disconnected)",
			"· default (xai): 7d 남음 100% (초기화 10/19 00:00)",
		]);
		expect(offline.calls).toEqual([]);
		const refused = engine(async () => { throw new OmoCommandError("get_subscription_limits", "unknown_command"); });
		expect((await report(dir, false, refused)).split("\n")[1]).toBe("· work (anthropic-subscription) [고정]: 조회 실패 (get_subscription_limits: unknown_command)");
		rmSync(dir, { recursive: true });
	});

	test("Grok and Kimi slots, an expired token, an API-key provider and a missing token", async () => {
		seen.length = 0;
		const omo = engine(async () => ({ accounts: [] }));
		const dir = agentDir({
			xai: { type: "oauth", access: "xai-token", expires: NOW + 1 },
			"kimi-coding": { type: "oauth", access: "kimi-token" },
			"openai-codex": { type: "oauth", access: "old-token", expires: NOW },
			google: { type: "api", key: "fake-google-key" },
			"claude-sdk-oauth": { type: "oauth", refresh: "only-refresh" },
		});
		const text = await report(dir, false, omo);
		expect(text.split("\n").slice(1)).toEqual([
			"· default (xai): 7d 남음 100% (초기화 10/19 00:00)",
			"· default (kimi-coding): 5h 남음 40% (초기화 10/15 10:00) · 7d 남음 75% (초기화 10/21 00:00)",
			"· default (openai-codex): 조회 실패 (엔진에 아직 값 없음)",
			"· default (google): 사용량 API 없음",
			"· default (claude-sdk-oauth): 조회 실패 (엔진에 아직 값 없음)",
		]);
		expect(seen.map((request) => request.kind).sort()).toEqual(["kimi", "xai"]);
		expect(text).not.toContain("fake-google-key");
		rmSync(dir, { recursive: true });
	});

	test("the engine is not asked when no Claude or ChatGPT account is signed in", async () => {
		const omo = engine();
		const dir = agentDir({ xai: { type: "oauth", access: "xai-token" } });
		expect(await report(dir, false, omo)).toBe("계정 사용량\n· default (xai): 7d 남음 100% (초기화 10/19 00:00)");
		expect(omo.calls).toEqual([]);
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
