// Work 47ca2c5d, lane "login": the scripted accounts routes of the captures. The page and every other route are the real
// gateway's; only what the accounts routes and the language setting answer is written here, so each state of a sign-in can be
// held as long as a capture needs. The shapes are those of src/accounts/types.ts. ChatGPT's typed prompt is the one its
// source asks (pi-ai auth/oauth/openai-chatgpt.js); Claude's questions stand in for the wording of its bundled file.
import type { Answer, Paused } from "./chrome.ts";

export const CLAUDE = "anthropic-subscription";
export const CHATGPT = "chatgpt-subscription";
const NAMES: Readonly<Record<string, string>> = { [CLAUDE]: "Anthropic Subscription (Claude Pro/Max)", [CHATGPT]: "ChatGPT Subscription" };
/** As long as a real sign-in address, so the captures show how a long address wraps. No real host or client is named. */
export const ADDRESS = "https://example.com/oauth/authorize?response_type=code&client_id=capture-client&redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback&scope=profile+offline_access&code_challenge_method=S256&code_challenge=capture-challenge-capture-challenge-capture&state=capture-state-capture-state";

export type Login = { readonly provider: string; readonly phase: string } & Readonly<Record<string, unknown>>;

const CLAUDE_PASTE = { dialogId: "capture-paste", method: "input", title: "Paste the code Anthropic shows after you sign in:", placeholder: "code#state", secret: true };
const CHATGPT_PASTE = { dialogId: "capture-paste", method: "input", title: "Complete login in your browser, or paste the final redirect URL here:", placeholder: "http://localhost:1455/auth/callback", secret: true };
const select = (title: string, options: readonly string[]) => ({ dialogId: `capture-${options.length}-${options[0]}`, method: "select", title, options, secret: false });

export const VIEWS = {
	starting: (provider: string): Login => ({ provider, phase: "starting" }),
	claudeMethods: { provider: CLAUDE, phase: "prompt", prompt: select("Select Anthropic login method:", ["Browser login (default)", "Copy code login (headless)"]) },
	claudeBrowser: { provider: CLAUDE, phase: "prompt", method: "browser", url: ADDRESS, prompt: CLAUDE_PASTE },
	chatgptBrowser: { provider: CHATGPT, phase: "prompt", url: ADDRESS, prompt: CHATGPT_PASTE },
	claudeCode: { provider: CLAUDE, phase: "prompt", method: "copy_code", url: ADDRESS, prompt: CLAUDE_PASTE },
	claudeName: { provider: CLAUDE, phase: "prompt", prompt: { dialogId: "capture-name", method: "input", title: "Name for this account (existing: default; press Enter to add account-2, or type an existing name to refresh it)", placeholder: "account-2", secret: true } },
	confirm: { provider: CLAUDE, phase: "prompt", prompt: { dialogId: "capture-confirm", method: "confirm", title: "Replace the sign-in that is stored for this account?", secret: false } },
	done: { provider: CLAUDE, phase: "done", method: "browser", url: ADDRESS },
	cancelled: { provider: CLAUDE, phase: "failed", error: "cancelled" },
	deadline: { provider: CLAUDE, phase: "failed", error: "deadline" },
	refused: { provider: CLAUDE, phase: "failed", error: "login_failed", message: "The authorization was denied on the sign-in page" },
	interrupted: { provider: CLAUDE, phase: "interrupted", error: "gateway_restarted" },
} as const satisfies Readonly<Record<string, Login | ((provider: string) => Login)>>;

const ok = (body: unknown): Answer => ({ status: 200, body });
const RUNNING = ["starting", "url", "prompt"];

export function scriptedAccounts() {
	const state = {
		language: "ko" as "ko" | "en",
		/** What the gateway's login view is now; a poll of the page brings it. */
		login: null as Login | null,
		/** What the next start or answer of the page turns the view into. */
		next: null as Login | null,
		signedIn: [] as string[],
		sent: [] as string[],
	};
	const account = (id: string) => (state.signedIn.includes(id) ? [{ name: "default", pinned: false, canTest: id === CLAUDE, canRemove: true, ...(id === CLAUDE ? { store: "claude-cli", signIn: "signed_in" } : {}) }] : []);
	const oauth = (id: string) => ({ id, name: NAMES[id], authType: "oauth", configured: state.signedIn.includes(id), deviceCodeOnly: false, accounts: account(id) });
	const listing = () => ({
		providers: [
			oauth(CLAUDE), oauth(CHATGPT), { id: "openai", name: "OpenAI", authType: "api_key", configured: false, deviceCodeOnly: false, accounts: [] },
			{ id: "xai", name: "xAI", authType: "oauth", configured: false, deviceCodeOnly: true, accounts: [] }, { id: "xai", name: "xAI", authType: "api_key", configured: false, deviceCodeOnly: true, accounts: [] },
		],
		login: state.login,
	});
	const status = () => ({
		ready: state.signedIn.length > 0, unsupported: false,
		providers: [CLAUDE, CHATGPT].map((id) => ({ id, name: NAMES[id], state: state.signedIn.includes(id) ? "ok" : "none" })).concat([{ id: "openai", name: "OpenAI", state: "none" }, { id: "xai", name: "xAI", state: "none" }]),
	});
	const mark = (field: "opened" | "seen", running: boolean): Answer => {
		if (state.login !== null && RUNNING.includes(state.login.phase) === running) state.login = { ...state.login, [field]: true };
		return ok({ login: state.login });
	};
	const answer = ({ method, path }: Paused): Answer => {
		if (path.startsWith("/api/settings/language")) return method === "GET" ? ok({ language: state.language }) : "pass";
		if (method !== "GET") state.sent.push(`${method} ${path}`);
		switch (`${method} ${path}`) {
			case "GET /api/accounts/status": return ok(status());
			case "GET /api/accounts": return ok(listing());
			case "GET /api/accounts/login": return ok({ login: state.login });
			case "GET /api/accounts/terminal": return ok({ command: "zigmini sign-in" });
			case "POST /api/accounts/login":
			case "POST /api/accounts/login/answer":
				state.login = state.next ?? state.login;
				state.next = null;
				return ok({ login: state.login });
			case "POST /api/accounts/login/cancel":
				state.login = state.login === null ? null : { provider: state.login.provider, phase: "failed", error: "cancelled" };
				return ok({ login: state.login });
			case "POST /api/accounts/login/opened": return mark("opened", true);
			case "POST /api/accounts/login/seen": return mark("seen", false);
			default: return { status: 404, body: { error: "not_found" } };
		}
	};
	return { state, answer };
}

export type Script = ReturnType<typeof scriptedAccounts>["state"];
