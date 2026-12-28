import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 799: the engine keeps the tokens of ChatGPT (the older sign-in), xAI and Kimi accounts in auth.json and renewed them only for
// a request on the account. The limits of an account nobody used for a while were unread, as those of a Claude account (bug 796).
// The guards run the engine's own poller, auth.json store with its locks, token exchange of each provider and RPC answer. Only the
// providers' servers are fake: like the real ones they take a refresh token once, so a second exchange would end the sign-in.
const NAME = "saved-token-renewal";
const CORE = "packages/coding-agent/src/core";
const LIMITS = `${CORE}/subscription-limits`;
const FILES = {
	poller: `${LIMITS}/usage-poller.ts`, accounts: `${LIMITS}/usage-accounts.ts`, store: `${LIMITS}/limit-store.ts`,
	reads: "packages/coding-agent/src/modes/rpc/session-router-host-reads.ts",
} as const;
const AUTH_STORAGE = `${CORE}/auth-storage.ts`;
const CHATGPT = "chatgpt-subscription", XAI = "xai", KIMI = "kimi-coding";
const HOUR = 3_600_000;

interface Limits { readonly provider: string; readonly account: string; readonly windows: readonly { readonly usedPercent: number }[]; readonly error?: string }
interface Answer { readonly data: { readonly accounts: readonly Limits[]; readonly signInNeeded?: readonly string[] } }
export interface Modules {
	readonly tree: string;
	readonly start: (options: { agentDir: string; report: (line: string) => void }) => { stop(): void };
	readonly fill: (provider: string) => Promise<boolean>;
	readonly snapshot: () => readonly Limits[];
	readonly tokenExpired: string;
	readonly signInNeeded: string;
	readonly answerLimits: (command: { readonly type: "get_subscription_limits"; readonly look?: string }) => Promise<Answer>;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const placed = await importPlaced(source, Object.values(FILES));
	const from = <T>(file: keyof typeof FILES): T => placed[FILES[file]] as T;
	const poller = from<{ startSubscriptionUsagePolling: Modules["start"]; fillSubscriptionUsage: Modules["fill"] }>("poller");
	const store = from<{ subscriptionLimits: { snapshot(): readonly Limits[] }; TOKEN_EXPIRED: string }>("store");
	return {
		tree: source.tree,
		start: poller.startSubscriptionUsagePolling,
		fill: poller.fillSubscriptionUsage,
		snapshot: () => store.subscriptionLimits.snapshot(),
		tokenExpired: store.TOKEN_EXPIRED,
		signInNeeded: from<{ SIGN_IN_NEEDED: string }>("accounts").SIGN_IN_NEEDED,
		answerLimits: async (command) => from<{ answerSubscriptionLimits(command: object): Promise<Answer> }>("reads").answerSubscriptionLimits(command),
	};
}

/** A ChatGPT token names its account; a renewed one names the same account. */
const chatgptToken = (account: string, issue: string) =>
	["x", Buffer.from(JSON.stringify({ jti: issue, "https://api.openai.com/auth": { chatgpt_account_id: account } })).toString("base64url"), "y"].join(".");
const tokenOf = (provider: string, account: string, issue: string) => provider === CHATGPT ? chatgptToken(account, issue) : ["fake", provider, account, issue].join("-");
const refreshOf = (account: string, issue: string) => ["fake", "refresh", account, issue].join("-");

/** What the token address does with the next exchange. */
type Exchange = "renew" | "refuse" | "unavailable" | "offline";
const REFUSALS: Readonly<Record<string, { readonly status: number; readonly body: object }>> = {
	[CHATGPT]: { status: 401, body: { error: { code: "refresh_token_reused", message: "used before" } } },
	[XAI]: { status: 400, body: { error: "invalid_grant", error_description: "revoked" } },
	[KIMI]: { status: 401, body: { error: "invalid_grant" } },
};
interface Saved { readonly access: string; readonly refresh: string; readonly expires: number }
type Entry = Saved & { readonly accounts: readonly (Saved & { readonly name: string })[] };

interface Setup {
	readonly provider?: string;
	readonly expires?: number;
	readonly exchange?: Exchange;
	/** More fields of the saved account. */
	readonly fields?: object;
	/** The saved account as it stands, instead of an expired one. */
	readonly saved?: object;
	/** Runs while the token address answers. */
	readonly duringExchange?: (r: ReturnType<typeof parts>) => void;
}

async function rig(m: Modules, setup: Setup, run: (r: ReturnType<typeof parts>) => Promise<void>): Promise<void> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-799-engine-")));
	const realFetch = globalThis.fetch;
	const r = parts(m, dir, setup);
	globalThis.fetch = r.server as typeof fetch;
	try { await run(r); } finally {
		r.stop();
		globalThis.fetch = realFetch;
		rmSync(dir, { recursive: true, force: true });
	}
}

