import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ServerText from "../../src/server-text.ts";
import type * as UsageModule from "../../src/usage.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 763: chatgpt.com refuses the token of an account signed in with "Continue with ChatGPT" (auth.json `route: "siwc"`), so
// `/usage` must not ask there and must say where the person finds the limit. The fake server answers as the public reports say
// chatgpt.com does: a legacy token gets the usage, a siwc token gets 401. Tokens and accounts are made up.
export interface Modules {
	readonly usage: typeof UsageModule;
	readonly setServerLanguage: typeof ServerText.setServerLanguage;
}

const NOW = Date.parse("2026-12-24T02:00:00Z");
const PROVIDER = "chatgpt-subscription";
const USAGE_PAGE = "https://chatgpt.com/settings/usage";
const ENDPOINTS = { claude: "fake://claude", codex: "fake://codex", xai: "fake://xai", kimi: "fake://kimi" };
const WINDOW = { label: "30d", remaining: 71, resetsAt: Date.parse("2027-01-04T00:00:00Z"), seconds: 2_592_000, model: null };

function jwt(claims: object): string {
	return ["x", Buffer.from(JSON.stringify(claims)).toString("base64url"), "y"].join(".");
}
const LEGACY = jwt({ "https://api.openai.com/auth": { chatgpt_account_id: "fake-legacy-account" } });
const OTHER_LEGACY = jwt({ "https://api.openai.com/auth": { chatgpt_account_id: "fake-other-account" } });
const SIWC = jwt({ aud: "https://api.openai.com/v1", scope: "chatgpt.tokens.use.direct" });

const legacy = (access = LEGACY) => ({ type: "oauth", access, refresh: "fake", expires: NOW + 3_600_000 });
const siwc = (expires = NOW + 3_600_000) => ({ type: "oauth", access: SIWC, refresh: "fake", expires, route: "siwc", clientId: "fake-client", subject: "fake-subject" });

interface Request { readonly url: string; readonly token: string | undefined; readonly account: string | undefined }

function server(limited: readonly string[] = []) {
	const requests: Request[] = [];
	const impl = (async (url: string, init: RequestInit) => {
		const headers = init.headers as Record<string, string>;
		const token = headers.Authorization?.replace("Bearer ", "");
		requests.push({ url, token, account: headers["ChatGPT-Account-Id"] });
		if (token === SIWC) return Response.json({ error: { code: "no_matching_rule" } }, { status: 401 });
		if (token !== undefined && limited.includes(token)) return new Response(null, { status: 429 });
		return Response.json({ rate_limit: { primary_window: { used_percent: 29, limit_window_seconds: 2_592_000, reset_at: WINDOW.resetsAt / 1000 } } });
	}) as unknown as typeof fetch;
	return { fetch: impl, requests };
}

/** The whole `/usage` answer for an agent folder with this auth.json, without its title line. */
async function answer({ usage }: Modules, auth: object, fetchFake: typeof fetch): Promise<string[]> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-763-usage-"));
	try {
		writeFileSync(join(dir, "auth.json"), JSON.stringify(auth));
		const report = usage.createUsageReport(new usage.UsageReader({ dir, inContainer: false, fetch: fetchFake, endpoints: ENDPOINTS, now: () => NOW }), "UTC");
		return (await report()).split("\n").slice(1);
	} finally { rmSync(dir, { recursive: true, force: true }); }
}

