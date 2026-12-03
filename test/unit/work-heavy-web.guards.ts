import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 371 (work 92b79da8): a web work card carries a small mark while its session holds or waits for heavy command
// slots (`bun run heavy <kind>`), and the main session's mark hangs under the Zig hub; the detail lists each use.
// Unmutated in test:all (work-status-web.test.ts); against seeded mutants in test/mutation/work-heavy-web.test.ts.

export interface Modules {
	readonly ws: typeof import("../../web/workstatus.js");
	readonly i18n: typeof import("../../web/i18n.js");
}

/** Parsing, the mark, its place and the detail lines. The mutation test adds the numeric operators to these. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/workstatus.js", anchor: "function parseHeavyUse(value) {" },
	{ file: "web/workstatus.js", anchor: "function parseHeavy(value) {" },
	{ file: "web/workstatus.js", anchor: "const heavy = parseHeavy(value.heavy);", lines: 2 },
	{ file: "web/workstatus.js", anchor: "export function heavyLines(heavy, now) {" },
	{ file: "web/workstatus.js", anchor: "export const HEAVY_MARK = ", lines: 1 },
	{ file: "web/workstatus.js", anchor: "function labelUnits(text) {" },
	{ file: "web/workstatus.js", anchor: "export function heavyMark(heavy) {" },
	{ file: "web/workstatus.js", anchor: "function placeMark(mark, left, y) {" },
	{ file: "web/workstatus.js", anchor: "const hubMark = placeMark(", lines: 1 },
	{ file: "web/workstatus.js", anchor: "const markG = heavyMarkNode(layout.hubMark,", lines: 1 },
];
/** Drawing. Mutated with the default operators only, so the half-stroke insets of the drawn box are not candidates. */
export const DRAW_REGIONS: readonly MutationRegion[] = [
	{ file: "web/workstatus.js", anchor: "function heavyMarkNode(mark, main) {" },
];

type Fields = Record<string, unknown>;
type Heavy = NonNullable<Parameters<Modules["ws"]["heavyMark"]>[0]>;

const AT = "2026-12-03T03:00:00.000Z";
const NOW = Date.parse(AT) + 5 * 60_000;
const session = (extra: Fields = {}) => ({ kind: "session", id: "main", conv: "main", title: "main", state: "running", updatedAt: AT, ...extra });
const work = (id: string, extra: Fields = {}) => ({ kind: "work", id, conv: "main", title: `heavy slot status card ${id}`, state: "running", updatedAt: AT, ...extra });
const use = (kind: string) => ({ kind, command: null, startedAt: null });
const TEST = { kind: "test", slots: ["test-1", "total-2"], command: "bun run test:all", startedAt: AT };
const ANDROID = { kind: "android", slots: ["android-1"], command: null, startedAt: null };
const MUTATION = { kind: "mutation", command: "bun run test:mutation", startedAt: AT };

// What the browser draws (web/style.css). A card title is 600 12px and its descenders reach a quarter em under the baseline;
// the state line is 600 10px monospace and a Hangul glyph rises 0.86em over the baseline. The mark's label is 700 8px
// monospace: 4.8px a Latin glyph. The mark keeps CLEAR drawing units from the text around it. The hub's particle figure is
// FIGURE hub radii wide (web/workstatus-gl.js), so it reaches past the hub circle of the drawing; the main session's mark
// hangs under that figure.
const TITLE_PX = 12;
const STATE_PX = 10;
const MARK_GLYPH_PX = 4.8;
const DESCENT_EM = 0.25;
const ASCENT_EM = 0.86;
const CLEAR = 1;
const FIGURE = 2.5;