function parts(m: Modules, dir: string, setup: Setup) {
	const provider = setup.provider ?? CHATGPT;
	const name = `account-${randomBytes(4).toString("hex")}`;
	const authPath = join(dir, "auth.json");
	const save = (account: string, issue: string, expires: number) => {
		const saved: Saved = { access: tokenOf(provider, account, issue), refresh: refreshOf(account, issue), expires };
		writeFileSync(authPath, JSON.stringify({ [provider]: { type: "oauth", ...saved, ...setup.fields, accounts: [{ name, source: "login", ...saved, ...setup.fields }] } }));
	};
	save("one", "old", setup.expires ?? Date.now() - 50 * HOUR);
	if (setup.saved !== undefined) writeFileSync(authPath, JSON.stringify({ [provider]: { type: "oauth", access: "", refresh: "", expires: 0, accounts: [{ name, source: "login", ...setup.saved }] } }));
	const asked: string[] = [], reports: string[] = [];
	const token = { usable: refreshOf("one", "old"), exchanges: 0 };
	let polling: { stop(): void } | undefined;
	const r = {
		name, provider, authPath, asked, reports, token, exchange: setup.exchange ?? "renew" as Exchange,
		signIn: (account: string) => save(account, "own", Date.now() + 5 * HOUR),
		saved: (): Saved => (JSON.parse(readFileSync(authPath, "utf8")) as Record<string, Entry>)[provider]!.accounts.find((account) => account.name === name)!,
		/** The token address and the usage address of every provider; a request to any other address fails the guard. */
		server: async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
			const url = new URL(String(input));
			if (/\/(?:oauth2?|oauth)\/token$/.test(url.pathname)) {
				asked.push("token");
				token.exchanges++;
				if (r.exchange === "offline") throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("connect"), { code: "ECONNREFUSED" }) });
				if (r.exchange === "unavailable") return Response.json({ error: "down" }, { status: 503 });
				const sent = new URLSearchParams(String(init?.body)).get("refresh_token");
				if (r.exchange === "refuse" || sent !== token.usable) return Response.json(REFUSALS[provider]!.body, { status: REFUSALS[provider]!.status });
				token.usable = refreshOf("one", "new");
				setup.duringExchange?.(r);
				return Response.json({ access_token: tokenOf(provider, "one", "new"), refresh_token: token.usable, expires_in: 36_000, token_type: "Bearer", scope: "x" });
			}
			strictEqual(url.href, "https://chatgpt.com/backend-api/wham/usage", "only the token and the usage address are asked");
			const sent = new Headers(init?.headers).get("authorization")?.replace("Bearer ", "");
			asked.push(sent === tokenOf(CHATGPT, "one", "new") ? "usage, new token" : sent === tokenOf(CHATGPT, "one", "old") ? "usage, old token" : "usage, other account");
			return Response.json({ plan_type: "plus", rate_limit: { allowed: true, primary_window: { used_percent: 29, limit_window_seconds: 604_800, reset_at: Date.now() / 1000 + 90_000 } } });
		},
		begin(): void { polling = m.start({ agentDir: dir, report: (line) => reports.push(line) }); },
		async poll(): Promise<void> {
			r.begin();
			while (!(await m.fill(CHATGPT))) { /* the look is still under way */ }
		},
		look: async () => (await m.answerLimits({ type: "get_subscription_limits", look: provider })).data,
		stop: () => polling?.stop(),
		limits: () => m.snapshot().find((limits) => limits.account === name),
		used: () => r.limits()?.windows.map((window) => window.usedPercent) ?? [],
		/** The mark of the account whose limits the engine has kept for this slot. */
		readAs: () => Object.entries((JSON.parse(readFileSync(join(dir, "subscription-usage.json"), "utf8")) as { accounts: Record<string, { mark?: string }> }).accounts)
			.find(([key]) => key.endsWith(name))?.[1].mark,
	};
	return r;
}
const RENEWED = { access: tokenOf(CHATGPT, "one", "new"), refresh: refreshOf("one", "new") };
const tokens = ({ access, refresh }: Saved) => ({ access, refresh });
const noSecrets = (reports: readonly string[]) => ok(!/fake-|\.y\b/.test(reports.join("\n")), reports.join("\n"));

