// Web onboarding todo 1: fake sign-in providers for the contract harness option `fakeAuth` (test/contract/harness.ts).
//
// Imported by the engine as an extension (default export): it registers `zgw-fake-oauth`, an OAuth provider whose login
// emits an auth URL, a progress line, a method select, a pasted-code prompt and, on a later login, a name prompt shaped
// like the Claude one (engine anthropic-subscription/oauth-login.js:41-57); and `zgw-fake-key`, a provider that only
// takes an API key. Both serve the harness fake model through the auth gate below.
//
// Run as a script (`bun test/fixtures/fake-oauth-provider.ts`) it is that auth gate: an HTTP server in front of the
// harness fake model that answers only requests carrying the fake key or a token one of these logins issued, so a turn
// shows which credential the engine sent. The gate log names the credential by a label, never by its value.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";

export const FAKE_OAUTH_PROVIDER = "zgw-fake-oauth";
export const FAKE_KEY_PROVIDER = "zgw-fake-key";
export const FAKE_AUTH_MODEL = "fake-auth-1";
/** The only API key `zgw-fake-key` accepts, and the only pasted code `zgw-fake-oauth` accepts. Never logged or published. */
export const FAKE_KEY = "zgw-test-secret-7f3a91";
export const FAKE_CODE = "zgw-test-code-55aa";
export const FAKE_LOGIN_METHOD_PROMPT = {
	message: "Select ZGW fake login method:",
	options: [
		{ id: "browser", label: "Browser login (default)" },
		{ id: "manual", label: "Paste code login (headless)" },
	],
} as const;
export const FAKE_PASTE_CODE_MESSAGE = "Paste the code shown after you sign in:";
/** The ChatGPT browser prompt (pi-ai auth/oauth/chatgpt-subscription.js:277): a code or the whole redirect URL. */
export const FAKE_BROWSER_PASTE_MESSAGE = "Complete login in your browser, or paste the authorization code / redirect URL here:";
export const FAKE_REDIRECT_URI = "http://localhost:1455/auth/callback";
export const FAKE_PROGRESS = "Waiting for the fake sign-in to finish";
export const FAKE_ACCESS_PREFIX = "zgw-fake-access-";

interface LoginState {
	readonly issued: number;
	readonly accounts: readonly string[];
}

// The engine refuses `secret` login prompts to RPC clients without secret input (core/extensions/secret-input.js); the real
// flows send none: Claude asks untyped prompts, ChatGPT a `manual_code` prompt. The fake asks the same two shapes.
interface Prompt {
	readonly type?: "manual_code";
	readonly message: string;
	readonly placeholder?: string;
}
export interface Callbacks {
	onAuth(info: { url: string; instructions?: string }): void;
	onPrompt(prompt: Prompt): Promise<string>;
	onProgress?(message: string): void;
	onSelect(prompt: { message: string; options: readonly { id: string; label: string }[] }): Promise<string | undefined>;
	signal?: AbortSignal;
}
interface Credentials {
	readonly access: string;
	readonly refresh: string;
	readonly expires: number;
}
interface ExtensionApi {
	registerProvider(name: string, config: Record<string, unknown>): void;
}

function statePath(): string {
	const path = process.env.ZGW_FAKE_AUTH_STATE;
	if (!path) throw new Error("fake_auth_state_unset");
	return path;
}

function readState(): LoginState {
	const path = statePath();
	return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as LoginState : { issued: 0, accounts: [] };
}

export function accountNamePrompt(existing: readonly string[]): Prompt {
	const fallback = `account-${existing.length + 1}`;
	return {
		message: `Name for this account (existing: ${existing.join(", ")}; press Enter to add ${fallback}, or type an existing name to refresh it)`,
		placeholder: fallback,
	};
}

export function pastedCode(input: string, state: string): string {
	const trimmed = input.trim();
	if (!trimmed.includes("://")) return trimmed;
	const url = new URL(trimmed);
	if (url.searchParams.get("state") !== state) throw new Error("State mismatch");
	return url.searchParams.get("code") ?? "";
}