/** The few DOM calls renderWorkStatus makes, enough to read back what it drew. Only the measured sizes are synthetic. */
class FakeNode {
	readonly children: FakeNode[] = [];
	readonly dataset: Record<string, string> = {};
	readonly style: Record<string, string> = {};
	readonly offsetWidth = 120;
	readonly offsetHeight = 40;
	parent: FakeNode | null = null;
	className = "";
	hidden = false;
	title = "";
	private text = "";
	private readonly attrs = new Map<string, string>();
	private readonly listeners = new Map<string, ((event?: unknown) => void)[]>();
	constructor(readonly tag: string) {}
	get textContent(): string {
		return this.text + this.children.map((child) => child.textContent).join("");
	}
	set textContent(value: string) {
		for (const child of [...this.children]) child.remove();
		this.text = value;
	}
	get classes(): string[] {
		return (this.attrs.get("class") ?? this.className).split(/\s+/).filter(Boolean);
	}
	get all(): FakeNode[] {
		return this.children.flatMap((child) => [child, ...child.all]);
	}
	setAttribute(name: string, value: unknown) {
		this.attrs.set(name, String(value));
	}
	getAttribute(name: string): string | null {
		return this.attrs.get(name) ?? null;
	}
	append(...nodes: FakeNode[]) {
		for (const node of nodes) this.insertBefore(node, null);
	}
	insertBefore(node: FakeNode, before: FakeNode | null) {
		node.remove();
		node.parent = this;
		this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, node);
	}
	replaceChildren(...nodes: FakeNode[]) {
		this.textContent = "";
		this.append(...nodes);
	}
	remove() {
		this.parent?.children.splice(this.parent.children.indexOf(this), 1);
		this.parent = null;
	}
	/** `tag.class`, `.class` or `tag`, under this node or (`:scope > `) among its children. */
	querySelectorAll(selector: string): FakeNode[] {
		const direct = selector.startsWith(":scope > ");
		const [tag, name] = selector.replace(":scope > ", "").split(".");
		return (direct ? this.children : this.all).filter((node) => (!tag || node.tag === tag) && (!name || node.classes.includes(name)));
	}
	querySelector(selector: string): FakeNode | null {
		return this.querySelectorAll(selector)[0] ?? null;
	}
	addEventListener(type: string, listener: (event?: unknown) => void) {
		this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
	}
	listens(type: string): boolean {
		return this.listeners.has(type);
	}
	fire(type: string) {
		for (const listener of this.listeners.get(type) ?? []) listener();
	}
	getBoundingClientRect() {
		return { left: 0, top: 0, width: 148, height: 104, bottom: 104 };
	}
}

const FAKE_DOCUMENT = {
	createElement: (tag: string) => new FakeNode(tag),
	createElementNS: (_namespace: string, tag: string) => new FakeNode(tag),
	createTextNode: (text: string) => {
		const node = new FakeNode("#text");
		node.textContent = text;
		return node;
	},
};

/** Runs [run] with the fake document as the page's; web/workstatus.js draws through the global one. */
function inDom<T>(run: () => T): T {
	const scope = globalThis as { document?: unknown };
	const before = scope.document;
	scope.document = FAKE_DOCUMENT;
	try {
		return run();
	} finally {
		if (before === undefined) delete scope.document;
		else scope.document = before;
	}
}

function inLanguage(m: Modules, lang: "en" | "ko", run: () => void): void {
	const before = m.i18n.getLanguage();
	try {
		m.i18n.setLanguage(lang);
		run();
	} finally {
		m.i18n.setLanguage(before);
	}
}

function parsed(m: Modules, item: Fields): Fields | undefined {
	const data = m.ws.parseWorkStatus({ rev: 1, items: [item], slots: [], queued: 0 });
	return data?.items[0] as Fields | undefined;
}

function viewOf(m: Modules, items: readonly Fields[], slots: readonly Fields[]) {
	const status = m.ws.createWorkStatus();
	const generation = m.ws.beginGeneration(status);
	ok(m.ws.applyWorkStatusSnapshot(status, generation, { workStatus: { rev: 1, items, slots, queued: 0 } }), "the snapshot applies");
	return m.ws.workStatusView(status, new Map(), NOW);
}

