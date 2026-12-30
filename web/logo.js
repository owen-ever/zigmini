// The logo at the top left: the word zigmini, whose first i is Zig. Zig shows what happens in the open menu (web/logo-state.js). The
// effects of the page (web/look.js) choose the drawing: the letters of the brand (web/logo-bi.js), and glass over moving water or one
// still picture for each state (web/logo-liquid.js, loaded only where it is chosen). This file owns what they share: the place, the
// colours of the page, and the only clock, which stops whenever nothing moves or nobody can see it.
import { drawBi } from "./logo-bi.js";

/**
 * Draws the logo into `el` beside the name in letters, which stays the text of the page: it is read out once, and it shows until
 * a drawing is ready (class `drawn`).
 */
export function mountLogo(el, { win, random = Math.random, now = () => new Date() }) {
	const doc = el.ownerDocument, root = doc.documentElement;
	const device = win.matchMedia("(prefers-color-scheme: dark)"), reduced = win.matchMedia("(prefers-reduced-motion: reduce)");
	const art = doc.createElement("span");
	art.className = "logo";
	art.setAttribute("aria-hidden", "true");
	el.append(art);
	let drawing = null, look = "", state = "wait", seen = true;
	/** The clock: the frame or the nap it waits for, and the step up to which the drawing has gone. */
	let frame = 0, nap = 0, last = null;

	const effects = () => (root.hasAttribute("data-lite") ? "low" : root.hasAttribute("data-high") ? "high" : "basic");
	const calm = () => effects() === "low" || reduced.matches;

	/** The drawing of a look, ready to show. The letters of the brand need no picture, so they stand in for one that cannot be drawn. */
	async function make(effect, dark) {
		let made = null;
		if (effect !== "basic") try {
			const { drawLiquid, drawPlain } = await import("./logo-liquid.js");
			made = effect === "high" ? drawLiquid(doc, { win, dark, state, random, now }) : drawPlain(doc, { win, dark, state });
			await made.ready;
			return made;
		} catch (error) {
			made?.remove();
			console.warn("logo:", error);
		}
		return drawBi({ dark, state });
	}

	/** Changes the drawing with the look of the page. The one before stands until the next is ready, and the state goes on. */
	async function draw() {
		const effect = effects(), theme = root.dataset.theme ?? (device.matches ? "dark" : "light"), wanted = `${effect} ${theme}`;
		if (wanted === look) return;
		look = wanted;
		const next = await make(effect, theme === "dark");
		if (wanted !== look) return next.remove();
		drawing?.remove();
		drawing = next;
		last = null;
		art.replaceChildren(next.el);
		el.classList.add("drawn");
		tell();
	}

	function tell() {
		if (drawing === null) return;
		// A clock that slept starts now: the time before belongs to the last state, and the new one shows from its beginning.
		if (!frame) last = null;
		drawing.set(state);
		if (calm()) drawing.settle();
		run();
	}

	/** The pictures change in whole steps of the page's timeline, so the liquid logo changes in the frames of its water. */
	const stepAt = (time) => Math.floor(time * drawing.fps / 1000 + 0.05);

	/** Asks for the next picture only when there is one to draw. */
	function run() {
		win.clearTimeout(nap);
		nap = 0;
		if (drawing === null || calm() || !seen || doc.hidden) {
			win.cancelAnimationFrame(frame);
			frame = 0;
			last = null;
			return;
		}
		last ??= stepAt(win.performance.now());
		if (frame) return;
		const { idle } = drawing;
		if (idle === 0) frame = win.requestAnimationFrame(tick);
		else if (idle !== Infinity) nap = win.setTimeout(() => { nap = 0; frame = win.requestAnimationFrame(tick); }, idle * 1000);
	}

	function tick(time) {
		frame = 0;
		const step = stepAt(time);
		if (step > last) {
			drawing.step((step - last) / drawing.fps);
			last = step;
		}
		run();
	}

	device.addEventListener("change", draw);
	reduced.addEventListener("change", tell);
	doc.addEventListener("visibilitychange", run);
	new win.MutationObserver(draw).observe(root, { attributes: true, attributeFilter: ["data-theme", "data-lite", "data-high"] });
	new win.IntersectionObserver((entries) => { seen = entries.at(-1).isIntersecting; run(); }).observe(art);
	void draw();
	return {
		show(next) {
			if (next === state) return;
			state = next;
			tell();
		},
	};
}