export async function fakeLogin(callbacks: Callbacks): Promise<Credentials> {
	const state = readState();
	const issued = state.issued + 1;
	const loginState = String(issued);
	callbacks.onAuth({ url: `https://example.com/fake-login?state=${loginState}` });
	callbacks.onProgress?.(FAKE_PROGRESS);
	const method = await callbacks.onSelect(FAKE_LOGIN_METHOD_PROMPT);
	if (method === undefined) throw new Error("Login cancelled");
	const pasted = method === "manual"
		? await callbacks.onPrompt({ message: FAKE_PASTE_CODE_MESSAGE })
		: await callbacks.onPrompt({ type: "manual_code", message: FAKE_BROWSER_PASTE_MESSAGE, placeholder: FAKE_REDIRECT_URI });
	if (pastedCode(pasted, loginState) !== FAKE_CODE) throw new Error("The pasted code was not accepted");
	let name = "default";
	if (state.accounts.length > 0) {
		const prompt = accountNamePrompt(state.accounts);
		name = (await callbacks.onPrompt(prompt)).trim() || (prompt.placeholder as string);
	}
	writeFileSync(statePath(), JSON.stringify({
		issued, accounts: state.accounts.includes(name) ? state.accounts : [...state.accounts, name],
	} satisfies LoginState));
	return { access: `${FAKE_ACCESS_PREFIX}${issued}`, refresh: `zgw-fake-refresh-${issued}`, expires: Date.now() + 365 * 24 * 60 * 60 * 1000 };
}

export default function fakeOAuthProvider(pi: ExtensionApi): void {
	const gate = process.env.ZGW_FAKE_AUTH_URL;
	if (!gate) throw new Error("fake_auth_gate_unset");
	const models = [{
		id: FAKE_AUTH_MODEL, name: "Fake auth model", reasoning: false, input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 128_000, maxTokens: 4096,
	}];
	pi.registerProvider(FAKE_OAUTH_PROVIDER, {
		baseUrl: `${gate}/v1`, api: "openai-completions", models,
		oauth: {
			name: "ZGW Fake OAuth",
			login: fakeLogin,
			refreshToken: async (credentials: Credentials) => credentials,
			getApiKey: (credentials: Credentials) => credentials.access,
		},
	});
	pi.registerProvider(FAKE_KEY_PROVIDER, { baseUrl: `${gate}/v1`, api: "openai-completions", models });
}

export function credentialLabel(authorization: string | null): string | null {
	const bearer = authorization?.startsWith("Bearer ") ? authorization.slice("Bearer ".length) : "";
	if (bearer === FAKE_KEY) return "key";
	if (/^zgw-fake-access-\d+$/.test(bearer)) return `access-${bearer.slice(FAKE_ACCESS_PREFIX.length)}`;
	return null;
}

if (import.meta.main) {
	const upstream = process.env.FAKE_AUTH_UPSTREAM;
	const log = process.env.FAKE_AUTH_LOG;
	if (!upstream || !log) throw new Error("fake_auth_gate_env_missing");
	const server = Bun.serve({
		port: Number(process.env.FAKE_AUTH_PORT ?? 0),
		hostname: "127.0.0.1",
		idleTimeout: 0,
		async fetch(req) {
			const url = new URL(req.url);
			const label = credentialLabel(req.headers.get("authorization"));
			appendFileSync(log, `${JSON.stringify({ at: Date.now(), method: req.method, path: url.pathname, credential: label ?? "rejected" })}\n`);
			if (label === null) return Response.json({ error: { message: "Incorrect API key provided", type: "invalid_request_error" } }, { status: 401 });
			if (url.pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: FAKE_AUTH_MODEL, object: "model" }] });
			const forwarded = await fetch(`${upstream}${url.pathname}`, { method: req.method, headers: { "content-type": "application/json" }, body: await req.text() });
			return new Response(forwarded.body, { status: forwarded.status, headers: forwarded.headers });
		},
	});
	console.log(`fake auth gate listening on ${server.port}`);
}
