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

/**
 * Improvement 1061 (operator decisions, 2027-01-01): the ChatGPT plans that sign in the newer way, `siwc`, by the exact name OpenAI
 * gives them (openai/codex codex-rs/protocol/src/auth.rs). Everybody else signs in the older way, because OpenAI doesn't tell the
 * remaining limit of an account signed in the newer way (bugs 763 and 798). Free and Go have Codex, whose client the older way is,
 * only in the desktop app (learn.chatgpt.com/docs/pricing), so there GPT answers the newer way, without a limit to show.
 * This is the only line to change. With "every" the engine's questions reach the user again, a sign-in again keeps the way of its
 * account, and no usage note promises a limit after a new sign-in. Use it when OpenAI tells that limit, or when it closes the older
 * way: that one uses the client ID of OpenAI's own Codex CLI, and OpenAI asks other apps to use the newer one.
 */
export const CHATGPT_NEWER_WAY_FOR: readonly string[] | "every" = ["free", "go"];
/** The user picks the way in the engine's own questions, as before improvement 1061. */
export const NEWER_WAY_OPEN = (CHATGPT_NEWER_WAY_FOR as readonly string[] | "every") === "every";

/** Whether an account of this plan is offered the newer way. An unknown name and no name are not. */
export function newerWayFor(plan: unknown): boolean {
	return !NEWER_WAY_OPEN && typeof plan === "string" && CHATGPT_NEWER_WAY_FOR.includes(plan);
}

/** Engine pi-ai auth/oauth/chatgpt-subscription.js chatgptSubscriptionOAuth.login: the methods of the legacy route. */
export const CHATGPT_LOGIN_METHODS = {
	browser: { id: "browser", label: "Browser login (default)" },
	deviceCode: { id: "device_code", label: "Device code login (headless)" },
} as const;

/**
 * The label the gateway answers a login select with by itself; undefined leaves the question to the user. The gateway knows the way
 * (`newer`: the one more sign-in of a Free or Go account), and of the older way's methods only the browser one can be finished from
 * the gateway (terminalOnly), so nothing is asked.
 */
export function ownAnswer(provider: string, options: readonly string[], newer: boolean): string | undefined {
	if (NEWER_WAY_OPEN || provider !== CHATGPT_PROVIDER) return undefined;
	const labels: readonly string[] = newer ? [CHATGPT_ROUTES.siwc.label] : [CHATGPT_ROUTES.legacy.label, CHATGPT_LOGIN_METHODS.browser.label];
	return labels.find((label) => options.includes(label));
}

/** An answer that picks the newer way of ChatGPT by hand. Only a page from before improvement 1061, or another program, sends it. */
export function newerWayRefused(provider: string, answer: string): boolean {
	return !NEWER_WAY_OPEN && provider === CHATGPT_PROVIDER && (answer === CHATGPT_ROUTES.siwc.label || answer === CHATGPT_ROUTES.siwc.id);
}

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
