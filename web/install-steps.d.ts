export interface DrawingNode {
	readonly tag: string;
	readonly attrs: Readonly<Record<string, string>>;
	readonly kids: readonly (DrawingNode | string)[];
}
export type Say = (key: string, params?: Readonly<Record<string, string | number>>) => string;
/** The words of one language: `say` gives zigmini's own sentences, `shown` what a picture shows under a name ("" for a name nobody confirmed). */
export interface Words {
	readonly say: Say;
	readonly shown: (name: string) => string;
}
export type InstallStepId = "keep" | "open" | "allow" | "install" | "protect" | "result" | "launch" | "notify" | "connect";
export type RefusalReason = "expired" | "invalid" | "unavailable";

export const INSTALL_STEPS: readonly InstallStepId[];
export const APP_ICON: string;

export function wordsIn(lang: "en" | "ko"): Words;
export function installGuide(words: Words, icon: string, heading: string): DrawingNode;
export function installPage(words: Words, page: { readonly icon: string; readonly version: string; readonly href: string }): DrawingNode;
export function refusalPage(words: Pick<Words, "say">, page: { readonly icon: string; readonly reason: RefusalReason }): DrawingNode;
export function toHtml(node: DrawingNode | string): string;
export function toDom(node: DrawingNode | string, document: Pick<Document, "createElement" | "createTextNode">): Node;
export function mountInstallSteps(host: Pick<HTMLElement, "hidden" | "replaceChildren">, document: Pick<Document, "createElement" | "createTextNode">): { show(on: boolean): void };
