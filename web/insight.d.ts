import type { UsageReached, UsageSummary } from "./usage.js";

export type UsageProvider = "claude" | "chatgpt";
export const PROVIDER_NAMES: Readonly<Record<UsageProvider, string>>;

export function record(value: unknown): value is Record<string, unknown>;
export function el(doc: Document, tag: string, className?: string, text?: string): HTMLElement;
/** Hides [node] from a screen reader (aria-hidden) and gives it back. */
export function mute<T extends Element>(node: T): T;
export function icon(doc: Document, name: string, size?: number): HTMLElement;
/** A button named [focus] among the controls of its part (data-focus). */
export function button(doc: Document, className: string, focus: string, onPress: () => unknown): HTMLButtonElement;
/** A part's title: it can take the keyboard focus and is named "title". */
export function heading(doc: Document, tag: string, className: string, text: string): HTMLElement;
export function focusOn(root: Element, focus: string): boolean;
export function keepFocus(root: Element, draw: () => void, to?: string): void;
export function locale(): string;
/** The clock time in the 24-hour form: "09:05". */
export function clockTime(at: string | number | Date): string;
/** Whole calendar days between the day of [at] and the day of [now] in the viewer's zone. */
export function daysAgo(at: string | number | Date, now: number): number;
/** The clock time on the day of [now], the date with it on any other day. */
export function stamp(at: string | number | Date, now: number): string;

export const TICKETS_SHOWN: number;

export interface TodoItem {
	readonly id: string;
	readonly title: string;
	/** Who asks: the agent or the work. */
	readonly from: string;
	/** An ISO time. */
	readonly at: string;
	readonly done: boolean;
}

export function ticketsOf<T extends Pick<TodoItem, "at" | "done">>(items: readonly T[]): T[];

export interface TodoDeps {
	/** #todo of web/index.html. */
	readonly section: HTMLElement;
	/** Opens one item in the inbox. */
	readonly open: (id: string) => void;
	readonly openAll: () => void;
	readonly now?: () => number;
}

export function createTodo(deps: TodoDeps): { render(items: readonly TodoItem[]): void };

export type StripTile = "usage" | "work" | "todo";

export interface StripDeps {
	/** #insight-strip of web/index.html. */
	readonly el: HTMLElement;
	/** Unfolds the side column: without a tile from the button, with the tile's name from a tile. */
	readonly unfold: (tile?: StripTile) => void;
	/** The clock by which the usage tile says the time of a reset: on another day than this one it says the date too. */
	readonly now?: () => number;
}

export interface StripState {
	/** What the usage panel's summary() gave. */
	readonly usage: UsageSummary | null;
	/** What the usage panel's reached() gave: the accounts at their five-hour limit, which the usage tile marks and names. */
	readonly reached: readonly UsageReached[];
	readonly works: number;
	readonly decisions: number;
}

export function createStrip(deps: StripDeps): { render(state: StripState): void };
