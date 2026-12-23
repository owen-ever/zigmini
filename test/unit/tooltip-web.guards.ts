import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as WebModule from "../../web/tooltip.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bugs 90 and 161 (web/tooltip.js, the page-drawn tooltip). They take the module as
// a parameter so the mutation run can execute them against a mutated copy.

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
		deepStrictEqual(m.placeTip({ left: 100, top: 50, right: 140, bottom: 70 }, tip, VIEW, true), { left: 34, top: 40, side: "left" });
		deepStrictEqual(m.placeTip({ left: 74, top: 280, right: 140, bottom: 300 }, tip, VIEW, true), { left: 8, top: 252, side: "left" });
		strictEqual(m.placeTip({ left: 100, top: 0, right: 140, bottom: 20 }, tip, VIEW, true).top, 8);
		deepStrictEqual(m.placeTip({ left: 73, top: 50, right: 140, bottom: 70 }, tip, VIEW, true), { left: 76.5, top: 76, side: "below" });
		strictEqual(m.placeTip({ left: 100, top: 50, right: 140, bottom: 70 }, tip, VIEW).side, "below");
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
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "tooltip.js")) as Modules;
