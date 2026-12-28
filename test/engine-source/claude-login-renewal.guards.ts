import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 796: a Claude account no turn runs on (another one is used, or a usage limit holds it) keeps an access token that ran out
// after eight hours. The engine asked nothing with such a token and waited for the account's next turn, so its limits stayed
// unread, and a limit the person had reset kept the account blocked: the block lifts only on a newer reading.
// Bug 797: the account lists called an account blocked whose newer reading had already lifted its limit.
// The guards run the engine's own poller, limit store, login reader, refresh lock, account pool, auth.json and RPC answer. Only
// the claude CLI (what it does with a login is in .omo/evidence/usage-limits-424290bd), the usage address and the logins are fake.
const NAME = "claude-login-renewal";
const CORE = "packages/coding-agent/src/core";
const LIMITS = `${CORE}/subscription-limits`;
const POOL = `${CORE}/extensions/builtin/anthropic-subscription`;
const FILES = {
	poller: `${LIMITS}/usage-poller.ts`, store: `${LIMITS}/limit-store.ts`, auth: `${CORE}/auth-storage.ts`,
	accounts: `${POOL}/accounts.ts`, affinity: `${POOL}/affinity.ts`, management: `${POOL}/account-management.ts`,
	failover: `${POOL}/failover.ts`, command: `${POOL}/account-command.ts`, boundary: `${POOL}/auth-lane-boundary.ts`, sdk: `${POOL}/sdk-boundary.ts`, login: `${POOL}/claude-cli-linked-login.ts`,
	reads: "packages/coding-agent/src/modes/rpc/session-router-host-reads.ts",
} as const;
const CLAUDE = "anthropic-subscription";
const MINUTE = 60_000, HOUR = 60 * MINUTE;

interface Limits { readonly provider: string; readonly account: string; readonly windows: readonly { readonly label: string; readonly usedPercent: number }[]; readonly error?: string }
interface Block { readonly blockReason: string; readonly blockedAt: number; readonly blockedUntil: number }
type Slot = Partial<Block> & { readonly name: string };
interface CliOptions {
	readonly abortController: AbortController; readonly cwd: string; readonly env: Readonly<Record<string, string | undefined>>;
	readonly pathToClaudeCodeExecutable?: string; readonly persistSession?: boolean; readonly settingSources?: readonly string[];
	readonly strictMcpConfig?: boolean; readonly systemPrompt?: string; readonly tools?: readonly string[];
}
type Query = (input: { readonly prompt: AsyncIterable<unknown>; readonly options: CliOptions }) => object;