/** Draws the board with the real renderWorkStatus (no motion) into the fake DOM. Call it, and fire events, inside inDom. */
function draw(m: Modules, items: readonly Fields[], slots: readonly Fields[]) {
	const view = viewOf(m, items, slots);
	const parts = { graph: new FakeNode("div"), caption: new FakeNode("span"), more: new FakeNode("span"), list: new FakeNode("ul"), tip: new FakeNode("div"), region: new FakeNode("section") };
	m.ws.renderWorkStatus(parts as unknown as Parameters<Modules["ws"]["renderWorkStatus"]>[0], view, new Map(), false);
	const card = (index: number): FakeNode => {
		const g = parts.graph.all.find((node) => node.classes.includes("ws-node") && node.getAttribute("data-slot") === String(index));
		ok(g, `card ${index} is drawn`);
		return g;
	};
	const user = parts.graph.all.find((node) => node.classes.includes("ws-pub"));
	ok(user, "the user card is drawn");
	const main = parts.graph.all.find((node) => node.classes.includes("ws-heavy-main")) ?? null;
	return { view, layout: m.ws.graphLayout(view), graph: parts.graph, tip: parts.tip, list: parts.list, card, user, main };
}

const isHeavy = (node: FakeNode) => node.classes.some((name) => name.startsWith("ws-heavy"));
const marksOf = (card: FakeNode) => card.children.filter((node) => node.classes.includes("ws-heavy"));
const shape = (node: FakeNode) => `${node.tag}.${node.classes.join(".")}`;
const child = (parent: FakeNode, name: string): FakeNode => {
	const found = parent.children.find((node) => node.classes.includes(name));
	ok(found, `${name} is drawn`);
	return found;
};
const tipLines = (tip: FakeNode) => tip.children.filter((node) => node.classes.includes("ws-tip-heavy"));

function outline(root: FakeNode, depth = 0): string[] {
	return root.children.flatMap((node) => [`${depth} ${shape(node)}`, ...outline(node, depth + 1)]);
}

function num(node: FakeNode, name: string): number {
	const value = node.getAttribute(name);
	ok(value !== null, `${shape(node)} has ${name}`);
	return Number(value);
}

function drawnMark(tag: FakeNode | null | undefined, placed: { x: number; y: number; w: number; h: number; label: string; waiting: boolean }, ...own: string[]) {
	ok(tag, "the mark is drawn");
	deepStrictEqual(tag.classes, ["ws-heavy", placed.waiting ? "ws-heavy-waiting" : "ws-heavy-holding", ...own]);
	deepStrictEqual(tag.children.map(shape), ["rect.ws-heavy-box", "text.ws-heavy-label"]);
	const box = child(tag, "ws-heavy-box");
	const label = child(tag, "ws-heavy-label");
	const [x, y, w, h] = [num(box, "x"), num(box, "y"), num(box, "width"), num(box, "height")];
	ok(x >= placed.x && y >= placed.y && x + w <= placed.x + placed.w && y + h <= placed.y + placed.h, "the box is drawn inside its place");
	ok(placed.w - w <= 1 && placed.h - h <= 1, "and fills it but for its stroke");
	strictEqual(num(label, "x"), placed.x + placed.w / 2, "the label is centred in the box");
	ok(num(label, "y") > placed.y + placed.h / 2 && num(label, "y") < placed.y + placed.h, "the label's baseline is in the lower half of the box");
	strictEqual(label.textContent, placed.label);
}

