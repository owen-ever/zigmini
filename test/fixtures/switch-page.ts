/**
 * What a browser knows of a choice switch (`.segments`, web/style.css) and tells `slideMark` of web/motion.js: where each segment
 * lies, where the mark of a segment stands, and the pace of the page. The page's clock is `now`, which only the test moves, so a
 * mark on its way stands still while the test looks at it. The mark goes evenly here; the browser's own easing is no matter of
 * the script, which only names it. The elements are those of tour-dom.ts.
 */
import type { MutationOperator } from "./mutation.ts";
import type { FakeDocument, FakeEl } from "./tour-dom.ts";

/** A part that is on the page is made anew all the same, so the switch in it is a new element, which does not slide. */
export const MADE_ANEW: MutationOperator = { name: "made-anew", pattern: /[\w.]+\.(?:querySelector|get)\((?:"[^"]*"|'[^']*'|[\w.]+)\) \?\? /g, replace: () => "" };

export const PACE = "240ms";
export const EASE = "cubic-bezier(0, 0, 0.58, 1)";

/** The left and the right edge of something on the screen. */
export type Edges = readonly [left: number, right: number];

interface Way { readonly left: readonly string[]; readonly right: readonly string[] }
interface Timing { readonly pseudoElement?: string; readonly duration: number; readonly easing: string }

/** One move the page was asked for. */
export interface Slide { readonly on: FakeEl; readonly way: Way; readonly timing: Timing; readonly begun: number }

export class SwitchPage {
	/** Every move asked for so far, the newest last. */
	readonly slides: Slide[] = [];
	/** The page's clock, in milliseconds. */
	now = 0;
	/** The page's --move-open: 0s with the low-spec switch and with reduced motion (web/theme.css). */
	pace = PACE;
	/** How often a style was asked for: each time makes a browser lay the page out. */
	asked = 0;

	constructor(doc: FakeDocument) {
		Object.assign(doc, { defaultView: { getComputedStyle: (el: FakeEl, pseudo?: string) => {
			this.asked += 1;
			const [left, right] = pseudo === "::before" ? this.#inset(el) : [Number.NaN, Number.NaN];
			// A browser gives a custom property as it was written, with the space behind its colon.
			return { left: `${left}px`, right: `${right}px`, getPropertyValue: (name: string) => ({ "--move-open": ` ${this.pace} `, "--move-ease": ` ${EASE}` })[name] ?? "" };
		} } });
	}

	/** Gives the segments their places. Until then the page draws no box for them, and none of them can be asked to move. */
	lay(segments: readonly FakeEl[], places: readonly Edges[]): void {
		segments.forEach((segment, at) => {
			const [left, right] = places[at]!;
			segment.rect = { left, right, top: 0, bottom: 20 };
			Object.assign(segment, { animate: (way: Way, timing: Timing) => { this.slides.push({ on: segment, way, timing, begun: this.now }); } });
		});
	}

	/** Where the mark of `segment` stands on the screen now. */
	mark(segment: FakeEl): Edges {
		const box = segment.getBoundingClientRect(), [left, right] = this.#inset(segment);
		return [box.left + left, box.right - right];
	}

	/** How far the mark stands inside its segment, on its left and on its right: 0 at rest. */
	#inset(segment: FakeEl): Edges {
		const slide = this.slides.filter((one) => one.on === segment).at(-1);
		if (slide === undefined) return [0, 0];
		const done = Math.min((this.now - slide.begun) / slide.timing.duration, 1);
		const at = ([from, to]: readonly string[]) => parseFloat(from!) + (parseFloat(to!) - parseFloat(from!)) * done;
		return [at(slide.way.left), at(slide.way.right)];
	}
}
