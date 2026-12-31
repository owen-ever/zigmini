import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 371 (work 92b79da8): a web work card carries a small mark while its session holds or waits for heavy command
// slots (`bun run heavy <kind>`), and the main session's mark hangs under the Zig hub; the detail lists each use.
// Improvement 514: each detail line also carries what the gateway's feed adds for its use (the expected end or start with its
// basis, the place in the queue, a changed input, the operator's order), and the detail ends with one capacity line. The Korean
// text says 헤비슬롯.
// Unmutated in test:all (work-status-web.test.ts); against seeded mutants in test/mutation/work-heavy-web.test.ts.

export interface Modules {
	readonly ws: typeof import("../../web/workstatus.js");
	readonly i18n: typeof import("../../web/i18n.js");
}

/**
 * Parsing (the uses, the fields of the feed contract and the capacity), the mark, its place and the detail lines with the
 * capacity line. The mutation test adds the numeric operators to these.
 */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/workstatus.js", anchor: "function feedTime(value) {" },
	{ file: "web/workstatus.js", anchor: "function parseBasis(value) {" },
	{ file: "web/workstatus.js", anchor: "function parseEstimate(value, name) {" },
	{ file: "web/workstatus.js", anchor: "function heldExtras(value) {" },
	{ file: "web/workstatus.js", anchor: "function waitExtras(value) {" },
	{ file: "web/workstatus.js", anchor: "function parseHeavyUse(value, extras) {" },
	{ file: "web/workstatus.js", anchor: "function parseHeavy(value) {" },
	{ file: "web/workstatus.js", anchor: "const heavy = parseHeavy(value.heavy);", lines: 2 },
	{ file: "web/workstatus.js", anchor: "function parseCapacity(value) {" },
	{ file: "web/workstatus.js", anchor: "const heavyCapacity = parseCapacity(value.heavyCapacity);", lines: 2 },
	{ file: "web/workstatus.js", anchor: "function clockTime(iso) {" },
	{ file: "web/workstatus.js", anchor: "function estimateText(key, at, basis) {" },
	{ file: "web/workstatus.js", anchor: "export function heavyLines(heavy, now) {" },
	{ file: "web/workstatus.js", anchor: "function capacityLine({ used," },
	{ file: "web/workstatus.js", anchor: "const capacity = heavyCapacity ?", lines: 1 },
	{ file: "web/workstatus.js", anchor: "heavyLines: [...heavyLines(item.heavy, now),", lines: 1 },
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
/** A feed time whose local clock reads [hour]:[minute] on 3 December 2026 (or on [day] of that month), in whatever zone the run has. */
const clock = (hour: number, minute: number, day = 3) => new Date(2026, 11, day, hour, minute).toISOString();
const END = clock(14, 5);
const START = clock(9, 5);
const CHANGED = "2026-12-03T02:58:00.000Z";

// What the browser draws (web/style.css). A card's model lines are 9px monospace and their descenders reach a quarter em under
// the baseline; the time line is 9.5px and a Hangul glyph rises 0.86em over the baseline. A glyph unit of a line is its font
// size (fitLabel counts a Latin glyph 0.58). The mark's label is 700 8px monospace: 4.8px a Latin glyph. The mark keeps CLEAR
// drawing units from the text beside it. The hub's particle figure is
// FIGURE hub radii wide (web/workstatus-gl.js), so it reaches past the hub circle of the drawing; the main session's mark
// hangs under that figure.
const MODEL_PX = 9;
const WHEN_PX = 9.5;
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
	toggleAttribute(name: string, on: boolean) {
		if (on) this.attrs.set(name, "");
		else this.attrs.delete(name);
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
	hidden: false,
	// The figures of the drawing (web/workstatus-zig.js) listen for the page to be covered; nothing here covers it.
	addEventListener: (type: string) => strictEqual(type, "visibilitychange"),
	// The page has the standard effects.
	documentElement: { hasAttribute: () => false },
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
	const scope = globalThis as { document?: unknown; IntersectionObserver?: unknown; MutationObserver?: unknown };
	const before = { document: scope.document, IntersectionObserver: scope.IntersectionObserver, MutationObserver: scope.MutationObserver };
	scope.document = FAKE_DOCUMENT;
	// The figures ask whether the drawing is in sight, which it always is here, and whether the effects of the page change; they don't.
	scope.IntersectionObserver = scope.MutationObserver = class { observe() {} };
	try {
		return run();
	} finally {
		for (const [name, value] of Object.entries(before)) {
			if (value === undefined) delete (scope as Record<string, unknown>)[name];
			else (scope as Record<string, unknown>)[name] = value;
		}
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

/** What the gateway's feed carries besides its revision: the items, the slots and, from improvement 514, the capacity. */
interface Feed {
	readonly items: readonly Fields[];
	readonly slots: readonly Fields[];
	readonly heavyCapacity?: unknown;
}

function feedView(m: Modules, feed: Feed) {
	const status = m.ws.createWorkStatus();
	const generation = m.ws.beginGeneration(status);
	ok(m.ws.applyWorkStatusSnapshot(status, generation, { workStatus: { rev: 1, queued: 0, ...feed } }), "the snapshot applies");
	return m.ws.workStatusView(status, new Map(), NOW);
}

/** Draws the feed with the real renderWorkStatus (no motion) into the fake DOM. Call it, and fire events, inside inDom. */
function drawFeed(m: Modules, feed: Feed, presses: Readonly<Record<string, (id: string) => void>> = {}) {
	const view = feedView(m, feed);
	const parts = { graph: new FakeNode("div"), caption: new FakeNode("span"), more: new FakeNode("span"), list: new FakeNode("ul"), tip: new FakeNode("div"), region: new FakeNode("section"), ...presses };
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

const viewOf = (m: Modules, items: readonly Fields[], slots: readonly Fields[]) => feedView(m, { items, slots });
const draw = (m: Modules, items: readonly Fields[], slots: readonly Fields[]) => drawFeed(m, { items, slots });
/** The heavy uses of one work as the page keeps them after the protocol boundary. */
const heavyOf = (m: Modules, heavy: unknown) => m.ws.parseWorkStatus({ rev: 1, items: [work("w1", { heavy })], slots: [], queued: 0 })?.items[0]?.heavy;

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
	strictEqual(placed.h, 10, "a tag is 10 units high (web/DESIGN.md)");
	strictEqual(num(label, "x"), placed.x + placed.w / 2, "the label is centred in the box");
	ok(num(label, "y") > placed.y + placed.h / 2 && num(label, "y") < placed.y + placed.h, "the label's baseline is in the lower half of the box");
	strictEqual(label.textContent, placed.label);
}

/** Six marked cards: every real kind, the widest real label, waiting marks, the longest state line and a finished card. */
const BOARD: readonly { readonly heavy: Heavy; readonly extra?: Fields }[] = [
	{ heavy: { holding: [use("omo-check"), use("test")], waiting: [] } },
	{ heavy: { holding: [], waiting: [use("mutation")] }, extra: { state: "waiting", waitingFor: "children" } },
	{ heavy: { holding: [use("build")], waiting: [] }, extra: { state: "unresponsive" } },
	{ heavy: { holding: [use("android")], waiting: [use("test")] }, extra: { state: "broken" } },
	{ heavy: { holding: [], waiting: [use("omo-check"), use("test")] } },
	{ heavy: { holding: [use("integration-check")], waiting: [] } },
];

/**
 * Improvement 514: the text table of the feed contract, one use and the line it reads as in each language. `ago` is the
 * relative start of the use, which keeps its old place in the line.
 */
const TEXT_TABLE: readonly {
	readonly name: string;
	readonly heavy: { readonly holding: readonly Fields[]; readonly waiting: readonly Fields[] };
	readonly ko: (ago: string) => string;
	readonly en: (ago: string) => string;
}[] = [
	{ name: "a held slot", heavy: { holding: [use("test")], waiting: [] }, ko: () => "헤비슬롯 사용 중: test", en: () => "Using a heavy slot: test" },
	{ name: "a held build", heavy: { holding: [use("build")], waiting: [] }, ko: () => "헤비슬롯 사용 중: build", en: () => "Using a heavy slot: build" },
	{ name: "a wait with its position and no expected time", heavy: { holding: [], waiting: [{ ...use("test"), position: 3 }] },
		ko: () => "헤비슬롯 대기 3번째: test", en: () => "Waiting for a heavy slot, position 3: test" },
	{ name: "a wait without a position (older gateway)", heavy: { holding: [], waiting: [use("mutation")] },
		ko: () => "헤비슬롯 대기 중: mutation", en: () => "Waiting for a heavy slot: mutation" },
	{ name: "an expected end from past runs", heavy: { holding: [{ ...use("test"), expectedEndAt: END, basis: { runs: 5 } }], waiting: [] },
		ko: () => "헤비슬롯 사용 중: test · 예상 끝 14:05 (지난 5회 중간값)", en: () => "Using a heavy slot: test · expected end 14:05 (median of the last 5 runs)" },
	{ name: "an expected start from the recent mutation runs", heavy: { holding: [], waiting: [{ ...use("mutation"), position: 1, expectedStartAt: START, basis: { recent: 20 } }] },
		ko: () => "헤비슬롯 대기 1번째: mutation · 예상 시작 09:05 (최근 뮤테이션 20회 기준)",
		en: () => "Waiting for a heavy slot, position 1: mutation · expected start 09:05 (from the last 20 mutation runs)" },
	{ name: "an end the gateway does not know, whatever basis comes with it", heavy: { holding: [{ ...use("test"), expectedEndAt: null, basis: { runs: 5 } }], waiting: [] },
		ko: () => "헤비슬롯 사용 중: test · 예상 없음", en: () => "Using a heavy slot: test · no estimate" },
	{ name: "a start the gateway does not know", heavy: { holding: [], waiting: [{ ...use("test"), position: 2, expectedStartAt: null, basis: { recent: 3 } }] },
		ko: () => "헤비슬롯 대기 2번째: test · 예상 없음", en: () => "Waiting for a heavy slot, position 2: test · no estimate" },
	{ name: "a start that is possible now, so it has no basis", heavy: { holding: [], waiting: [{ ...use("test"), position: 1, expectedStartAt: START, basis: null }] },
		ko: () => "헤비슬롯 대기 1번째: test · 예상 시작 09:05", en: () => "Waiting for a heavy slot, position 1: test · expected start 09:05" },
	{ name: "a changed input", heavy: { holding: [{ ...use("test"), inputChangedAt: CHANGED }], waiting: [] },
		ko: () => "헤비슬롯 사용 중: test · 입력이 바뀜", en: () => "Using a heavy slot: test · input changed" },
	{ name: "the operator's order", heavy: { holding: [], waiting: [{ ...use("test"), position: 2, prioritized: true }] },
		ko: () => "헤비슬롯 대기 2번째: test · 운영자 지정", en: () => "Waiting for a heavy slot, position 2: test · operator priority" },
	{ name: "a held use with every part", heavy: { holding: [{ ...TEST, expectedEndAt: END, basis: { runs: 5 }, inputChangedAt: CHANGED }], waiting: [] },
		ko: (ago) => `헤비슬롯 사용 중: test-1, total-2 · bun run test:all · ${ago} · 예상 끝 14:05 (지난 5회 중간값) · 입력이 바뀜`,
		en: (ago) => `Using a heavy slot: test-1, total-2 · bun run test:all · ${ago} · expected end 14:05 (median of the last 5 runs) · input changed` },
	{ name: "a wait with every part", heavy: { holding: [], waiting: [{ ...MUTATION, position: 2, expectedStartAt: START, basis: { recent: 12 }, prioritized: true }] },
		ko: (ago) => `헤비슬롯 대기 2번째: mutation · bun run test:mutation · ${ago} · 예상 시작 09:05 (최근 뮤테이션 12회 기준) · 운영자 지정`,
		en: (ago) => `Waiting for a heavy slot, position 2: mutation · bun run test:mutation · ${ago} · expected start 09:05 (from the last 12 mutation runs) · operator priority` },
];

/** Improvement 514: the reason words of the gateway's capacity and what each reads as (Korean, English). */
const REASONS: readonly (readonly [word: string, ko: string, en: string])[] = [
	["normal", "정상", "normal"], ["cpu_busy", "CPU 사용 많음", "CPU busy"], ["memory_low", "메모리 부족", "low memory"], ["memory_pressure", "메모리 압박", "memory pressure"],
	["memory_critical", "메모리 매우 부족", "critically low memory"], ["swap_growth", "스왑 증가", "swap growing"], ["disk_low", "디스크 여유 적음", "low disk space"],
	["disk_blocked", "디스크 부족, 새 명령 멈춤", "disk nearly full, new commands held"], ["default", "기본값", "default"],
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
		for (const kind of ["test", "build", "android", "mutation", "omo-check"]) {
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
	{ name: "a-press-clears-a-finished-slot-and-opens-any-other-work-and-with-the-conversation-every-card-opens-that", run: (m) => inDom(() => {
		const works = [work("w1"), work("w2", { state: "completed" })];
		const seen = (names: readonly string[]) => {
			const pressed: string[] = [];
			const { card } = drawFeed(m, { items: works, slots: works }, Object.fromEntries(names.map((name) => [name, (id: string) => void pressed.push(`${name} ${id}`)])));
			for (const at of [0, 1]) card(at).fire("click");
			const kinds = [0, 1].map((at) => card(at).classes.filter((name) => ["ws-dismissable", "ws-opens"].includes(name)).join());
			const says = [0, 1].map((at) => ["clear", "open", "talk"].filter((what) => card(at).getAttribute("aria-label")!.includes(m.i18n.t(`workstatus.slot.${what}`))).join());
			return [pressed, kinds, says, child(card(1), "ws-node-when").textContent.includes(m.i18n.t("workstatus.slot.clear.short"))];
		};
		deepStrictEqual(seen(["onDismiss", "onOpen"]), [["onOpen w1", "onDismiss w2"], ["ws-opens", "ws-dismissable"], ["open", "clear"], true]);
		deepStrictEqual(seen(["onDismiss", "onOpen", "onTalk"]), [["onTalk w1", "onTalk w2"], ["ws-opens", "ws-opens"], ["talk", "talk"], false]);
	}) },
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
	{ name: "the-mark-stays-inside-its-card-beside-the-time-line-and-under-the-model-lines", run: (m) => {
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
				deepStrictEqual([node.x + node.w - (placed.x + placed.w), placed.y - node.y], [8, 93], "right-aligned 8 units from the card's edge, on the line of the time");
				ok(placed.y + placed.h <= node.y + node.h, `${lang} card ${node.index}: inside the card's bottom`);
				const when = child(g, "ws-node-when");
				const whenEnd = num(when, "x") + [...when.textContent].reduce((sum, ch) => sum + (/[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch) ? 1 : 0.58), 0) * WHEN_PX;
				ok(placed.x - whenEnd >= CLEAR, `${lang} card ${node.index}: ${placed.x - whenEnd} right of the time line`);
				ok(num(when, "y") - ASCENT_EM * WHEN_PX < placed.y + placed.h && num(when, "y") > placed.y, "on the band of the time line");
				const models = g.children.filter((line) => line.classes.includes("ws-node-model"));
				ok(models.length >= 1, "the model line is drawn");
				const modelBottom = Math.max(...models.map((line) => num(line, "y"))) + DESCENT_EM * MODEL_PX;
				ok(placed.y - modelBottom >= 0, `${lang} card ${node.index}: ${placed.y - modelBottom} under the model lines`);
				const states = g.children.filter((line) => line.classes.includes("ws-node-state"));
				ok(states.length >= 1 && states.every((line) => num(line, "y") < placed.y), "under the state line");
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
	{ name: "the-feed-contract-fields-parse-on-their-own-list-and-a-wrong-type-is-absent", run: (m) => {
		const heavy = {
			holding: [
				{ ...TEST, expectedEndAt: END, basis: { runs: 5 }, inputChangedAt: CHANGED },
				{ ...use("build"), expectedEndAt: null, basis: { runs: 5 }, inputChangedAt: null },
				{ ...ANDROID, position: 2, expectedStartAt: START, prioritized: true, passedBy: 3 },
			],
			waiting: [
				{ ...MUTATION, position: 1, expectedStartAt: START, basis: { recent: 1 }, prioritized: true, passedBy: 2 },
				{ ...use("test"), position: 2, expectedStartAt: null, basis: null, prioritized: false },
				{ ...use("android"), expectedEndAt: END, inputChangedAt: CHANGED },
			],
		};
		// A held use keeps its expected end and its changed input, a wait its position, its expected start and the operator's order;
		// neither takes a field of the other. A basis stays only beside a time the gateway knows.
		const kept = {
			holding: [{ ...TEST, expectedEndAt: END, basis: { runs: 5 }, inputChangedAt: CHANGED }, { ...use("build"), expectedEndAt: null }, ANDROID],
			waiting: [{ ...MUTATION, position: 1, expectedStartAt: START, basis: { recent: 1 }, prioritized: true }, { ...use("test"), position: 2, expectedStartAt: null }, use("android")],
		};
		deepStrictEqual(heavyOf(m, heavy), kept);
		deepStrictEqual(parsed(m, session({ heavy }))?.heavy, kept, "the main session's uses carry the same fields");
		const first = (list: "holding" | "waiting", extra: Fields) => {
			const uses: { holding: Fields[]; waiting: Fields[] } = { holding: [], waiting: [] };
			uses[list].push({ ...use("test"), ...extra });
			return heavyOf(m, uses)?.[list][0];
		};
		// A field of the wrong type is as if the gateway had not sent it: the use stays as an older gateway sends it.
		for (const bad of [5, "", "not a time", true, {}, []]) {
			deepStrictEqual(first("holding", { expectedEndAt: bad, basis: { runs: 5 } }), use("test"), `expectedEndAt ${JSON.stringify(bad)}`);
			deepStrictEqual(first("waiting", { expectedStartAt: bad, basis: { runs: 5 } }), use("test"), `expectedStartAt ${JSON.stringify(bad)}`);
			deepStrictEqual(first("holding", { inputChangedAt: bad }), use("test"), `inputChangedAt ${JSON.stringify(bad)}`);
		}
		for (const bad of [null, [], "5", 5, {}, { runs: "5" }, { runs: 2.5 }, { runs: 0 }, { runs: -1 }, { recent: "3" }, { recent: 1.5 }, { recent: 0 }, { recent: -1 }, { files: 3 }, { other: 1 }]) {
			deepStrictEqual(first("holding", { expectedEndAt: END, basis: bad }), { ...use("test"), expectedEndAt: END }, `basis ${JSON.stringify(bad)}`);
		}
		// One run is a real count for both words; no run is not.
		deepStrictEqual(first("holding", { expectedEndAt: END, basis: { runs: 1 } }), { ...use("test"), expectedEndAt: END, basis: { runs: 1 } });
		deepStrictEqual(first("waiting", { expectedStartAt: START, basis: { recent: 1 } }), { ...use("test"), expectedStartAt: START, basis: { recent: 1 } });
		for (const bad of ["2", 0, -1, 1.5, null, true]) deepStrictEqual(first("waiting", { position: bad }), use("test"), `position ${JSON.stringify(bad)}`);
		for (const bad of ["yes", "true", 1, null, false]) deepStrictEqual(first("waiting", { prioritized: bad }), use("test"), `prioritized ${JSON.stringify(bad)}`);
	} },
	{ name: "every-row-of-the-contract-text-table-reads-as-written-in-korean-and-english", run: (m) => {
		for (const lang of ["ko", "en"] as const) inLanguage(m, lang, () => {
			const ago = m.ws.relativeTime(AT, NOW);
			ok(ago, "the start reads as a relative time");
			for (const row of TEXT_TABLE) {
				const item = work("w1", { heavy: row.heavy });
				deepStrictEqual(feedView(m, { items: [session(), item], slots: [item] }).slots[0]?.heavyLines, [row[lang](ago)], `${lang}: ${row.name}`);
			}
		});
	} },
	{ name: "a-feed-time-reads-as-the-local-clock-time-with-two-digits-and-no-date", run: (m) => inLanguage(m, "en", () => {
		for (const [hour, minute, day, text] of [[0, 7, 3, "00:07"], [9, 5, 3, "09:05"], [12, 0, 3, "12:00"], [14, 5, 3, "14:05"], [23, 59, 3, "23:59"], [0, 30, 4, "00:30"]] as const) {
			const at = clock(hour, minute, day);
			const heavy = heavyOf(m, { holding: [{ ...use("test"), expectedEndAt: at }], waiting: [{ ...use("build"), position: 1, expectedStartAt: at }] });
			deepStrictEqual(m.ws.heavyLines(heavy, NOW), [`Using a heavy slot: test · expected end ${text}`, `Waiting for a heavy slot, position 1: build · expected start ${text}`], text);
		}
	}) },
	{ name: "the-capacity-line-ends-the-detail-of-a-card-that-holds-or-waits-and-of-the-main-session", run: (m) => {
		const held = { holding: [use("test")], waiting: [] };
		const queued = { holding: [], waiting: [use("mutation")] };
		const slots = [work("w1", { heavy: held }), work("w2", { heavy: queued }), work("w3")];
		/** What each detail carries after the lines of its uses: the main session's, then the three cards'. */
		const after = (heavyCapacity: unknown, main: Fields = {}) => {
			const view = feedView(m, { items: [session(main), ...slots], slots, heavyCapacity });
			return [view.publisher, ...view.slots.slice(0, 3)].map((row) => {
				ok(row, "the row is shown");
				return row.heavyLines.slice(row.heavy ? row.heavy.holding.length + row.heavy.waiting.length : 0);
			});
		};
		for (const [lang, counts, over, none, normal] of [
			["ko", "헤비슬롯 2/4", "헤비슬롯 3/1 · 디스크 여유 적음 · 먼저 시작한 명령은 끝까지 돕니다", "헤비슬롯 0/0 · 디스크 부족, 새 명령 멈춤", "헤비슬롯 2/4 · 정상"],
			["en", "Heavy slots 2/4", "Heavy slots 3/1 · low disk space · commands that already run go on to their end", "Heavy slots 0/0 · disk nearly full, new commands held", "Heavy slots 2/4 · normal"],
		] as const) inLanguage(m, lang, () => {
			for (const [word, ko, en] of REASONS) {
				const line = `${counts} · ${lang === "ko" ? ko : en}`;
				deepStrictEqual(after({ total: 4, used: 2, reason: word }), [[line], [line], [line], []], `${lang} ${word}`);
			}
			// A word the page has no text for (a newer gateway's, the name of a property every object has, or none) leaves the counts alone.
			for (const word of ["thermal", "constructor", "toString", "NORMAL", ""]) {
				deepStrictEqual(after({ total: 4, used: 2, reason: word }), [[counts], [counts], [counts], []], `${lang} unknown reason ${JSON.stringify(word)}`);
			}
			// A limit that shrank can be under the slots in use, and a full disk allows none.
			deepStrictEqual(after({ total: 1, used: 3, reason: "disk_low" })[1], [over]);
			deepStrictEqual(after({ total: 0, used: 0, reason: "disk_blocked" })[0], [none]);
			deepStrictEqual(after({ total: 4, used: 2, reason: "normal" }, { heavy: held })[0], [normal], "after the main session's own use");
			deepStrictEqual(after({ total: 4, used: 2, reason: "normal", ceiling: 4, lacks: "cpu" })[0], [normal], "at the most slots there is nothing to come back");
		});
		// Improvement 993: below the most slots "normal" gives way to what the reader wants to know. Anything else reads as from an older gateway.
		for (const [lang, back, memory, cpu, normal, low, goOn] of [
			["ko", "최대 4개까지 다시 늘릴 수 있음", "빈 메모리가 적어 최대 4개까지 아직 늘리지 못함", "CPU 사용이 많아 최대 4개까지 아직 늘리지 못함", "정상", "메모리 부족", "먼저 시작한 명령은 끝까지 돕니다"],
			["en", "can grow back to 4", "too little free memory to grow back to 4 yet", "CPU too busy to grow back to 4 yet", "normal", "low memory", "commands that already run go on to their end"],
		] as const) inLanguage(m, lang, () => {
			const line = (capacity: Fields) => after({ total: 1, used: 1, reason: "normal", ...capacity })[0]?.[0]?.split(" · ").slice(1);
			deepStrictEqual([line({ ceiling: 4 }), line({ ceiling: 4, lacks: "memory" }), line({ ceiling: 4, lacks: "cpu" })], [[back], [memory], [cpu]]);
			deepStrictEqual([line({ ceiling: 4, used: 2 }), line({ used: 2 })], [[back, goOn], [normal, goOn]]);
			deepStrictEqual(line({ ceiling: 4, reason: "memory_low", lacks: "cpu" }), [low]);
			for (const older of [{ ceiling: "4" }, { ceiling: 1.5 }, { ceiling: -1 }, { ceiling: 0 }, { ceiling: 4, lacks: "slots" }, { ceiling: 4, lacks: "toString" }]) deepStrictEqual(line(older), [normal], JSON.stringify(older));
			deepStrictEqual(line({ ceiling: 4, lacks: 7 }), [back]);
		});
		// The gateway sends the capacity only while it sizes the slots itself, and a malformed one is as if it had not been sent.
		for (const none of [undefined, null, "2/4", 7, [], {}, { total: "4", used: 2, reason: "normal" }, { total: 4, used: "2", reason: "normal" }, { total: 4, used: 2, reason: 7 },
			{ total: 4, used: 2 }, { used: 2, reason: "normal" }, { total: 4, reason: "normal" }, { total: -1, used: 0, reason: "normal" }, { total: 4, used: -1, reason: "normal" },
			{ total: 4.5, used: 1, reason: "normal" }, { total: 4, used: 1.5, reason: "normal" }]) {
			deepStrictEqual(after(none), [[], [], [], []], `no capacity line for ${JSON.stringify(none)}`);
			const data = m.ws.parseWorkStatus({ rev: 1, items: [], slots: [], queued: 0, heavyCapacity: none });
			ok(data, "the feed itself stays");
			strictEqual("heavyCapacity" in data, false, `no capacity field for ${JSON.stringify(none)}`);
		}
		deepStrictEqual(m.ws.parseWorkStatus({ rev: 1, items: [], slots: [], queued: 0, heavyCapacity: { total: 4, used: 2, reason: "cpu_busy", sample: { load1: 9 } } })?.heavyCapacity,
			{ total: 4, used: 2, reason: "cpu_busy" }, "the three fields and nothing else");
		deepStrictEqual(m.ws.parseWorkStatus({ rev: 1, items: [], slots: [], queued: 0, heavyCapacity: { total: 1, used: 2, reason: "normal", ceiling: 4, lacks: "cpu", pid: 3 } })?.heavyCapacity,
			{ total: 1, used: 2, reason: "normal", ceiling: 4, lacks: "cpu" });
		// The line comes and goes with the gateway's frames, as the switch is turned on and off.
		inLanguage(m, "en", () => {
			const status = m.ws.createWorkStatus();
			const generation = m.ws.beginGeneration(status);
			const frame = (rev: number, heavyCapacity?: Fields) => ({ rev, items: [session()], slots: [], queued: 0, ...(heavyCapacity ? { heavyCapacity } : {}) });
			const mainLines = () => m.ws.workStatusView(status, new Map(), NOW).publisher?.heavyLines;
			ok(m.ws.applyWorkStatusSnapshot(status, generation, { workStatus: frame(1, { total: 2, used: 0, reason: "default" }) }));
			deepStrictEqual(mainLines(), ["Heavy slots 0/2 · default"]);
			ok(m.ws.applyWorkStatusEvent(status, generation, frame(2)));
			deepStrictEqual(mainLines(), [], "the switch is off: nothing new is shown");
			ok(m.ws.applyWorkStatusEvent(status, generation, frame(3, { total: 3, used: 1, reason: "normal" })));
			deepStrictEqual(mainLines(), ["Heavy slots 1/3 · normal"]);
		});
	} },
	{ name: "the-detail-the-spoken-label-and-the-list-carry-the-same-lines-and-end-with-the-capacity", run: (m) => {
		for (const lang of ["ko", "en"] as const) inLanguage(m, lang, () => inDom(() => {
			const held = { holding: [{ ...TEST, expectedEndAt: END, basis: { runs: 5 }, inputChangedAt: CHANGED }], waiting: [] };
			const queued = { holding: [], waiting: [{ ...MUTATION, position: 2, expectedStartAt: START, basis: { recent: 12 }, prioritized: true }] };
			const unknown = { holding: [{ ...use("build"), expectedEndAt: null }], waiting: [{ ...use("test"), position: 3, expectedStartAt: null }] };
			const slots = [work("w1", { heavy: held }), work("w2", { heavy: queued }), work("w3", { heavy: unknown }), work("w4")];
			const heavyCapacity = { total: 4, used: 3, reason: "memory_pressure" };
			const scene = drawFeed(m, { items: [session({ heavy: { holding: [use("omo-check")], waiting: [] } }), ...slots], slots, heavyCapacity });
			const main = scene.view.publisher;
			ok(main, "the main session is shown");
			const capacity = main.heavyLines.at(-1);
			ok(capacity && main.heavyLines.length === 2, "the main session's detail is its use, then the capacity");
			const spokenEnd = (lines: readonly string[]) => lines.map((line) => `, ${line}`).join("");
			[2, 2, 3].forEach((count, index) => {
				const row = scene.view.slots[index];
				ok(row, `card ${index} has its row`);
				strictEqual(row.heavyLines.length, count, `${lang} card ${index}: a line for each use and one for the capacity`);
				strictEqual(row.heavyLines.at(-1), capacity, "the same capacity line as the main session's");
				const card = scene.card(index);
				for (const show of ["pointerenter", "focus"]) {
					card.fire(show);
					deepStrictEqual(tipLines(scene.tip).map((line) => line.textContent), row.heavyLines, `${lang} card ${index}: ${show}`);
				}
				ok(card.getAttribute("aria-label")?.endsWith(spokenEnd(row.heavyLines)), `${lang} card ${index}: the spoken label ends with the lines of the detail`);
				ok(scene.list.children[index + 1]?.textContent.endsWith(spokenEnd(row.heavyLines)), `${lang} card ${index}: and so does its list item`);
			});
			// A card whose work uses no slot shows no capacity line.
			deepStrictEqual(scene.view.slots[3]?.heavyLines, []);
			scene.card(3).fire("focus");
			deepStrictEqual(tipLines(scene.tip), []);
			const tag = scene.main;
			ok(tag, "the main session's tag is drawn");
			strictEqual(tag.getAttribute("aria-label"), `${main.title}${spokenEnd(main.heavyLines)}`);
			tag.fire("focus");
			deepStrictEqual(tipLines(scene.tip).map((line) => line.textContent), main.heavyLines);
			ok(scene.list.children[0]?.textContent.endsWith(spokenEnd(main.heavyLines)), "the main session's list item ends with the same lines");
			// Without a use of its own the main session gets no tag: its capacity line is in the list that assistive technology reads.
			const idle = drawFeed(m, { items: [session(), work("w4")], slots: [work("w4")], heavyCapacity });
			const plain = drawFeed(m, { items: [session(), work("w4")], slots: [work("w4")] });
			strictEqual(idle.main, null);
			deepStrictEqual(idle.view.publisher?.heavyLines, [capacity]);
			strictEqual(idle.list.children[0]?.textContent, `${plain.list.children[0]?.textContent}, ${capacity}`);
			strictEqual(idle.card(0).getAttribute("aria-label"), plain.card(0).getAttribute("aria-label"), "the card without a use is unchanged");
			deepStrictEqual(outline(idle.graph), outline(plain.graph), "and so is the drawing");
		}));
	} },
];

export const load = async (_src: string, root: string): Promise<Modules> => ({
	ws: await import(join(root, "web/workstatus.js")),
	i18n: await import(join(root, "web/i18n.js")),
});
