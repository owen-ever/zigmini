import { strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as VersionModule from "../../src/version.ts";
import type * as UsageModule from "../../src/usage.ts";
import type * as CompactModule from "../../src/compact.ts";
import type * as ServerTextModule from "../../src/server-text.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export interface Modules {
	readonly version: typeof VersionModule;
	readonly usage: typeof UsageModule;
	readonly compact: typeof CompactModule;
	readonly text: typeof ServerTextModule;
}

const facts: VersionModule.VersionFacts = {
	gateway: { version: "1.2.3", build: "abc123" },
	omo: { install: "5.1.10-zgw", omo: "5.1.10", engine: "2026.10.1" },
	omoStatus: "ready",
	pin: { omo: "5.1.10", senpi: "2026.10.1" },
	latest: { version: "5.1.11" },
};

function rows(detail: string): UsageModule.UsageRow[] {
	return [
	{ provider: "xai", slot: "default", pinned: true, status: "ok", windows: [{ label: "7d", remaining: 70, resetsAt: null, seconds: null, model: null }] },
	{ provider: "google", slot: "other", pinned: false, status: "failed", detail, windows: [] },
	{ provider: "claude", slot: "old", pinned: false, status: "expired", windows: [] },
	{ provider: "unknown", slot: "unsupported", pinned: false, status: "unsupported", windows: [] },
	];
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "version-reply-names-the-engine-and-the-omo-below-it-in-both-languages", run: ({ version, text }) => {
		const own: VersionModule.VersionFacts = { ...facts, omo: { install: "0.0.1-beta", omo: "5.1.10", engine: null }, pin: { version: "0.0.1-beta", omo: "5.1.10" }, latest: { version: "5.1.10" } };
		const lines = (reported: VersionModule.VersionFacts) => version.formatVersionReport(reported).split("\n").slice(2).join("\n");
		try {
			text.setServerLanguage(() => "en");
			strictEqual(lines(own), "· Engine: 0.0.1-beta, based on OMO 5.1.10 · Repository-pinned engine 0.0.1-beta / OMO 5.1.10\n· Latest engine: 5.1.10 (npm omo-ai)");
			strictEqual(lines({ ...own, omo: { install: "0.0.1-beta", omo: null, engine: null } }).includes("Update available"), false);
			text.setServerLanguage(() => "ko");
			strictEqual(lines({ ...own, latest: { version: "5.1.11" } }), "· 엔진: 0.0.1-beta, OMO 5.1.10 기반 · 저장소 고정 엔진 0.0.1-beta / OMO 5.1.10\n· 최신 엔진: 5.1.11 (npm omo-ai)\n"
				+ "업데이트 가능: 5.1.10 → 5.1.11 (자동으로 업데이트하지 않습니다)");
		} finally {
			text.setServerLanguage(() => "en");
		}
	} },
	{ name: "version-reply-and-command-description-follow-language", run: async ({ version, text }) => {
		try {
			text.setServerLanguage(() => "en");
			strictEqual(version.formatVersionReport(facts), [
				"Version information",
				"· Gateway: 1.2.3 (Build commit abc123)",
				"· Engine: 5.1.10-zgw (senpi 2026.10.1) · Repository-pinned engine 5.1.10 / senpi 2026.10.1",
				"· Latest engine: 5.1.11 (npm omo-ai)",
				"Update available: 5.1.10-zgw → 5.1.11 (will not update automatically)",
			].join("\n"));
			strictEqual(version.formatVersionReport({ ...facts, latest: { version: "5.1.10" } }).includes("Update available"), false);
			strictEqual(version.VERSION_COMMAND.description, "View gateway and engine versions (answered by the gateway)");
			text.setServerLanguage(() => "ko");
			strictEqual(version.formatVersionReport(facts), [
				"버전 정보",
				"· 게이트웨이: 1.2.3 (빌드 커밋 abc123)",
				"· 엔진: 5.1.10-zgw (senpi 2026.10.1) · 저장소 고정 엔진 5.1.10 / senpi 2026.10.1",
				"· 최신 엔진: 5.1.11 (npm omo-ai)",
				"업데이트 가능: 5.1.10-zgw → 5.1.11 (자동으로 업데이트하지 않습니다)",
			].join("\n"));
			strictEqual(version.formatVersionReport({ ...facts, latest: { version: "5.1.10" } }).includes("업데이트 가능"), false);
			strictEqual(version.VERSION_COMMAND.description, "게이트웨이·엔진 버전 보기 (게이트웨이가 바로 답함)");
			const readLookupErrors = () => Promise.all([
				new version.LatestOmoLookup({ fetch: (async () => new Response("", { status: 503 })) as unknown as typeof fetch }).get(),
				new version.LatestOmoLookup({ fetch: (async () => Response.json({})) as unknown as typeof fetch }).get(),
				new version.LatestOmoLookup({ fetch: (async () => { throw new DOMException("timeout", "TimeoutError"); }) as unknown as typeof fetch }).get(),
				new version.LatestOmoLookup({ fetch: (async () => { throw new TypeError("network"); }) as unknown as typeof fetch }).get(),
			]);
			strictEqual(JSON.stringify(await readLookupErrors()), JSON.stringify([
				{ error: "npm 레지스트리 HTTP 503" },
				{ error: "npm 레지스트리 응답에 버전이 없음" },
				{ error: "시간 초과 (3초)" },
				{ error: "레지스트리 요청 실패" },
			]));
			text.setServerLanguage(() => "en");
			strictEqual(JSON.stringify(await readLookupErrors()), JSON.stringify([
				{ error: "npm registry HTTP 503" },
				{ error: "Version missing from npm registry response" },
				{ error: "Timed out (3 seconds)" },
				{ error: "Registry request failed" },
			]));
		} finally {
			text.setServerLanguage(() => "en");
		}
	} },
	{ name: "usage-reply-unavailable-text-and-command-description-follow-language", run: async ({ usage, text }) => {
		try {
			text.setServerLanguage(() => "en");
			strictEqual(usage.formatUsageReport(rows("No token")), [
				"Account usage",
				"· default (xai) [pinned]: 7d remaining 70%",
				"· other (google): Lookup failed (No token)",
				"· old (claude): Token expired (the engine will refresh it on next use)",
				"· unsupported (unknown): Usage API unavailable",
			].join("\n"));
			strictEqual(usage.formatUsageReport([]), "Account usage\nNo signed-in model accounts.");
			// Improvement 1061: only a row that says so promises the limit after a new sign-in.
			const notShared = { provider: "chatgpt-subscription", slot: "default", pinned: false, status: "notShared", windows: [] } as const;
			strictEqual([{ ...notShared, signInAgain: true as const }, notShared].map((row) => usage.formatUsageReport([row]).includes("Sign in to this account again")).join(), "true,false");
			strictEqual(usage.formatUsageReport([{ provider: "xai", slot: "default", pinned: false, status: "ok", windows: [{ label: "기간", remaining: 100, resetsAt: null, seconds: null, model: null }] }]), "Account usage\n· default (xai): Period remaining 100%");
			strictEqual(usage.USAGE_COMMAND.description, "View usage for signed-in model accounts (answered by the gateway)");
			strictEqual((await usage.collectUsage({ "anthropic-subscription": {} }, null, 0))[0]?.detail, "No token");
			strictEqual(await usage.createUsageReport(new usage.UsageReader({ dir: "", inContainer: true }))(), "Account usage\nUnavailable in this run mode (use after migration)");
			text.setServerLanguage(() => "ko");
			strictEqual(usage.formatUsageReport(rows("토큰 없음")), [
				"계정 사용량",
				"· default (xai) [고정]: 7d 남음 70%",
				"· other (google): 조회 실패 (토큰 없음)",
				"· old (claude): 토큰 만료 (엔진이 다음 사용 때 갱신)",
				"· unsupported (unknown): 사용량 API 없음",
			].join("\n"));
			strictEqual(usage.formatUsageReport([]), "계정 사용량\n로그인한 모델 계정이 없습니다.");
			strictEqual(usage.formatUsageReport([{ provider: "xai", slot: "default", pinned: false, status: "ok", windows: [{ label: "기간", remaining: 100, resetsAt: null, seconds: null, model: null }] }]), "계정 사용량\n· default (xai): 기간 남음 100%");
			strictEqual(usage.USAGE_COMMAND.description, "로그인한 모델 계정 사용량 보기 (게이트웨이가 바로 답함)");
			strictEqual(usage.USAGE_UNAVAILABLE.en, "Unavailable in this run mode (use after migration)");
			strictEqual(usage.USAGE_UNAVAILABLE.ko, "이 실행 방식에서는 쓸 수 없습니다(이전 뒤 사용)");
			strictEqual(await usage.createUsageReport(new usage.UsageReader({ dir: "", inContainer: true }))(), "계정 사용량\n이 실행 방식에서는 쓸 수 없습니다(이전 뒤 사용)");
			strictEqual((await usage.collectUsage({ "anthropic-subscription": {} }, null, 0))[0]?.detail, "토큰 없음");
			const readUsageErrors = () => Promise.all([
				usage.collectUsage({ xai: { access: "token" } }, null, 0, { endpoints: { claude: "x", codex: "x", xai: "x", kimi: "x" }, fetch: (async () => new Response("", { status: 503 })) as unknown as typeof fetch }),
				usage.collectUsage({ xai: { access: "token" } }, null, 0, { endpoints: { claude: "x", codex: "x", xai: "x", kimi: "x" }, fetch: (async () => Response.json({})) as unknown as typeof fetch }),
				usage.collectUsage({ xai: { access: "token" } }, null, 0, { endpoints: { claude: "x", codex: "x", xai: "x", kimi: "x" }, fetch: (async () => { throw new DOMException("timeout", "TimeoutError"); }) as unknown as typeof fetch }),
				usage.collectUsage({ xai: { access: "token" } }, null, 0, { endpoints: { claude: "x", codex: "x", xai: "x", kimi: "x" }, fetch: (async () => { throw new TypeError("network"); }) as unknown as typeof fetch }),
			]);
			strictEqual(JSON.stringify((await readUsageErrors()).map(([row]) => row?.detail)), JSON.stringify(["HTTP 503", "응답에 사용량 없음", "시간 초과", "연결 실패"]));
			text.setServerLanguage(() => "en");
			strictEqual(JSON.stringify((await readUsageErrors()).map(([row]) => row?.detail)), JSON.stringify(["HTTP 503", "No usage in response", "Timed out", "Connection failed"]));
		} finally {
			text.setServerLanguage(() => "en");
		}
	} },
	{ name: "compact-command-description-follows-language", run: ({ compact, text }) => {
		try {
			text.setServerLanguage(() => "en");
			strictEqual(compact.COMPACT_COMMAND.description, "Summarize the conversation, e.g. /compact focus on decisions (sent directly to the engine by the gateway)");
			text.setServerLanguage(() => "ko");
			strictEqual(compact.COMPACT_COMMAND.description, "대화 요약(압축)하기, 예: /compact 결정 사항 위주로 (게이트웨이가 엔진에 바로 요청함)");
		} finally {
			text.setServerLanguage(() => "en");
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/version.ts", anchor: "export function formatVersionReport(" },
	{ file: "src/version.ts", anchor: "export const VERSION_COMMAND" },
	{ file: "src/usage.ts", anchor: "export function formatUsageReport(" },
	{ file: "src/usage.ts", anchor: "export const USAGE_COMMAND" },
	{ file: "src/compact.ts", anchor: "export const COMPACT_COMMAND" },
];

export const load = async (src: string): Promise<Modules> => ({
	version: await import(join(src, "version.ts")),
	usage: await import(join(src, "usage.ts")),
	compact: await import(join(src, "compact.ts")),
	text: await import(join(src, "server-text.ts")),
}) as Modules;
