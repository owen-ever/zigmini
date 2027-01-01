export const ACCOUNTS_PATH: string;
export const ACCOUNTS_STATUS_PATH: string;
export const CLAUDE_PROVIDER: string;
export const CHATGPT_PROVIDER: string;
export const PRIMARY_PROVIDERS: readonly string[];
export const DEVICE_CODE_LABEL: string;
export const ACCOUNT_NAME_PROMPT_PREFIX: string;
export const CLAUDE_BROWSER_METHOD: string;
/** Work 47ca2c5d: the Claude sign-in methods the page names itself, by the engine's label; `key` leads to accounts.method.<key>. */
export const CLAUDE_METHODS: Readonly<Record<string, { readonly key: string; readonly recommended: boolean }>>;
export const LOGIN_POLL_MS: number;

export type ProviderState = "ok" | "needs_attention" | "none";

/** One account of GET /api/accounts (src/accounts/types.ts AccountRow). */
export interface AccountEntry {
	readonly name: string;
	readonly pinned: boolean;
	readonly canTest: boolean;
	readonly source?: string;
	readonly blocked?: boolean;
	readonly blockedReason?: string;
	readonly signedOut?: boolean;
	readonly signIn?: string;
	readonly store?: string;
	readonly unused?: boolean;
	readonly route?: string;
	readonly oneMoreSignIn?: boolean;
}
/** One listing row: a provider once per sign-in kind. */
export interface ProviderEntry {
	readonly id: string;
	readonly name: string;
	readonly authType: string;
	readonly configured: boolean;
	readonly keyHint?: string;
	readonly deviceCodeOnly: boolean;
	readonly accounts: readonly AccountEntry[];
}
/** The gateway's login view (src/accounts/types.ts LoginView). */
export interface LoginEntry {
	readonly provider: string;
	readonly phase: string;
	/** The account a sign-in again is for; none on a sign-in that adds one. */
	readonly slotId?: string;
	readonly url?: string;
	readonly progress?: string;
	readonly prompt?: {
		readonly dialogId: string;
		readonly method: string;
		readonly title: string;
		readonly message?: string;
		readonly placeholder?: string;
		readonly options?: readonly string[];
		readonly secret: boolean;
	};
	/** Bug 620: the Claude method the starter picked ("browser" or "copy_code"). */
	readonly method?: string;
	/** Work 47ca2c5d: the starter pressed what opens the address; the page then waits. */
	readonly opened?: boolean;
	/** Work 47ca2c5d: a page has shown how the login ended; no page shows it again. */
	readonly seen?: boolean;
	readonly error?: string;
	readonly message?: string;
}
export interface Listing {
	readonly providers: readonly ProviderEntry[];
	readonly login: LoginEntry | null;
}
/** GET /api/accounts/status. */
export interface StatusBody {
	readonly ready: boolean;
	readonly unsupported: boolean;
	readonly providers: readonly { readonly id: string; readonly name: string; readonly state: ProviderState }[];
}

export interface ProviderRow {
	readonly id: string;
	readonly name: string;
	readonly primary: boolean;
	readonly signIn: boolean;
	readonly key: boolean;
	readonly keyHint: string | null;
	readonly configured: boolean;
	readonly deviceCodeOnly: boolean;
	readonly state: ProviderState;
	readonly accounts: readonly AccountEntry[];
}
export interface AccountRow {
	readonly name: string;
	readonly pinned: boolean;
	readonly readOnly: boolean;
	readonly needsSignIn: boolean;
	/** The block's reason ("" when the engine gave none); null when the account is not blocked. */
	readonly blocked: string | null;
	readonly unused: boolean;
	readonly canTest: boolean;
	readonly canUp: boolean;
	readonly canDown: boolean;
	/** Improvement 1061: GPT answers this account only after one more sign-in. */
	readonly oneMore?: true;
}
export interface LoginPanelOption {
	/** The engine's label, which is also the answer. */
	readonly label: string;
	/** Dictionary keys of the page's own name of the method and of why to take it; null for an option the page does not name. */
	readonly name: string | null;
	readonly reason: string | null;
	readonly recommended: boolean;
	readonly terminalOnly: boolean;
}
/** Work 47ca2c5d: the state a sign-in shows. */
export type LoginStage = "starting" | "choose" | "ask" | "other" | "open" | "waiting" | "done" | "failed";
export interface LoginPanelPrompt {
	readonly dialogId: string;
	readonly title: string;
	readonly message: string | null;
	readonly placeholder: string | null;
	readonly kind: "select" | "input" | "other";
	/** The recommended method first; the others in the engine's order. */
	readonly options: readonly LoginPanelOption[];
	/** True when the page names every option of a method question and so asks it in its own words. */
	readonly known: boolean;
	/** The dictionary key of the helper line; null for every provider but Claude and ChatGPT. */
	readonly helper: string | null;
	/** False only for the name of another Claude account: every other typed answer goes into a password field. */
	readonly masked: boolean;
	/** Bug 620: the typed prompt of a sign-in that ends in the browser, drawn in the fold as a spare way. */
	readonly spare: boolean;
}
export interface LoginPanel {
	readonly provider: string;
	readonly phase: string;
	readonly running: boolean;
	readonly stage: LoginStage;
	readonly link: string | null;
	readonly opened: boolean;
	/** Dictionary keys of the numbered steps of the state; empty where it has none. */
	readonly steps: readonly string[];
	readonly progress: string | null;
	readonly prompt: LoginPanelPrompt | null;
	readonly line: string;
	readonly error: boolean;
}

