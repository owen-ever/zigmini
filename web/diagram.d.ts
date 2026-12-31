import type { MarkTokenizer } from "./marks.js";

export interface DiagramNode {
	readonly id: string;
	readonly label: string;
	readonly group?: string;
	readonly changed?: boolean;
}
export interface DiagramEdge {
	readonly from: string;
	readonly to: string;
	readonly label?: string;
	readonly bidirectional?: boolean;
}
export interface Diagram {
	readonly version: 1 | 2;
	readonly title?: string;
	readonly groups?: readonly { readonly id: string; readonly label: string }[];
	readonly nodes: readonly DiagramNode[];
	readonly edges: readonly DiagramEdge[];
}
export interface DiagramError {
	readonly reason: string;
	readonly path: string;
	readonly min?: number;
	readonly max?: number;
}
export type DiagramSelectionInput = { readonly node: string } | { readonly edge: number };
export interface DiagramLayout {
	readonly nodes: Readonly<Record<string, readonly [number, number]>>;
	readonly labels: Readonly<Record<string, readonly [number, number]>>;
	readonly groups: Readonly<Record<string, readonly [number, number, number, number]>>;
	readonly back: readonly number[];
	readonly rows: number;
	readonly columns: number;
}
export const DIAGRAM_LIMITS: Readonly<Record<"body" | "depth" | "title" | "groups" | "groupLabel" | "nodesMin" | "nodes" | "nodeLabel" | "edges" | "edgeLabel", number>>;
export function validateDiagram(body: string): { readonly diagram: Diagram } | { readonly error: DiagramError };
export function diagramLayout(diagram: Diagram): DiagramLayout;
export function diagramSelection(diagram: Diagram, selection: DiagramSelectionInput): { readonly related: readonly string[]; readonly edges: readonly number[] };
export function diagramAnnouncement(diagram: Diagram, selection: DiagramSelectionInput | null): string;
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
		readonly tokenizer: Partial<MarkTokenizer>;
	}) => MarkdownRenderer;
	lexer(text: string, options: MarkdownOptions): MarkdownTokens;
	parser(tokens: MarkdownTokens, options: MarkdownOptions): string;
}
export type DiagramPart = { readonly html: string } | { readonly diagram: Diagram; readonly source: string }
	| { readonly invalid: DiagramError; readonly source: string };
export function parseDiagram(body: string): Diagram | null;
export function diagramLevels(diagram: Diagram): readonly (readonly DiagramNode[])[] | null;
export function diagramParts(text: string, markdown: Pick<DiagramMarkdown, "Marked">): readonly DiagramPart[];
export function createDiagram(doc: Document, diagram: Diagram, source: string, initialSelection?: DiagramSelectionInput | null):
	{ readonly element: HTMLElement; readonly selection: DiagramSelectionInput | null; dispose(): void };
export function createDiagramNotice(doc: Document, error: DiagramError, source: string): { readonly element: HTMLElement; dispose(): void };
export function renderDiagramMarkdown(
	el: HTMLElement, text: string, markdown: Pick<DiagramMarkdown, "Marked">, purify: { sanitize(html: string): string },
): void;
