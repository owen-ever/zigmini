// Web onboarding todo 1: the login facts of the pinned engine that the gateway fixes instead of reading them live, used by the
// accounts service, its routes, the web and the app (plan web-onboarding-login, todos 2, 4, 7, 9). Every value here is
// re-derived from the engine the tests run on by test/unit/engine-auth-methods.guards.ts, which fails when the engine changes it.
// Over RPC a login select is answered with the option label (engine modes/rpc/login-prompts.js:38), so labels are part of the fact.

export const CLAUDE_PROVIDER = "anthropic-subscription";
export const CHATGPT_PROVIDER = "chatgpt-subscription";
/** IS-4: shown first, in this order; every other provider follows in the engine's own order. */
export const PRIMARY_PROVIDERS: readonly string[] = [CLAUDE_PROVIDER, CHATGPT_PROVIDER];

/** Engine anthropic-subscription/oauth-login.js ANTHROPIC_LOGIN_METHOD_PROMPT. */
export const CLAUDE_LOGIN_METHODS = {
	browser: { id: "browser", label: "Browser login (default)" },
	copyCode: { id: "copy_code", label: "Copy code login (headless)" },
} as const;
export type ClaudeLoginMethod = (typeof CLAUDE_LOGIN_METHODS)[keyof typeof CLAUDE_LOGIN_METHODS]["id"];
/** Engine anthropic-subscription/oauth-login.js promptAccountName: the name prompt of a second Claude login starts with this. */
export const CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX = "Name for this account (existing: ";

/**
 * Engine pi-ai providers/chatgpt-subscription.js: a new ChatGPT login first asks this route select. `siwc` is a browser login that
 * also takes the pasted final redirect URL; `legacy` then asks CHATGPT_LOGIN_METHODS. A login with `slotId` skips the select and
 * reuses the route stored with that account.
 */
export const CHATGPT_ROUTES = {
	siwc: { id: "siwc", label: "Continue with ChatGPT" },
	legacy: { id: "legacy", label: "Legacy sign-in (existing users)" },
} as const;

/** Engine pi-ai auth/oauth/chatgpt-subscription.js chatgptSubscriptionOAuth.login: the methods of the legacy route. */
export const CHATGPT_LOGIN_METHODS = {
	browser: { id: "browser", label: "Browser login (default)" },
	deviceCode: { id: "device_code", label: "Device code login (headless)" },
} as const;

/**
 * Providers whose every login flow ends in a device user code (pi-ai auth/oauth flows that notify `device_code` and never
 * `auth_url`). The engine sends only the verification URL over RPC, not the user code (connection-handler.js startLogin
 * onDeviceCode), so the gateway cannot finish these logins (plan D5).
 */
export const DEVICE_CODE_ONLY_PROVIDERS: readonly string[] = ["github-copilot", "kimi-coding", "meta", "xai"];

/** Plan D5: a provider, or one of its method labels, that only the terminal can finish until the engine sends the user code. */
export function terminalOnly(provider: string, methodLabel?: string): boolean {
	if (DEVICE_CODE_ONLY_PROVIDERS.includes(provider)) return true;
	return provider === CHATGPT_PROVIDER && methodLabel === CHATGPT_LOGIN_METHODS.deviceCode.label;
}
