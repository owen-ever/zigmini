import type { DiagramMarkdown } from "./diagram.js";

export function copyableMarkdown(markdown: DiagramMarkdown): {
	readonly markdown: Pick<DiagramMarkdown, "Marked">;
	readonly texts: ReadonlyMap<string, string>;
};
export function addCopyButtons(el: HTMLElement, texts: ReadonlyMap<string, string>, copy: (text: string) => void): void;
