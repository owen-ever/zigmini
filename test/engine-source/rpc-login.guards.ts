import { deepStrictEqual, match, rejects, strictEqual, throws } from "node:assert/strict";
import { patchFile } from "../fixtures/engine-source.ts";
import { call, connected, type Connection, fn, loadConnection, type Loose, type Modules } from "../fixtures/engine-source-connection.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// The rpc-login patch: the engine's RPC login, which the gateway's accounts screen drives. Bug 617: a Claude CLI account
// keeps its sign-in in Claude Code, so the token lookup of a re-login failed ("OAuth account not found"); it now goes to the
// provider's own login. Bug 618: a cancelled re-login ended with the abort's own text, which the gateway does not read as a
// cancel. The other half of bug 618, the device ID of Continue with ChatGPT, is upstream's now: DEVICE_ID_GUARD also runs on
// the engine as released. The guards drive login_start on a real connection; no login leaves the process.
export type { Modules };
const NAME = "rpc-login";
export const PATCH = patchFile("senpi", NAME);
const ACCOUNTS = "core/credential-accounts.ts";
const PROMPTS = "modes/rpc/login-prompts.ts";
const HANDLER = "modes/rpc/connection-handler.ts";
export const load = (src: string, root: string, options: { readonly without?: boolean; readonly stock?: boolean } = {}): Promise<Modules> =>
	loadConnection(src, root, NAME, [ACCOUNTS, PROMPTS], options);

