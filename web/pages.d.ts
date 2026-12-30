export type Page = "chat" | "inbox" | "work" | "settings";
export interface Layout { readonly folded: boolean; readonly over: boolean; readonly rail: boolean; readonly phone: boolean }
export interface PagesStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }
export const FOLD_KEY: string;
export const PHONE: number;
export function readFold(storage: Pick<PagesStorage, "getItem">): boolean | null;
export function layoutOf(width: number, state?: { readonly choice?: boolean | null; readonly peek?: boolean; readonly detail?: boolean; readonly events?: boolean }): Layout;
export interface PagesParts {
	readonly app: HTMLElement;
	readonly win: Pick<Window, "innerWidth" | "history" | "addEventListener">;
	readonly storage: PagesStorage;
	readonly close: Partial<Record<Page, () => void>>;
	readonly marks: Record<Page, () => Element | null>;
	/** What holds the controls of `marks`: the mark of the menu glides inside it. */
	readonly menu: Element;
	readonly home: { readonly body: HTMLElement; readonly status: HTMLElement; readonly usage: HTMLElement; readonly todo: HTMLElement };
	readonly work: { readonly body: HTMLElement; readonly slot: HTMLElement };
	readonly events: () => boolean;
	readonly moved: (page: Page) => void;
}
export interface Pages {
	show(page: Page): void;
	left(page: Page): void;
	mark(): void;
	fold(folded: boolean): void;
	readonly at: Page;
	relayout(): void;
}
export function createPages(parts: PagesParts): Pages;
