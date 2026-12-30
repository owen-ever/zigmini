// The water inside the two radial skill buttons (mounted by web/sendmode.js; approved 2026-12-23: big waves). This file owns the
// waves: their shapes, colours and timing, the layers inside each button, where the water of each button starts, and the switch that
// stops every picture of the buttons while the page is covered. The stylesheet only lays a layer out and moves it by the custom
// properties set here, so another way to make the waves replaces this file alone. The logo (web/logo.js) stands over the same
// water: Swarm's colours on a light page, Ultra's on a dark one.
// Each layer is a finished picture: it is painted once and then only moved (wave reuse study, 2026-12-23).

/** Steps a second. Every step of every layer lasts whole steps of this clock, like the ring's in the stylesheet, so all pictures change in the same frames. */
const CLOCK = 24;
/** The stylesheet's bob (send-wave-bob) has a quarter as its shortest stretch; a layer's `bob` counts the steps of that stretch. */
const BOB_QUARTERS = 4;
/** The height of every picture, before it is fitted to its shape. The water stands deeper than a button, so neither the bob nor a press shows its lower edge. */
const DEPTH = 60;

/**
 * The layers, from the back to the front. `period`: the width of the picture and the way of one slide. `line`: the surface
 * across one period, an SVG path that ends at the height it starts at, so the picture repeats without a seam. `crest`: the
 * height where the colour starts. `slide`: the steps of one slide; `back`: it slides to the right. `bob`: the steps of a
 * quarter of the up and down; `lift`: how far that goes each way. `surge`: the layer waits for the pointer, the focus or a
 * press. `ultra`, `swarm`: the colour at the crest and its strength, then the colour at the bottom and its strength.
 */