const CLAUDE = "anthropic-subscription";
const CHATGPT = "chatgpt-subscription";
const EXPIRES = 4102444800000;
const cliSlot = (name: string) => ({ name, source: "login", store: "claude-cli", dirId: "guarddir01", signedInAt: 1765000000000, signInRequired: "login_expired" });
const tokenSlot = (name: string) => ({ name, source: "login", access: `guard-access-${name}`, refresh: `guard-refresh-${name}`, expires: EXPIRES });
const claudePool = (accounts: object[]) => ({ type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed", expires: EXPIRES, accounts });
const AUTH = { [CLAUDE]: claudePool([cliSlot("default")]), [CHATGPT]: { type: "oauth", ...tokenSlot("gpt1"), accounts: [tokenSlot("gpt1")] } };

interface LoginOptions { readonly reauthorize?: { readonly access?: string }; readonly reauthorizeSlot?: string; readonly getDeviceId?: () => string }
interface Login { readonly provider: string; readonly options: LoginOptions }

/** Replaces the runtime's login, the last step before a provider, and records what reached it. */
function onLogin(c: Connection, answer: (signal: AbortSignal) => Promise<unknown>): Login[] {
	const logins: Login[] = [];
	Object.defineProperty(c.modelRuntime, "login", { value: (provider: string, _type: string, interaction: { readonly signal: AbortSignal }, options: LoginOptions) => {
		logins.push({ provider, options });
		return answer(interaction.signal);
	} });
	return logins;
}
const start = async (c: Connection, provider: string, slotId?: string): Promise<void> => {
	await c.data({ type: "login_start", provider, ...(slotId === undefined ? {} : { slotId }) });
};
const end = (c: Connection): Promise<Loose> => c.next("the end of the login", (record) => record.type === "auth_login_end");
const deviceId = (c: Connection): unknown => call(c.settingsManager, "getOrCreateDeviceId");

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a login its client cancelled ends 'Login cancelled' whatever its abort raised, and any other ends with its own text",
		run(m) {
			const endError = fn(m.at(PROMPTS), "loginEndError");
			const cancelled = AbortSignal.abort();
			for (const raised of [new DOMException("The operation was aborted.", "AbortError"), new Error("Claude sign-in failed"), "raw"])
				strictEqual(endError(raised, cancelled), "Login cancelled");
			const running = new AbortController().signal;
			strictEqual(endError(new Error("OAuth account not found: ghost"), running), "OAuth account not found: ghost");
			strictEqual(endError(new Error(""), running), "");
			strictEqual(endError("plain text", running), "plain text");
		},
	},
	{
		name: "only a stored Claude CLI slot of that exact name and provider is a Claude CLI account",
		run(m) {
			const isCli = fn(m.at(ACCOUNTS), "isClaudeCliAccount");
			const of = (data: Loose) => ({ get: (provider: string) => data[provider] });
			const stored = of({ [CLAUDE]: claudePool([tokenSlot("token1"), cliSlot("default")]), [CHATGPT]: AUTH[CHATGPT] });
			deepStrictEqual(["default", "token1", "ghost"].map((name) => isCli(stored, CLAUDE, name)), [true, false, false]);
			strictEqual(isCli(stored, CHATGPT, "gpt1"), false);
			strictEqual(isCli(of({ [CLAUDE]: { type: "api_key", key: "guard-key", accounts: [cliSlot("default")] } }), CLAUDE, "default"), false);
			strictEqual(isCli(of({ [CLAUDE]: { type: "oauth", ...tokenSlot("default") } }), CLAUDE, "default"), false);
			strictEqual(isCli(of({}), CLAUDE, "default"), false);
			throws(() => isCli(stored, CLAUDE, "../default"), /Invalid account name/);
		},
	},
	{
		name: "in the engine's own storage every Claude account, a migrated token one too, is a Claude CLI account its token lookup cannot name",
		run(m) {
			const storage = call(m.at("core/auth-storage.ts").AuthStorage, "inMemory", { ...AUTH, [CLAUDE]: claudePool([cliSlot("default"), tokenSlot("legacy1")]) });
			for (const name of ["default", "legacy1"]) {
				strictEqual(fn(m.at(ACCOUNTS), "isClaudeCliAccount")(storage, CLAUDE, name), true, name);
				throws(() => fn(m.at(ACCOUNTS), "selectedOAuthAccount")(storage, CLAUDE, name), new RegExp(`^Error: OAuth account not found: ${name}$`));
			}
		},
	},
	{
		name: "a re-login of a Claude CLI account runs the provider's own login for that account, with no token to re-authorize",
		run: connected({ auth: AUTH }, async (c) => {
			const logins = onLogin(c, async () => ({}));
			await start(c, CLAUDE, "default");
			const ended = await end(c);
			deepStrictEqual([ended.provider, ended.success, ended.error], [CLAUDE, true, undefined]);
			strictEqual(logins.length, 1);
			const { provider, options } = logins[0]!;
			deepStrictEqual([provider, options.reauthorizeSlot, "reauthorize" in options], [CLAUDE, "default", false]);
			strictEqual(options.getDeviceId?.(), deviceId(c));
		}),
	},
	{
		name: "a cancelled re-login ends 'Login cancelled', not with the abort's own text",
		run: connected({ auth: AUTH }, async (c) => {
			const logins = onLogin(c, (signal) => new Promise((_resolve, reject) => { signal.addEventListener("abort", () => reject(signal.reason), { once: true }); }));
			await start(c, CHATGPT, "gpt1");
			strictEqual(logins.length, 1);
			await c.data({ type: "login_cancel", provider: CHATGPT });
			const ended = await end(c);
			deepStrictEqual([ended.success, ended.error], [false, "Login cancelled"]);
		}),
	},
];

