export type GuideKind = "press" | "choose" | "wait" | "done" | "read" | "none";
/** One state of a page in the list. Every kind but "none" has a `target`, and "none" has its reason in `why`. */
export interface GuideEntry {
	readonly id: string;
	readonly kind: GuideKind;
	readonly target?: string;
	readonly when?: string;
	readonly clear?: string;
	readonly slow?: number;
	readonly ended?: boolean;
	readonly label?: string;
	readonly hint?: string | null;
	readonly why?: string;
}
export interface GuideLines {
	readonly label: string;
	readonly text: string;
	readonly hint: string | null;
}
export interface GuideStorage {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
}
export interface GuideOptions {
	readonly page: string;
	readonly say: (key: string) => string;
	readonly storage: GuideStorage;
	readonly now: () => number;
}
export interface GuideController {
	readonly show: (id: string | null) => void;
	readonly close: () => void;
	readonly shown: () => boolean;
}
export const GUIDE_ID: string;
export const GUIDE_STATE_ATTR: string;
export const GUIDE_CLOSED_KEY: string;
export const GUIDE_KINDS: readonly GuideKind[];
export const GUIDE: Readonly<Record<string, readonly GuideEntry[]>>;
export function stateOf(doc: Pick<Document, "querySelector">, page: string): string | null;
export function guideEntry(page: string, id: string | null): GuideEntry | null;
export function closeKey(page: string, entry: Pick<GuideEntry, "id" | "kind">): string;
export function isSlow(entry: Pick<GuideEntry, "slow">, elapsed: number): boolean;
export function guideLines(page: string, entry: Pick<GuideEntry, "id" | "kind" | "label" | "hint">, slow?: boolean): GuideLines;
export function installGuide(doc: Document, win: Window & typeof globalThis, options: GuideOptions): GuideController;
export function followGuide(doc: Document, win: Window & typeof globalThis, options: GuideOptions): GuideController;
export function watchGuide(doc: Document, win: Window & typeof globalThis, options: GuideOptions): GuideController;
