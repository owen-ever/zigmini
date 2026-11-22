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

const ENDPOINTS = { xai: "fake://xai", kimi: "fake://kimi" };
const READ = "2026-10-15T08:55:00.000Z";

function limits(windows: unknown, extra: Record<string, unknown> = {}) {
	return { data: { accounts: [{ provider: "chatgpt-subscription", account: "default", reportedAt: READ, windows, ...extra }] } };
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
	{ name: "direct-headers-and-engine-accounts-never-fetch", run: async ({ usage }) => {
		const XAI = "xai-token";
		const KIMI = "kimi-token";
		const { fetch, calls } = fake(() => Response.json({}));
		const rows = await usage.collectUsage({
			"anthropic-subscription": { access: "claude-token" },
			"chatgpt-subscription": { access: "codex-token", expires: NOW },
			"openai-codex": { access: "plain" },
			"chatgpt-subscription-x": null,
			"claude-sdk-oauth": { access: "plain" },
			xai: { access: XAI },
			"kimi-coding": { access: KIMI },
		}, null, NOW, { fetch, endpoints: ENDPOINTS, limits: { data: { accounts: [] } } });
		deepStrictEqual(calls, [
			{ url: "fake://xai", headers: { Authorization: `Bearer ${XAI}`, "User-Agent": "zigmini-gateway" } },
			{ url: "fake://kimi", headers: { Authorization: `Bearer ${KIMI}`, "User-Agent": "zigmini-gateway" } },
		]);
		deepStrictEqual(rows.slice(0, 4).map((row) => [row.provider, row.status, row.detail]), [
			["anthropic-subscription", "failed", "엔진에 아직 값 없음"], ["chatgpt-subscription", "failed", "엔진에 아직 값 없음"],
			["openai-codex", "failed", "엔진에 아직 값 없음"], ["claude-sdk-oauth", "failed", "엔진에 아직 값 없음"],
		]);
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
			xai: { lanes: { one: { slots: { a: { lastSuccessAt: 200 }, b: { lastSuccessAt: 0 }, d: { lastSuccessAt: 1 } } }, two: { slots: { a: { lastSuccessAt: 100 }, c: "x" } }, three: null } },
			kimi: null,
		} };
		const rows = await usage.collectUsage({ xai: { accounts: [{ name: "a", access: "t" }, { name: "b", access: "t" }, { name: "d", access: "t" }] } }, pool, NOW, { fetch, endpoints: ENDPOINTS });
		deepStrictEqual(rows.map((row) => row.lastUsedAt), [200, undefined, 1]);
	} },
	{ name: "engine-windows-clamp-round-reset-boundary-and-errors", run: async ({ usage }) => {
		const at = (ms: number) => new Date(ms).toISOString();
		const one = async (data: unknown) => (await usage.collectUsage({ "chatgpt-subscription": { access: "unused" } }, null, NOW, { limits: data as never }))[0];
		deepStrictEqual(await one(limits([
			{ label: "over", usedPercent: 150, resetsAt: at(NOW + 1) }, { label: "under", usedPercent: -5, resetsAt: null },
			{ label: "low", usedPercent: 0.4 }, { label: "half", usedPercent: 99.5, resetsAt: at(NOW) }, { label: "", usedPercent: 1 },
			{ label: "text", usedPercent: "10" }, { label: "inf", usedPercent: Infinity }, null,
		])), { provider: "chatgpt-subscription", slot: "default", pinned: false, status: "ok", readAt: Date.parse(READ), windows: [
			{ label: "over", remaining: 0, resetsAt: NOW + 1 }, { label: "under", remaining: 100, resetsAt: null },
			{ label: "low", remaining: 100, resetsAt: null }, { label: "half", remaining: 0, resetsAt: NOW, resetPassed: true },
		] });
		deepStrictEqual(await one(limits([{ label: "7d", usedPercent: 10 }], { error: "rate limited", reportedAt: "bad" })),
			{ provider: "chatgpt-subscription", slot: "default", pinned: false, status: "ok", windows: [{ label: "7d", remaining: 90, resetsAt: null }], engineError: "rate limited" });
		deepStrictEqual(await one(limits([], { error: "HTTP 500" })), { provider: "chatgpt-subscription", slot: "default", pinned: false, status: "failed", detail: "HTTP 500", windows: [], readAt: Date.parse(READ) });
		deepStrictEqual(await one(limits("x", { error: "", reportedAt: null })), { provider: "chatgpt-subscription", slot: "default", pinned: false, status: "failed", detail: "엔진에 아직 값 없음", windows: [] });
		deepStrictEqual((await one({ data: { accounts: [{ provider: "chatgpt-subscription", account: "other", windows: [{ label: "7d", usedPercent: 1 }] }, "junk"] } }))?.detail, "엔진에 아직 값 없음");
		deepStrictEqual((await one({ data: { accounts: [{ provider: "openai-codex", account: "default", windows: [{ label: "7d", usedPercent: 1 }] }] } }))?.detail, "엔진에 아직 값 없음");
		deepStrictEqual((await one({ data: null }))?.detail, "엔진에 아직 값 없음");
		deepStrictEqual((await one({ failed: "엔진 연결 상태 connecting" }))?.detail, "엔진 연결 상태 connecting");
		deepStrictEqual((await one(undefined))?.detail, "알 수 없음");
	} },
	{ name: "report-lines", run: ({ usage }) => {
		const text = usage.formatUsageReport([
			{ provider: "xai", slot: "a", pinned: true, status: "ok", windows: [{ label: "5h", remaining: 7, resetsAt: Date.parse("2026-10-15T10:05:00Z") }, { label: "7d", remaining: 0, resetsAt: null }], lastUsedAt: Date.parse("2026-10-15T08:00:00Z") },
			{ provider: "xai", slot: "b", pinned: false, status: "failed", detail: "HTTP 503", windows: [] },
			{ provider: "xai", slot: "c", pinned: false, status: "failed", windows: [] },
			{ provider: "openai-codex", slot: "d", pinned: false, status: "expired", windows: [] },
			{ provider: "google", slot: "default", pinned: false, status: "unsupported", windows: [] },
			{ provider: "p", slot: "e", pinned: false, status: "ok", windows: [{ label: "5h", remaining: 9, resetsAt: NOW, resetPassed: true }, { label: "기간", remaining: 3, resetsAt: null }], engineError: "rate limited", readAt: Date.parse(READ), lastUsedAt: NOW },
			{ provider: "p", slot: "f", pinned: false, status: "failed", detail: "HTTP 500", windows: [], readAt: Date.parse(READ) },
		], "UTC");
		deepStrictEqual(text.split("\n"), [
			"계정 사용량",
			"· a (xai) [고정]: 5h 남음 7% (초기화 10/15 10:05) · 7d 남음 0% · 최근 사용 10/15 08:00",
			"· b (xai): 조회 실패 (HTTP 503)",
			"· c (xai): 조회 실패 (알 수 없음)",
			"· d (openai-codex): 토큰 만료 (엔진이 다음 사용 때 갱신)",
			"· default (google): 사용량 API 없음",
			"· e (p): 5h 읽은 뒤 초기화됨 · 기간 남음 3% · 마지막 확인 실패 (rate limited) · 읽은 시각 10/15 08:55 · 최근 사용 10/15 09:00",
			"· f (p): 조회 실패 (HTTP 500) · 읽은 시각 10/15 08:55",
		]);
		deepStrictEqual(usage.formatUsageReport([]), "계정 사용량\n로그인한 모델 계정이 없습니다.");
	} },
	{ name: "report-modes-read-the-agent-folder", run: async ({ usage }) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-usage-guard-"));
		try {
			setServerLanguage(() => "ko");
			const { fetch } = fake();
			const asked: unknown[] = [];
			let status = "ready";
			const omo = { get currentStatus() { return status; }, command: async (...args: unknown[]) => { asked.push(args); return limits([{ label: "7d", usedPercent: 25 }]).data; } };
			const run = (inContainer: boolean, folder = dir) => usage.createUsageReport({ dir: folder, inContainer, fetch, endpoints: ENDPOINTS, omo: () => omo as never, now: () => NOW, timeZone: "UTC" })();
			ok((await run(false)).includes("auth.json 없음"));
			writeFileSync(join(dir, "auth.json"), "{");
			ok((await run(false)).includes("JSON 형식 오류"));
			writeFileSync(join(dir, "auth.json"), JSON.stringify({ xai: { access: "t" } }));
			deepStrictEqual(await run(false), "계정 사용량\n· default (xai): 7d 남음 70% (초기화 10/19 00:00)");
			deepStrictEqual(await run(true), "계정 사용량\n이 실행 방식에서는 쓸 수 없습니다(이전 뒤 사용)");
			writeFileSync(join(dir, "credential-pool-state.json"), JSON.stringify({ providers: { xai: { lanes: { l: { slots: { default: { lastSuccessAt: NOW } } } } } } }));
			deepStrictEqual(await run(false), "계정 사용량\n· default (xai): 7d 남음 70% (초기화 10/19 00:00) · 최근 사용 10/15 09:00");
			deepStrictEqual(asked, []);
			writeFileSync(join(dir, "auth.json"), JSON.stringify({ "chatgpt-subscription": { access: "unused" } }));
			deepStrictEqual(await run(false), "계정 사용량\n· default (chatgpt-subscription): 7d 남음 75% · 읽은 시각 10/15 08:55");
			deepStrictEqual(asked, [["get_subscription_limits", { observe: true }]]);
			status = "connecting";
			deepStrictEqual(await run(false), "계정 사용량\n· default (chatgpt-subscription): 조회 실패 (엔진 연결 상태 connecting)");
			status = "ready";
			const omoReady = omo;
			omoReady.command = async () => { throw new Error("boom"); };
			deepStrictEqual(await run(false), "계정 사용량\n· default (chatgpt-subscription): 조회 실패 (boom)");
			omoReady.command = async () => { throw "plain"; };
			deepStrictEqual(await run(false), "계정 사용량\n· default (chatgpt-subscription): 조회 실패 (plain)");
			deepStrictEqual(asked.length, 1);
		} finally {
			setServerLanguage(() => "en");
			rmSync(dir, { recursive: true, force: true });
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/usage.ts", anchor: "function readAccounts(" },
	{ file: "src/usage.ts", anchor: "function lastUsed(" },
	{ file: "src/usage.ts", anchor: "async function lookupDirect(" },
	{ file: "src/usage.ts", anchor: "function engineRow(" },
	{ file: "src/usage.ts", anchor: "export async function collectUsage(" },
	{ file: "src/usage.ts", anchor: "function describeWindow(" },
	{ file: "src/usage.ts", anchor: "export function formatUsageReport(" },
	{ file: "src/usage.ts", anchor: "async function engineLimits(" },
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
