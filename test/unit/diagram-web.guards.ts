import { deepStrictEqual, strictEqual, ok } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import type * as DiagramModule from "../../web/diagram.js";
import type { Diagram, DiagramMarkdown } from "../../web/diagram.js";
import type { Guard } from "../fixtures/mutation.ts";

type Modules = typeof DiagramModule & { readonly source: string };
const context: { marked?: DiagramMarkdown } = {};
runInNewContext(readFileSync(new URL("../../web/vendor/marked.umd.js", import.meta.url), "utf8"), context);
if (!context.marked) throw new Error("vendored_markdown_missing");
export const markdown = context.marked;

export function graph(): Diagram {
	return {
		version: 1, title: "Request flow",
		nodes: [{ id: "request", label: "Request" }, { id: "reply", label: "Reply" }],
		edges: [{ from: "request", to: "reply" }],
	};
}

export const fence = (body = JSON.stringify(graph())) => `\`\`\`zigmini-diagram\n${body}\n\`\`\``;
const encode = (value: unknown) => JSON.stringify(value);
const graphParts = (m: Modules, text: string) => m.diagramParts(text, markdown).filter((part) => "diagram" in part);

const rejected: readonly [string, () => unknown][] = [
	["unknown root key", () => ({ ...graph(), url: "/unused" })],
	["missing required root key", () => ({ version: 1, nodes: graph().nodes })],
	["unknown version", () => ({ ...graph(), version: 2 })],
	["string version", () => ({ ...graph(), version: "1" })],
	["blank title", () => ({ ...graph(), title: "  " })],
	["long title", () => ({ ...graph(), title: "a".repeat(81) })],
	["control title", () => ({ ...graph(), title: "x\u0000" })],
	["empty nodes", () => ({ ...graph(), nodes: [], edges: [] })],
	["too many nodes", () => ({ ...graph(), nodes: Array.from({ length: 17 }, (_, i) => ({ id: `n${i}`, label: "N" })), edges: [] })],
	["nodes not array", () => ({ ...graph(), nodes: {} })],
	["duplicate node id", () => ({ ...graph(), nodes: [{ id: "a", label: "A" }, { id: "a", label: "B" }], edges: [] })],
	["invalid id prefix", () => ({ ...graph(), nodes: [{ id: "1a", label: "A" }], edges: [] })],
	["long id", () => ({ ...graph(), nodes: [{ id: "a".repeat(33), label: "A" }], edges: [] })],
	["non-string id", () => ({ ...graph(), nodes: [{ id: 1, label: "A" }], edges: [] })],
	["unknown node key", () => ({ ...graph(), nodes: [{ id: "a", label: "A", style: "color:red" }], edges: [] })],
	["blank label", () => ({ ...graph(), nodes: [{ id: "a", label: " " }], edges: [] })],
	["long label", () => ({ ...graph(), nodes: [{ id: "a", label: "😀".repeat(49) }], edges: [] })],
	["control label", () => ({ ...graph(), nodes: [{ id: "a", label: "a\u007f" }], edges: [] })],
	["null node", () => ({ ...graph(), nodes: [null], edges: [] })],
	["edges not array", () => ({ ...graph(), edges: {} })],
	["too many edges", () => ({ ...graph(), edges: Array.from({ length: 25 }, () => ({ from: "request", to: "reply" })) })],
	["missing endpoint", () => ({ ...graph(), edges: [{ from: "request" }] })],
	["unknown endpoint", () => ({ ...graph(), edges: [{ from: "request", to: "missing" }] })],
	["unknown source", () => ({ ...graph(), edges: [{ from: "missing", to: "reply" }] })],
	["unknown edge key", () => ({ ...graph(), edges: [{ from: "request", to: "reply", url: "/unused" }] })],
	["duplicate edge", () => ({ ...graph(), edges: [...graph().edges, ...graph().edges] })],
	["self edge", () => ({ ...graph(), edges: [{ from: "request", to: "request" }] })],
	["cycle", () => ({ ...graph(), edges: [...graph().edges, { from: "reply", to: "request" }] })],
];

