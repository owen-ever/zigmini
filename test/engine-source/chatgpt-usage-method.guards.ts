import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 763: the engine's usage poll sends every ChatGPT token to chatgpt.com. That address refuses the token of an account signed
// in with "Continue with ChatGPT" (route siwc), and the engine then tells the person to sign in again. The last value belongs to
// the slot name, so another sign-in in the same slot keeps the number of the sign-in before it.
// The guards run the engine with the senpi patches up to chatgpt-usage-method: its poller, its limit store, its credential store on a real
// auth.json and its /gpt-account command. Only chatgpt.com (a server on 127.0.0.1), the tokens and the clock are fake.
const CORE = "packages/coding-agent/src/core";
const LIMITS = `${CORE}/subscription-limits`;
const FILES = {
	poller: `${LIMITS}/usage-poller.ts`, accounts: `${LIMITS}/usage-accounts.ts`, endpoints: `${LIMITS}/usage-endpoints.ts`,
	store: `${LIMITS}/limit-store.ts`, summary: `${LIMITS}/limit-summary.ts`, capacity: `${LIMITS}/usage-capacity.ts`, auth: `${CORE}/auth-storage.ts`, command: `${CORE}/extensions/builtin/gpt-account.ts`,
} as const;
const CHATGPT = "chatgpt-subscription";
const USAGE_PAGE = "https://chatgpt.com/settings/usage";

interface Window { readonly id: string; readonly label: string; readonly usedPercent: number }
interface Limits { readonly provider: string; readonly account: string; readonly windows: readonly Window[]; readonly error?: string }
interface Store {
	/** What a turn's response headers report. */
	record(provider: string, account: string, windows: readonly Window[], now: Date): void;
	snapshot(): readonly Limits[];
	adopt(limits: Limits): void;
	subscribeMirror(listener: (limits: Limits) => void): () => void;
}
type Login = Readonly<Record<string, unknown>>;
interface Auth {
	set(provider: string, credential: Login): void;
	remove(provider: string): void;
	modify(provider: string, change: (current: Login | undefined) => Promise<Login>): Promise<unknown>;
}
type Fetch = (url: string, headers: Readonly<Record<string, string>>) => Promise<unknown>;
interface Poller { pollOnce(): Promise<void> }
interface PollerDeps { readonly store: Store; readonly cachePath: string; readonly listAccounts: () => Promise<unknown>; readonly fetch: Fetch; readonly now: () => number }
interface Command { readonly handler: (args: string, ctx: object) => Promise<void> }

export interface Modules {
	readonly newStore: () => Store;
	/** The store of the engine process, which /gpt-account reads. */
	readonly processStore: Store;
	readonly auth: (path: string) => Auth;
	readonly poller: (deps: PollerDeps) => Poller;
	readonly listAccounts: (sources: object) => Promise<unknown>;
	readonly fetchJson: Fetch;
	readonly describe: (limits: Limits | undefined, now: number) => string;
	readonly showsCapacity: (limits: Limits, since: number, now: number) => boolean;
	readonly signInAgain: string;
	/** What /gpt-account shows for this auth.json. */
	readonly gptAccount: (auth: Auth) => Promise<string>;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const placed = await importPlaced(await patchedSource(src, root, "senpi", "chatgpt-usage-method", options), Object.values(FILES));
	const from = <T>(file: keyof typeof FILES): T => placed[FILES[file]] as T;
	const { UsagePoller } = from<{ UsagePoller: new (deps: PollerDeps) => Poller }>("poller");
	const { listPollAccounts, SIGN_IN_NEEDED } = from<{ listPollAccounts: Modules["listAccounts"]; SIGN_IN_NEEDED: string }>("accounts");
	const { SubscriptionLimitStore, subscriptionLimits } = from<{ SubscriptionLimitStore: new () => Store; subscriptionLimits: Store }>("store");
	const { AuthStorage } = from<{ AuthStorage: { create(path: string): Auth } }>("auth");
	const extension = from<{ default: (pi: object) => void }>("command").default;
	return {
		newStore: () => new SubscriptionLimitStore(),
		processStore: subscriptionLimits,
		auth: (path) => AuthStorage.create(path),
		poller: (deps) => new UsagePoller(deps),
		listAccounts: listPollAccounts,
		fetchJson: from<{ fetchUsageJson: Fetch }>("endpoints").fetchUsageJson,
		describe: from<{ describeAccountLimits: Modules["describe"] }>("summary").describeAccountLimits,
		showsCapacity: from<{ usageShowsCapacity: Modules["showsCapacity"] }>("capacity").usageShowsCapacity,
		signInAgain: SIGN_IN_NEEDED,
		gptAccount: async (auth) => {
			const commands = new Map<string, Command>();
			extension({ registerCommand: (name: string, command: Command) => commands.set(name, command) });
			const shown: string[] = [];
			await commands.get("gpt-account")?.handler("", {
				modelRegistry: { authStorage: auth }, sessionManager: { getSessionId: () => "guard-session" },
				ui: { notify: (text: string) => shown.push(text) },
			});
			strictEqual(shown.length, 1);
			return shown[0]!;
		},
	};
}

