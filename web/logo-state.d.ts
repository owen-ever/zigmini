export type LogoState = "wait" | "rest" | "listen" | "talk" | "work" | "call" | "hand" | "done";
export interface LogoNews {
	readonly page: "chat" | "inbox" | "work" | "settings";
	readonly turn: boolean;
	readonly heard: boolean;
	readonly doing: "work" | "talk" | null;
	readonly asks: number;
	readonly answered: boolean;
	readonly running: number;
	readonly ended: number;
}
export const REST_MS: number;
export const HOLD_MS: number;
export const UNHEARD_MS: number;
export function logoState(known: LogoNews & { readonly quiet: number }): LogoState;
/** The works that run and the completed ones that still have a slot. */
export function boardNews(slots: readonly ({ readonly state: string; readonly waitingFor?: string | null } | null)[]): Pick<LogoNews, "running" | "ended">;
export function followLogoState(page: {
	readonly show: (state: LogoState) => void; readonly now?: () => number;
	readonly later?: (run: () => void, ms: number) => unknown; readonly drop?: (timer: unknown) => void;
}): (news: Partial<LogoNews>) => void;
