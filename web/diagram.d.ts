export interface DiagramNode {
	readonly id: string;
	readonly label: string;
}
export interface Diagram {
	readonly version: 1;
	readonly title?: string;
	readonly nodes: readonly DiagramNode[];
	readonly edges: readonly { readonly from: string; readonly to: string }[];
}
export interface MarkdownToken {
	readonly type: string;
	readonly raw: string;
	readonly lang?: string;
}
export type MarkdownTokens = MarkdownToken[];
interface MarkdownOptions {
	readonly gfm: boolean;
	readonly breaks: boolean;
}
interface MarkdownRenderer {
	lexer(text: string): MarkdownTokens;
	parser(tokens: MarkdownTokens): string;
}
export interface DiagramMarkdown {
	readonly Marked: new (extension: MarkdownOptions & {
		readonly tokenizer: { del(src: string): false | undefined };
	}) => MarkdownRenderer;
	lexer(text: string, options: MarkdownOptions): MarkdownTokens;
	parser(tokens: MarkdownTokens, options: MarkdownOptions): string;
}
export type DiagramPart = { readonly html: string } | { readonly diagram: Diagram; readonly source: string };
export function parseDiagram(body: string): Diagram | null;
export function diagramLevels(diagram: Diagram): readonly (readonly DiagramNode[])[] | null;
export function diagramParts(text: string, markdown: DiagramMarkdown): readonly DiagramPart[];
export function createDiagram(doc: Document, diagram: Diagram, source: string): { readonly element: HTMLElement; dispose(): void };
export function renderDiagramMarkdown(
	el: HTMLElement, text: string, markdown: DiagramMarkdown, purify: { sanitize(html: string): string },
): void;