/** Six marked cards: every real kind, the widest real label, waiting marks, the longest state line and a finished card. */
const BOARD: readonly { readonly heavy: Heavy; readonly extra?: Fields }[] = [
	{ heavy: { holding: [use("omo-check"), use("test")], waiting: [] } },
	{ heavy: { holding: [], waiting: [use("mutation")] }, extra: { state: "waiting", waitingFor: "children" } },
	{ heavy: { holding: [use("test")], waiting: [] }, extra: { state: "unresponsive" } },
	{ heavy: { holding: [use("android")], waiting: [use("test")] }, extra: { state: "broken" } },
	{ heavy: { holding: [], waiting: [use("omo-check"), use("test")] } },
	{ heavy: { holding: [use("integration-check")], waiting: [] } },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "valid-heavy-uses-parse-and-malformed-ones-drop", run: (m) => {
		const heavy = {
			holding: [TEST, ANDROID, { ...MUTATION, extra: true }, { kind: "omo-check", slots: ["omo-check-1", "", 5, null], command: 7, startedAt: "" },
				null, "test", 5, [], {}, { kind: "" }, { kind: 5 }, { command: "bun run test:all" }],
			waiting: [MUTATION, use("test"), null],
		};
		const kept = {
			holding: [TEST, ANDROID, MUTATION, { kind: "omo-check", slots: ["omo-check-1"], command: null, startedAt: null }],
			waiting: [MUTATION, use("test")],
		};
		deepStrictEqual(parsed(m, work("w1", { heavy }))?.heavy, kept);
		deepStrictEqual(parsed(m, session({ heavy }))?.heavy, kept, "the main session carries its uses too");
		const one = { holding: [], waiting: [use("android")] };
		deepStrictEqual(parsed(m, session({ heavy: one })), session({ heavy: one }), "a session keeps its own fields and its uses");
		deepStrictEqual(parsed(m, work("w1", { heavy: one })), { ...work("w1", { heavy: one }), reported: 0 }, "one use is enough");
		deepStrictEqual(parsed(m, session()), session());
		deepStrictEqual(parsed(m, work("w1")), { ...work("w1"), reported: 0 });
		for (const none of [undefined, null, "test", 7, [], {}, { holding: [], waiting: [] }, { holding: [null, { kind: "" }], waiting: "test" }]) {
			for (const item of [work("w1", { heavy: none }), session({ heavy: none })]) {
				const result = parsed(m, item);
				ok(result, `the item stays with heavy ${JSON.stringify(none)}`);
				strictEqual("heavy" in result, false, `no heavy field for ${JSON.stringify(none)}`);
			}
		}
	} },
	{ name: "a-row-carries-its-uses-and-one-detail-line-for-each", run: (m) => {
		const heavy = { holding: [TEST, use("android")], waiting: [MUTATION, { kind: "omo-check", command: null, startedAt: "not a time" }] };
		const main = { holding: [], waiting: [{ kind: "test", command: "bun test test/unit", startedAt: null }] };
		const view = viewOf(m, [session({ heavy: main }), work("w1", { heavy }), work("w2")], [work("w1", { heavy }), work("w2")]);
		const ago = m.ws.relativeTime(AT, NOW);
		ok(ago, "the start time reads as a relative time");
		deepStrictEqual(view.slots[0]?.heavy, heavy);
		// Holding: the slots (the kind without them), the command, the start. Waiting: the kind, the command, the start.
		// A part the gateway does not know, or a start that is not a time, is left out.
		deepStrictEqual(view.slots[0]?.heavyLines, [
			m.i18n.t("workstatus.heavy.holding", { detail: `test-1, total-2 · bun run test:all · ${ago}` }),
			m.i18n.t("workstatus.heavy.holding", { detail: "android" }),
			m.i18n.t("workstatus.heavy.waiting", { detail: `mutation · bun run test:mutation · ${ago}` }),
			m.i18n.t("workstatus.heavy.waiting", { detail: "omo-check" }),
		]);
		deepStrictEqual(view.publisher?.heavy, main);
		deepStrictEqual(view.publisher?.heavyLines, [m.i18n.t("workstatus.heavy.waiting", { detail: "test · bun test test/unit" })]);
		strictEqual(view.slots[1]?.heavy, null, "a work that uses no slot");
		deepStrictEqual(view.slots[1]?.heavyLines, []);
		deepStrictEqual(m.ws.heavyLines(null, NOW), []);
	} },
	{ name: "the-mark-names-the-first-held-kind-and-counts-the-other-uses", run: (m) => {
		strictEqual(m.ws.heavyMark(null), null);
		const held = m.ws.heavyMark({ holding: [use("test")], waiting: [] });
		strictEqual(held?.label, "test");
		strictEqual(held?.waiting, false);
		const both = m.ws.heavyMark({ holding: [use("android"), use("test")], waiting: [use("mutation")] });
		strictEqual(both?.label, "android +2", "the first held kind, then the other uses");
		strictEqual(both?.waiting, false, "a held slot shows before a wait");
		strictEqual(m.ws.heavyMark({ holding: [use("test")], waiting: [use("mutation")] })?.label, "test +1");
		const queued = m.ws.heavyMark({ holding: [], waiting: [use("mutation"), use("test")] });
		strictEqual(queued?.label, "mutation +1", "the first kind it waits for when it holds none");
		strictEqual(queued?.waiting, true);
		const alone = m.ws.heavyMark({ holding: [], waiting: [use("omo-check")] });
		strictEqual(alone?.label, "omo-check");
		strictEqual(alone?.waiting, true);
	} },
	{ name: "the-mark-is-as-wide-as-its-label-and-a-long-kind-is-cut-to-the-room", run: (m) => {
		for (const kind of ["test", "android", "mutation", "omo-check"]) {
			for (const uses of [1, 2]) {
				const mark = m.ws.heavyMark({ holding: Array.from({ length: uses }, () => use(kind)), waiting: [] });
				ok(mark);
				strictEqual(mark.label, uses > 1 ? `${kind} +${uses - 1}` : kind, "a real kind is never cut");
				const spare = mark.w - [...mark.label].length * MARK_GLYPH_PX;
				ok(spare >= 8 && spare < 10, `"${mark.label}" keeps 4 units on each side of its text, got ${spare}`);
			}
		}
		// Twelve Latin glyphs is the room: "omo-check +1". A longer kind gives way to its ellipsis and to the count.
		strictEqual(m.ws.heavyMark({ holding: [use("integration-check")], waiting: [] })?.label, "integration…");
		strictEqual(m.ws.heavyMark({ holding: [use("integration-check"), use("test")], waiting: [] })?.label, "integrat… +1");
		strictEqual(m.ws.heavyMark({ holding: [use("가나다라마바사")], waiting: [] })?.label, "가나다라마바사", "a kind exactly as wide as the room is whole");
		strictEqual(m.ws.heavyMark({ holding: [use("가나다라마바사아")], waiting: [] })?.label, "가나다라마바…");
	} },
	{ name: "a-held-slot-is-a-filled-tag-a-wait-a-dashed-one-and-no-use-draws-nothing-new", run: (m) => inDom(() => {
		const held = { holding: [TEST], waiting: [MUTATION] };
		const queued = { holding: [], waiting: [MUTATION] };
		const marked = draw(m, [session({ heavy: queued }), work("w1", { heavy: held }), work("w2", { heavy: queued }), work("w3")],
			[work("w1", { heavy: held }), work("w2", { heavy: queued }), work("w3")]);
		const plain = draw(m, [session(), work("w1"), work("w2"), work("w3")], [work("w1"), work("w2"), work("w3")]);
		deepStrictEqual(marksOf(marked.card(0)).map((tag) => tag.classes), [["ws-heavy", "ws-heavy-holding"]]);
		deepStrictEqual(marksOf(marked.card(1)).map((tag) => tag.classes), [["ws-heavy", "ws-heavy-waiting"]]);
		deepStrictEqual(marked.main?.classes, ["ws-heavy", "ws-heavy-waiting", "ws-heavy-main"], "the main session's mark stands under the hub");
		strictEqual(plain.main, null);
		deepStrictEqual(marksOf(marked.card(2)), [], "a card whose work uses no slot has no mark");
		// Without a use the drawing is the one from before the mark existed: no heavy node anywhere. With uses it is that
		// drawing plus one tag (group, box, label) for each marked card and one for the main session.
		strictEqual(plain.graph.all.some(isHeavy), false);
		deepStrictEqual(outline(marked.graph).filter((line) => !line.includes("ws-heavy")), outline(plain.graph));
		strictEqual(marked.graph.all.length - plain.graph.all.length, 3 * 3);
		for (const { user } of [marked, plain]) {
			strictEqual(user.getAttribute("aria-hidden"), "true", "the user card stays out of the accessibility tree");
			for (const name of ["tabindex", "role", "aria-label"]) strictEqual(user.getAttribute(name), null, `no ${name} on the user card`);
			strictEqual(["pointerenter", "pointerleave", "focus", "blur"].some((type) => user.listens(type)), false, "it shows no detail");
			deepStrictEqual(marksOf(user), [], "and it carries no mark, with or without a use of the main session");
		}
		strictEqual(marked.card(2).getAttribute("aria-label"), plain.card(2).getAttribute("aria-label"), "the spoken label of an unmarked card is unchanged");
		strictEqual(marked.list.children[3]?.textContent, plain.list.children[3]?.textContent);
		plain.card(0).fire("pointerenter");
		deepStrictEqual(tipLines(plain.tip), [], "and its detail gets no line");
	}) },
	{ name: "the-mark-stays-inside-its-card-clear-of-the-title-and-the-state-line", run: (m) => {
		for (const lang of ["en", "ko"] as const) inLanguage(m, lang, () => inDom(() => {
			const slots = BOARD.map(({ heavy, extra }, i) => work(`w${i + 1}`, { heavy, ...extra }));
			const scene = draw(m, [session(), ...slots], slots);
			strictEqual(scene.layout.nodes.length, BOARD.length);
			for (const node of scene.layout.nodes) {
				const g = scene.card(node.index);
				const placed = node.heavyMark;
				ok(placed, `card ${node.index} has its mark`);
				const marks = marksOf(g);
				strictEqual(marks.length, 1, "one mark a card");
				drawnMark(marks[0], placed);
				const titles = g.children.filter((line) => line.classes.includes("ws-node-label"));
				strictEqual(titles.length, 2, "the title takes both of its lines");
				const [first] = titles;
				ok(first);
				strictEqual(node.x + node.w - (placed.x + placed.w), num(first, "x") - node.x, "as far inside the right edge as the text is inside the left one");
				ok(placed.x >= num(first, "x"), "inside the card's text column");
				const titleBottom = Math.max(...titles.map((line) => num(line, "y"))) + DESCENT_EM * TITLE_PX;
				ok(placed.y - titleBottom >= CLEAR, `${lang} card ${node.index}: ${placed.y - titleBottom} under the title`);
				const stateTop = num(child(g, "ws-node-state"), "y") - ASCENT_EM * STATE_PX;
				ok(stateTop - (placed.y + placed.h) >= CLEAR, `${lang} card ${node.index}: ${stateTop - (placed.y + placed.h)} over the state line`);
			}
		}));
	} },
	{ name: "the-card-detail-lists-each-use-and-the-spoken-label-ends-with-them", run: (m) => inDom(() => {
		const heavy = { holding: [TEST], waiting: [MUTATION] };
		const scene = draw(m, [session(), work("w1", { heavy }), work("w2")], [work("w1", { heavy }), work("w2")]);
		const row = scene.view.slots[0];
		ok(row);
		strictEqual(row.heavyLines.length, 2);
		const card = scene.card(0);
		for (const [show, hide] of [["pointerenter", "pointerleave"], ["focus", "blur"]] as const) {
			card.fire(show);
			strictEqual(scene.tip.hidden, false, `${show} shows the detail`);
			strictEqual(scene.tip.children[0]?.textContent, row.title, "the title leads the detail");
			deepStrictEqual(tipLines(scene.tip).map((line) => line.textContent), row.heavyLines);
			ok(tipLines(scene.tip).every((line) => line.tag === "span" && line.classes.includes("ws-tip-note")), "drawn as the other detail lines");
			strictEqual(scene.tip.children.at(-1)?.textContent, row.heavyLines[1], "the uses come last");
			card.fire(hide);
			strictEqual(scene.tip.hidden, true, `${hide} hides it`);
		}
		scene.card(1).fire("pointerenter");
		deepStrictEqual(tipLines(scene.tip), [], "a card whose work uses no slot gets no line");
		const spoken = card.getAttribute("aria-label") ?? "";
		const listed = scene.list.children[1]?.textContent ?? "";
		for (const text of [spoken, listed]) {
			const at: number[] = row.heavyLines.map((line) => text.indexOf(line));
			ok(at.every((index) => index > 0), "every use is in the text");
			deepStrictEqual(at, [...at].sort((a, b) => a - b), "in the order of the detail");
		}
	}) },
	{ name: "the-main-session-mark-hangs-under-the-hub-with-its-detail", run: (m) => inDom(() => {
		const slots = BOARD.map((_, i) => work(`w${i + 1}`));
		for (const heavy of [{ holding: [use("omo-check"), use("test")], waiting: [] }, { holding: [], waiting: [{ kind: "test", command: "bun test test/unit", startedAt: AT }] }]) {
			const scene = draw(m, [session({ heavy }), ...slots], slots);
			const row = scene.view.publisher;
			const { hub, hubMark: placed } = scene.layout;
			const tag = scene.main;
			ok(row && placed && tag, "the main session's mark is placed and drawn");
			drawnMark(tag, placed, "ws-heavy-main");
			strictEqual(placed.waiting, heavy.holding.length === 0);
			strictEqual(scene.layout.nodes.some((node) => node.heavyMark !== null), false, "the works that use no slot stay unmarked");
			strictEqual(placed.x + placed.w / 2, hub.x, "centred under the hub");
			const under: number = placed.y - (hub.y + (hub.r * FIGURE) / 2);
			ok(under >= 4 && under < 5.5, `${under} under the particle figure: clear of it and not adrift`);
			ok(placed.x >= 0 && placed.x + placed.w <= scene.layout.width && placed.y + placed.h <= scene.layout.height, "inside the drawing");
			for (const slot of scene.layout.slots) {
				ok(placed.x + placed.w <= slot.x || slot.x + slot.w <= placed.x || placed.y + placed.h <= slot.y || slot.y + slot.h <= placed.y, `clear of slot ${slot.index}`);
			}
			const layer: FakeNode | null = tag.parent;
			ok(layer, "the tag is in the drawing");
			strictEqual(layer.classes.includes("ws-nodes"), true, "in the cards' layer");
			strictEqual(child(layer, "ws-hub").getAttribute("aria-hidden"), "true", "beside the hub group, which stays hidden from assistive technology");
			strictEqual(tag.getAttribute("tabindex"), "0");
			strictEqual(tag.getAttribute("role"), "img");
			const spoken: string = tag.getAttribute("aria-label") ?? "";
			const listed: string = scene.list.children[0]?.textContent ?? "";
			ok(spoken.startsWith(row.title), "named after the main session");
			ok(row.heavyLines.length > 0, "the main session has its detail lines");
			for (const line of row.heavyLines) ok(spoken.includes(line) && listed.includes(line), "every use is in the spoken name and in the list");
			for (const [show, hide] of [["pointerenter", "pointerleave"], ["focus", "blur"]] as const) {
				tag.fire(show);
				strictEqual(scene.tip.hidden, false, `${show} shows the detail`);
				strictEqual(scene.tip.children[0]?.textContent, row.title);
				deepStrictEqual(tipLines(scene.tip).map((line) => line.textContent), row.heavyLines);
				tag.fire(hide);
				strictEqual(scene.tip.hidden, true, `${hide} hides it`);
			}
		}
	}) },
];

export const load = async (_src: string, root: string): Promise<Modules> => ({
	ws: await import(join(root, "web/workstatus.js")),
	i18n: await import(join(root, "web/i18n.js")),
});
