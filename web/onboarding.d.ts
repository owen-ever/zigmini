import type { Reply, Send } from "./accounts.js";

export const SETUP_PATH: string;
export const NOTION_TOKEN_PATH: string;

export interface SetupStep {
	readonly id: "accounts" | "notion" | "phone" | "done";
	/** The ids of the settings sections of web/index.html the step shows. */
	readonly sections: readonly string[];
}
export const SETUP_STEPS: readonly SetupStep[];

export type SetupAction = "next" | "skip" | "back";
export interface SetupView {
	readonly step: SetupStep["id"];
	readonly sections: readonly string[];
	readonly count: string;
	/** Dictionary keys: the step's intro line, the Next button's label and the closing line. */
	readonly intro: string;
	readonly back: boolean;
	readonly skip: boolean;
	readonly next: boolean;
	readonly nextKey: string;
	readonly finish: boolean;
	readonly doneKey: string;
}

export function setupWanted(pathname: string): boolean;
export function setupTransition(at: number, action: SetupAction, ready: boolean): number;
export function setupView(at: number, ready: boolean): SetupView;

/** The DOM members the setup steps use; an HTMLElement fits. */
export interface SetupElement<Self> {
	textContent: string | null;
	hidden: boolean;
	disabled: boolean;
	onclick: ((event: never) => unknown) | null;
	readonly classList: { add(...names: string[]): void; toggle(name: string, force?: boolean): boolean };
	readonly children: Iterable<Self>;
	setAttribute(name: string, value: string): void;
	replaceChildren(...nodes: Self[]): void;
	focus(): void;
}
export interface SetupDeps<E extends SetupElement<E>> {
	/** location.pathname: setup runs only at SETUP_PATH. */
	readonly pathname: string;
	/** Loads another page (location.assign). */
	readonly navigate: (path: string) => void;
	/** Opens the settings dialog. */
	readonly open: () => void;
	readonly settings: E;
	readonly title: E;
	readonly intro: E;
	readonly foot: E;
	readonly count: E;
	readonly back: E;
	readonly skip: E;
	readonly next: E;
	readonly doneLine: E;
	readonly section: (id: string) => E;
	readonly enroll: E;
	/** The nodes of the external access block, in page order. */
	readonly access: readonly E[];
}
export interface SetupController {
	readonly active: boolean;
	start(): void;
	status(read: { readonly ready: boolean }): void;
	closed(): void;
}
export function mountSetup<E extends SetupElement<E>>(deps: SetupDeps<E>): SetupController;

export interface NotionView {
	readonly line: string;
	readonly form: boolean;
	readonly error: boolean;
}
export function notionView(reply: Reply): NotionView;

/** The DOM members the Notion field uses; an HTMLElement fits. */
export interface NotionElement {
	textContent: string | null;
	hidden: boolean;
	disabled: boolean;
	value: string;
	readonly classList: { toggle(name: string, force?: boolean): boolean };
}
export interface NotionDeps {
	readonly status: NotionElement;
	readonly form: NotionElement;
	readonly input: NotionElement;
	readonly save: NotionElement;
	readonly message: NotionElement;
	/** Sends with the page's owner proof. */
	readonly request: Send;
}
export function mountNotion(deps: NotionDeps): { start(): Promise<void> };
