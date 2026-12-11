export const ACCOUNTS_PATH: string;
export const ACCOUNTS_STATUS_PATH: string;
export const CLAUDE_PROVIDER: string;
export const CHATGPT_PROVIDER: string;
export const PRIMARY_PROVIDERS: readonly string[];
export const DEVICE_CODE_LABEL: string;
export const ACCOUNT_NAME_PROMPT_PREFIX: string;
export const LOGIN_POLL_MS: number;

export type ProviderState = "ok" | "needs_attention" | "none";

/** One account of GET /api/accounts (src/accounts/types.ts AccountRow). */
export interface AccountEntry {
	readonly name: string;
	readonly pinned: boolean;
	readonly source?: string;
	readonly blocked?: boolean;
	readonly blockedReason?: string;
	readonly signedOut?: boolean;
	readonly signIn?: string;
	readonly store?: string;
	readonly unused?: boolean;
	readonly route?: string;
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
}
export interface LoginPanelPrompt {
	readonly dialogId: string;
	readonly title: string;
	readonly message: string | null;
	readonly placeholder: string | null;
	readonly kind: "select" | "input" | "other";
	readonly options: readonly { readonly label: string; readonly terminalOnly: boolean }[];
	/** The dictionary key of the helper line; null for every provider but Claude and ChatGPT. */
	readonly helper: string | null;
	/** False only for the name of another Claude account: every other typed answer goes into a password field. */
	readonly masked: boolean;
}
export interface LoginPanel {
	readonly provider: string;
	readonly phase: string;
	readonly running: boolean;
	readonly link: string | null;
	readonly progress: string | null;
	readonly prompt: LoginPanelPrompt | null;
	readonly line: string;
	readonly error: boolean;
}
export interface HeadView {
	readonly shown: boolean;
	readonly notice: string | null;
	readonly label: string;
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
export function movedNames(provider: ProviderRow, name: string, delta: -1 | 1): string[];
export function lastUsable(rows: readonly ProviderRow[], provider: string, name: string | null): boolean;
export function loginPanel(login: LoginEntry | null): LoginPanel | null;
export function failureLine(status: number, body: unknown): string;
export function headView(status: StatusBody | null, attention: readonly { readonly name: string }[]): HeadView;

/** The DOM members the header notice uses; an HTMLElement fits. */
export interface HeadElement {
	hidden: boolean;
	textContent: string | null;
	onclick: ((event: never) => unknown) | null;
}
export interface AccountsHeadDeps {
	readonly notice: HeadElement;
	readonly button: HeadElement;
	/** The plain fetch: the status route is open to every caller. */
	readonly fetch: Send;
	/** Opens the settings at the accounts section. */
	readonly open: () => void;
}
export interface AccountsHead {
	refresh(): Promise<void>;
	status(read: StatusBody): void;
	/** Every gateway event; resolves after the status read the event caused, if any. */
	event(event: { readonly type: string; readonly data?: unknown }): Promise<void>;
}
export function mountAccountsHead(deps: AccountsHeadDeps): AccountsHead;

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
	readonly isConnected: boolean;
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
}
export interface AccountsPanel {
	/** The settings were opened: reads the list. */
	start(): Promise<void>;
	reload(): Promise<void>;
}
export function mountAccounts<E extends AccountsElement<E>>(deps: AccountsDeps<E>): AccountsPanel;