/** What fails on the code with bug 763. */
export const BUG_GUARDS: readonly Guard<Modules>[] = [
	{ name: "an account signed in with Continue with ChatGPT is not asked at chatgpt.com, alone or beside a legacy account", run: async ({ usage }) => {
		const single = server();
		await usage.collectUsage({ [PROVIDER]: siwc() }, null, NOW, { fetch: single.fetch, endpoints: ENDPOINTS });
		deepStrictEqual(single.requests, [], "requests for one siwc account");
		const pool = server();
		await usage.collectUsage({ [PROVIDER]: { ...legacy(), accounts: [{ name: "default", ...legacy() }, { name: "login-2", ...siwc() }] } }, null, NOW, { fetch: pool.fetch, endpoints: ENDPOINTS });
		deepStrictEqual(pool.requests.map((request) => request.token === LEGACY ? "legacy" : "siwc"), ["legacy"], "requests for a pool of both");
	} },
	{ name: "its row is no failed lookup and points to the usage page of the ChatGPT settings, in English and Korean", run: async (m) => {
		const texts: string[] = [];
		try {
			for (const language of ["en", "ko"] as const) {
				m.setServerLanguage(() => language);
				const { fetch } = server();
				const [line = ""] = await answer(m, { [PROVIDER]: siwc() }, fetch);
				ok(line.includes(USAGE_PAGE), `${language}: the row names the usage page, got: ${line}`);
				ok(!line.includes("401"), `${language}: the row is no failed lookup, got: ${line}`);
				strictEqual(/[가-힣]/.test(line), language === "ko", `${language}: the row is in this language, got: ${line}`);
				texts.push(line);
			}
		} finally { m.setServerLanguage(() => "en"); }
		notStrictEqual(texts[0], texts[1]);
	} },
	{ name: "an expired token changes nothing for it: waiting for a renewal would not bring the limit", run: async (m) => {
		const { fetch, requests } = server();
		const live = await answer(m, { [PROVIDER]: siwc() }, fetch);
		const expired = await answer(m, { [PROVIDER]: siwc(NOW - 1) }, fetch);
		deepStrictEqual(expired, live);
		deepStrictEqual(requests, []);
	} },
	{ name: "a rate-limited lookup after another account signed in to the slot does not show the account before it", run: async ({ usage }) => {
		const { fetch } = server([OTHER_LEGACY]);
		const last = new Map<string, UsageModule.SeenWindows>();
		const collect = (token: string) => usage.collectUsage({ [PROVIDER]: legacy(token) }, null, NOW, { fetch, endpoints: ENDPOINTS }, last);
		deepStrictEqual((await collect(LEGACY))[0]?.windows, [WINDOW]);
		deepStrictEqual((await collect(OTHER_LEGACY))[0]?.windows, [], "windows of the account before");
	} },
	{ name: "another member of the same Team workspace in the slot is another account, whichever claim names the member", run: async ({ usage }) => {
		for (const claim of ["chatgpt_account_user_id", "chatgpt_user_id", "user_id"]) {
			const member = (name: string) => jwt({ "https://api.openai.com/auth": { chatgpt_account_id: "fake-workspace", [claim]: name } });
			const { fetch } = server([member("fake-member-2")]);
			const last = new Map<string, UsageModule.SeenWindows>();
			const collect = (token: string) => usage.collectUsage({ [PROVIDER]: legacy(token) }, null, NOW, { fetch, endpoints: ENDPOINTS }, last);
			deepStrictEqual((await collect(member("fake-member-1")))[0]?.windows, [WINDOW], claim);
			deepStrictEqual((await collect(member("fake-member-2")))[0]?.windows, [], claim);
		}
	} },
	{ name: "another Claude account in the slot does not show the account before it", run: async ({ usage }) => {
		let status = 200;
		const fetch = (async () => Response.json({ five_hour: { utilization: 29 } }, { status })) as unknown as typeof globalThis.fetch;
		const last = new Map<string, UsageModule.SeenWindows>();
		const collect = (digit: string) => usage.collectUsage(
			{ "anthropic-subscription": { accounts: [{ name: "default", store: "claude-cli", dirId: digit.repeat(32) }] } }, null, NOW,
			{ fetch, endpoints: ENDPOINTS, dir: "/tmp/zgw-agent", platform: "darwin", keychain: async () => JSON.stringify({ claudeAiOauth: { accessToken: "fake" } }) }, last);
		await collect("a");
		status = 429;
		deepStrictEqual((await collect("b"))[0]?.windows, []);
		deepStrictEqual((await collect("a"))[0]?.windows, [{ label: "5h", remaining: 71, resetsAt: null, seconds: 18_000, model: null }], "its own windows");
	} },
];

