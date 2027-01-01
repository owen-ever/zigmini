import type { UsageProvider } from "./insight.js";

export type UsageSide = "used" | "left";
/** As GET /api/usage names it (src/usage-api.ts UsageState). */
export type UsageAccountState = "ok" | "stale" | "failed" | "sign_in" | "not_shared";

/** A limit of one account as the page keeps it: `used` is a whole percent from 0 to 100. */
export interface UsageWindow {
	readonly label: string;
	readonly model: string | null;
	readonly seconds: number | null;
	readonly used: number;
	readonly resetsAt: string | null;
}

export interface UsageAccount {
	readonly provider: UsageProvider;
	readonly number: number;
	readonly name: string;
	readonly pinned: boolean;
	readonly state: UsageAccountState;
	/** not_shared only: a new sign-in to this account brings its limits. */
	readonly signInAgain?: true;
	readonly windows: readonly UsageWindow[];
	readonly readAt: string | null;
	readonly lastUsedAt: string | null;
}

export interface UsageData {
	readonly accounts: readonly UsageAccount[];
	readonly readAt: string | null;
}

/** One block of the panel: the five-hour limit of a provider (`session`), its weekly limit, or the week of one model (`model`). */
export interface UsageLimit {
	readonly provider: UsageProvider;
	readonly model: string | null;
	readonly session: boolean;
	/** A place for every account of the provider; `window` is null where the account has no such limit. */
	readonly columns: readonly { readonly account: UsageAccount; readonly window: UsageWindow | null }[];
}

export type UntilUnit = "day" | "hour" | "minute";

/**
 * The number of the folded strip. `basis`: the pinned account, the account used last, or the average of the provider's accounts
 * (then `number` is null). `accounts`: how many accounts of the provider have a weekly limit.
 */
export interface UsageSummary {
	readonly side: UsageSide;
	readonly percent: number;
	readonly basis: "pinned" | "recent" | "average";
	readonly provider: UsageProvider;
	readonly number: number | null;
	readonly accounts: number;
}

/** An account that has used all of its five-hour limit, for the mark of the folded strip. `resetsAt`: an ISO time, or null when the answer names no reset. */
export interface UsageReached {
	readonly provider: UsageProvider;
	readonly number: number;
	readonly resetsAt: string | null;
}

export interface UsageAccountRef {
	readonly provider: UsageProvider;
	readonly number: number;
}

export interface UsagePanelDeps {
	/** #usage of web/index.html. */
	readonly section: HTMLElement;
	/** Keeps the Used / Left choice under SIDE_KEY. */
	readonly storage: Pick<Storage, "getItem" | "setItem">;
	readonly now: () => number;
	/** GET /api/usage: the response, or a rejection when the gateway cannot be reached. */
	readonly fetchUsage: () => Promise<{ readonly status: number; json(): Promise<unknown> }>;
	/** Opens the model accounts: for one account that needs a sign-in, or with null from the line that says none is signed in. */
	readonly openAccounts: (account: UsageAccountRef | null) => void;
	/** Folds the side column. */
	readonly fold: () => void;
	/** After every good read: the first account that needs a sign-in, or null. */
	readonly onSignIn: (account: UsageAccountRef | null) => void;
}

export interface UsagePanel {
	/** Reads the usage and draws it. A read that is running is not started again: the same promise comes back. `changed`: the accounts changed, so a running read is followed by one more, and only that one is drawn. */
	refresh(changed?: boolean): Promise<void>;
	redraw(): void;
	/** The number of the folded strip for the provider of the default agent's model; null without a provider or a weekly limit. */
	summary(provider: UsageProvider | null): UsageSummary | null;
	/** The accounts at their five-hour limit by the panel's clock, of every provider; none before the first answer. */
	reached(): UsageReached[];
	/** When the next limit on screen resets by the panel's clock, in ms; null when none names a reset to come. */
	nextReset(): number | null;
	/** usageAgainAt of the answer on screen. */
	againAt(): number | null;
}

export const SIDE_KEY: string;
export function parseUsage(body: unknown): UsageData | null;
export function usageLimits(data: UsageData): UsageLimit[];
export function elapsed(window: Pick<UsageWindow, "resetsAt" | "seconds">, now: number): number | null;
export function barOf(window: Pick<UsageWindow, "used" | "resetsAt" | "seconds">, side: UsageSide, now: number): { percent: number; pace: number | null };
export function suggested(pace: number, side: UsageSide): number;
export function untilParts(ms: number): [number, UntilUnit][];
export function untilText(ms: number): string;
export function usageSummary(data: UsageData | null, side: UsageSide, provider: UsageProvider | null): UsageSummary | null;
export function usageReached(data: UsageData | null, now: number): UsageReached[];
/** When an answer is worth reading again because a limit in it has reset, in ms; null when none resets after it was read. */
export function usageAgainAt(data: UsageData | null): number | null;
export function firstSignIn(data: UsageData): UsageAccountRef | null;
export function createUsagePanel(deps: UsagePanelDeps): UsagePanel;