/** One engine process: finds the account expired, waits until every process has, and renews it. */
const PROCESS = `
const [auth, storage, server, provider, name] = process.argv.slice(1);
const real = globalThis.fetch;
const { AuthStorage } = await import(storage);
const store = AuthStorage.create(auth);
const stale = await store.read(provider);
await real(server + "/ready");
globalThis.fetch = (url, init) => real(server + "/token", { method: "POST", body: String(init.body) });
if (typeof store.renewAccount !== "function") process.exit(3);
await store.renewAccount(provider, name, stale);
const after = (await store.read(provider)).accounts.find((account) => account.name === name);
process.exit(after.expires > Date.now() ? 0 : 4);
`;

/** What fails on the engine with bug 799. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the engine renews the expired token of a ChatGPT account no request runs on, saves it, and reads the limits; no model is asked",
		run: (m) => rig(m, {}, async (r) => {
			await r.poll();
			deepStrictEqual({ used: r.used(), error: r.limits()?.error, asked: r.asked, saved: tokens(r.saved()), reports: r.reports },
				{ used: [29], error: undefined, asked: ["token", "usage, new token"], saved: RENEWED, reports: [] });
		}),
	},
	{
		name: "a look renews the expired token of an xAI and of a Kimi account and asks nothing else",
		run: async (m) => {
			for (const provider of [XAI, KIMI]) await rig(m, { provider }, async (r) => {
				r.begin();
				deepStrictEqual((await r.look()).signInNeeded, [], provider);
				const { access, refresh, expires } = r.saved();
				deepStrictEqual({ access, refresh, asked: r.asked, reports: r.reports }, { access: tokenOf(provider, "one", "new"), refresh: refreshOf("one", "new"), asked: ["token"], reports: [] }, provider);
				ok(expires > Date.now(), provider);
			});
		},
	},
	{
		name: "an account whose refresh token is refused is named as one that needs a new sign-in, on every provider",
		run: async (m) => {
			for (const provider of [CHATGPT, XAI, KIMI]) await rig(m, { provider, exchange: "refuse" }, async (r) => {
				r.begin();
				deepStrictEqual((await r.look()).signInNeeded, [r.name], provider);
				if (provider === CHATGPT) strictEqual(r.limits()?.error, m.signInNeeded);
				deepStrictEqual(r.asked, ["token"], provider);
				noSecrets(r.reports);
			});
		},
	},
	{
		name: "a token address that is down or out of reach is no refusal: the account keeps its sign-in, and the next look renews it",
		run: async (m) => {
			for (const exchange of ["unavailable", "offline"] as const) await rig(m, { provider: XAI, exchange }, async (r) => {
				r.begin();
				deepStrictEqual((await r.look()).signInNeeded, [], exchange);
				strictEqual(r.saved().refresh, refreshOf("one", "old"), exchange);
				strictEqual(r.reports.length, 1);
				noSecrets(r.reports);
				r.exchange = "renew";
				await r.look();
				strictEqual(r.saved().refresh, refreshOf("one", "new"), exchange);
			});
			await rig(m, { exchange: "unavailable" }, async (r) => {
				await r.poll();
				deepStrictEqual([r.used(), r.limits()?.error], [[], m.tokenExpired]);
			});
		},
	},
	{
		name: "engine processes that renew one account at the same time exchange its token once, and the sign-in stays good",
		run: (m) => rig(m, {}, async (r) => {
			const waiting: (() => void)[] = [];
			const PROCESSES = 3;
			const server = Bun.serve({
				port: 0, hostname: "127.0.0.1",
				async fetch(request) {
					if (new URL(request.url).pathname === "/token") return r.server("https://auth.example.com/oauth/token", { body: await request.text() });
					await new Promise<void>((resolve) => { waiting.push(resolve); if (waiting.length === PROCESSES) for (const go of waiting) go(); });
					return new Response();
				},
			});
			try {
				const codes = await Promise.all(Array.from({ length: PROCESSES }, () => Bun.spawn(
					[process.execPath, "-e", PROCESS, r.authPath, join(m.tree, AUTH_STORAGE), `http://127.0.0.1:${server.port}`, CHATGPT, r.name],
					{ cwd: m.tree, stdin: "ignore", stdout: "inherit", stderr: "inherit" },
				).exited));
				deepStrictEqual({ codes, exchanges: r.token.exchanges, saved: tokens(r.saved()) }, { codes: [0, 0, 0], exchanges: 1, saved: RENEWED });
				strictEqual(r.saved().refresh, r.token.usable, "the saved refresh token is the one the server still takes");
			} finally { await server.stop(true); }
		}),
	},
	{
		name: "a sign-in that takes the place of the account during the renewal stays as it is, and only the next pass reads it, as the new account",
		run: (m) => rig(m, { duringExchange: (r) => r.signIn("two") }, async (r) => {
			await r.poll();
			deepStrictEqual(tokens(r.saved()), { access: tokenOf(CHATGPT, "two", "own"), refresh: refreshOf("two", "own") });
			// Read by the pass of the renewal, too, its limits would be asked for twice: that pass keeps them under the old account.
			deepStrictEqual([r.asked, r.used()], [["token", "usage, other account"], [29]]);
			strictEqual(r.readAs(), createHash("sha256").update("two").digest("hex"));
		}),
	},
	{
		name: "a look at ChatGPT accounts reads their limits before it is answered",
		run: (m) => rig(m, {}, async (r) => {
			await r.poll();
			r.signIn("two");
			const { accounts, signInNeeded } = await r.look();
			deepStrictEqual(r.asked, ["token", "usage, new token", "usage, other account"]);
			// The process keeps the limits of accounts it has seen, so the refused ones of other guards may be named, too.
			deepStrictEqual([accounts.find((limits) => limits.account === r.name)?.windows.length, signInNeeded?.includes(r.name)], [1, false]);
		}),
	},
	{
		name: "a sign-in that the engine cannot renew is left alone, without a report",
		run: async (m) => {
			for (const setup of [{ provider: "a-provider-without-sign-in" }, { provider: XAI, saved: { access: "fake-access", refresh: "fake-refresh" } }]) await rig(m, setup, async (r) => {
				r.begin();
				const before = readFileSync(r.authPath, "utf8");
				deepStrictEqual([(await r.look()).signInNeeded, r.asked, r.reports], [[], [], []], setup.provider);
				strictEqual(readFileSync(r.authPath, "utf8"), before, setup.provider);
			});
		},
	},
];

/** What the patch must leave as it is; these hold on the engine without it too. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a token that is still good is used as it stands",
		run: (m) => rig(m, { expires: Date.now() + 5 * HOUR }, async (r) => {
			await r.poll();
			deepStrictEqual([r.asked, r.used(), r.saved().refresh], [["usage, old token"], [29], refreshOf("one", "old")]);
		}),
	},
	{
		name: "a Continue with ChatGPT account is asked nothing and not renewed for its limits",
		run: (m) => rig(m, { fields: { route: "siwc", issuer: "https://auth.example.com", subject: "fake", clientId: "fake" } }, async (r) => {
			await r.poll();
			deepStrictEqual([r.asked, r.saved().refresh], [[], refreshOf("one", "old")]);
		}),
	},
	{
		name: "a look leaves a token alone that is still good",
		run: (m) => rig(m, { provider: XAI, expires: Date.now() + 5 * HOUR }, async (r) => {
			r.begin();
			await r.look();
			deepStrictEqual([r.asked, r.saved().refresh, r.reports], [[], refreshOf("one", "old"), []]);
		}),
	},
	{
		name: "limits asked for without a look renew nothing",
		run: (m) => rig(m, { provider: XAI }, async (r) => {
			r.begin();
			ok(!("signInNeeded" in (await m.answerLimits({ type: "get_subscription_limits" })).data));
			deepStrictEqual([r.asked, r.saved().refresh], [[], refreshOf("one", "old")]);
		}),
	},
];

export const GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

const line = (anchor: string, lines = 1): MutationRegion => ({ file: patchFile("senpi", NAME), anchor, lines });
/** The code lines of the patch's added text that decide something. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	line("+		if (oauth === undefined || account?.type"),
	line("+			isStale: (credential) =>"),
	line("+					if (current.expires === undefined || now() < current.expires)", 2),
	line("+					refused = renewed?.refused === true;"),
	line("+					if (renewed?.slot?.access"),
	line("+	if (provider !== \"anthropic-subscription\" && provider !== \"chatgpt-subscription\")", 2),
	line("+		.filter((limits) => limits.provider === provider"),
	line("+			refused = error instanceof Error", 2),
	line("+		return { refused, slot:"),
	line("+			return accounts.filter("),
	line("+	const signInNeeded = command.look"),
	line("+		data: { accounts: subscriptionLimits.snapshot()"),
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "never-stale", pattern: /Date\.now\(\) >= credential\.expires/g, replace: () => "false" },
	{ name: "refusal-not-remembered", pattern: /renewed\?\.refused === true/g, replace: () => "false" },
	{ name: "refusal-not-seen", pattern: /refreshAuthBlock\(error\) !== undefined/g, replace: () => "false" },
	{ name: "every-failure-is-a-refusal", pattern: /refreshAuthBlock\(error\) !== undefined/g, replace: () => "true" },
	{ name: "failure-not-reported", pattern: /options\.report\(.*\);/g, replace: () => ";" },
	{ name: "another-account-is-read", pattern: / && accountMark\(renewed\.slot, renewed\.slot\.access\) === mark/g, replace: () => "" },
	{ name: "refused-accounts-not-named", pattern: /renewed\[index\]\?\.refused/g, replace: () => "false" },
];