const DAY = 24 * 60 * 60_000;
/** Longer than every wait of the poller, so the next look is due. */
const NEXT_LOOK = 2 * 60 * 60_000;

function jwt(claims: object): string {
	return ["x", Buffer.from(JSON.stringify(claims)).toString("base64url"), "y"].join(".");
}
const legacyToken = (account: string, issue = 1) => jwt({ jti: issue, "https://api.openai.com/auth": { chatgpt_account_id: account } });
const SIWC = jwt({ aud: "https://api.openai.com/v1", scope: "chatgpt.tokens.use.direct" });

interface CacheFile { readonly accounts: Record<string, Limits & { readonly updatedAt: number; readonly nextAt: number; mark?: string }> }
const SLOT = `${CHATGPT}/default`;

interface Request { readonly path: string; readonly token: string | undefined }

/** One agent folder, a chatgpt.com that refuses siwc tokens, and the clock. Each engine() is one engine process on that folder. */
async function rig(m: Modules, run: (r: ReturnType<typeof parts>) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-763-engine-"));
	const requests: Request[] = [];
	/** By token: the used percent, or the status of a refusal. */
	const answers = new Map<string, { readonly used: number } | { readonly status: number }>([[SIWC, { status: 401 }]]);
	const server = Bun.serve({
		port: 0, hostname: "127.0.0.1",
		fetch(request) {
			const token = request.headers.get("authorization")?.replace("Bearer ", "");
			requests.push({ path: new URL(request.url).pathname, token });
			r.hooks.beforeAnswer?.();
			const answer = answers.get(token ?? "") ?? { status: 500 };
			if ("status" in answer) return Response.json({ error: { code: "no_matching_rule" } }, { status: answer.status });
			return Response.json({ plan_type: "free", rate_limit: { allowed: true, primary_window: { used_percent: answer.used, limit_window_seconds: 2_592_000, reset_at: (r.clock.now + 11 * DAY) / 1000 } } });
		},
	});
	const r = parts(m, dir, `http://127.0.0.1:${server.port}`, requests, answers);
	try { await run(r); } finally {
		await server.stop(true);
		rmSync(dir, { recursive: true, force: true });
	}
}

