import { deepStrictEqual, strictEqual, ok } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import type * as DiagramModule from "../../web/diagram.js";
import type { Diagram, DiagramMarkdown } from "../../web/diagram.js";
import type { Guard } from "../fixtures/mutation.ts";

import type * as I18nModule from "../../web/i18n.js";
type Modules = typeof DiagramModule & { readonly source: string; readonly i18n: typeof I18nModule };

// The web UI language is module state; other files in the shared test process may switch it.
function inLanguage(m: Modules, language: "en" | "ko", check: () => void) {
	const previous = m.i18n.getLanguage();
	m.i18n.setLanguage(language);
	try { check(); } finally { m.i18n.setLanguage(previous); }
}
const context: { marked?: DiagramMarkdown } = {};
runInNewContext(readFileSync(new URL("../../web/vendor/marked.umd.js", import.meta.url), "utf8"), context);
if (!context.marked) throw new Error("vendored_markdown_missing");
export const markdown = context.marked;

// OpenUI method A: the same case file drives DiagramGuardTest on Android.
type ConformanceBody = { readonly body?: unknown; readonly bodyText?: string; readonly padTo?: number };
type Selection = { readonly node?: string; readonly edge?: number; readonly related: readonly string[]; readonly edges: readonly number[] };
const conformance = JSON.parse(readFileSync(new URL("../../android/core/src/test/resources/diagram-conformance.json", import.meta.url), "utf8")) as {
	readonly valid: readonly (ConformanceBody & { readonly name: string; readonly layout?: unknown; readonly selection?: readonly Selection[] })[];
	readonly invalid: readonly (ConformanceBody & { readonly name: string; readonly reason: string; readonly path: string; readonly min?: number; readonly max?: number })[];
};
const conformanceBody = (c: ConformanceBody) => {
	const text = c.bodyText ?? JSON.stringify(c.body);
	return c.padTo === undefined ? text : text.padEnd(c.padTo, " ");
};
const sharedDiagram = (name: string) => JSON.parse(conformanceBody(conformance.valid.find((c) => c.name === name) as ConformanceBody)) as Diagram;

