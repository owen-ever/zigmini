// Web onboarding todo 2: the shapes the accounts service (src/accounts/service.ts) hands to its routes, the web and the app.
// None of them carries a key, a pasted code, a token, an e-mail address or an organization name (plan IS-8).
import type { ClaudeLoginMethod } from "./engine-methods.ts";

export type Surface = "mac" | "device";
/** Who started a login: the Mac web (deviceId null) or one approved phone. Only that owner sees and answers the login. */
export interface LoginOwner {
	readonly surface: Surface;
	readonly deviceId: string | null;
}

export type LoginPhase = "starting" | "url" | "prompt" | "done" | "failed" | "interrupted";

export interface LoginPrompt {
	readonly dialogId: string;
	readonly method: "select" | "input" | "confirm" | "editor";
	/** Engine text, shown verbatim (English). */
	readonly title: string;
	readonly message?: string;
	readonly placeholder?: string;
	/** A select is answered with one of these labels (engine modes/rpc/login-prompts.js:38-43). */
	readonly options?: readonly string[];
	/** Engine login dialogs carry no secret marker; every typed answer may be a code or a key, so the gateway marks them all. */
	readonly secret: boolean;
}

export interface LoginView {
	readonly provider: string;
	readonly phase: LoginPhase;
	/** The account a sign-in again is for; none on a sign-in that adds one. The app ends it before it removes that account. */
	readonly slotId?: string;
	readonly url?: string;
	readonly progress?: string;
	readonly prompt?: LoginPrompt;
	/**
	 * Bug 620: the Claude method the starter picked. The engine opens its code prompt in a Browser login too, as a spare way
	 * while it waits for the browser approval, so the web shows that prompt folded instead of as the step to do.
	 */
	readonly method?: ClaudeLoginMethod;
	/**
	 * Work 47ca2c5d: the starter pressed what opens the sign-in address. The web page keeps nothing of its own, so a page that
	 * loads again reads here that it waits for the approval, and does not tell the user to open the address a second time.
	 */
	readonly opened?: true;
	/**
	 * Work 47ca2c5d: the starter's page has shown how the login ended. A page that loads later shows an end only while this is
	 * not set: an end that came while no page looked is told once, and an old one does not come back with every opening.
	 */
	readonly seen?: true;
	/** A stable code: unsafe_url, deadline, cancelled, login_failed, engine_error, or the reason a login was interrupted. */
	readonly error?: string;
	readonly message?: string;
}

export interface AuthProvider {
	readonly id: string;
	readonly name: string;
	readonly authType: string;
	readonly configured: boolean;
	readonly keyHint?: string;
}

export interface AccountRow {
	readonly name: string;
	readonly pinned: boolean;
	/** The account test takes this account (src/accounts/service.ts accountCanTest). */
	readonly canTest: boolean;
	/** The engine removes this account (src/accounts/service.ts accountCanRemove). */
	readonly canRemove: boolean;
	readonly source?: string;
	readonly blocked?: boolean;
	readonly blockedReason?: string;
	readonly signedOut?: boolean;
	readonly signIn?: string;
	readonly store?: string;
	readonly unused?: boolean;
	readonly route?: string;
	/** Improvement 1061: GPT answers this ChatGPT account only after one more sign-in (src/accounts/service.ts offersOneMore). */
	readonly oneMoreSignIn?: boolean;
}

export type ProviderState = "ok" | "needs_attention" | "none";

export interface AccountsStatus {
	readonly ready: boolean;
	readonly unsupported: boolean;
	readonly providers: readonly { readonly id: string; readonly name: string; readonly state: ProviderState }[];
}

export type LoginAnswer = string | { readonly cancelled: true };

export class AccountsError extends Error {
	constructor(
		readonly code: string,
		readonly status: number,
		/** A sanitized engine message, never set for key operations. */
		readonly detail?: string,
	) {
		super(code);
	}
}