export interface RequestInitLike { method?: string; headers?: Record<string, string>; body?: string; cache?: string }
export interface ResponseLike { readonly status: number; json(): Promise<unknown> }
export type Send = (path: string, init?: RequestInitLike) => Promise<ResponseLike>;
export interface Reply { readonly status: number; readonly body: unknown }

export function ask(send: Send, path: string, init?: RequestInitLike): Promise<Reply>;
export function loginRunning(login: LoginEntry | null | undefined): boolean;
export function terminalOnlyOption(provider: string, label: string): boolean;
export function providerRows(listing: Listing | null, status: StatusBody | null): ProviderRow[];
export function providerGroups(rows: readonly ProviderRow[]): { primary: ProviderRow[]; other: ProviderRow[] };
export function accountRows(provider: ProviderRow): AccountRow[];
export function answeringStatus(status: StatusBody, rows: readonly ProviderRow[]): StatusBody;
export function movedNames(provider: ProviderRow, name: string, delta: -1 | 1): string[];
export function lastUsable(rows: readonly ProviderRow[], provider: string, name: string | null): boolean;
export function loginPanel(login: LoginEntry | null): LoginPanel | null;
export function failureLine(status: number, body: unknown): string;

/** The DOM members the section uses; an HTMLElement fits. */
export interface AccountsElement<Self> {
	className: string;
	textContent: string | null;
	hidden: boolean;
	disabled: boolean;
	type: string;
	value: string;
	placeholder: string;
	spellcheck: boolean;
	onclick: ((event: never) => unknown) | null;
	/** Only a `details` has it: the list of the other providers opens for a sign-in that stands in it. */
	open?: boolean;
	readonly isConnected: boolean;
	readonly classList: { toggle(name: string, force?: boolean): boolean };
	setAttribute(name: string, value: string): void;
	getAttribute(name: string): string | null;
	append(...nodes: (Self | string)[]): void;
	replaceChildren(...nodes: (Self | string)[]): void;
	querySelectorAll(selector: string): Iterable<Self>;
	closest(selector: string): Self | null;
	focus(): void;
}
export interface AccountsDocument<E extends AccountsElement<E>> {
	createElement(tagName: string): E;
	readonly activeElement: E | null;
}
export interface AccountsDeps<E extends AccountsElement<E>> {
	readonly document: AccountsDocument<E>;
	/** The element the section draws into (#accounts-body). */
	readonly body: E;
	/** Sends with the page's owner proof: the accounts routes are the Mac's. */
	readonly request: Send;
	readonly fetch: Send;
	readonly setTimeout: (run: () => unknown, ms: number) => unknown;
	readonly clearTimeout: (timer: unknown) => void;
	readonly onStatus: (status: StatusBody) => void;
	/** Copies the terminal command; false when the browser refused. */
	readonly copy: (text: string) => Promise<boolean>;
}
export interface AccountsPanel {
	/** The settings were opened: reads the list. */
	start(): Promise<void>;
	/** The accounts changed on the gateway: reads the list, unless a change of this page runs, which reads it itself. */
	reload(): Promise<void>;
}
export function mountAccounts<E extends AccountsElement<E>>(deps: AccountsDeps<E>): AccountsPanel;