// A grid-shaped fake page: only box measurement, events and the observer signal are synthetic.
// The real createDiagram source runs unchanged.
class FakeElement {
	className = "";
	textContent = "";
	tabIndex = -1;
	readonly style: Record<string, string> = {};
	readonly attributes: Record<string, string> = {};
	readonly dataset: Record<string, string> = {};
	readonly children: FakeElement[] = [];
	readonly listeners = new Map<string, (event: unknown) => void>();
	readonly isConnected = true;
	readonly classList = {
		add: (name: string) => { this.className = `${this.className} ${name}`.trim(); },
		toggle: (name: string, on: boolean) => {
			const names = new Set(this.className.split(" ").filter(Boolean));
			if (on) names.add(name); else names.delete(name);
			this.className = [...names].join(" ");
		},
	};
	constructor(readonly tag: string, readonly page: FakePage) {}
	has(name: string) { return this.className.split(" ").includes(name); }
	get lastChild() { return this.children.at(-1); }
	append(...children: FakeElement[]) { this.children.push(...children); }
	replaceChildren(...children: FakeElement[]) { this.children.splice(0, this.children.length, ...children); }
	setAttribute(key: string, text: string) {
		if (key === "class") this.className = text;
		else this.attributes[key] = text;
	}
	addEventListener(type: string, listener: (event: unknown) => void) { this.listeners.set(type, listener); }
	removeEventListener(type: string) { this.listeners.delete(type); }
	focus() { this.page.active = this; }
	closest() { return this.dataset.node !== undefined || this.dataset.edge !== undefined ? this : null; }
	getBoundingClientRect() { return this.page.box(this); }
}
class FakePage {
	readonly elements: FakeElement[] = [];
	active: FakeElement | null = null;
	measured = 0;
	readonly observers = new Set<() => void>();
	createElement = (tag: string) => this.make(tag);
	createElementNS = (_namespace: string, tag: string) => this.make(tag);
	getSelection = () => "";
	get activeElement() { return this.active; }
	make(tag: string) {
		const el = new FakeElement(tag, this);
		this.elements.push(el);
		return el;
	}
	stage() { return this.elements.find((el) => el.className.includes("diagram-stage")) as FakeElement; }
	// Cells are 80x32 on a 104 px column pitch; row gaps follow the stage's grouped class.
	box(el: FakeElement) {
		this.measured++;
		const stage = this.stage();
		const gap = stage.has("diagram-grouped") ? 72 : 48;
		const top = 100 + Number.parseInt(stage.style.paddingTop ?? "0", 10);
		if (el === stage) {
			const cells = this.elements.filter((item) => item.style.gridRow && !item.has("diagram-group") && !item.has("diagram-group-label"));
			const rows = Math.max(...cells.map((item) => Number(item.style.gridRow)));
			const columns = Math.max(...cells.map((item) => Number(item.style.gridColumn)));
			const width = columns * 104 + Number.parseInt(stage.style.paddingRight ?? "24", 10);
			const height = top - 100 + rows * 32 + (rows - 1) * gap + Number.parseInt(stage.style.paddingBottom ?? "0", 10);
			return { left: 100, top: 100, width, height, right: 100 + width, bottom: 100 + height };
		}
		const left = 100 + (Number(el.style.gridColumn) - 1) * 104;
		const y = top + (Number(el.style.gridRow) - 1) * (32 + gap);
		return { left, top: y, width: 80, height: 32, right: left + 80, bottom: y + 32 };
	}
}
function fakeCreate(m: Modules, page: FakePage) {
	class Observer {
		constructor(readonly callback: () => void) {}
		observe() { page.observers.add(this.callback); }
		disconnect() { page.observers.delete(this.callback); }
	}
	return runInNewContext(`${m.source.replace(/^import .*$/gm, "").replace(/^export /gm, "")}\ncreateDiagram`,
		{ ResizeObserver: Observer, dict: {}, registerStrings: () => {}, t: (key: string, params: Record<string, unknown> = {}) => `${key}${JSON.stringify(params)}` },
	) as (doc: FakePage, diagram: Diagram, source: string) => { readonly element: FakeElement; readonly selection: unknown; dispose(): void };
}
function pathPoints(d: string) {
	const points: (readonly [number, number])[][] = [];
	for (const match of d.matchAll(/([MVH])([^MVH]+)/g)) {
		const numbers = (match[2] ?? "").trim().split(",").map(Number);
		const previous = points.at(-1)?.at(-1);
		if (match[1] === "M") points.push([[numbers[0] ?? NaN, numbers[1] ?? NaN]]);
		else if (previous && match[1] === "V") points.at(-1)?.push([previous[0], numbers[0] ?? NaN]);
		else if (previous && match[1] === "H") points.at(-1)?.push([numbers[0] ?? NaN, previous[1]]);
		else throw new Error("unexpected_path_command");
	}
	return points;
}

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
	["unknown version", () => ({ ...graph(), version: 3 })],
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
	{ name: "shared cases: every valid body is accepted unchanged", run: (m) => {
		for (const c of conformance.valid) {
			const result = m.validateDiagram(conformanceBody(c));
			ok("diagram" in result, c.name);
			deepStrictEqual(result.diagram, JSON.parse(conformanceBody(c)), c.name);
		}
	} },
	{ name: "shared cases: every invalid body reports its reason path and bounds", run: (m) => {
		for (const c of conformance.invalid) {
			const expected = { reason: c.reason, path: c.path, ...(c.min === undefined ? {} : { min: c.min }), ...(c.max === undefined ? {} : { max: c.max }) };
			deepStrictEqual(m.validateDiagram(conformanceBody(c)), { error: expected }, c.name);
			strictEqual(m.parseDiagram(conformanceBody(c)), null, c.name);
		}
	} },
	{ name: "shared cases: logical layout rows columns groups and back edges", run: (m) => {
		for (const c of conformance.valid.filter((item) => item.layout)) {
			const diagram = m.parseDiagram(conformanceBody(c));
			ok(diagram, c.name);
			const { nodes, labels, groups, back } = m.diagramLayout(diagram);
			deepStrictEqual({ nodes, labels, groups, back }, c.layout, c.name);
		}
	} },
	{ name: "shared cases: node and edge selection related nodes and active edges", run: (m) => {
		let checked = 0;
		for (const c of conformance.valid) {
			const diagram = m.parseDiagram(conformanceBody(c));
			ok(diagram, c.name);
			for (const s of c.selection ?? []) {
				const selection = s.node === undefined ? { edge: s.edge as number } : { node: s.node };
				deepStrictEqual(m.diagramSelection(diagram, selection), { related: s.related, edges: s.edges }, `${c.name} ${JSON.stringify(selection)}`);
				checked++;
			}
		}
		ok(checked >= 5);
	} },
	{ name: "announces node selection with directions marks and groups", run: (m) => inLanguage(m, "en", () => {
		const diagram = m.parseDiagram(conformanceBody(conformance.valid.find((c) => c.name === "v2 groups labels and both ways") as ConformanceBody));
		ok(diagram);
		strictEqual(m.diagramAnnouncement(diagram, { node: "api" }),
			"Selected: API (changed), group Gateway. Goes to: Cache, Database (miss). Comes from: Client (request).");
		strictEqual(m.diagramAnnouncement(diagram, { node: "cache" }),
			"Selected: Cache, group Gateway. Comes from: API, Database (both ways).");
		strictEqual(m.diagramAnnouncement(diagram, { edge: 3 }), "Selected: Database → Cache (both ways). Ends: Database, Cache.");
		strictEqual(m.diagramAnnouncement(diagram, null), "Selection cleared.");
		const loop = m.parseDiagram(conformanceBody(conformance.valid.find((c) => c.name === "v2 loop with two return edges") as ConformanceBody));
		ok(loop);
		strictEqual(m.diagramAnnouncement(loop, { node: "q" }),
			"Selected: Question. Goes to: Answer. Comes from: Fix (goes back), Check (goes back).");
	}) },
	{ name: "announces in Korean when the UI is Korean", run: (m) => inLanguage(m, "ko", () => {
		const diagram = m.parseDiagram(conformanceBody(conformance.valid.find((c) => c.name === "v2 groups labels and both ways") as ConformanceBody));
		ok(diagram);
		strictEqual(m.diagramAnnouncement(diagram, { node: "cache" }), "선택함: Cache, 묶음 Gateway. 들어오는 흐름: API, Database (양방향).");
		strictEqual(m.diagramAnnouncement(diagram, null), "선택을 풀었습니다.");
	}) },
	{ name: "version 2 lines stay outside every node and label box and mark loops and both ways", run: (m) => {
		for (const name of ["v2 groups labels and both ways", "v2 loop with two return edges", "v2 lane width from two cells"]) {
			const diagram = sharedDiagram(name);
			const page = new FakePage();
			const view = fakeCreate(m, page)(page, diagram, fence(encode(diagram)));
			try {
				for (const notify of page.observers) notify();
				const stage = page.stage();
				const bounds = stage.getBoundingClientRect();
				const boxes = page.elements.filter((el) => el.has("diagram-node") || el.has("diagram-edge-label"))
					.map((el) => ({ el, box: el.getBoundingClientRect() }));
				const svg = page.elements.find((el) => el.tag === "svg") as FakeElement;
				strictEqual(svg.children.length, diagram.edges.length, name);
				const back = new Set(m.diagramLayout(diagram).back);
				svg.children.forEach((group, index) => {
					strictEqual(group.has("diagram-edge-back"), back.has(index), `${name} edge ${index} dashed`);
					const heads = (group.children[1]?.attributes.d ?? "").split("M").length - 1;
					strictEqual(heads, diagram.edges[index]?.bidirectional ? 2 : 1, `${name} edge ${index} heads`);
					for (const line of pathPoints(group.children[0]?.attributes.d ?? "")) {
						for (const point of line) ok(point[0] >= 0 && point[0] <= bounds.width && point[1] >= 0 && point[1] <= bounds.height, `${name} edge ${index} inside stage`);
						for (const [a, b] of line.slice(1).map((point, k) => [line[k] as readonly [number, number], point] as const)) {
							for (const { el, box } of boxes) {
								const l = box.left - bounds.left;
								const r = box.right - bounds.left;
								const t = box.top - bounds.top;
								const bottom = box.bottom - bounds.top;
								const crosses = a[0] === b[0]
									? a[0] > l && a[0] < r && Math.max(a[1], b[1]) > t && Math.min(a[1], b[1]) < bottom
									: a[1] > t && a[1] < bottom && Math.max(a[0], b[0]) > l && Math.min(a[0], b[0]) < r;
								strictEqual(crosses, false, `${name} edge ${index} crosses ${el.textContent}`);
							}
						}
					}
				});
				if (name === "v2 groups labels and both ways") {
					// API leaves to the miss label (adjacent) and to Cache (gutter): the gutter line takes the right port.
					const start = (index: number) => pathPoints(svg.children[index]?.children[0]?.attributes.d ?? "")[0]?.[0]?.[0] ?? NaN;
					ok(start(1) > start(2), `${name} gutter exit right of the adjacent exit`);
				}
				const entries = svg.children.flatMap((group) => pathPoints(group.children[0]?.attributes.d ?? "").map((line) => line.at(-1)?.join(",")));
				strictEqual(new Set(entries).size, entries.length, `${name} two lines never end on one point`);
				const right = Math.max(...boxes.map(({ box }) => box.right - bounds.left));
				const lanes = svg.children.flatMap((group) => pathPoints(group.children[0]?.attributes.d ?? "")
					.flatMap((line) => [...new Set(line.filter(([x]) => x > right).map(([x]) => x))]));
				strictEqual(new Set(lanes).size, lanes.length, `${name} each long line has its own gutter lane`);
			} finally {
				view.dispose();
			}
		}
	} },
	{ name: "activating a node or edge highlights by class only and the same item clears it", run: (m) => {
		const diagram = sharedDiagram("v2 groups labels and both ways");
		const page = new FakePage();
		const view = fakeCreate(m, page)(page, diagram, fence(encode(diagram)));
		try {
			for (const notify of page.observers) notify();
			const figure = view.element;
			const viewport = page.elements.find((el) => el.has("diagram-viewport")) as FakeElement;
			const node = (id: string) => page.elements.find((el) => el.dataset.node === id) as FakeElement;
			const live = page.elements.find((el) => el.has("diagram-live")) as FakeElement;
			const svg = page.elements.find((el) => el.tag === "svg") as FakeElement;
			const before = { measured: page.measured, styles: JSON.stringify(page.elements.map((el) => el.style)), lines: svg.children.slice() };
			const click = (target: FakeElement | null) => viewport.listeners.get("click")?.({ target: target ?? { closest: () => null } });
			click(node("api"));
			deepStrictEqual(["api", "client", "cache", "db", "log"].map((id) => [id, node(id).has("is-selected"), node(id).has("is-related"), node(id).has("is-dimmed")]),
				[["api", true, false, false], ["client", false, true, false], ["cache", false, true, false], ["db", false, true, false], ["log", false, false, true]]);
			strictEqual(node("api").attributes["aria-pressed"], "true");
			deepStrictEqual(svg.children.map((group) => group.has("is-active")), [true, true, true, false]);
			deepStrictEqual(svg.children.map((group) => group.has("is-dimmed")), [false, false, false, true]);
			ok(figure.has("diagram-has-selection"));
			strictEqual(live.textContent, `diagram.selected${JSON.stringify({ item: `API diagram.mark.changed{}, diagram.mark.group${JSON.stringify({ label: "Gateway" })}` })} diagram.goesTo${JSON.stringify({ items: "Cache, Database (miss)" })} diagram.comesFrom${JSON.stringify({ items: "Client (request)" })}`);
			deepStrictEqual({ measured: page.measured, styles: JSON.stringify(page.elements.map((el) => el.style)), lines: svg.children.slice() }, before);
			const hit = svg.children[3]?.children[2] as FakeElement;
			figure.listeners.get("keydown")?.({ key: "Enter", target: hit, preventDefault: () => {} });
			strictEqual(JSON.stringify(view.selection), JSON.stringify({ edge: 3 }));
			deepStrictEqual(["db", "cache", "api"].map((id) => node(id).has("is-related")), [true, true, false]);
			strictEqual(hit.attributes["aria-pressed"], "true");
			click(hit);
			strictEqual(view.selection, null);
			ok(!figure.has("diagram-has-selection") && !node("log").has("is-dimmed"));
			strictEqual(live.textContent, "diagram.cleared{}");
			click(node("cache"));
			click(null);
			strictEqual(view.selection, null);
			click(node("cache"));
			figure.listeners.get("keydown")?.({ key: "Escape", target: node("cache"), preventDefault: () => {} });
			strictEqual(view.selection, null);
			for (const notify of page.observers) notify();
			click(node("db"));
			for (const notify of page.observers) notify();
			ok(svg.children[3]?.has("is-active") && svg.children[0]?.has("is-dimmed"), "a redraw keeps the highlight");
		} finally {
			view.dispose();
		}
		strictEqual(page.observers.size, 0);
	} },
	{ name: "a complete invalid fence becomes a notice part with the exact source", run: (m) => {
		const input = fence(encode({ ...graph(), edges: [{ from: "request", to: "reply", label: "yes" }] }));
		deepStrictEqual(m.diagramParts(`before\n\n${input}\n\nafter`, markdown).map((part) => "html" in part ? "html" : part),
			["html", { invalid: { reason: "key", path: "edges[0].label" }, source: input }, "html"]);
	} },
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
			readonly dataset: Record<string, string> = {};
			readonly classes = new Set<string>();
			readonly classList = {
				add: (name: string) => this.classes.add(name),
				toggle: (name: string, on: boolean) => on ? this.classes.add(name) : this.classes.delete(name),
			};
			constructor(readonly tag: string) {}
			get lastChild() { return this.children.at(-1); }
			addEventListener() {}
			removeEventListener() {}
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
				for (const group of svg.children) strictEqual(group.children[0]?.attributes.d, group.children[2]?.attributes.d);
				const bounds = stage.getBoundingClientRect();
				const boxes = elements.filter((el) => el.className === "diagram-node")
					.map((el) => el.getBoundingClientRect());
				const skip = svg.children[0]?.children[0]?.attributes.d;
				ok(skip);
				let previous: readonly [number, number] | null = null;
				const points: (readonly [number, number])[] = [];
				for (const match of skip.matchAll(/([MVH])([^MVH]+)/g)) {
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
	{ name: "keeps complete invalid unknown cyclic oversized sources as notices with their source", run: (m) => {
		for (const [body, reason] of [["{", "json"], [encode({ ...graph(), version: 3 }), "version"],
			[encode(rejected.at(-1)?.[1]()), "cycle"], [" ".repeat(16_384) + encode(graph()), "size"]] as const) {
			const input = fence(body);
			const parts = m.diagramParts(input, markdown);
			strictEqual(graphParts(m, input).length, 0);
			strictEqual(parts.length, 1);
			const part = parts[0];
			ok(part && "invalid" in part);
			strictEqual(part.invalid.reason, reason);
			strictEqual(part.source, input);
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
	return { ...await import(file), source: readFileSync(file, "utf8"), i18n: await import(join(rootDir, "web/i18n.js")) };
}
