import { deepStrictEqual, rejects, strictEqual, throws } from "node:assert/strict";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { importPlaced, MANIFEST, patchedEngine, PIN, SENPI } from "./engine-5179-patched.ts";

// Bugs 617 and 618: the rpc-login patch fixes the engine's RPC login, the path the gateway's accounts screen drives.
// 617: a Claude CLI account keeps its sign-in in Claude Code, so it projects to no OAuth token and the re-login's token
// lookup failed ("OAuth account not found"); isClaudeCliAccount sends it to the provider's own login instead.
// 618: AuthStorage.login dropped the caller's options, so Continue with ChatGPT never got the device ID it needs; and a
// cancelled re-login ended with the abort's own text, which the gateway does not read as a cancel (loginEndError).
// The startLogin wiring in connection-handler.js runs end to end in test/contract/accounts-relogin.contract.test.ts.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-rpc-login.patch`;
const CONNECTION_HANDLER = `${SENPI}/modes/rpc/connection-handler.js`;
const LOGIN_PROMPTS = `${SENPI}/modes/rpc/login-prompts.js`;
const AUTH_STORAGE = `${SENPI}/core/auth-storage.js`;
const CREDENTIAL_ACCOUNTS = `${SENPI}/core/credential-accounts.js`;

type Stored = Record<string, unknown>;
interface Storage { get(provider: string): unknown }
interface AuthStorageInstance extends Storage {
	registerOAuthProvider(provider: string, oauth: unknown): void;
	login(provider: string, callbacks: Record<string, unknown>, options?: Record<string, unknown>): Promise<void>;
}
export interface Modules {
	readonly prompts: { loginEndError(error: unknown, cancelSignal: AbortSignal): string };
	readonly accounts: {
		isClaudeCliAccount(storage: Storage, provider: string, name: string): boolean;
		selectedOAuthAccount(storage: Storage, provider: string, name: string): unknown;
	};
	readonly AuthStorage: { inMemory(data?: Record<string, Stored>): AuthStorageInstance };
	readonly integrity: () => void;
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const rpc = await importPlaced(patched, [LOGIN_PROMPTS]);
	const core = await importPlaced(patched, [AUTH_STORAGE, CREDENTIAL_ACCOUNTS]);
	return {
		prompts: rpc[LOGIN_PROMPTS] as unknown as Modules["prompts"],
		accounts: core[CREDENTIAL_ACCOUNTS] as unknown as Modules["accounts"],
		AuthStorage: (core[AUTH_STORAGE] as { AuthStorage: Modules["AuthStorage"] }).AuthStorage,
		integrity: () => patched.integrity([CONNECTION_HANDLER, LOGIN_PROMPTS, AUTH_STORAGE, CREDENTIAL_ACCOUNTS]),
	};
}

