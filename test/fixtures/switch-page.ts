/**
 * What a browser knows of a choice switch (`.segments`, web/style.css) or of the menu (`.side-nav`) and tells `slideMark` of
 * web/motion.js: where each segment or row lies, where the mark of one stands, and the pace of the page. The page's clock is `now`, which only the test moves, so a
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
/** All four edges of something on the screen. */
export type Box = readonly [left: number, right: number, top: number, bottom: number];

interface Way { readonly left: readonly string[]; readonly right: readonly string[]; readonly top: readonly string[]; readonly bottom: readonly string[] }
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
			const [left, right, top, bottom] = pseudo === "::before" ? this.#inset(el) : [Number.NaN, Number.NaN, Number.NaN, Number.NaN];
			// A browser gives a custom property as it was written, with the space behind its colon.
			return { left: `${left}px`, right: `${right}px`, top: `${top}px`, bottom: `${bottom}px`, getPropertyValue: (name: string) => ({ "--move-open": ` ${this.pace} `, "--move-ease": ` ${EASE}` })[name] ?? "" };
		} } });
	}

	/**
	 * Gives the segments their places: side by side in one line, or with an upper and a lower edge of their own, as the rows of a
	 * column have. Until then the page draws no box for them, and none of them can be asked to move.
	 */
	lay(segments: readonly FakeEl[], places: readonly (Edges | Box)[]): void {
		segments.forEach((segment, at) => {
			const [left, right, top = 0, bottom = 20] = places[at] as readonly [number, number, number?, number?];
			segment.rect = { left, right, top, bottom };
			Object.assign(segment, { animate: (way: Way, timing: Timing) => { this.slides.push({ on: segment, way, timing, begun: this.now }); } });
		});
	}

	/** Where the mark of `segment` stands on the screen now. */
	mark(segment: FakeEl): Edges {
		const box = segment.getBoundingClientRect(), [left, right] = this.#inset(segment);
		return [box.left + left, box.right - right];
	}

	/** All four edges of the mark of `segment` on the screen now. */
	box(segment: FakeEl): Box {
		const box = segment.getBoundingClientRect(), [left, right, top, bottom] = this.#inset(segment);
		return [box.left + left, box.right - right, box.top + top, box.bottom - bottom];
	}

	/** How far the mark stands inside its segment, on each of its four sides: 0 at rest. */
	#inset(segment: FakeEl): Box {
		const slide = this.slides.filter((one) => one.on === segment).at(-1);
		if (slide === undefined) return [0, 0, 0, 0];
		const done = Math.min((this.now - slide.begun) / slide.timing.duration, 1);
		const at = ([from, to]: readonly string[]) => parseFloat(from!) + (parseFloat(to!) - parseFloat(from!)) * done;
		return [at(slide.way.left), at(slide.way.right), at(slide.way.top), at(slide.way.bottom)];
	}
}
