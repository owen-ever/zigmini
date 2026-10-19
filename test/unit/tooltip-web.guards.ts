import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as WebModule from "../../web/tooltip.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 90 and improvement 143 (web/tooltip.js, the page-drawn tooltip). They take the module as
// a parameter so the mutation run can execute them against a mutated copy.

export type Modules = typeof WebModule;

class FakeEl {
	attrs = new Map<string, string>();
	textContent = "";
	scrollWidth = 100;
	clientWidth = 100;
	scrollHeight = 20;
	clientHeight = 20;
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
	{ name: "a tooltip is clamped inside the screen edges with the margin", run: (m) => {
		strictEqual(m.placeTip({ left: 0, top: 50, right: 10, bottom: 70 }, { width: 120, height: 20 }, VIEW).left, 8);
		strictEqual(m.placeTip({ left: 390, top: 50, right: 400, bottom: 70 }, { width: 120, height: 20 }, VIEW).left, 272);
		strictEqual(m.placeTip({ left: 0, top: 50, right: 400, bottom: 70 }, { width: 500, height: 20 }, VIEW).left, 8);
		strictEqual(m.placeTip({ left: 0, top: 0, right: 10, bottom: 10 }, { width: 50, height: 400 }, VIEW).top, 8);
	} },
	{ name: "text counts as truncated only when it overflows its box", run: (m) => {
		deepStrictEqual([
			m.isTruncated({ scrollWidth: 101, clientWidth: 100, scrollHeight: 20, clientHeight: 20 }),
			m.isTruncated({ scrollWidth: 100, clientWidth: 100, scrollHeight: 20, clientHeight: 20 }),
			m.isTruncated({ scrollWidth: 100, clientWidth: 100, scrollHeight: 21, clientHeight: 20 }),
		], [true, false, true]);
	} },
	{ name: "a title moves to data-tip so the browser's own tooltip never doubles", run: (m) => {
		const el = new FakeEl({ title: "이벤트 패널 (Ctrl+E)" });
		m.adoptTitle(el);
		deepStrictEqual([el.hasAttribute("title"), el.getAttribute("data-tip")], [false, "이벤트 패널 (Ctrl+E)"]);
		const cleared = new FakeEl({ title: "", "data-tip": "old" });
		m.adoptTitle(cleared);
		deepStrictEqual([cleared.hasAttribute("title"), cleared.hasAttribute("data-tip")], [false, false]);
		const none = new FakeEl({ "data-tip": "keep" });
		m.adoptTitle(none);
		strictEqual(none.getAttribute("data-tip"), "keep");
	} },
	{ name: "an overflow-only tip shows only for truncated text and falls back to the element text", run: (m) => {
		const plain = new FakeEl({ "data-tip": "설명" });
		strictEqual(m.tipText(plain), "설명");
		const fits = new FakeEl({ "data-tip-overflow": "" });
		fits.textContent = "짧은 글";
		strictEqual(m.tipText(fits), "");
		fits.scrollWidth = 180;
		strictEqual(m.tipText(fits), "짧은 글");
		const full = new FakeEl({ "data-tip-overflow": "", "data-tip": "/h/data/a.sqlite" });
		full.scrollWidth = 180;
		strictEqual(m.tipText(full), "/h/data/a.sqlite");
		strictEqual(m.tipText(new FakeEl()), "");
	} },
	{ name: "aria-describedby gains and loses only the tooltip id", run: (m) => {
		deepStrictEqual([m.addId(null, "zgw-tip"), m.addId("a", "zgw-tip"), m.addId("a zgw-tip", "zgw-tip")], ["zgw-tip", "a zgw-tip", "a zgw-tip"]);
		deepStrictEqual([m.removeId("a zgw-tip", "zgw-tip"), m.removeId("zgw-tip", "zgw-tip"), m.removeId(null, "zgw-tip")], ["a", "", ""]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/tooltip.js", anchor: "export const TIP_GAP", lines: 2 },
	{ file: "web/tooltip.js", anchor: "export function placeTip(" },
	{ file: "web/tooltip.js", anchor: "export function isTruncated(" },
	{ file: "web/tooltip.js", anchor: "export function adoptTitle(" },
	{ file: "web/tooltip.js", anchor: "export function tipText(" },
	{ file: "web/tooltip.js", anchor: "export function addId(" },
	{ file: "web/tooltip.js", anchor: "export function removeId(" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "tooltip.js")) as Modules;