export const GUARDS: readonly Guard<Modules>[] = [
	...rejected.map(([name, value]) => ({
		name: `rejects ${name}`,
		run: (m: Modules) => strictEqual(m.parseDiagram(encode(value())), null),
	})),
	{ name: "accepts flow and disconnected nodes", run: (m) => {
		deepStrictEqual(m.parseDiagram(encode(graph())), graph());
		const value = { version: 1, nodes: [{ id: "a", label: "A" }], edges: [] };
		deepStrictEqual(m.parseDiagram(encode(value)), value);
	} },
	{ name: "accepts exact Unicode and id limits as plain text", run: (m) => {
		const value = { version: 1, title: "😀".repeat(80),
			nodes: [{ id: `A${"_".repeat(30)}9`, label: "😀".repeat(48) }], edges: [] };
		deepStrictEqual(m.parseDiagram(encode(value)), value);
		const hostile = { version: 1, title: "<script>not markup</script>",
			nodes: [{ id: "a", label: '<img src="/not-requested" onerror="x">' }], edges: [] };
		deepStrictEqual(m.parseDiagram(encode(hostile)), hostile);
	} },
	{ name: "accepts sixteen nodes and twenty-four distinct DAG edges", run: (m) => {
		const nodes = Array.from({ length: 16 }, (_, i) => ({ id: `n${i}`, label: `Node ${i}` }));
		const edges = nodes.flatMap((from, i) => nodes.slice(i + 1).map((to) => ({ from: from.id, to: to.id }))).slice(0, 24);
		const value = { version: 1, nodes, edges };
		deepStrictEqual(m.parseDiagram(encode(value)), value);
	} },
	{ name: "rejects every control character in labels and titles", run: (m) => {
		for (const point of [...Array.from({ length: 32 }, (_, i) => i), 127]) {
			strictEqual(m.parseDiagram(encode({ ...graph(), title: `x${String.fromCodePoint(point)}` })), null);
			strictEqual(m.parseDiagram(encode({ ...graph(), nodes: [{ id: "a", label: `x${String.fromCodePoint(point)}` }], edges: [] })), null);
		}
	} },
	{ name: "enforces exact UTF-16 body size before JSON parsing", run: (m) => {
		const body = encode(graph());
		deepStrictEqual(m.parseDiagram(" ".repeat(16_384 - body.length) + body), graph());
		strictEqual(m.parseDiagram(" ".repeat(16_385 - body.length) + body), null);
	} },
	{ name: "rejects malformed and non-object JSON", run: (m) => {
		for (const body of ["{", "null", "[]", "true", "1", '"text"']) strictEqual(m.parseDiagram(body), null);
	} },
	{ name: "uses maximum parent depth and input order in branching DAG", run: (m) => {
		const value: Diagram = { version: 1,
			nodes: ["end", "right", "root", "left", "loose"].map((id) => ({ id, label: id })),
			edges: [{ from: "root", to: "end" }, { from: "root", to: "left" },
				{ from: "root", to: "right" }, { from: "left", to: "end" }],
		};
		deepStrictEqual(m.diagramLevels(value)?.map((level) => level.map((node) => node.id)),
			[["root", "loose"], ["right", "left"], ["end"]]);
	} },
	{ name: "routes A to C around B in a skip-level graph at native and enlarged sizes", run: (m) => {
		const value: Diagram = {
			version: 1, nodes: ["A", "B", "C"].map((id) => ({ id, label: id })),
			edges: [{ from: "A", to: "C" }, { from: "A", to: "B" }, { from: "B", to: "C" }],
		};
		let scale = 1;
		const listeners = new Set<() => void>();
		// Only layout measurements and the browser's observer signal are synthetic.
		// The complete real createDiagram/diagramLevels source runs unchanged.
		class LayoutElement {
			className = "";
			textContent = "";
			tabIndex = -1;
			readonly style: Record<string, string> = {};
			readonly attributes: Record<string, string> = {};
			readonly children: LayoutElement[] = [];
			readonly isConnected = true;
			constructor(readonly tag: string) {}
			append(...children: LayoutElement[]) { this.children.push(...children); }
			replaceChildren(...children: LayoutElement[]) { this.children.splice(0, this.children.length, ...children); }
			setAttribute(key: string, text: string) { this.attributes[key] = text; }
			getBoundingClientRect() {
				const widths: Readonly<Record<string, number>> = { A: 90, B: 150, C: 100 };
				const width = this.className === "diagram-stage" ? 150 * scale + 24 : (widths[this.textContent] ?? 0) * scale;
				const height = this.className === "diagram-stage" ? 3 * 40 * scale + 96 : 40 * scale;
				const left = this.className === "diagram-stage" ? 100 : 100 + (150 * scale - width) / 2;
				const top = this.className === "diagram-stage" ? 200 : 200 + (Number(this.style.gridRow) - 1) * (40 * scale + 48);
				return { left, top, width, height, right: left + width, bottom: top + height };
			}
		}
		const elements: LayoutElement[] = [];
		const make = (tag: string) => {
			const el = new LayoutElement(tag);
			elements.push(el);
			return el;
		};
		const doc = { createElement: make, createElementNS: (_namespace: string, tag: string) => make(tag) };
		class LayoutObserver {
			constructor(readonly callback: () => void) {}
			observe(_target: LayoutElement) { listeners.add(this.callback); }
			disconnect() { listeners.delete(this.callback); }
		}
		const create: (document: typeof doc, input: Diagram, source: string) => { dispose(): void } = runInNewContext(
			`${m.source.replace(/^import .*$/gm, "").replace(/^export /gm, "")}\ncreateDiagram`, { ResizeObserver: LayoutObserver, dict: {}, registerStrings: () => {}, t: (key: string) => key },
		);
		const view = create(doc, value, fence(encode(value)));
		try {
			strictEqual(listeners.size, 1);
			for (scale of [1, 1.5]) {
				for (const notify of listeners) notify();
				const stage = elements.find((el) => el.className === "diagram-stage");
				const svg = elements.find((el) => el.tag === "svg");
				ok(stage && svg);
				strictEqual(svg.children.length, 3);
				const bounds = stage.getBoundingClientRect();
				const boxes = elements.filter((el) => el.className === "diagram-node")
					.map((el) => el.getBoundingClientRect());
				const skip = svg.children[0]?.attributes.d;
				ok(skip);
				let previous: readonly [number, number] | null = null;
				const points: (readonly [number, number])[] = [];
				for (const match of skip.split(" m")[0]?.matchAll(/([MVH])([^MVH]+)/g) ?? []) {
					const numbers = (match[2] ?? "").trim().split(",").map(Number);
					let point: readonly [number, number];
					switch (match[1]) {
						case "M": point = [numbers[0] ?? NaN, numbers[1] ?? NaN]; break;
						case "V": ok(previous); point = [previous[0], numbers[0] ?? NaN]; break;
						case "H": ok(previous); point = [numbers[0] ?? NaN, previous[1]]; break;
						default: throw new Error("unexpected_path_command");
					}
					ok(point.every(Number.isFinite));
					ok(point[0] >= 0 && point[0] <= bounds.width);
					if (previous) {
						for (const box of boxes) {
							const left = box.left - bounds.left;
							const right = box.right - bounds.left;
							const top = box.top - bounds.top;
							const bottom = box.bottom - bounds.top;
							const crosses: boolean = point[0] === previous[0]
								? point[0] > left && point[0] < right && Math.max(point[1], previous[1]) > top && Math.min(point[1], previous[1]) < bottom
								: point[1] > top && point[1] < bottom && Math.max(point[0], previous[0]) > left && Math.min(point[0], previous[0]) < right;
							strictEqual(crosses, false, `path intersects a native node at scale ${scale}`);
						}
					}
					points.push(point);
					previous = point;
				}
				ok(points.length >= 6);
				ok(Math.max(...points.map(([x]) => x)) > Math.max(...boxes.map((box) => box.right - bounds.left)));
			}
		} finally {
			view.dispose();
		}
		strictEqual(listeners.size, 0);
	} },
	{ name: "recognizes one complete exact fence without duplication", run: (m) => {
		const parts = m.diagramParts(fence(), markdown);
		strictEqual(parts.length, 1);
		const part = parts[0];
		ok(part && "diagram" in part);
		deepStrictEqual(part.diagram, graph());
		strictEqual(part.source, fence());
		strictEqual(graphParts(m, `${fence()}\n\n${fence()}`).length, 2);
	} },
	{ name: "keeps unfinished fences readable through every stream prefix", run: (m) => {
		const input = fence();
		for (let i = 1; i < input.length; i++) {
			const prefix = input.slice(0, i);
			strictEqual(graphParts(m, prefix).length, 0);
			strictEqual(m.diagramParts(prefix, markdown).map((part) => "html" in part ? part.html : "").join(""),
				markdown.parser(markdown.lexer(prefix, { gfm: true, breaks: true }), { gfm: true, breaks: true }));
		}
	} },
	{ name: "never interprets raw HTML code as fences", run: (m) => {
		const input = `<pre><code class="language-zigmini-diagram">${encode(graph())}</code></pre>`;
		strictEqual(graphParts(m, input).length, 0);
		strictEqual(graphParts(m, `<div>\n${fence()}\n</div>`).length, 0);
	} },
	{ name: "rejects indented nested alternate and unknown fence formats", run: (m) => {
		for (const input of [
			` ${fence()}`, `\t${fence()}`, `> ${fence().replaceAll("\n", "\n> ")}`,
			`- item\n\n  ${fence().replaceAll("\n", "\n  ")}`,
			fence().replaceAll("```", "````"), fence().replaceAll("```", "~~~"),
			fence().replace("zigmini-diagram", "zigmini-diagram extra"),
			fence().replace("zigmini-diagram", "ZIGMINI-DIAGRAM"),
			fence().replace("zigmini-diagram", "json"),
		]) strictEqual(graphParts(m, input).length, 0, input);
	} },
	{ name: "keeps complete invalid unknown cyclic oversized sources visible", run: (m) => {
		for (const body of ["{", encode({ ...graph(), version: 2 }), encode(rejected.at(-1)?.[1]()), " ".repeat(16_384) + encode(graph())]) {
			const input = fence(body);
			const parts = m.diagramParts(input, markdown);
			strictEqual(graphParts(m, input).length, 0);
			deepStrictEqual(parts, [{ html: markdown.parser(markdown.lexer(input, { gfm: true, breaks: true }), { gfm: true, breaks: true }) }]);
		}
	} },
	{ name: "preserves ordinary table code image HTML and link parser behavior", run: (m) => {
		const input = '# Heading\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```js\nconst x = 1;\n```\n\n![alt](/image.png)\n\n[x][ref]\n\n[ref]: /target\n\n<script>x</script>';
		deepStrictEqual(m.diagramParts(input, markdown), [
			{ html: markdown.parser(markdown.lexer(input, { gfm: true, breaks: true }), { gfm: true, breaks: true }) },
		]);
	} },
	{ name: "bug 503 keeps single tildes in the reported table cells", run: (m) => {
		const input = "| 항목 | 범위 |\n| --- | --- |\n| 적용 | 2~15, 17~19 |\n| 남음 | 1, 16, 20~22, 최종 확인 F1~F4 |";
		const parts = m.diagramParts(input, markdown);
		const part = parts[0];
		ok(part && "html" in part);
		deepStrictEqual(Array.from(part.html.matchAll(/<td>(.*?)<\/td>/g), (cell) => cell[1]),
			["적용", "2~15, 17~19", "남음", "1, 16, 20~22, 최종 확인 F1~F4"]);
	} },
	...([
		["paired single tildes and home paths", "~문구~ ~/a~/b", "<p>~문구~ ~/a~/b</p>\n"],
		["intentional strikethrough next to literal tildes", "~문구~ ~~**완료**~~ 2~3", "<p>~문구~ <del><strong>완료</strong></del> 2~3</p>\n"],
		["single tildes inside intentional strikethrough", "~~2~15, 17~19~~", "<p><del>2~15, 17~19</del></p>\n"],
		["escaped delimiters", "2\\~15, 17~19 \\~\\~취소 아님\\~\\~", "<p>2~15, 17~19 ~~취소 아님~~</p>\n"],
		["inline code and tilde fences", "`2~15, ~~완료~~`\n\n~~~txt\n2~15, ~~완료~~\n~~~",
			'<p><code>2~15, ~~완료~~</code></p>\n<pre><code class="language-txt">2~15, ~~완료~~\n</code></pre>\n'],
		["inline runs of three or more tildes", "a ~~~x~~~ b", "<p>a ~~~x~~~ b</p>\n"],
		["single tildes inside bold", "**2~15, 17~19**", "<p><strong>2~15, 17~19</strong></p>\n"],
		["single tildes across a line break", "2~15\n17~19", "<p>2~15<br>17~19</p>\n"],
		["strikethrough across a line break", "~~a\nb~~", "<p><del>a<br>b</del></p>\n"],
	] as const).map(([name, input, html]) => ({
		name: `bug 503 preserves ${name}`,
		run: (m: Modules) => deepStrictEqual(m.diagramParts(input, markdown), [{ html }]),
	})),
	{ name: "preserves global reference definitions across diagram boundaries", run: (m) => {
		const parts = m.diagramParts(`[before][ref]\n\n${fence()}\n\n[after][ref]\n\n[ref]: /target`, markdown);
		strictEqual(parts.length, 3);
		deepStrictEqual(parts.filter((part) => "html" in part).map((part) => part.html),
			['<p><a href="/target">before</a></p>\n', '<p><a href="/target">after</a></p>\n']);
	} },
	{ name: "accepts CRLF and trailing fence whitespace", run: (m) => {
		const input = fence().replaceAll("\n", "\r\n");
		const parts = graphParts(m, input);
		strictEqual(parts.length, 1);
		const part = parts[0];
		ok(part && "source" in part);
		strictEqual(part.source, input);
		strictEqual(graphParts(m, `${fence()} \t\n`).length, 1);
	} },
	{ name: "measures original CRLF body before lexer normalization", run: (m) => {
		const body = encode(graph());
		const input = fence(`${"\r\n".repeat(8_140)}${body}`);
		ok(input.length > 16_384);
		strictEqual(graphParts(m, input).length, 0);
	} },
];

export async function load(_srcDir: string, rootDir: string): Promise<Modules> {
	const file = join(rootDir, "web/diagram.js");
	return { ...await import(file), source: readFileSync(file, "utf8") };
}