export interface Modules {
	readonly start: (options: { agentDir: string; report: (line: string) => void }) => { stop(): void };
	readonly fill: (provider: string) => Promise<boolean>;
	readonly snapshot: () => readonly Limits[];
	readonly tokenExpired: string;
	readonly renew: ((accountDir: string) => Promise<void>) | undefined;
	/** The account the engine's pool runs a turn on. */
	readonly served: (authPath: string, pinned: string) => Promise<string | undefined>;
	/** What /claude-account shows. */
	readonly claudeAccount: (authPath: string) => Promise<string>;
	readonly listed: (authPath: string) => readonly { readonly name: string; readonly blocked: boolean; readonly blockedReason?: string }[];
	readonly answerLimits: (command: { readonly type: "get_subscription_limits"; readonly look?: string }) => Promise<{ readonly data: { readonly accounts: readonly Limits[] } }>;
	readonly sentinel: object;
	readonly override: (cli: { readonly query: Query; readonly agentDir: string; readonly env: Readonly<Record<string, string>>; readonly timeoutMs?: number }) => void;
	readonly reset: () => void;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const placed = await importPlaced(await patchedSource(src, root, "senpi", NAME, options), Object.values(FILES));
	const from = <T>(file: keyof typeof FILES): T => placed[FILES[file]] as T;
	const poller = from<{ startSubscriptionUsagePolling: Modules["start"]; fillSubscriptionUsage: Modules["fill"] }>("poller");
	const store = from<{ subscriptionLimits: { snapshot(): readonly Limits[] }; TOKEN_EXPIRED: string }>("store");
	const { AuthStorage } = from<{ AuthStorage: { create(path: string): { get(provider: string): object } } }>("auth");
	const { runFailover } = from<{ runFailover(options: object): AsyncIterable<unknown> }>("failover");
	const { registerClaudeAccountCommand } = from<{ registerClaudeAccountCommand(pi: object, deps: object): void }>("command");
	const { listAccounts, SENTINEL_OAUTH_FIELDS } = from<{ listAccounts(credential: object, env: () => undefined): readonly Slot[]; SENTINEL_OAUTH_FIELDS: object }>("accounts");
	const { selectAccount } = from<{ selectAccount(accounts: readonly Slot[], options: object): Slot }>("affinity");
	const { getProviderAccounts } = from<{ getProviderAccounts(storage: object, provider: string, env: object): ReturnType<Modules["listed"]> }>("management");
	const boundary = from<{ overrideAuthLaneBoundary(override: object): void; resetAuthLaneBoundary(): void }>("boundary");
	const sdk = from<{ overrideSdkBoundary(override: object): void; resetSdkBoundary(): void }>("sdk");
	const accountsOf = (authPath: string) => listAccounts(AuthStorage.create(authPath).get(CLAUDE), () => undefined);
	return {
		start: poller.startSubscriptionUsagePolling,
		fill: poller.fillSubscriptionUsage,
		snapshot: () => store.subscriptionLimits.snapshot(),
		tokenExpired: store.TOKEN_EXPIRED,
		renew: from<{ renewClaudeLogin?: Modules["renew"] }>("login").renewClaudeLogin,
		served: async (authPath, pinned) => {
			let name: string | undefined;
			const turn = runFailover({
				accounts: accountsOf(authPath), sessionKey: "guard-session", providerId: CLAUDE, persistBlocks: false,
				classify: () => ({ kind: "other", retryable: false }),
				selectFn: (accounts: readonly Slot[]) => selectAccount(accounts, { pinnedAccount: pinned, affinityKey: "guard-session" }),
				runAttempt: async (account: Slot) => { name = account.name; return (async function* () { yield { type: "done" }; })(); },
			});
			for await (const _event of turn) { /* drained */ }
			return name;
		},
		claudeAccount: async (authPath) => {
			const commands = new Map<string, { handler(args: string, ctx: object): Promise<void> }>();
			registerClaudeAccountCommand({
				registerFlag: () => undefined, on: () => undefined,
				registerCommand: (name: string, command: { handler(args: string, ctx: object): Promise<void> }) => commands.set(name, command),
			}, { loadSettings: () => ({}), environment: () => undefined });
			const shown: string[] = [];
			await commands.get("claude-account")?.handler("", {
				cwd: tmpdir(), isProjectTrusted: () => false, sessionManager: { getSessionId: () => "guard-session" },
				modelRegistry: { authStorage: AuthStorage.create(authPath) }, ui: { notify: (text: string) => shown.push(text) },
			});
			return shown.join("\n");
		},
		listed: (authPath) => getProviderAccounts(AuthStorage.create(authPath), CLAUDE, {}),
		answerLimits: async (command) => from<{ answerSubscriptionLimits(command: object): ReturnType<Modules["answerLimits"]> }>("reads").answerSubscriptionLimits(command),
		sentinel: SENTINEL_OAUTH_FIELDS,
		override: ({ query, agentDir, env, timeoutMs }) => {
			sdk.overrideSdkBoundary({ query });
			// No test reads this Mac's Keychain: the logins are in the file store, which the engine reads first.
			boundary.overrideAuthLaneBoundary({ env: () => env, getAgentDir: () => agentDir, readClaudeCliKeychain: async () => undefined, ...(timeoutMs === undefined ? {} : { ownerRefreshTimeoutMs: timeoutMs }) });
		},
		reset: () => { sdk.resetSdkBoundary(); boundary.resetAuthLaneBoundary(); },
	};
}

const OLD = ["fake", "old", "access"].join("-"), NEW = ["fake", "new", "access"].join("-");

/** One start of the fake claude CLI. */
interface Start { readonly options: CliOptions; readonly asked: unknown[]; said: number; closed: boolean; ended: boolean; endedBeforeAsked?: boolean; silent: Promise<void> }
/** What the CLI does when it is asked for its usage. */
type Answer = (login: { save(access: string, expiresAt: number): void; forget(): void }, options: CliOptions) => Promise<void>;
const renews: Answer = async (login) => login.save(NEW, Date.now() + 8 * HOUR);
const fails: Answer = async () => { throw new Error("fake CLI failure"); };