const WAVES = [
	{
		period: 118, crest: 11.1, slide: 124, bob: 31, lift: 2.6, ultra: ["104,58,232", 0.62, "80,38,196", 0.18], swarm: ["186,14,32", 0.58, "140,8,22", 0.34],
		line: "M0 22.46C1.23 23.24 2.46 23.97 3.69 24.65C4.92 25.32 6.15 25.93 7.38 26.45C8.60 26.97 9.83 27.41 11.06 27.75C12.29 28.09 13.52 28.35 14.75 28.51C15.98 28.67 17.21 28.74 18.44 28.73C19.67 28.72 20.90 28.64 22.12 28.50C23.35 28.36 24.58 28.16 25.81 27.92C27.04 27.69 28.27 27.42 29.50 27.14C30.73 26.86 31.96 26.57 33.19 26.29C34.42 26.01 35.65 25.73 36.88 25.48C38.10 25.23 39.33 25.00 40.56 24.79C41.79 24.58 43.02 24.40 44.25 24.24C45.48 24.08 46.71 23.94 47.94 23.81C49.17 23.68 50.40 23.56 51.62 23.43C52.85 23.30 54.08 23.17 55.31 23.01C56.54 22.86 57.77 22.68 59.00 22.46C60.23 22.24 61.46 21.98 62.69 21.68C63.92 21.38 65.15 21.03 66.38 20.63C67.60 20.23 68.83 19.79 70.06 19.31C71.29 18.82 72.52 18.30 73.75 17.76C74.98 17.22 76.21 16.65 77.44 16.09C78.67 15.53 79.90 14.98 81.12 14.45C82.35 13.93 83.58 13.44 84.81 13.01C86.04 12.59 87.27 12.22 88.50 11.94C89.73 11.66 90.96 11.47 92.19 11.38C93.42 11.29 94.65 11.31 95.88 11.44C97.10 11.57 98.33 11.81 99.56 12.15C100.79 12.50 102.02 12.95 103.25 13.49C104.48 14.04 105.71 14.67 106.94 15.37C108.17 16.06 109.40 16.82 110.62 17.62C111.85 18.41 113.08 19.23 114.31 20.05C115.54 20.87 116.77 21.68 118.00 22.46",
	},
	{
		period: 86, crest: 20.7, slide: 92, back: true, bob: 25, lift: 2.2, ultra: ["20,4,74", 0.74, "16,2,64", 0.52], swarm: ["40,2,8", 0.84, "24,0,4", 0.64],
		line: "M0 31.17C0.90 31.61 1.79 31.99 2.69 32.31C3.58 32.63 4.48 32.89 5.38 33.09C6.27 33.29 7.17 33.43 8.06 33.53C8.96 33.62 9.85 33.67 10.75 33.68C11.65 33.69 12.54 33.67 13.44 33.63C14.33 33.60 15.23 33.54 16.12 33.49C17.02 33.43 17.92 33.38 18.81 33.33C19.71 33.28 20.60 33.25 21.50 33.23C22.40 33.21 23.29 33.20 24.19 33.21C25.08 33.22 25.98 33.24 26.88 33.27C27.77 33.30 28.67 33.33 29.56 33.35C30.46 33.37 31.35 33.38 32.25 33.37C33.15 33.36 34.04 33.32 34.94 33.24C35.83 33.17 36.73 33.05 37.62 32.88C38.52 32.70 39.42 32.48 40.31 32.19C41.21 31.91 42.10 31.57 43.00 31.17C43.90 30.77 44.79 30.32 45.69 29.82C46.58 29.31 47.48 28.77 48.38 28.19C49.27 27.62 50.17 27.02 51.06 26.42C51.96 25.81 52.85 25.21 53.75 24.63C54.65 24.05 55.54 23.49 56.44 22.99C57.33 22.49 58.23 22.04 59.12 21.66C60.02 21.29 60.92 20.99 61.81 20.78C62.71 20.57 63.60 20.45 64.50 20.43C65.40 20.41 66.29 20.49 67.19 20.66C68.08 20.83 68.98 21.10 69.88 21.44C70.77 21.79 71.67 22.22 72.56 22.71C73.46 23.19 74.35 23.74 75.25 24.32C76.15 24.90 77.04 25.51 77.94 26.13C78.83 26.75 79.73 27.37 80.62 27.98C81.52 28.58 82.42 29.16 83.31 29.70C84.21 30.24 85.10 30.73 86.00 31.17",
	},
	{
		period: 142, crest: 29, slide: 160, bob: 37, lift: 1.9, ultra: ["136,46,214", 0.48, "104,34,192", 0.12], swarm: ["206,38,40", 0.28, "176,16,30", 0.1],
		line: "M0 37.24C1.48 37.42 2.96 37.56 4.44 37.68C5.92 37.80 7.40 37.90 8.88 37.99C10.35 38.07 11.83 38.15 13.31 38.22C14.79 38.30 16.27 38.38 17.75 38.46C19.23 38.55 20.71 38.65 22.19 38.76C23.67 38.88 25.15 39.01 26.62 39.15C28.10 39.30 29.58 39.46 31.06 39.63C32.54 39.80 34.02 39.98 35.50 40.16C36.98 40.34 38.46 40.51 39.94 40.67C41.42 40.83 42.90 40.96 44.38 41.07C45.85 41.17 47.33 41.24 48.81 41.27C50.29 41.29 51.77 41.26 53.25 41.17C54.73 41.08 56.21 40.94 57.69 40.73C59.17 40.51 60.65 40.24 62.12 39.90C63.60 39.56 65.08 39.17 66.56 38.72C68.04 38.27 69.52 37.77 71.00 37.24C72.48 36.71 73.96 36.15 75.44 35.57C76.92 35.00 78.40 34.42 79.88 33.85C81.35 33.29 82.83 32.74 84.31 32.22C85.79 31.71 87.27 31.24 88.75 30.83C90.23 30.42 91.71 30.06 93.19 29.78C94.67 29.51 96.15 29.30 97.62 29.18C99.10 29.05 100.58 29.01 102.06 29.04C103.54 29.07 105.02 29.18 106.50 29.36C107.98 29.54 109.46 29.78 110.94 30.08C112.42 30.37 113.90 30.72 115.38 31.09C116.85 31.47 118.33 31.87 119.81 32.29C121.29 32.70 122.77 33.12 124.25 33.54C125.73 33.95 127.21 34.35 128.69 34.73C130.17 35.10 131.65 35.45 133.12 35.77C134.60 36.08 136.08 36.37 137.56 36.61C139.04 36.86 140.52 37.06 142.00 37.24",
	},
	{
		period: 104, crest: 7.9, slide: 104, back: true, bob: 28, lift: 2.2, surge: true, ultra: ["128,84,240", 0.2, "110,70,230", 0.04], swarm: ["214,60,56", 0.1, "206,20,38", 0.03],
		line: "M0 15.67C1.08 15.80 2.17 15.94 3.25 16.11C4.33 16.27 5.42 16.45 6.50 16.67C7.58 16.88 8.67 17.12 9.75 17.39C10.83 17.67 11.92 17.97 13.00 18.30C14.08 18.63 15.17 18.99 16.25 19.36C17.33 19.73 18.42 20.11 19.50 20.49C20.58 20.87 21.67 21.24 22.75 21.59C23.83 21.94 24.92 22.26 26.00 22.53C27.08 22.81 28.17 23.03 29.25 23.18C30.33 23.34 31.42 23.43 32.50 23.44C33.58 23.44 34.67 23.37 35.75 23.21C36.83 23.04 37.92 22.80 39.00 22.47C40.08 22.14 41.17 21.72 42.25 21.24C43.33 20.76 44.42 20.21 45.50 19.61C46.58 19.01 47.67 18.37 48.75 17.70C49.83 17.03 50.92 16.35 52.00 15.67C53.08 14.99 54.17 14.32 55.25 13.69C56.33 13.05 57.42 12.46 58.50 11.92C59.58 11.38 60.67 10.91 61.75 10.51C62.83 10.10 63.92 9.78 65.00 9.53C66.08 9.29 67.17 9.13 68.25 9.05C69.33 8.97 70.42 8.97 71.50 9.04C72.58 9.10 73.67 9.24 74.75 9.43C75.83 9.62 76.92 9.86 78.00 10.13C79.08 10.41 80.17 10.71 81.25 11.02C82.33 11.34 83.42 11.66 84.50 11.98C85.58 12.30 86.67 12.61 87.75 12.90C88.83 13.18 89.92 13.45 91.00 13.70C92.08 13.94 93.17 14.16 94.25 14.35C95.33 14.54 96.42 14.71 97.50 14.86C98.58 15.02 99.67 15.15 100.75 15.28C101.83 15.41 102.92 15.53 104.00 15.67",
	},
];