const CLAUDE = "anthropic-subscription", CHATGPT = "chatgpt-subscription";
const EXPIRES = 4102444800000;
const cliSlot = (name: string) => ({ name, source: "login", store: "claude-cli", dirId: "guarddir01", signedInAt: 1765000000000, signInRequired: "login_expired" });
const tokenSlot = (name: string) => ({ name, source: "login", access: `guard-access-${name}`, refresh: `guard-refresh-${name}`, expires: EXPIRES });
const claudePool = (accounts: unknown[]) => ({ type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed", expires: EXPIRES, accounts });
const storageOf = (data: Record<string, unknown>): Storage => ({ get: (provider) => data[provider] });
const cancelled = () => { const controller = new AbortController(); controller.abort(); return controller.signal; };

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "5179 rpc-login: a login its client cancelled ends 'Login cancelled' whatever its abort raised",
		run({ prompts }) {
			for (const raised of [new DOMException("The operation was aborted.", "AbortError"), new Error("Claude sign-in failed"), "raw"]) {
				strictEqual(prompts.loginEndError(raised, cancelled()), "Login cancelled");
			}
		},
	},
	{
		name: "5179 rpc-login: a login that was not cancelled ends with its own error text",
		run({ prompts }) {
			const running = new AbortController().signal;
			strictEqual(prompts.loginEndError(new Error("OAuth account not found: ghost"), running), "OAuth account not found: ghost");
			strictEqual(prompts.loginEndError(new Error(""), running), "");
			strictEqual(prompts.loginEndError("plain text", running), "plain text");
		},
	},
	{
		name: "5179 rpc-login: only a stored Claude CLI slot of that exact name and provider is a Claude CLI account",
		run({ accounts }) {
			const storage = storageOf({ [CLAUDE]: claudePool([null, "x", tokenSlot("token1"), cliSlot("default")]), [CHATGPT]: { type: "oauth", ...tokenSlot("default"), accounts: [tokenSlot("default")] } });
			deepStrictEqual(["default", "token1", "ghost"].map((name) => accounts.isClaudeCliAccount(storage, CLAUDE, name)), [true, false, false]);
			strictEqual(accounts.isClaudeCliAccount(storage, CHATGPT, "default"), false);
			strictEqual(accounts.isClaudeCliAccount(storageOf({ [CLAUDE]: { type: "api_key", key: "guard-key", accounts: [cliSlot("default")] } }), CLAUDE, "default"), false);
			strictEqual(accounts.isClaudeCliAccount(storageOf({ [CLAUDE]: { type: "oauth", ...tokenSlot("default") } }), CLAUDE, "default"), false);
			strictEqual(accounts.isClaudeCliAccount(storageOf({}), CLAUDE, "default"), false);
			throws(() => accounts.isClaudeCliAccount(storage, CLAUDE, "../default"), /Invalid account name/);
		},
	},
	{
		name: "5179 rpc-login: in the engine's own storage every Claude account (a legacy token one is migrated) is a Claude CLI account its token lookup cannot name",
		run({ accounts, AuthStorage }) {
			const storage = AuthStorage.inMemory({
				[CLAUDE]: claudePool([cliSlot("default"), tokenSlot("legacy1")]),
				[CHATGPT]: { type: "oauth", ...tokenSlot("gpt1"), accounts: [tokenSlot("gpt1")] },
			});
			for (const name of ["default", "legacy1"]) {
				strictEqual(accounts.isClaudeCliAccount(storage, CLAUDE, name), true, name);
				throws(() => accounts.selectedOAuthAccount(storage, CLAUDE, name), new RegExp(`^Error: OAuth account not found: ${name}$`));
			}
			strictEqual(accounts.isClaudeCliAccount(storage, CHATGPT, "gpt1"), false);
			strictEqual((accounts.selectedOAuthAccount(storage, CHATGPT, "gpt1") as { access?: string }).access, "guard-access-gpt1");
		},
	},
	{
		name: "5179 rpc-login: AuthStorage.login hands the caller's options to the provider's login and still stores its credential",
		async run({ AuthStorage }) {
			const provider = "zgw-guard-oauth";
			const seen: unknown[] = [];
			const storage = AuthStorage.inMemory();
			storage.registerOAuthProvider(provider, {
				name: "Guard", login: async (_interaction: unknown, options?: unknown) => { seen.push(options); return { type: "oauth", ...tokenSlot("guard") }; },
			});
			const callbacks = { onAuth: () => {}, onDeviceCode: () => {}, onPrompt: async () => "", onSelect: async () => undefined };
			const deviceId = crypto.randomUUID();
			await storage.login(provider, callbacks, { getDeviceId: () => deviceId });
			await storage.login(provider, callbacks);
			strictEqual(seen.length, 2);
			strictEqual((seen[0] as { getDeviceId?: () => string } | undefined)?.getDeviceId?.(), deviceId);
			strictEqual(seen[1], undefined);
			strictEqual((storage.get(provider) as { access?: string } | undefined)?.access, "guard-access-guard");
			storage.registerOAuthProvider(provider, { name: "Guard", login: async () => { throw new Error("Login cancelled"); } });
			await rejects(storage.login(provider, callbacks, { getDeviceId: () => deviceId }), /^Error: Login cancelled$/);
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "5179 rpc-login patch binds its four engine files to the manifest", run: ({ integrity }) => integrity() },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+export function loginEndError(error, cancelSignal) {", lines: 5 },
	{ file: PATCH, anchor: "+export function isClaudeCliAccount(storage, provider, name) {", lines: 6 },
	{ file: PATCH, anchor: "+    async login(providerId, callbacks, options) {", lines: 1 },
	{ file: PATCH, anchor: "+        const credential = await oauth.login(interaction, options);", lines: 1 },
];
// apply-patch checks hunk line counts, so each mutant rewrites one added line in place.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "cancel-check-inverted", pattern: /if \(cancelSignal\.aborted\)/g, replace: () => "if (!cancelSignal.aborted)" },
	{ name: "cancel-text-changed", pattern: /return "Login cancelled";/g, replace: () => "return \"The operation was aborted.\";" },
	{ name: "message-stringified", pattern: /error instanceof Error \? error\.message : String\(error\)/g, replace: () => "String(error)" },
	{ name: "name-check-dropped", pattern: /^\+ {4}assertValidAccountName\(name\);$/g, replace: () => "+" },
	{ name: "store-check-dropped", pattern: / && stringField\(slot, "store"\) === "claude-cli"/g, replace: () => "" },
	{ name: "oauth-type-check-dropped", pattern: /stored\?\.type === "oauth" && /g, replace: () => "stored !== undefined && " },
	{ name: "options-not-passed", pattern: /oauth\.login\(interaction, options\)/g, replace: () => "oauth.login(interaction)" },
	{ name: "options-param-dropped", pattern: /login\(providerId, callbacks, options\)/g, replace: () => "login(providerId, callbacks)" },
];