function parts(m: Modules, dir: string, address: string, requests: Request[], answers: Map<string, { readonly used: number } | { readonly status: number }>) {
	const clock = { now: Date.now() };
	const cachePath = join(dir, "subscription-usage.json");
	const hooks: { beforeAnswer?: () => void } = {};
	const file = () => JSON.parse(readFileSync(cachePath, "utf8")) as CacheFile;
	const auth = m.auth(join(dir, "auth.json"));
	const legacy = (access: string): Login => ({ type: "oauth", access, refresh: `fake-${access}`, expires: clock.now + 30 * DAY });
	const siwc = (): Login => ({
		type: "oauth", access: SIWC, refresh: "fake-siwc", expires: clock.now + 30 * DAY, route: "siwc", issuer: "https://auth.example.com",
		clientId: "fake-client", subject: "fake-subject", scopes: ["chatgpt.tokens.use.direct"], planUsageEnabled: true,
	});
	return {
		auth, clock, requests, answers, legacy, siwc, hooks, file,
		/** Changes the shared file as another engine on it does. */
		rewrite(change: (cache: CacheFile) => void) {
			const cache = file();
			change(cache);
			writeFileSync(cachePath, JSON.stringify(cache));
		},
		/** Removes the account and signs in again, as the account screens do; the new sign-in gets the free name `default`. */
		signInAnew(login: Login) { auth.remove(CHATGPT); auth.set(CHATGPT, login); },
		engine(store: Store = m.newStore()) {
			const own = m.auth(join(dir, "auth.json"));
			const poller = m.poller({
				store, cachePath, now: () => clock.now,
				listAccounts: () => m.listAccounts({ store: own, env: () => undefined, now: () => clock.now, agentDir: dir }),
				fetch: (url, headers) => m.fetchJson(`${address}/${url.replace("https://", "")}`, headers),
			});
			return { poll: () => poller.pollOnce(), store };
		},
		cached: () => used(file().accounts[SLOT]),
	};
}

const used = (limits: Limits | undefined): number[] => (limits?.windows ?? []).map((window) => window.usedPercent);
const shown = (store: Store, account = "default"): Limits | undefined => store.snapshot().find((limits) => limits.provider === CHATGPT && limits.account === account);
/** The line /gpt-account writes under one account. */
function limitLine(text: string, account: string): string {
	const lines = text.split("\n");
	const at = lines.findIndex((line) => line.trimStart().startsWith(account));
	ok(at >= 0, `/gpt-account lists ${account}: ${text}`);
	return lines[at + 1]!.trim();
}
const OLD = legacyToken("fake-old-account");
const NEW = legacyToken("fake-new-account");

/** A Team workspace has one account ID; the claim that names its member differs. */
const memberToken = (claim: string, member: string) =>
	jwt({ "https://api.openai.com/auth": { chatgpt_account_id: "fake-workspace", [claim]: member } });
const turnWindow = (usedPercent: number): Window => ({ id: "codex:primary", label: "30d", usedPercent });

