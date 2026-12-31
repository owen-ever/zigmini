import type { DiagramMarkdown } from "./diagram.js";

export function typedMarkdown(markdown: DiagramMarkdown): Pick<DiagramMarkdown, "Marked"> & {
	readonly Renderer: new () => object;
};
