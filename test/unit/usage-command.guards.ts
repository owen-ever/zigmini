import { deepStrictEqual, ok } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
const XAI_WINDOW = { label: "7d", remaining: 70, resetsAt: Date.parse("2026-10-19T00:00:00Z") };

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

function jwt(claims: object): string {
	return `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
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
	{ name: "provider-headers", run: async ({ usage }) => {
		const { fetch, calls } = fake(() => Response.json({}));
		const codex = jwt({ chatgpt_account_id: "acct-1" });
		await usage.collectUsage({
			"anthropic-subscription": { access: "claude-token" },
			"chatgpt-subscription": { access: codex, accountId: "ignored" },
			"openai-codex": { access: "plain", accountId: "acct-2" },
			"chatgpt-subscription-x": null,
			"claude-sdk-oauth": { access: "plain" },
		}, null, NOW, { fetch, endpoints: ENDPOINTS });
		deepStrictEqual(calls, [
			{ url: "fake://claude", headers: { Authorization: "Bearer claude-token", "User-Agent": "zigmini-gateway", "anthropic-beta": "oauth-2025-04-20" } },
			{ url: "fake://codex", headers: { Authorization: `Bearer ${codex}`, "User-Agent": "zigmini-gateway", "ChatGPT-Account-Id": "acct-1" } },
			{ url: "fake://codex", headers: { Authorization: "Bearer plain", "User-Agent": "zigmini-gateway", "ChatGPT-Account-Id": "acct-2" } },
			{ url: "fake://claude", headers: { Authorization: "Bearer plain", "User-Agent": "zigmini-gateway", "anthropic-beta": "oauth-2025-04-20" } },
		]);
		const bare = fake(() => Response.json({}));
		await usage.collectUsage({ "openai-codex": { access: "plain" } }, null, NOW, { fetch: bare.fetch, endpoints: ENDPOINTS });
		deepStrictEqual(bare.calls[0]?.headers, { Authorization: "Bearer plain", "User-Agent": "zigmini-gateway" });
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
			xai: { lanes: { one: { slots: { a: { lastSuccessAt: 200 }, b: { lastSuccessAt: 0 } } }, two: { slots: { a: { lastSuccessAt: 100 }, c: "x" } }, three: null } },
			kimi: null,
		} };
		const rows = await usage.collectUsage({ xai: { accounts: [{ name: "a", access: "t" }, { name: "b", access: "t" }] } }, pool, NOW, { fetch, endpoints: ENDPOINTS });
		deepStrictEqual(rows.map((row) => row.lastUsedAt), [200, undefined]);
	} },
	{ name: "codex-windows-by-length-and-reset", run: async ({ usage }) => {
		const bodies = [
			{ rate_limit: {
				primary_window: { used_percent: 10, limit_window_seconds: 604_800, reset_at: 1_000 },
				secondary_window: { used_percent: 20, limit_window_seconds: 18_000, reset_after_seconds: 60, reset_at: null },
			} },
			{ rate_limit: { primary_window: { used_percent: 50 }, secondary_window: { used_percent: 0, limit_window_seconds: 3_600 } } },
		];
		const results: unknown[] = [];
		for (const body of bodies) {
			const { fetch } = fake(() => Response.json(body));
			const [row] = await usage.collectUsage({ "chatgpt-subscription": { access: "t" } }, null, NOW, { fetch, endpoints: ENDPOINTS });
			results.push(row?.windows);
		}
		deepStrictEqual(results, [
			[{ label: "5h", remaining: 80, resetsAt: NOW + 60_000 }, { label: "7d", remaining: 90, resetsAt: 1_000_000 }],
			[{ label: "1h", remaining: 100, resetsAt: null }],
		]);
	} },
	{ name: "report-lines", run: ({ usage }) => {
		const text = usage.formatUsageReport([
			{ provider: "xai", slot: "a", pinned: true, status: "ok", windows: [{ label: "5h", remaining: 7, resetsAt: Date.parse("2026-10-15T10:05:00Z") }, { label: "7d", remaining: 0, resetsAt: null }], lastUsedAt: Date.parse("2026-10-15T08:00:00Z") },
			{ provider: "xai", slot: "b", pinned: false, status: "failed", detail: "HTTP 503", windows: [] },
			{ provider: "xai", slot: "c", pinned: false, status: "failed", windows: [] },
			{ provider: "openai-codex", slot: "d", pinned: false, status: "expired", windows: [] },
			{ provider: "google", slot: "default", pinned: false, status: "unsupported", windows: [] },
		], "UTC");
		deepStrictEqual(text.split("\n"), [
			"계정 사용량",
			"· a (xai) [고정]: 5h 남음 7% (초기화 10/15 10:05) · 7d 남음 0% · 최근 사용 10/15 08:00",
			"· b (xai): 조회 실패 (HTTP 503)",
			"· c (xai): 조회 실패 (알 수 없음)",
			"· d (openai-codex): 토큰 만료 (엔진이 다음 사용 때 갱신)",
			"· default (google): 사용량 API 없음",
		]);
		deepStrictEqual(usage.formatUsageReport([]), "계정 사용량\n로그인한 모델 계정이 없습니다.");
	} },
	{ name: "report-modes-read-the-agent-folder", run: async ({ usage }) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-usage-guard-"));
		try {
			setServerLanguage(() => "ko");
			const { fetch } = fake();
			const run = (inContainer: boolean, folder = dir) => usage.createUsageReport({ dir: folder, inContainer, fetch, endpoints: ENDPOINTS, now: () => NOW, timeZone: "UTC" })();
			ok((await run(false)).includes("auth.json 없음"));
			writeFileSync(join(dir, "auth.json"), "{");
			ok((await run(false)).includes("JSON 형식 오류"));
			writeFileSync(join(dir, "auth.json"), JSON.stringify({ xai: { access: "t" } }));
			deepStrictEqual(await run(false), "계정 사용량\n· default (xai): 7d 남음 70% (초기화 10/19 00:00)");
			deepStrictEqual(await run(true), "계정 사용량\n이 실행 방식에서는 쓸 수 없습니다(이전 뒤 사용)");
			writeFileSync(join(dir, "credential-pool-state.json"), JSON.stringify({ providers: { xai: { lanes: { l: { slots: { default: { lastSuccessAt: NOW } } } } } } }));
			deepStrictEqual(await run(false), "계정 사용량\n· default (xai): 7d 남음 70% (초기화 10/19 00:00) · 최근 사용 10/15 09:00");
		} finally {
			setServerLanguage(() => "en");
			rmSync(dir, { recursive: true, force: true });
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/usage.ts", anchor: "function readAccounts(" },
	{ file: "src/usage.ts", anchor: "function lastUsed(" },
	{ file: "src/usage.ts", anchor: "function codexWindows(" },
	{ file: "src/usage.ts", anchor: "function headersFor(" },
	{ file: "src/usage.ts", anchor: "async function lookup(" },
	{ file: "src/usage.ts", anchor: "export async function collectUsage(" },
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