/** What fails on the engine with bug 763. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the poll does not send the token of a Continue with ChatGPT account to chatgpt.com, and still asks for the legacy account beside it",
		run: (m) => rig(m, async (r) => {
			r.answers.set(OLD, { used: 29 });
			r.auth.set(CHATGPT, r.legacy(OLD));
			r.auth.set(CHATGPT, r.siwc());
			const engine = r.engine();
			await engine.poll();
			deepStrictEqual(r.requests.map(({ token }) => token === SIWC ? "siwc" : "legacy").sort(), ["legacy"]);
			deepStrictEqual(used(shown(engine.store)), [29]);
		}),
	},
	{
		name: "/gpt-account gives such an account a state of its own: not a sign-in that went stale, and not a limit that is still to come",
		run: (m) => rig(m, async (r) => {
			const login = r.siwc();
			r.auth.set(CHATGPT, { ...login, accounts: [{ name: "own-state", source: "login", ...login }] });
			await r.engine(m.processStore).poll();
			const line = limitLine(await m.gptAccount(r.auth), "own-state");
			ok(!line.includes(m.signInAgain) && !line.includes("/login"), `the person is not told to sign in again, got: ${line}`);
			ok(line !== m.describe(undefined, r.clock.now), `the line says more than that nothing was reported yet, got: ${line}`);
			ok(line.includes(USAGE_PAGE) && !line.includes("last check failed"), `the line names the usage page and no failed look, got: ${line}`);
		}),
	},
	{
		name: "a Continue with ChatGPT sign-in in a slot removes the old number, in running engines, a session's mirror, a restarted engine and the shared file",
		run: (m) => rig(m, async (r) => {
			r.answers.set(OLD, { used: 29 });
			r.auth.set(CHATGPT, r.legacy(OLD));
			const running = r.engine(), sibling = r.engine(), mirror = m.newStore();
			running.store.subscribeMirror((limits) => mirror.adopt(limits));
			await running.poll();
			await sibling.poll();
			deepStrictEqual([running.store, sibling.store, mirror].map((store) => used(shown(store))), [[29], [29], [29]], "before the new sign-in");
			r.signInAnew(r.siwc());
			r.clock.now += NEXT_LOOK;
			await running.poll();
			await sibling.poll();
			const restarted = r.engine();
			await restarted.poll();
			deepStrictEqual(
				{ running: used(shown(running.store)), sibling: used(shown(sibling.store)), mirror: used(shown(mirror)), restarted: used(shown(restarted.store)), file: r.cached() },
				{ running: [], sibling: [], mirror: [], restarted: [], file: [] }, "the old sign-in's number after the new sign-in",
			);
		}),
	},
	{
		name: "another legacy account in a slot does not show the number of the account before it, at the first pass and after a failed look",
		run: (m) => rig(m, async (r) => {
			r.answers.set(OLD, { used: 29 });
			r.auth.set(CHATGPT, r.legacy(OLD));
			const running = r.engine();
			await running.poll();
			r.signInAnew(r.legacy(NEW));
			r.clock.now += 1_000;
			await running.poll();
			const first = used(shown(running.store));
			r.clock.now += NEXT_LOOK;
			await running.poll();
			deepStrictEqual({ first, afterFailedLook: used(shown(running.store)), file: r.cached() }, { first: [], afterFailedLook: [], file: [] });
		}),
	},
	{
		name: "another member of the same Team workspace in a slot is another account",
		run: async (m) => {
			for (const claim of ["chatgpt_account_user_id", "chatgpt_user_id"]) await rig(m, async (r) => {
				r.answers.set(memberToken(claim, "fake-member-1"), { used: 29 });
				r.auth.set(CHATGPT, r.legacy(memberToken(claim, "fake-member-1")));
				const running = r.engine();
				await running.poll();
				r.signInAnew(r.legacy(memberToken(claim, "fake-member-2")));
				r.clock.now += 1_000;
				await running.poll();
				deepStrictEqual({ running: used(shown(running.store)), file: r.cached() }, { running: [], file: [] }, claim);
			});
		},
	},
	{
		name: "another Continue with ChatGPT account in a slot does not show what a turn of the account before it reported",
		run: async (m) => {
			for (const field of ["issuer", "subject", "clientId"]) await rig(m, async (r) => {
				r.auth.set(CHATGPT, r.siwc());
				const running = r.engine();
				await running.poll();
				r.clock.now += 1_000;
				running.store.record(CHATGPT, "default", [turnWindow(29)], new Date(r.clock.now));
				r.signInAnew({ ...r.siwc(), [field]: "https://other.example.com" });
				r.clock.now += 1_000;
				await running.poll();
				deepStrictEqual(used(shown(running.store)), [], field);
			});
		},
	},
	{
		name: "a running engine takes the number that a sibling already read for the new account",
		run: (m) => rig(m, async (r) => {
			r.answers.set(OLD, { used: 29 }).set(NEW, { used: 5 });
			r.auth.set(CHATGPT, r.legacy(OLD));
			const running = r.engine(), sibling = r.engine();
			await running.poll();
			await sibling.poll();
			r.signInAnew(r.legacy(NEW));
			r.clock.now += 1_000;
			await sibling.poll();
			r.clock.now += 1_000;
			await running.poll();
			deepStrictEqual([used(shown(running.store)), r.requests.length], [[5], 2]);
		}),
	},
	{
		name: "a sibling that writes the old account's number back during the look does not bring it back",
		run: (m) => rig(m, async (r) => {
			r.answers.set(OLD, { used: 29 });
			r.auth.set(CHATGPT, r.legacy(OLD));
			const running = r.engine();
			await running.poll();
			const old = r.file().accounts[SLOT]!;
			r.signInAnew(r.legacy(NEW));
			r.clock.now += NEXT_LOOK;
			r.hooks.beforeAnswer = () => r.rewrite((cache) => { cache.accounts[SLOT] = old; });
			await running.poll();
			deepStrictEqual({ running: used(shown(running.store)), file: r.cached() }, { running: [], file: [] });
		}),
	},
	{
		name: "what an older engine left without a mark is dropped for a Continue with ChatGPT account, and other accounts stay in the file",
		run: (m) => rig(m, async (r) => {
			r.answers.set(OLD, { used: 29 });
			r.auth.set(CHATGPT, r.legacy(OLD));
			await r.engine().poll();
			r.rewrite((cache) => {
				delete cache.accounts[SLOT]!.mark;
				cache.accounts["anthropic-subscription/elsewhere"] = cache.accounts[SLOT]!;
			});
			r.signInAnew(r.siwc());
			const restarted = r.engine();
			await restarted.poll();
			deepStrictEqual(
				{ restarted: used(shown(restarted.store)), file: r.cached(), other: used(r.file().accounts["anthropic-subscription/elsewhere"]) },
				{ restarted: [], file: [], other: [29] },
			);
		}),
	},
	{
		name: "numbers that a turn of a Continue with ChatGPT account reported are shown without a failed look beside them",
		run: (m) => rig(m, async (r) => {
			r.auth.set(CHATGPT, r.siwc());
			const { store, poll } = r.engine();
			store.record(CHATGPT, "default", [turnWindow(29)], new Date(r.clock.now - 1_000));
			ok(!m.describe(shown(store), r.clock.now).includes("last check failed"), "before the poll");
			await poll();
			const line = m.describe(shown(store), r.clock.now);
			ok(line.includes("29% used") && !line.includes("last check failed"), line);
		}),
	},
];

/** What must stay as it is. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a legacy account that gets a 401 still says that its sign-in is stale",
		run: (m) => rig(m, async (r) => {
			const login = r.legacy(OLD);
			r.answers.set(OLD, { status: 401 });
			r.auth.set(CHATGPT, { ...login, accounts: [{ name: "stale-legacy", source: "login", ...login }] });
			await r.engine(m.processStore).poll();
			deepStrictEqual(r.requests, [{ path: "/chatgpt.com/backend-api/wham/usage", token: OLD }]);
			strictEqual(shown(m.processStore, "stale-legacy")?.error, m.signInAgain);
			ok(limitLine(await m.gptAccount(r.auth), "stale-legacy").includes(m.signInAgain));
		}),
	},
	{
		name: "a renewed token of the same legacy account keeps its number beside a failed look",
		run: (m) => rig(m, async (r) => {
			r.answers.set(OLD, { used: 29 });
			r.auth.set(CHATGPT, r.legacy(OLD));
			const running = r.engine();
			await running.poll();
			await r.auth.modify(CHATGPT, async (current) => ({ ...current, access: legacyToken("fake-old-account", 2), refresh: "fake-renewed" }));
			r.clock.now += NEXT_LOOK;
			await running.poll();
			strictEqual(r.requests.length, 2);
			deepStrictEqual([used(shown(running.store)), shown(running.store)?.error, r.cached()], [[29], "HTTP 500", [29]]);
		}),
	},
	{
		name: "a legacy account takes what an older engine left without a mark, and does not ask again before its time",
		run: (m) => rig(m, async (r) => {
			r.answers.set(OLD, { used: 29 });
			r.auth.set(CHATGPT, r.legacy(OLD));
			await r.engine().poll();
			r.rewrite((cache) => { delete cache.accounts[SLOT]!.mark; });
			const restarted = r.engine();
			await restarted.poll();
			deepStrictEqual([used(shown(restarted.store)), r.requests.length], [[29], 1]);
		}),
	},
	{
		name: "numbers that a turn reported before the first pass stay",
		run: (m) => rig(m, async (r) => {
			r.auth.set(CHATGPT, r.legacy(OLD));
			const { store, poll } = r.engine();
			store.record(CHATGPT, "default", [turnWindow(29)], new Date(r.clock.now - 1_000));
			await poll();
			deepStrictEqual(used(shown(store)), [29]);
		}),
	},
	{
		name: "a Continue with ChatGPT account whose limit is unknown never counts as one with capacity",
		run: (m) => rig(m, async (r) => {
			r.auth.set(CHATGPT, r.siwc());
			const { store, poll } = r.engine();
			await poll();
			strictEqual(m.showsCapacity(shown(store)!, 0, r.clock.now), false);
			store.record(CHATGPT, "default", [turnWindow(29)], new Date(r.clock.now + 1_000));
			r.clock.now += NEXT_LOOK;
			await poll();
			strictEqual(m.showsCapacity(shown(store)!, 0, r.clock.now), false, "beside a turn's numbers");
		}),
	},
	{
		name: "no token, account ID, member or registration reaches the shared file or /gpt-account",
		run: async (m) => {
			for (const kind of ["legacy", "siwc"] as const) await rig(m, async (r) => {
				const token = memberToken("chatgpt_account_user_id", "fake-member-1");
				r.answers.set(token, { used: 29 });
				r.auth.set(CHATGPT, kind === "siwc" ? r.siwc() : r.legacy(token));
				await r.engine(m.processStore).poll();
				const written = JSON.stringify(r.file()) + await m.gptAccount(r.auth);
				for (const secret of [token, SIWC, "fake-workspace", "fake-member-1", "fake-subject", "fake-client", "auth.example.com"])
					ok(!written.includes(secret), `${kind}: ${secret}`);
			});
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

const line = (anchor: string, lines = 1): MutationRegion => ({ file: patchFile("senpi", "chatgpt-usage-method"), anchor, lines });
/** The code lines of the patch's added text that decide something. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	line('+	"this sign-in does not report'),
	line("+		if (previous === undefined) return;", 2),
	line("+	const notShared ="),
	line("+		if (notShared) return"),
	line("+	const failed ="),
	line("+						mark: accountMark(", 2),
	line('+							if (slot.route === "siwc") return'),
	line('+		slot.route === "siwc"', 4),
	line("+		if (account === undefined) return true;", 2),
	line("+		const mark = text(reading?.mark);"),
	line("+			...(mark === undefined"),
	line("+		const before = withoutReplaced(", 2),
	line("+						results.set(key,"),
	line("+		const after = withResults("),
	line("+			if (this.#marks.has(key)", 3),
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "text-without-address", pattern: /https:\/\/chatgpt\.com\/settings\/usage/g, replace: () => "https://chatgpt.com" },
	{ name: "clear-keeps-windows", pattern: /windows: \[\]/g, replace: () => "windows: previous.windows" },
	{ name: "clear-counts-as-newest", pattern: /reportedAt: previous\.reportedAt/g, replace: () => 'reportedAt: "2999-01-01T00:00:00.000Z"' },
	{ name: "siwc-token-is-sent", pattern: /\{ error: LIMITS_NOT_SHARED \}/g, replace: () => "{ access: slot.access }" },
	{ name: "mark-without-issuer", pattern: /slot\.issuer, /g, replace: () => "" },
	{ name: "mark-without-subject", pattern: /slot\.subject, /g, replace: () => "" },
	{ name: "mark-without-client", pattern: /, slot\.clientId/g, replace: () => "" },
	{ name: "mark-names-the-workspace", pattern: /extractChatGptSubscriptionIdentity\(access\) \?\? /g, replace: () => "" },
	{ name: "mark-needs-a-member", pattern: / \?\? extractChatGptSubscriptionAccountId\(access\)/g, replace: () => "" },
	{ name: "mark-is-readable", pattern: /createHash\("sha256"\)\.update\(identity\)\.digest\("hex"\)/g, replace: () => "identity" },
	{ name: "mark-not-read", pattern: /text\(reading\?\.mark\)/g, replace: () => "undefined" },
	{ name: "mark-not-written", pattern: /, mark: account\.mark \}/g, replace: () => " }" },
	{ name: "replaced-reading-stays", pattern: /withoutReplaced\(readUsageCache\(path\), accounts\)/g, replace: () => "readUsageCache(path)" },
	{ name: "store-not-cleared", pattern: /this\.#clearReplaced\(accounts\);/g, replace: () => "" },
	{ name: "first-pass-clears", pattern: /this\.#marks\.has\(key\) && /g, replace: () => "" },
	{ name: "mark-not-remembered", pattern: /this\.#marks\.set\(key, account\.mark\);/g, replace: () => "" },
];