/** What must stay as it is. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a legacy account is still asked with its account id and shows its limit", run: async (m) => {
		for (const route of [undefined, "codex"]) {
			const { fetch, requests } = server();
			const auth = { [PROVIDER]: { ...legacy(), ...(route === undefined ? {} : { route }) } };
			const rows = await m.usage.collectUsage(auth, null, NOW, { fetch, endpoints: ENDPOINTS });
			deepStrictEqual(rows, [{ provider: PROVIDER, slot: "default", pinned: false, status: "ok", windows: [WINDOW] }]);
			deepStrictEqual(requests, [{ url: ENDPOINTS.codex, token: LEGACY, account: "fake-legacy-account" }]);
		}
	} },
	{ name: "a rate-limited lookup of the same account still shows its last limit", run: async ({ usage }) => {
		const limited: string[] = [];
		const { fetch } = server(limited);
		const last = new Map<string, UsageModule.SeenWindows>();
		const collect = () => usage.collectUsage({ [PROVIDER]: legacy() }, null, NOW, { fetch, endpoints: ENDPOINTS }, last);
		await collect();
		limited.push(LEGACY);
		const [row] = await collect();
		deepStrictEqual([row?.status, row?.windows], ["limited", [WINDOW]]);
	} },
	{ name: "a renewed token of the same account still shows its last limit", run: async ({ usage }) => {
		const renewed = jwt({ jti: 2, "https://api.openai.com/auth": { chatgpt_account_id: "fake-legacy-account" } });
		const { fetch } = server([renewed]);
		const last = new Map<string, UsageModule.SeenWindows>();
		const collect = (token: string) => usage.collectUsage({ [PROVIDER]: legacy(token) }, null, NOW, { fetch, endpoints: ENDPOINTS }, last);
		await collect(LEGACY);
		deepStrictEqual((await collect(renewed))[0]?.windows, [WINDOW]);
	} },
	{ name: "a signed-out Continue with ChatGPT account says that it has no token", run: async ({ usage }) => {
		const { access: _access, ...signedOut } = siwc();
		const [row] = await usage.collectUsage({ [PROVIDER]: signedOut }, null, NOW, { fetch: server().fetch, endpoints: ENDPOINTS });
		strictEqual(row?.status, "failed");
	} },
	{ name: "improvement 1061: a new sign-in is said to bring its limit, except for an account that needs this sign-in", run: async ({ usage }) => {
		for (const [staysNewer, again] of [[undefined, true], [() => false, true], [(clientId: string | null) => clientId === "fake-client", undefined]] as const) {
			const [row] = await usage.collectUsage({ [PROVIDER]: siwc() }, null, NOW, { fetch: server().fetch, endpoints: ENDPOINTS, ...(staysNewer === undefined ? {} : { staysNewer }) });
			deepStrictEqual([row?.status, row?.signInAgain], ["notShared", again], String(staysNewer));
		}
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [...BUG_GUARDS, ...KEPT_GUARDS];

const line = (anchor: string, lines = 1): MutationRegion => ({ file: "src/usage.ts", anchor, lines });
/** The lines bug 763 changed; usage-command.guards.ts watches the functions around them. Since improvement 1061 the row has the words of notSharedAgain. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	line("	notSharedAgain: {", 3),
	{ file: "src/usage.ts", anchor: "function jwtClaims(" },
	{ file: "src/usage.ts", anchor: "function jwtAccountId(" },
	{ file: "src/usage.ts", anchor: "function ownerOf(" },
	line("				siwc: account.route"),
	line("	if (account.siwc && "),
	line("		const owned = "),
	line("last.set(owned"),
	line("last.get(owned)"),
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "text-without-address", pattern: /https:\/\/chatgpt\.com\/settings\/usage/g, replace: () => "https://chatgpt.com" },
	{ name: "owner-dropped", pattern: /ownerOf\(account\)/g, replace: () => '""' },
	{ name: "remembered-by-slot", pattern: /last\.([sg]et)\(owned/g, replace: (match) => match.replace("owned", "key") },
	{ name: "claude-owner-dropped", pattern: /return credential\.cliDir/g, replace: () => 'return ""' },
	{ name: "member-dropped", pattern: /\$\{member\}/g, replace: () => "" },
	{ name: "workspace-dropped", pattern: /\$\{jwtAccountId\(token, accountId\)\}/g, replace: () => "" },
	{ name: "claim-dropped", pattern: /text\(auth\?\.\w+\)/g, replace: () => "null" },
	{ name: "whole-token-is-the-owner", pattern: /jwtAccountId\(token, accountId\)/g, replace: () => "token" },
];

/** The modules of one src/ tree; a mutant tree has its own server-text module. */
export const load = async (src: string, _root: string): Promise<Modules> => {
	const { setServerLanguage } = await import(join(src, "server-text.ts")) as typeof ServerText;
	return { usage: await import(join(src, "usage.ts")) as typeof UsageModule, setServerLanguage };
};