/** Upstream took this over (senpi#7127): it holds on the engine as released, so the patch no longer carries it. */
export const DEVICE_ID_GUARD: Guard<Modules> = {
	name: "a new login and a re-login both reach the provider with this installation's device ID",
	run: connected({ auth: AUTH }, async (c) => {
		const seen: (LoginOptions | undefined)[] = [];
		call(c.authStorage, "registerOAuthProvider", "zgw-guard-oauth", {
			name: "Guard", login: async (_interaction: unknown, options?: LoginOptions) => { seen.push(options); return { type: "oauth", ...tokenSlot("guard") }; },
		});
		await start(c, "zgw-guard-oauth");
		strictEqual((await end(c)).success, true);
		const logins = onLogin(c, async () => ({}));
		await start(c, CHATGPT, "gpt1");
		await c.next("the end of the re-login", (record) => record.type === "auth_login_end" && record.provider === CHATGPT);
		const id = deviceId(c);
		match(String(id), /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
		deepStrictEqual([seen.map((options) => options?.getDeviceId?.()), logins.map(({ options }) => options.getDeviceId?.())], [[id], [id]]);
		const storage = c.authStorage;
		call(storage, "registerOAuthProvider", "zgw-guard-oauth", { name: "Guard", login: async () => { throw new Error("Login cancelled"); } });
		await rejects(call(storage, "login", "zgw-guard-oauth", { onAuth() {}, onDeviceCode() {}, onPrompt: async () => "", onSelect: async () => undefined }) as Promise<void>, /^Error: Login cancelled$/);
	}),
};

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	DEVICE_ID_GUARD,
	{
		name: "a re-login of an account with a token still re-authorizes that account",
		run: connected({ auth: AUTH }, async (c) => {
			const logins = onLogin(c, async () => ({}));
			await start(c, CHATGPT, "gpt1");
			strictEqual((await end(c)).success, true);
			deepStrictEqual(logins.map(({ options }) => [options.reauthorizeSlot, options.reauthorize?.access]), [["gpt1", "guard-access-gpt1"]]);
		}),
	},
	{
		name: "a re-login of a name with no stored account ends with the engine's not-found error, and a failed one with its own",
		run: connected({ auth: AUTH }, async (c) => {
			const logins = onLogin(c, async () => { throw new Error("oauth port busy"); });
			await start(c, CLAUDE, "ghost");
			const ghost = await end(c);
			deepStrictEqual([ghost.success, ghost.error, logins.length], [false, "OAuth account not found: ghost", 0]);
			await start(c, CHATGPT, "gpt1");
			const failed = await c.next("the end of the failed login", (record) => record.type === "auth_login_end" && record.provider === CHATGPT);
			deepStrictEqual([failed.success, failed.error], [false, "oauth port busy"]);
		}),
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes the account lookup, the login prompts and the connection handler only",
		run: ({ targets }) => deepStrictEqual(targets, [ACCOUNTS, HANDLER, PROMPTS].map((path) => `packages/coding-agent/src/${path}`)),
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ anchor: "+\tassertValidAccountName(name);", lines: 1 },
	{ anchor: '+\tif (stored?.type !== "oauth") return false;', lines: 1 },
	{ anchor: "+\treturn listSlots(stored).some((slot) =>", lines: 1 },
	{ anchor: "+\t\t\t\tconst reauthorize = isClaudeCliAccount(", lines: 1 },
	{ anchor: "+\t\t\t\t\t{ ...(reauthorize === undefined ? {} : { reauthorize }),", lines: 1 },
	{ anchor: "+\t\t\tconst error = loginEndError(loginError, controller.signal);", lines: 1 },
	{ anchor: "+\tif (cancelSignal.aborted) return", lines: 1 },
	{ anchor: "+\treturn error instanceof Error ? error.message : String(error);", lines: 1 },
].map((region) => ({ file: PATCH, ...region }));
// apply-patch checks hunk line counts and the leading "+", so every mutant rewrites one added line in place.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "statement-dropped", pattern: /(?<=^\+\t)(?:assertValidAccountName\(name\)|if \(.*\) return .*);$/g, replace: () => "" },
	{ name: "cli-check-inverted", pattern: /isClaudeCliAccount\(/g, replace: () => "!isClaudeCliAccount(" },
	{ name: "cancel-check-inverted", pattern: /\(cancelSignal\.aborted\)/g, replace: () => "(!cancelSignal.aborted)" },
	{ name: "cancel-not-seen", pattern: /loginEndError\(loginError, controller\.signal\)/g, replace: () => "loginEndError(loginError, settled.signal)" },
	{ name: "message-stringified", pattern: /error instanceof Error \? error\.message : String\(error\)/g, replace: () => "String(error)" },
];