interface Setup {
	readonly token?: { readonly access: string; readonly expiresAt: number };
	readonly block?: Block;
	readonly cli?: Answer;
	readonly timeoutMs?: number;
	/** The used percent the usage address answers for the renewed login. */
	readonly used?: number;
	/** The shared reading an earlier look left, whose next look is not due yet. */
	readonly earlier?: { readonly used: readonly number[]; readonly expired: boolean };
}

/** One agent folder with a Claude CLI account of its own name, the fake CLI and the fake usage address. */
async function rig(m: Modules, setup: Setup, run: (r: ReturnType<typeof parts>) => Promise<void>): Promise<void> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-796-engine-")));
	const realFetch = globalThis.fetch;
	const r = parts(m, dir, setup);
	globalThis.fetch = r.fetch as typeof fetch;
	m.override({ query: r.query, agentDir: dir, env: { CLAUDE_CODE_EXECUTABLE: r.executable }, ...(setup.timeoutMs === undefined ? {} : { timeoutMs: setup.timeoutMs }) });
	try { await run(r); } finally {
		await r.stop();
		m.reset();
		globalThis.fetch = realFetch;
		rmSync(dir, { recursive: true, force: true });
	}
}

function parts(m: Modules, dir: string, setup: Setup) {
	const dirId = randomBytes(16).toString("hex");
	const name = `account-${dirId.slice(0, 8)}`;
	const accountDir = join(dir, "anthropic-subscription-claude", dirId);
	const file = join(accountDir, ".credentials.json");
	const authPath = join(dir, "auth.json"), cachePath = join(dir, "subscription-usage.json"), executable = join(dir, "claude");
	const save = (accessToken: string, expiresAt: number) => writeFileSync(file, JSON.stringify({ claudeAiOauth: { accessToken, refreshToken: `${accessToken}-refresh`, expiresAt } }));
	mkdirSync(accountDir, { recursive: true });
	writeFileSync(executable, "");
	save(setup.token?.access ?? OLD, setup.token?.expiresAt ?? Date.now() - HOUR);
	writeFileSync(authPath, JSON.stringify({ [CLAUDE]: {
		type: "oauth", ...m.sentinel, pinned: name,
		// The engine keeps a sign-in block only with its own verdict on that sign-in beside it.
		accounts: [{ name, source: "login", store: "claude-cli", dirId, ...setup.block, ...(setup.block === undefined ? {} : { authVerdict: { dirId, at: setup.block.blockedAt } }) }, { name: "spare", source: "login", store: "claude-cli", dirId: "f".repeat(32) }],
	} }));
	if (setup.earlier !== undefined) writeFileSync(cachePath, JSON.stringify({ fetching: {}, accounts: { [`${CLAUDE}/${name}`]: {
		windows: setup.earlier.used.map((usedPercent) => ({ id: "claude:7d", label: "7d", usedPercent })),
		updatedAt: Date.now() - 20 * HOUR, nextAt: Date.now() + MINUTE, ...(setup.earlier.expired ? { tokenExpiredAt: Date.now() - 4 * MINUTE } : {}),
	} } }));
	const starts: Start[] = [], requests: string[] = [], reports: string[] = [];
	const cli = { answer: setup.cli ?? renews };
	let polling: { stop(): void } | undefined;
	return {
		name, accountDir, authPath, executable, starts, requests, reports, cli,
		query: (({ prompt, options }) => {
			const start: Start = { options, asked: [], said: 0, closed: false, ended: false, silent: Promise.resolve() };
			start.silent = (async () => { for await (const _message of prompt) start.said++; start.ended = true; })();
			starts.push(start);
			return {
				async *[Symbol.asyncIterator]() { /* a CLI that is only asked for its usage sends no turn */ },
				interrupt: async () => undefined,
				close: () => { start.closed = true; },
				usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: async (asked: unknown) => {
					start.asked.push(asked);
					await new Promise((resolve) => setImmediate(resolve));
					start.endedBeforeAsked = start.ended;
					await cli.answer({ save, forget: () => writeFileSync(file, "{}") }, options);
				},
			};
		}) as Query,
		fetch: async (url: string | URL | Request, init?: RequestInit) => {
			const token = new Headers(init?.headers).get("authorization")?.replace("Bearer ", "") ?? "";
			requests.push(token);
			ok(String(url).endsWith("/api/oauth/usage"), `only the usage address is asked, got ${String(url)}`);
			if (token !== NEW) return Response.json({ type: "error" }, { status: 401 });
			return Response.json({ five_hour: { utilization: 0, resets_at: null }, seven_day: { utilization: setup.used ?? 3, resets_at: new Date(Date.now() + 90 * HOUR).toISOString() } });
		},
		begin(): void { polling = m.start({ agentDir: dir, report: (line) => reports.push(line) }); },
		/** Starts the engine's poller and looks as a person's account list does, which waits for the look under way. */
		async poll(): Promise<void> {
			this.begin();
			while (!(await m.fill(CLAUDE))) { /* the look is still under way */ }
		},
		/** A look under way writes the shared reading at its end, so the agent folder can go only after it. */
		async stop(): Promise<void> {
			if (polling === undefined) return;
			while (!(await m.fill(CLAUDE))) { /* the look is still under way */ }
			polling.stop();
		},
		limits: (): Limits | undefined => m.snapshot().find((limits) => limits.account === name),
		week: (limits = m.snapshot().find((entry) => entry.account === name)) => limits?.windows.find((window) => window.label === "7d")?.usedPercent,
		cached: () => (JSON.parse(readFileSync(cachePath, "utf8")) as { accounts: Record<string, { readonly nextAt: number; readonly tokenExpiredAt?: number }> }).accounts[`${CLAUDE}/${name}`],
	};
}

