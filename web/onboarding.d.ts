export const SETUP_PATH: string;

export interface SetupStep {
	readonly id: "accounts" | "phone" | "done";
	/** The ids of the settings sections of web/index.html the step shows, in reading order. */
	readonly sections: readonly string[];
}
export const SETUP_STEPS: readonly SetupStep[];
/** The steps of the bootstrap page, which come first in the step list. */
export const INSTALL_STEPS: readonly string[];

export type SetupAction = "next" | "skip" | "back";
export interface SetupView {
	readonly step: SetupStep["id"];
	readonly sections: readonly string[];
	readonly count: string;
	/** Dictionary keys: the step's title, its line under the title and the Next button's label. */
	readonly title: string;
	readonly intro: string;
	readonly back: boolean;
	readonly skip: boolean;
	readonly next: boolean;
	readonly nextKey: string;
	readonly finish: boolean;
}

/** What the page read: a usable account, the names of the signed-in providers, and the number of registered phones (null while unknown). */
export interface SetupFacts {
	readonly ready: boolean;
	readonly names: readonly string[];
	readonly phones: number | null;
}
/** "" is a step still to come. */
export type SetupStepKind = "done" | "current" | "skipped" | "";
export interface SetupStepGroup {
	/** Dictionary keys of the group's name and of each step's name. */
	readonly key: string;
	readonly steps: readonly { readonly key: string; readonly kind: SetupStepKind }[];
}
export interface SetupSummaryRow {
	readonly kind: "done" | "skipped";
	readonly key: string;
	readonly params: Readonly<Record<string, string | number>>;
}

export function setupWanted(pathname: string): boolean;
export function setupTransition(at: number, action: SetupAction, ready: boolean): number;
export function setupView(at: number, ready: boolean): SetupView;
export function setupSteps(at: number, facts: Pick<SetupFacts, "ready" | "phones">): SetupStepGroup[];
export function setupSummary(facts: SetupFacts): SetupSummaryRow[];

/** The DOM members the setup steps use; an HTMLElement fits. */
export interface SetupElement<Self> {
	id: string;
	className: string;
	textContent: string | null;
	hidden: boolean;
	disabled: boolean;
	onclick: ((event: never) => unknown) | null;
	readonly classList: { add(...names: string[]): void; toggle(name: string, force?: boolean): boolean };
	setAttribute(name: string, value: string): void;
	append(...nodes: Self[]): void;
	replaceChildren(...nodes: Self[]): void;
	after(...nodes: Self[]): void;
	focus(): void;
}
export interface SetupDeps<E extends SetupElement<E>> {
	/** location.pathname: setup runs only at SETUP_PATH. */
	readonly pathname: string;
	/** Loads another page (location.assign). */
	readonly navigate: (path: string) => void;
	/** Opens the settings. */
	readonly open: () => void;
	/** Makes the rows of the step list and of the summary. */
	readonly document: { createElement(tag: string): E };
	readonly settings: E;
	readonly title: E;
	readonly intro: E;
	readonly foot: E;
	readonly count: E;
	readonly back: E;
	readonly skip: E;
	readonly next: E;
	/** Draws the logo beside the name in this element (web/logo.js). */
	readonly logo: (brand: E) => void;
	/** The empty element the logo and the step list are drawn into (#setup-steps). */
	readonly steps: E;
	/** The empty list of the last step that says what was set up (#setup-summary). */
	readonly summary: E;
	readonly section: (id: string) => E;
}
export interface SetupController {
	readonly active: boolean;
	start(): void;
	status(read: { readonly ready: boolean; readonly providers?: readonly { readonly name: string; readonly state: string }[] }): void;
	/** The number of registered phones the page read. */
	phones(count: number): void;
	closed(): void;
}
export function mountSetup<E extends SetupElement<E>>(deps: SetupDeps<E>): SetupController;