/**
 * Where the water of the two buttons starts at an opening (improvement 871), in steps of the clock: the first one's anywhere in a
 * minute, and the second one's 40 to 69 steps further (1.7 to 2.9 seconds). In that range every slide and every bob of WAVES is at
 * least a quarter of its round apart, so the two never move alike; one step less or one step more would bring two of them
 * nearer. Whole steps keep all pictures changing in the same frames. The app has the same rule (ui/SendModeWaves.kt, waveStarts).
 */
const FIRST_SPAN = 60 * CLOCK;
const LEAD_LEAST = 40;
const LEAD_SPAN = 30;

/** How the water fits its shape: the width and the height of one unit of WAVES in px, and how strong each layer's colour is. A button is 60px wide and high. */
const FACE = { across: 0.8, down: 1.3, strength: () => 1 };

/** The picture of a layer in a mode's colours, as a data URI: the surface closed down to the bottom and filled from the crest. */
function picture(wave, mode, strength) {
	const [top, , bottom] = wave[mode], [topStrength, bottomStrength] = [1, 3].map((at) => Number(Math.min(1, wave[mode][at] * strength).toFixed(3)));
	const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${wave.period}' height='${DEPTH}' viewBox='0 0 ${wave.period} ${DEPTH}' preserveAspectRatio='none'><defs><linearGradient id='g' gradientUnits='userSpaceOnUse' x1='0' y1='${wave.crest}' x2='0' y2='${DEPTH}'><stop offset='0' stop-color='rgb(${top})' stop-opacity='${topStrength}'/><stop offset='1' stop-color='rgb(${bottom})' stop-opacity='${bottomStrength}'/></linearGradient></defs><path d='${wave.line}V${DEPTH}H0Z' fill='url(#g)'/></svg>`;
	return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** One layer of the water: an element that carries what the stylesheet's wave rules read. */
function layer(doc, wave, mode, { across, down, strength } = FACE) {
	const px = (value) => `${Number(value.toFixed(2))}px`;
	const el = doc.createElement("b");
	el.className = wave.surge ? "w surge" : "w";
	const answers = {
		"--picture": `url("${picture(wave, mode, strength(wave))}")`, "--period": px(wave.period * across), "--depth": px(DEPTH * down),
		"--slide": `${wave.slide / CLOCK}s`, "--slide-steps": `${wave.slide}`, "--flow": wave.back ? "reverse" : "normal",
		"--bob": `${wave.bob * BOB_QUARTERS / CLOCK}s`, "--bob-steps": `${wave.bob}`, "--lift": px(wave.lift * down),
	};
	for (const [name, value] of Object.entries(answers)) el.style.setProperty(name, value);
	return el;
}

/** Puts the endless animations in `el` on the page's one clock: each starts at the whole step nearest to where it started. */
function keepTime(el) {
	for (const animation of el.getAnimations({ subtree: true })) {
		if (animation.effect.getComputedTiming().iterations !== Infinity) continue;
		// The start is known once the animation runs. One that is held has none, and one that is taken away before never gets one.
		animation.ready.then(() => { if (animation.startTime !== null) animation.startTime = Math.round(animation.startTime * CLOCK / 1000) * 1000 / CLOCK; }, () => {});
	}
}

/**
 * Runs the water in `el`. An animation starts at the frame that first draws it, so the buttons that open beside the logo that always moves
 * would change in frames of their own, and the browser would join the layers of the page up to twice as often: all water keeps one clock.
 * While the page is covered `el` is marked `away`: such a page draws nothing, yet its animations would go on. Closed, hidden and
 * reduced motion are the stylesheet's. The answer ends it, for water that is taken away.
 */
export function runWater(el) {
	const doc = el.ownerDocument;
	const cover = () => el.classList.toggle("away", doc.hidden);
	const turned = () => { cover(); if (!doc.hidden) keepTime(el); };
	el.addEventListener("animationstart", ({ target }) => keepTime(target));
	doc.addEventListener("visibilitychange", turned);
	cover();
	return () => doc.removeEventListener("visibilitychange", turned);
}

/** The water behind a shape that is no button, without the layer that waits for a press. It starts anywhere in a minute, all layers on one clock. */
export function water(doc, mode, fit, random) {
	const start = `${-Math.floor(random() * FIRST_SPAN) / CLOCK}s`;
	return WAVES.filter((wave) => !wave.surge).map((wave) => {
		const el = layer(doc, wave, mode, fit);
		el.style.setProperty("--start", start);
		return el;
	});
}

/** The surface of the water at the back, for a picture that stands still. */
export const SURFACE = Object.freeze({ period: WAVES[0].period, line: WAVES[0].line });

/**
 * Fills the wave slot of each button of the group, and stops their pictures while the page is covered (class `away`). The answer
 * is a function that gives the water of the two buttons new starts. It is for a closed group: water that shows would jump.
 */
export function mountWaves(group, random) {
	const doc = group.ownerDocument;
	const buttons = [...group.querySelectorAll("[data-mode]")];
	for (const button of buttons) {
		button.querySelector(".waves").append(...WAVES.map((wave) => layer(doc, wave, button.dataset.mode)));
	}
	runWater(group);
	return () => {
		const first = Math.floor(random() * FIRST_SPAN);
		const starts = [first, first + LEAD_LEAST + Math.floor(random() * LEAD_SPAN)];
		// A delay below zero: the water is already that far under way when the button opens.
		for (const [i, button] of buttons.entries()) button.style.setProperty("--start", `${-starts[i] / CLOCK}s`);
	};
}
