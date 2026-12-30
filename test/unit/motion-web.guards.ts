import { deepStrictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as MotionModule from "../../web/motion.js";
import type { PartMove } from "../../web/motion.js";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { type Box, EASE, type Edges, SwitchPage } from "../fixtures/switch-page.ts";
import { FakeDocument, type FakeEl } from "../fixtures/tour-dom.ts";

// Work 52664c6d, opening and closing: what the stylesheets cannot do (web/motion.js). A part that closes keeps what it shows
// until its picture is gone. Work 2a31df47, the switches that slide: the mark of a choice switch starts where it stood, a first
// value stands at once, and a part that is drawn again keeps the elements that are on their way. Improvement 939, the mark of the
// menu: the same mark goes up and down a column and along the bar of a phone. The guards take the module as
// a parameter so the mutation run can execute them against a mutated copy. A move ends when the guard says so, and a mark on its
// way stands where the guard's own clock puts it (test/fixtures/switch-page.ts): no guard waits for a time.

export type Modules = typeof MotionModule;

/**
 * A move of a part that the guard ends by hand: it arrives where it goes, or it is cut short because the part opens again.
 * Without a property it is a picture of the part's own, which glides nothing.
 */
function move(property: string | null) {
	const done = Promise.withResolvers<void>();
	const told: PartMove = property === null ? { finished: done.promise } : { transitionProperty: property, finished: done.promise };
	return { told, arrive: () => done.resolve(), cut: () => done.reject(new Error("the part opened again")) };
}

/** A part with these moves under way, and a log of when its `after` ran. */
function part(m: Modules, moves: readonly PartMove[] | null) {
	const ran: string[] = [];
	const asked = { times: 0 };
	const el = moves === null ? {} : { getAnimations: () => { asked.times += 1; return moves; } };
	m.whenGone(el, () => { ran.push("after"); });
	return { ran, asked };
}

/** Lets every promise that is ready by now run, also one that only became ready through another. */
async function settle() {
	for (let turn = 0; turn < 10; turn++) await Promise.resolve();
}

/** A choice switch of three segments of different widths on a page of its own, with the segment at [first] chosen. */
function choice(first: number | null, says: "aria-checked" | "aria-selected" = "aria-checked") {
	const doc = new FakeDocument(), page = new SwitchPage(doc);
	const group = doc.createElement("div"), segments = [0, 1, 2].map(() => doc.createElement("button"));
	const tell = (chosen: number | null) => segments.forEach((segment, at) => segment.setAttribute(says, String(at === chosen)));
	group.append(...segments);
	doc.body.append(group);
	page.lay(segments, [[10, 60], [62, 142], [144, 180]]);
	tell(first);
	const ran = { times: 0 };
	/** Chooses the segment at [at]; [after] is what else the choice changes on the page. */
	const choose = (m: Modules, at: number, after?: () => void) => m.slideMark(segments[at] as unknown as Element, () => {
		ran.times += 1;
		tell(at);
		after?.();
	});
	const chosen = () => segments.findIndex((segment) => segment.getAttribute(says) === "true");
	/** Where the mark of the segment at [at] stands [ms] after now. */
	const later = (ms: number, at: number): Edges => {
		page.now += ms;
		return page.mark(segments[at]!);
	};
	return { doc, page, segments, choose, chosen, later, ran };
}

/** The rows of the menu as a column beside the screen, and as the bar at the bottom of a phone. */
export const COLUMN: readonly Box[] = [[18, 242, 126, 168], [18, 242, 173, 215], [18, 242, 220, 262], [18, 242, 267, 309]];
export const BAR: readonly Box[] = [[18, 105, 773, 825], [107, 194, 773, 825], [196, 283, 773, 825], [285, 372, 773, 825]];

/**
 * The menu: four rows, of which the first stands in a list of its own, so the rows are no siblings. The row at [first] is the one
 * of the screen that shows, and says so with aria-current.
 */
function menu(first: number | null, places: readonly Box[] = COLUMN) {
	const doc = new FakeDocument(), page = new SwitchPage(doc);
	const nav = doc.createElement("nav"), list = doc.createElement("ul"), item = doc.createElement("li"), rows = [0, 1, 2, 3].map(() => doc.createElement("button"));
	const tell = (chosen: number | null) => rows.forEach((row, at) => {
		if (at === chosen) row.setAttribute("aria-current", "page");
		else row.removeAttribute("aria-current");
	});
	item.append(rows[0]!);
	list.append(item);
	nav.append(list, ...rows.slice(1));
	doc.body.append(nav);
	page.lay(rows, places);
	tell(first);
	/** Shows the screen of the row at [at]; without [inMenu] the row looks for the one before it among its own siblings. */
	const choose = (m: Modules, at: number, inMenu = true) => {
		const to = rows[at] as unknown as Element;
		if (inMenu) m.slideMark(to, () => tell(at), nav as unknown as Element);
		else m.slideMark(to, () => tell(at));
	};
	const chosen = () => rows.findIndex((row) => row.getAttribute("aria-current") === "page");
	/** Where the mark of the row at [at] stands [ms] after now. */
	const later = (ms: number, at: number): Box => {
		page.now += ms;
		return page.box(rows[at]!);
	};
	return { doc, page, nav, rows, choose, chosen, later };
}

/** A box with the named parts in it, and a log of what is put into it and taken out of the page. */
function boxOf(...names: readonly string[]) {
	const doc = new FakeDocument(), box = doc.createElement("div"), log: string[] = [];
	const named = (name: string): FakeEl => {
		const el = doc.createElement("p"), remove = el.remove;
		el.id = name;
		el.remove = () => {
			if (el.parent !== null) log.push(`${name} out`);
			remove.call(el);
		};
		return el;
	};
	const parts = names.map(named);
	box.append(...parts);
	const insert = box.insertBefore;
	box.insertBefore = (node, before) => {
		log.push(`${node.id} in`);
		insert.call(box, node, before);
	};
	return { box, parts, named, log, order: () => box.children.map((el) => el.id) };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "G01 a part that does not glide is gone already: what comes after it runs before the call returns", run(m) {
		deepStrictEqual(part(m, []).ran, ["after"]);
		// A page without the browser's moves at all (an old browser, a test's own page).
		deepStrictEqual(part(m, null).ran, ["after"]);
		const still = part(m, []);
		deepStrictEqual([still.ran, still.asked.times], [["after"], 1]);
	} },
	{ name: "G02 while its picture leaves, a closed part keeps what it shows: what comes after waits for the last of its moves, and runs once", async run(m) {
		const fade = move("opacity"), slide = move("transform");
		const p = part(m, [fade.told, slide.told]);
		await settle();
		deepStrictEqual(p.ran, []);
		fade.arrive();
		await settle();
		deepStrictEqual(p.ran, []);
		slide.arrive();
		await settle();
		deepStrictEqual(p.ran, ["after"]);
		await settle();
		deepStrictEqual(p.ran, ["after"]);
	} },
	{ name: "G03 a part that is opened again on the way ends its way out early, and what comes after runs then and breaks nothing", async run(m) {
		const slide = move("transform");
		const p = part(m, [slide.told]);
		slide.cut();
		await settle();
		deepStrictEqual(p.ran, ["after"]);
		// One move is cut and one arrives: neither holds what comes after, and it still runs once.
		const first = move("opacity"), second = move("display");
		const both = part(m, [first.told, second.told]);
		first.cut();
		await settle();
		deepStrictEqual(both.ran, []);
		second.arrive();
		await settle();
		deepStrictEqual(both.ran, ["after"]);
	} },
	{ name: "G04 only a move that glides the part counts: a picture of its own that turns for ever never holds what comes after", async run(m) {
		const spin = move(null);
		deepStrictEqual(part(m, [spin.told]).ran, ["after"]);
		const slide = move("transform");
		const p = part(m, [spin.told, slide.told]);
		await settle();
		deepStrictEqual(p.ran, []);
		slide.arrive();
		await settle();
		deepStrictEqual(p.ran, ["after"]);
	} },
	{ name: "G05 the mark of a choice switch starts where it stood, is as wide as it has to be on the way, and ends on the segment that is chosen, at the page's pace", run(m) {
		for (const says of ["aria-checked", "aria-selected"] as const) {
			const s = choice(0, says);
			// The chosen word is bolder, so the segments get other places with the choice: the mark leaves the old place and goes to the new one.
			s.choose(m, 1, () => s.page.lay(s.segments, [[10, 58], [60, 146], [148, 184]]));
			deepStrictEqual([s.ran.times, s.chosen(), s.page.slides.length, s.page.slides[0]?.on === s.segments[1]], [1, 1, 1, true], says);
			deepStrictEqual(s.page.slides[0]?.timing, { pseudoElement: "::before", duration: 240, easing: EASE });
			deepStrictEqual([s.later(0, 1), s.later(120, 1), s.later(120, 1)], [[10, 60], [35, 103], [60, 146]], says);
			// The other way, over the segment between them.
			s.choose(m, 2);
			s.page.now += 1000;
			s.choose(m, 0);
			deepStrictEqual([s.later(0, 0), s.later(120, 0), s.later(120, 0)], [[148, 184], [79, 121], [10, 58]], says);
		}
	} },
	{ name: "G06 a mark that is on its way turns around from where it stands on the screen, also to a third segment", run(m) {
		const s = choice(0);
		s.choose(m, 1);
		deepStrictEqual(s.later(120, 1), [36, 101]);
		s.choose(m, 0);
		deepStrictEqual([s.later(0, 0), s.later(240, 0)], [[36, 101], [10, 60]]);
		s.choose(m, 1);
		s.page.now += 60;
		s.choose(m, 2);
		deepStrictEqual([s.later(0, 2), s.later(240, 2)], [[23, 80.5], [144, 180]]);
		deepStrictEqual([s.ran.times, s.page.slides.length], [4, 4]);
	} },
	{ name: "G07 the mark stands at once where the choice stays, on the first drawing, where the switch has no box and where nothing glides; the choice is given every time", run(m) {
		/** What a choice of the segment at 1 leaves on a switch: how often it was given, what is chosen, and how many moves there are. */
		const left = (first: number | null, before: (s: ReturnType<typeof choice>) => void) => {
			const s = choice(first);
			before(s);
			s.choose(m, 1);
			return [s.ran.times, s.chosen(), s.page.slides.length];
		};
		deepStrictEqual(left(0, () => {}), [1, 1, 1]);
		deepStrictEqual(left(1, () => {}), [1, 1, 0], "the choice stays");
		deepStrictEqual(left(null, () => {}), [1, 1, 0], "the first drawing");
		deepStrictEqual(left(0, (s) => { s.segments[0]!.rect = null; }), [1, 1, 0], "no box");
		// The low-spec switch and reduced motion set the pace of the page to 0s (web/theme.css); a page without that name glides nothing.
		for (const pace of ["0s", "0ms", ""]) deepStrictEqual(left(0, (s) => { s.page.pace = pace; }), [1, 1, 0], `pace "${pace}"`);
		for (const view of [null, {}]) deepStrictEqual(left(0, (s) => { Object.assign(s.doc, { defaultView: view }); }), [1, 1, 0], "a page that cannot tell");
		// A choice that stays costs nothing: a panel draws its switch again with every read.
		const still = choice(1);
		still.choose(m, 1);
		deepStrictEqual(still.page.asked, 0);
	} },
	{ name: "G08 a pace in seconds is the same pace", run(m) {
		const s = choice(0);
		s.page.pace = "0.24s";
		s.choose(m, 1);
		deepStrictEqual(s.page.slides.map((slide) => slide.timing.duration), [240]);
	} },
	{ name: "G09 a first value stands at once: every move of the part and of what is in it ends where it leads, and a picture of its own goes on", run(m) {
		const ended: string[] = [], asked: unknown[] = [];
		const running = (name: string, property?: string) => ({ ...(property === undefined ? {} : { transitionProperty: property }), finish: () => { ended.push(name); } });
		m.arrive({ getAnimations: (options) => {
			asked.push(options);
			return [running("track", "--on"), running("spin"), running("knob", "transform")];
		} });
		deepStrictEqual([ended, asked], [["track", "knob"], [{ subtree: true }]]);
		// At rest, and in a page without the browser's moves, there is nothing to end.
		m.arrive({ getAnimations: () => [] });
		m.arrive({});
		deepStrictEqual(ended, ["track", "knob"]);
	} },
	{ name: "G10 a part that stays is never taken out of the page nor put in again; the new ones stand around it in their order and the others are gone", run(m) {
		const b = boxOf("old-title", "switch", "old-note");
		const [, kept] = b.parts;
		m.keep(b.box, [b.named("title"), b.named("tip"), kept!, b.named("note")]);
		deepStrictEqual([b.order(), b.box.children[2] === kept], [["title", "tip", "switch", "note"], true]);
		deepStrictEqual(b.log, ["old-title out", "old-note out", "title in", "tip in", "note in"]);
		// The same parts again: nothing is touched.
		b.log.length = 0;
		m.keep(b.box, [...b.box.children]);
		deepStrictEqual([b.order(), b.log], [["title", "tip", "switch", "note"], []]);
		// Of two rows that change places one moves, and an empty list empties the box.
		const rows = boxOf("first", "second");
		m.keep(rows.box, [...rows.parts].reverse());
		deepStrictEqual([rows.order(), rows.log], [["second", "first"], ["second in", "second out"]]);
		m.keep(rows.box, []);
		deepStrictEqual(rows.order(), []);
	} },
	{ name: "G11 the mark of the menu goes down and up its column: its upper and its lower edge move past the rows between while its sides stand, at the page's pace", run(m) {
		const s = menu(0);
		s.choose(m, 2);
		deepStrictEqual([s.chosen(), s.page.slides.length, s.page.slides[0]?.on === s.rows[2]], [2, 1, true]);
		deepStrictEqual(s.page.slides[0]?.timing, { pseudoElement: "::before", duration: 240, easing: EASE });
		deepStrictEqual([s.later(0, 2), s.later(120, 2), s.later(120, 2)], [COLUMN[0], COLUMN[1], COLUMN[2]]);
		// Up again, to the first row, which stands in a list of its own.
		s.page.now += 1000;
		s.choose(m, 0);
		deepStrictEqual([s.later(0, 0), s.later(60, 0), s.later(180, 0)], [COLUMN[2], [18, 242, 196.5, 238.5], COLUMN[0]]);
	} },
	{ name: "G12 in the bar of a phone the same mark goes sideways: its left and its right edge move, and its upper and its lower edge stand", run(m) {
		const s = menu(3, BAR);
		s.choose(m, 1);
		deepStrictEqual([s.later(0, 1), s.later(120, 1), s.later(120, 1)], [BAR[3], BAR[2], BAR[1]]);
	} },
	{ name: "G13 between rows of other sizes the mark is as wide and as high as it has come, and one that is on its way turns around from where it stands, on all four sides", run(m) {
		const s = menu(0, [COLUMN[0]!, COLUMN[1]!, [8, 68, 220, 290], [18, 242, 300, 342]]);
		s.choose(m, 2);
		deepStrictEqual(s.later(120, 2), [13, 155, 173, 229]);
		s.choose(m, 3);
		deepStrictEqual([s.later(0, 3), s.later(120, 3), s.later(120, 3)], [[13, 155, 173, 229], [15.5, 198.5, 236.5, 285.5], [18, 242, 300, 342]]);
	} },
	{ name: "G14 the mark of the menu stands at once where the screen stays, at the first drawing, where the menu does not show and where nothing glides; the row of the screen is found in the menu, not among its siblings", run(m) {
		/** What the screen of the row at 1 leaves on a menu: the row that says it is the current one, and how many moves there are. */
		const left = (first: number | null, before: (s: ReturnType<typeof menu>) => void = () => {}) => {
			const s = menu(first);
			before(s);
			s.choose(m, 1);
			return [s.chosen(), s.page.slides.length];
		};
		deepStrictEqual(left(0), [1, 1]);
		deepStrictEqual(left(1), [1, 0], "the screen stays");
		deepStrictEqual(left(null), [1, 0], "the first drawing");
		deepStrictEqual(left(0, (s) => { s.nav.hidden = true; }), [1, 0], "the menu does not show");
		for (const pace of ["0s", "0ms", ""]) deepStrictEqual(left(0, (s) => { s.page.pace = pace; }), [1, 0], `pace "${pace}"`);
		// The first row has no sibling: without the menu as its group it finds no row to come from, and with it the mark comes up from the third.
		const alone = menu(2);
		alone.choose(m, 0, false);
		deepStrictEqual([alone.chosen(), alone.page.slides.length], [0, 0]);
		const inMenu = menu(2);
		inMenu.choose(m, 0);
		deepStrictEqual([inMenu.chosen(), inMenu.page.slides.length, inMenu.later(0, 0)], [0, 1, COLUMN[2]]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/motion.js", anchor: "export function whenGone(" },
	{ file: "web/motion.js", anchor: "function chosenOf(" },
	{ file: "web/motion.js", anchor: "function markOf(" },
	{ file: "web/motion.js", anchor: "function millis(" },
	{ file: "web/motion.js", anchor: "export function slideMark(" },
	{ file: "web/motion.js", anchor: "export function arrive(" },
	{ file: "web/motion.js", anchor: "export function keep(" },
];

/** The places of a mark are sums of edges, and the rest are calls: the shared operators change neither. */
export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	{ name: "sum-flip", pattern: / [+-] /g, replace: (found) => (found === " + " ? " - " : " + ") },
	{ name: "edge-swap", pattern: /\.(?:left|right|top|bottom)\b/g, replace: (found) => ({ ".left": ".right", ".right": ".left", ".top": ".bottom", ".bottom": ".top" })[found]! },
	{ name: "call-drop", pattern: /^\s*(?:for \(.*\) )?(?:if \(.*\) )?[\w.]+\(.*\);$/g, replace: () => "" },
];

export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "web/motion.js")) as Modules;