async function within<T>(what: string, promise: Promise<T>, ms = 5_000): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`too late: ${what}`)), ms); })]);
	} finally { clearTimeout(timer); }
}
const held = (reason = "rate_limit"): Block => ({ blockReason: reason, blockedAt: Date.now() - 15 * HOUR, blockedUntil: Date.now() + 24 * HOUR });
function renewal(m: Modules): (accountDir: string) => Promise<void> {
	strictEqual(typeof m.renew, "function", "the engine can have a login renewed without a turn");
	return m.renew!;
}

/** What fails on the engine with bugs 796 and 797. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the claude CLI renews the expired login of an account no turn runs on, and the limits of the account are read",
		run: (m) => rig(m, {}, async (r) => {
			await r.poll();
			deepStrictEqual({ week: r.week(), error: r.limits()?.error, requests: r.requests, reports: r.reports }, { week: 3, error: undefined, requests: [NEW], reports: [] });
		}),
	},
	{
		name: "the CLI is asked for its usage only: no message, no settings, tools or servers of the person, no saved session, on the account's own folder",
		run: (m) => rig(m, {}, async (r) => {
			await r.poll();
			strictEqual(r.starts.length, 1, "one start of the CLI");
			const [{ options, asked, said, closed, endedBeforeAsked, silent }] = r.starts as [Start];
			await within("the conversation ends with the CLI", silent);
			// A conversation that ends before the answer would end the CLI with it.
			deepStrictEqual({ asked, said, closed, endedBeforeAsked }, { asked: [{ skipBehaviors: true }], said: 0, closed: true, endedBeforeAsked: false });
			deepStrictEqual(
				[options.cwd, options.env.CLAUDE_CONFIG_DIR, options.pathToClaudeCodeExecutable, options.env.ENABLE_CLAUDEAI_MCP_SERVERS],
				[r.accountDir, r.accountDir, r.executable, "false"],
			);
			deepStrictEqual(
				[options.persistSession, options.settingSources, options.strictMcpConfig, options.systemPrompt, options.tools],
				[false, [], true, "", []],
			);
		}),
	},
	{
		name: "a limit block ends once the renewed login shows that the limit was reset, and the pinned account serves again",
		run: (m) => rig(m, { block: held() }, async (r) => {
			await r.poll();
			strictEqual(await m.served(r.authPath, r.name), r.name);
		}),
	},
	{
		name: "a look asked for over RPC renews and reads before it is answered; a plain request asks nothing",
		run: (m) => rig(m, { earlier: { used: [], expired: true } }, async (r) => {
			r.begin();
			const answered = async (command: Parameters<Modules["answerLimits"]>[0]) => {
				const limits = (await m.answerLimits(command)).data.accounts.find((entry) => entry.account === r.name);
				return { windows: limits?.windows.map((window) => window.usedPercent) ?? [], starts: r.starts.length, requests: r.requests.length };
			};
			deepStrictEqual(await answered({ type: "get_subscription_limits" }), { windows: [], starts: 0, requests: 0 });
			deepStrictEqual(await answered({ type: "get_subscription_limits", look: CLAUDE }), { windows: [0, 3], starts: 1, requests: 1 });
		}),
	},
	{
		name: "two looks at one login at the same time renew it once, and nothing stays locked",
		run: (m) => rig(m, {}, async (r) => {
			const renew = renewal(m);
			await Promise.all([renew(r.accountDir), renew(r.accountDir)]);
			deepStrictEqual([r.starts.length, existsSync(`${r.accountDir}.refresh-lock`)], [1, false]);
		}),
	},
	{
		name: "a CLI that never answers is stopped at the deadline, and the next look can renew",
		run: (m) => rig(m, { timeoutMs: 50, cli: () => new Promise(() => {}) }, async (r) => {
			const renew = renewal(m);
			await rejects(within("the deadline", renew(r.accountDir)), /owner_login_refresh_timeout/);
			const [first] = r.starts;
			deepStrictEqual([first?.options.abortController.signal.aborted, r.starts.length], [true, 1]);
			r.cli.answer = renews;
			await within("the next renewal", renew(r.accountDir));
			strictEqual(r.starts.length, 2);
		}),
	},
	{
		name: "a login the CLI saved before it failed is used",
		run: (m) => rig(m, { cli: async (login) => { await renews(login, {} as CliOptions); throw new Error("fake CLI failure"); } }, async (r) => {
			await r.poll();
			deepStrictEqual([r.week(), r.limits()?.error, r.requests], [3, undefined, [NEW]]);
		}),
	},
	{
		name: "a login that could not be renewed keeps the old numbers beside the reason, is reported, and is tried again at the next look",
		run: (m) => rig(m, { cli: fails, block: held(), earlier: { used: [55], expired: true } }, async (r) => {
			await r.poll();
			deepStrictEqual([r.week(), r.limits()?.error, r.requests], [55, m.tokenExpired, []]);
			strictEqual(r.reports.length, 1);
			const reported = r.reports.join("\n");
			ok(reported.includes("fake CLI failure") && !reported.includes(OLD), reported);
			const { nextAt, tokenExpiredAt } = r.cached()!;
			ok(tokenExpiredAt !== undefined && nextAt - tokenExpiredAt === 5 * MINUTE, `the next look is one interval later, got ${nextAt - (tokenExpiredAt ?? 0)}`);
			strictEqual(await m.served(r.authPath, r.name), "spare", "old numbers lift no block");
		}),
	},
	{
		name: "no account list calls an account blocked whose newer usage lifted its limit",
		run: (m) => rig(m, { token: { access: NEW, expiresAt: Date.now() + HOUR }, block: held() }, async (r) => {
			await r.poll();
			strictEqual(await m.served(r.authPath, r.name), r.name, "a turn uses the account");
			deepStrictEqual(m.listed(r.authPath).map((account) => account.blocked), [false, false]);
			const shown = await m.claudeAccount(r.authPath);
			const own = shown.slice(shown.indexOf(r.name), shown.indexOf("spare")), spare = shown.slice(shown.indexOf("spare"));
			ok(own.includes("next turn") && own.includes("available") && !own.includes("rate limited") && !spare.includes("next turn"), shown);
		}),
	},
];

/** What the patch must leave as it is; these hold on the engine without it too. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a login that is still good is used as it stands: the CLI is not started",
		run: (m) => rig(m, { token: { access: NEW, expiresAt: Date.now() + HOUR } }, async (r) => {
			await r.poll();
			deepStrictEqual([r.week(), r.starts.length, r.requests], [3, 0, [NEW]]);
		}),
	},
	{
		name: "an account whose newer usage is still at the limit stays blocked for turns and in the lists",
		run: (m) => rig(m, { token: { access: NEW, expiresAt: Date.now() + HOUR }, used: 100, block: held() }, async (r) => {
			await r.poll();
			strictEqual(r.week(), 100);
			strictEqual(await m.served(r.authPath, r.name), "spare");
			const row = m.listed(r.authPath).find((account) => account.name === r.name);
			deepStrictEqual([row?.blocked, row?.blockedReason], [true, "rate_limit"]);
		}),
	},
	{
		name: "a block that needs the person is not lifted by usage",
		run: (m) => rig(m, { token: { access: NEW, expiresAt: Date.now() + HOUR }, block: held("auth_error") }, async (r) => {
			await r.poll();
			const row = m.listed(r.authPath).find((account) => account.name === r.name);
			deepStrictEqual([r.week(), row?.blocked, row?.blockedReason], [3, true, "auth_error"]);
		}),
	},
	{
		name: "a sign-in the CLI gave up is not asked about again",
		run: (m) => rig(m, { cli: async (login) => login.forget() }, async (r) => {
			await r.poll();
			deepStrictEqual([r.week(), r.requests], [undefined, []]);
		}),
	},
];

export const GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

const line = (anchor: string, lines = 1): MutationRegion => ({ file: patchFile("senpi", NAME), anchor, lines });
/** The code lines of the patch's added text that decide something. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	line("+	if (blockedUntil === undefined || blockedUntil <= now || isLimitLiftedEarly"),
	line("+			affinityPick = selectAccount(clearExpiredBlocks(accounts)"),
	line("+	if (!signal.aborted)"),
	line('+			signal.addEventListener("abort", abort);'),
	line("+					cwd: accountDir,", 10),
	line("+				await query.usage_EXPERIMENTAL"),
	line("+				query.close();", 2),
	line("+		timeoutMs: activeBoundary.ownerRefreshTimeoutMs,"),
	line("+				renew: async () =>"),
	line('+		if (credential !== undefined && "tokenExpired" in credential', 3),
	line("+				options.report(`senpi subscription limits: renewing"),
	line("+	if (command.look !== undefined) await"),
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "pick-sees-lifted-blocks", pattern: /clearExpiredBlocks\(accounts\)/g, replace: () => "accounts" },
	{ name: "cli-in-another-folder", pattern: /cwd: accountDir/g, replace: () => "cwd: process.cwd()" },
	{ name: "cli-on-another-login", pattern: /\{ configDir: accountDir \}/g, replace: () => "{ configDir: process.cwd() }" },
	{ name: "cli-with-the-persons-servers", pattern: /ENABLE_CLAUDEAI_MCP_SERVERS: "false"/g, replace: () => 'ENABLE_CLAUDEAI_MCP_SERVERS: "true"' },
	{ name: "cli-with-the-persons-settings", pattern: /settingSources: \[\]/g, replace: () => 'settingSources: ["user"]' },
	{ name: "cli-with-a-prompt", pattern: /systemPrompt: ""/g, replace: () => 'systemPrompt: "x"' },
	{ name: "cli-with-tools", pattern: /tools: \[\]/g, replace: () => 'tools: ["Bash"]' },
	{ name: "cli-not-asked", pattern: /await query\.usage_EXPERIMENTAL.*;/g, replace: () => ";" },
	{ name: "cli-left-running", pattern: /query\.close\(\);/g, replace: () => ";" },
	{ name: "conversation-left-open", pattern: /(?<=\t)abort\(\);/g, replace: () => ";" },
	{ name: "deadline-not-passed-on", pattern: /signal\.addEventListener\("abort", abort\);/g, replace: () => ";" },
	{ name: "no-deadline", pattern: /timeoutMs: activeBoundary\.ownerRefreshTimeoutMs/g, replace: () => "timeoutMs: 600_000" },
	{ name: "nothing-renews", pattern: /sources\.renewClaudeLogin\?\.\(accountDir\)/g, replace: () => "undefined" },
	{ name: "renewal-not-awaited", pattern: /await account\.renew\(\);/g, replace: () => "void account.renew();" },
	{ name: "renewed-login-not-read", pattern: /(?<=\t)credential = await account\.access\(signal\);/g, replace: () => ";" },
	{ name: "failure-not-reported", pattern: /options\.report\(.*\);/g, replace: () => ";" },
	{ name: "look-ignored", pattern: /await lookAtSubscriptionUsage\(command\.look\);/g, replace: () => ";" },
];
