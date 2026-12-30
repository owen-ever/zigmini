import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as WebModule from "../../web/tooltip.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeEvent, type FakeEl as PageEl, tourPage } from "../fixtures/tour-dom.ts";

// Mutation guard tests for bugs 90 and 161 (web/tooltip.js, the page-drawn tooltip) and for the tips that a press shows
// (improvement 904). They take the module as a parameter so the mutation run can execute them against a mutated copy.

export type Modules = typeof WebModule;

class FakeEl {
	attrs = new Map<string, string>();
	constructor(attrs: Record<string, string> = {}) {
		for (const [k, v] of Object.entries(attrs)) this.attrs.set(k, v);
	}
	getAttribute(name: string) { return this.attrs.get(name) ?? null; }
	setAttribute(name: string, value: string) { this.attrs.set(name, value); }
	removeAttribute(name: string) { this.attrs.delete(name); }
	hasAttribute(name: string) { return this.attrs.has(name); }
}

const VIEW = { width: 400, height: 300 };

/** A page with two marks whose tip a press shows, and a plain button beside them that shows its tip on hover alone. */
function pressPage(m: Modules) {
	const page = tourPage();
	const make = (name: string, press: boolean) => {
		const el = page.doc.createElement("button");
		el.dataset.focus = name;
		el.setAttribute("data-tip-keep", "");
		if (press) el.setAttribute("data-tip-press", "");
		el.setAttribute("data-tip", `tip of ${name}`);
		page.app.append(el);
		return el;
	};
	const [first, second, plain] = [make("first", true), make("second", true), make("plain", false)] as const;
	m.installTooltips(page.doc as unknown as Document, page.win as unknown as Window & typeof globalThis);
	const fire = (el: PageEl, type: string, fields: object = {}) => page.doc.dispatch(el, Object.assign(new FakeEvent(type), fields));
	return {
		...page, make, first, second, plain, fire,
		/** The words on screen, or null while no tip shows. */
		shown: () => { const tip = page.doc.querySelector(`#${m.TIP_ID}`)!; return tip.hidden ? null : tip.textContent; },
		/** A finger: its way over the element shows nothing, and the click that ends the press counts one. */
		tap: (el: PageEl) => { fire(el, "pointerover", { pointerType: "touch" }); page.win.flush(); fire(el, "pointerdown"); fire(el, "click", { detail: 1 }); },
		hover: (el: PageEl) => { fire(el, "pointerover", { pointerType: "mouse" }); page.win.flush(); },
		key: (el: PageEl) => fire(el, "click", { detail: 0 }),
		/** What the browser tells after nodes came or went. */
		changed: () => { for (const seen of page.win.observers) seen([{ type: "childList", target: page.doc.body, addedNodes: [] } as never]); },
	};
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a tooltip sits below its anchor, centered, with the gap", run: (m) => {
		deepStrictEqual(m.placeTip({ left: 100, top: 50, right: 140, bottom: 70 }, { width: 60, height: 20 }, VIEW),
			{ left: 90, top: 76, side: "below" });
	} },
	{ name: "a tooltip that does not fit below goes above, and stays below when neither side fits", run: (m) => {
		deepStrictEqual(m.placeTip({ left: 100, top: 260, right: 140, bottom: 280 }, { width: 60, height: 20 }, VIEW),
			{ left: 90, top: 234, side: "above" });
		// exactly fits below (270 + 6 + 16 = 292 = 300 - 8) while above also fits: below wins
		deepStrictEqual(m.placeTip({ left: 100, top: 250, right: 140, bottom: 270 }, { width: 60, height: 16 }, VIEW), { left: 90, top: 276, side: "below" });
		strictEqual(m.placeTip({ left: 100, top: 250, right: 140, bottom: 270 }, { width: 60, height: 17 }, VIEW).side, "above");
		strictEqual(m.placeTip({ left: 100, top: 50, right: 140, bottom: 70 }, { width: 60, height: 217 }, VIEW).side, "below");
		strictEqual(m.placeTip({ left: 100, top: 250, right: 140, bottom: 270 }, { width: 60, height: 236 }, VIEW).side, "above");
	} },
	{ name: "a tooltip beside its anchor stands left of it, centered and on the screen, and falls back below where the left has no room", run: (m) => {
		const tip = { width: 60, height: 40 };
		deepStrictEqual(m.placeTip({ left: 100, top: 50, right: 140, bottom: 70 }, tip, VIEW, "left"), { left: 34, top: 40, side: "left" });
		deepStrictEqual(m.placeTip({ left: 74, top: 280, right: 140, bottom: 300 }, tip, VIEW, "left"), { left: 8, top: 252, side: "left" });
		strictEqual(m.placeTip({ left: 100, top: 0, right: 140, bottom: 20 }, tip, VIEW, "left").top, 8);
		deepStrictEqual(m.placeTip({ left: 73, top: 50, right: 140, bottom: 70 }, tip, VIEW, "left"), { left: 76.5, top: 76, side: "below" });
		strictEqual(m.placeTip({ left: 100, top: 50, right: 140, bottom: 70 }, tip, VIEW).side, "below");
	} },
	{ name: "a tooltip that keeps what lies below its anchor free stands above it although there is room below, and falls back below where the top has none", run: (m) => {
		const tip = { width: 60, height: 40 };
		deepStrictEqual(m.placeTip({ left: 100, top: 54, right: 140, bottom: 74 }, tip, VIEW, "above"), { left: 90, top: 8, side: "above" });
		deepStrictEqual(m.placeTip({ left: 100, top: 53, right: 140, bottom: 73 }, tip, VIEW, "above"), { left: 90, top: 79, side: "below" });
	} },
	{ name: "a tooltip is clamped inside the screen edges with the margin", run: (m) => {
		strictEqual(m.placeTip({ left: 0, top: 50, right: 10, bottom: 70 }, { width: 120, height: 20 }, VIEW).left, 8);
		strictEqual(m.placeTip({ left: 390, top: 50, right: 400, bottom: 70 }, { width: 120, height: 20 }, VIEW).left, 272);
		strictEqual(m.placeTip({ left: 0, top: 50, right: 400, bottom: 70 }, { width: 500, height: 20 }, VIEW).left, 8);
		strictEqual(m.placeTip({ left: 0, top: 0, right: 10, bottom: 10 }, { width: 50, height: 400 }, VIEW).top, 8);
	} },
	{ name: "a kept element's title moves to data-tip so the browser's own tooltip never doubles", run: (m) => {
		const el = new FakeEl({ "data-tip-keep": "", title: "이벤트 패널 (Ctrl+E)" });
		m.adoptTitle(el);
		deepStrictEqual([el.hasAttribute("title"), el.getAttribute("data-tip"), el.hasAttribute("aria-description")], [false, "이벤트 패널 (Ctrl+E)", false]);
		const cleared = new FakeEl({ "data-tip-keep": "", title: "", "data-tip": "old" });
		m.adoptTitle(cleared);
		deepStrictEqual([cleared.hasAttribute("title"), cleared.hasAttribute("data-tip")], [false, false]);
		const none = new FakeEl({ "data-tip-keep": "", "data-tip": "keep" });
		m.adoptTitle(none);
		strictEqual(none.getAttribute("data-tip"), "keep");
	} },
	{ name: "any other title leaves no tip at all and stays only as aria-description (bug 161)", run: (m) => {
		const input = new FakeEl({ title: "Enter 전송, Shift+Enter 줄바꿈" });
		m.adoptTitle(input);
		deepStrictEqual([input.hasAttribute("title"), input.hasAttribute("data-tip"), input.getAttribute("aria-description")], [false, false, "Enter 전송, Shift+Enter 줄바꿈"]);
		strictEqual(m.tipText(input), "");
		const cleared = new FakeEl({ title: "", "aria-description": "old" });
		m.adoptTitle(cleared);
		deepStrictEqual([cleared.hasAttribute("title"), cleared.hasAttribute("aria-description")], [false, false]);
	} },
	{ name: "only a kept element shows its tip text", run: (m) => {
		strictEqual(m.tipText(new FakeEl({ "data-tip-keep": "", "data-tip": "설명" })), "설명");
		strictEqual(m.tipText(new FakeEl({ "data-tip": "설명" })), "");
		strictEqual(m.tipText(new FakeEl({ "data-tip-keep": "" })), "");
		strictEqual(m.tipText(new FakeEl()), "");
	} },
	{ name: "aria-describedby gains and loses only the tooltip id", run: (m) => {
		deepStrictEqual([m.addId(null, "zgw-tip"), m.addId("a", "zgw-tip"), m.addId("a zgw-tip", "zgw-tip")], ["zgw-tip", "a zgw-tip", "a zgw-tip"]);
		deepStrictEqual([m.removeId("a zgw-tip", "zgw-tip"), m.removeId("zgw-tip", "zgw-tip"), m.removeId(null, "zgw-tip")], ["a", "", ""]);
	} },
	{ name: "a press shows the tip of a mark, the next press on it hides it, and a press on another mark or beside them all takes it away", run: (m) => {
		const p = pressPage(m);
		strictEqual(p.shown(), null);
		p.tap(p.first);
		strictEqual(p.shown(), "tip of first");
		p.tap(p.first);
		strictEqual(p.shown(), null);
		p.tap(p.first);
		p.tap(p.second);
		strictEqual(p.shown(), "tip of second");
		p.tap(p.input);
		strictEqual(p.shown(), null);
		// What is closed by a press elsewhere opens with one press again.
		p.tap(p.second);
		strictEqual(p.shown(), "tip of second");
		// Any other element keeps its tip for the pointer and the focus: a press takes it away and shows none.
		p.tap(p.plain);
		strictEqual(p.shown(), null);
		p.hover(p.plain);
		strictEqual(p.shown(), "tip of plain");
		p.tap(p.plain);
		strictEqual(p.shown(), null);
	} },
	{ name: "a mouse over a mark shows its tip and a click hides it; the keyboard's focus shows it, and Enter hides it and shows it again", run: (m) => {
		const p = pressPage(m);
		p.hover(p.first);
		strictEqual(p.shown(), "tip of first");
		p.fire(p.first, "pointerdown");
		p.fire(p.first, "click", { detail: 1 });
		strictEqual(p.shown(), null);

		// The fake page knows no :focus-visible, which the browser gives to what the keyboard reached.
		const matches = p.second.matches.bind(p.second);
		p.second.matches = (selector) => selector === ":focus-visible" || matches(selector);
		p.fire(p.second, "focusin");
		strictEqual(p.shown(), "tip of second");
		p.key(p.second);
		strictEqual(p.shown(), null);
		p.key(p.second);
		strictEqual(p.shown(), "tip of second");
		p.fire(p.second, "keydown", { key: "Escape" });
		strictEqual(p.shown(), null);
	} },
	{ name: "an open tip goes on with the new element when its panel draws itself again, and goes away when that element is gone", run: (m) => {
		const p = pressPage(m);
		// Most changes of the page come while no tip shows.
		p.changed();
		strictEqual(p.shown(), null);
		p.tap(p.first);
		p.changed();
		strictEqual(p.shown(), "tip of first");
		p.first.remove();
		const again = p.make("first", true);
		again.setAttribute("data-tip", "tip of first, a minute later");
		p.changed();
		strictEqual(p.shown(), "tip of first, a minute later");
		// The new element is the owner now: a press on it closes the tip.
		p.tap(again);
		strictEqual(p.shown(), null);
		p.tap(again);
		again.remove();
		p.changed();
		strictEqual(p.shown(), null);
		// An element without a name keeps its tip while it is there, and has no successor.
		p.second.removeAttribute("data-focus");
		p.plain.removeAttribute("data-focus");
		p.tap(p.second);
		p.changed();
		strictEqual(p.shown(), "tip of second");
		p.second.remove();
		p.changed();
		strictEqual(p.shown(), null);
	} },
	{ name: "a name that says the whole tip gets no description of it, so a screen reader says it once", run: (m) => {
		const p = pressPage(m);
		p.first.setAttribute("aria-label", "Account 1: tip of first");
		p.second.setAttribute("aria-label", "Account 2");
		p.tap(p.first);
		strictEqual(p.first.getAttribute("aria-describedby"), null);
		p.tap(p.second);
		strictEqual(p.second.getAttribute("aria-describedby"), m.TIP_ID);
	} },
	{ name: "F3 V2: the mark the first-run tour writes on the page silences every tip, whatever the element carries", run: (m) => {
		strictEqual(m.TIP_QUIET_ATTR, "data-tip-quiet");
		strictEqual(m.tipQuiet(new FakeEl({ "data-tip-quiet": "" })), true);
		strictEqual(m.tipQuiet(new FakeEl()), false);
		strictEqual(m.tipQuiet(new FakeEl({ "data-tip": "설명", "data-tip-keep": "" })), false);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/tooltip.js", anchor: "export const TIP_GAP", lines: 2 },
	{ file: "web/tooltip.js", anchor: "export function tipQuiet(" },
	{ file: "web/tooltip.js", anchor: "export function placeTip(" },
	{ file: "web/tooltip.js", anchor: "export function adoptTitle(" },
	{ file: "web/tooltip.js", anchor: "export function tipText(" },
	{ file: "web/tooltip.js", anchor: "export function addId(" },
	{ file: "web/tooltip.js", anchor: "export function removeId(" },
	{ file: "web/tooltip.js", anchor: "const follow = () =>" },
	{ file: "web/tooltip.js", anchor: "doc.addEventListener(\"click\"" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "tooltip.js")) as Modules;
