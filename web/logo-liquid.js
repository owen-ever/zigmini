// The logo of the high-spec page, glass letters over the water of the send buttons (web/sendwaves.js), and the still one of the low-spec
// page. Zig and the two minis stand among the letters on one line; the poses and the motion are those of web/zig.js, and this file
// only draws them in glass. The page behind the logo is one flat colour, so the letters and the bodies are holes in a still cover of
// that colour over the water, and only the water moves by itself.
import { runWater, SURFACE, water } from "./sendwaves.js";
import { at, BASE, bodyShape, BLINK_S, boltShape, C, callWave, cap, el, eyesOf, F, hop, lids, mix, mouthOf, put, shape, throwAt, THROW_S, TRACE, traceOf, voiceWave, Zig } from "./zig.js";

/** The width on the page, and the pictures a second: the water's own clock, so that both change in the same frames. */
const WIDTH = 138, FPS = 24;
/** One unit of web/zig.js in the space of the letters, the line everyone stands on, and the space beside Zig and beside a mini. */
const UNIT = 174, FOOT = 487, GAP = 26, MINI_GAP = 28;
/** Half the width of Zig and of a mini, in units, and the top of a mini. */
const WIDE = 0.53, SLIM = 0.25, TOP = -0.5;
/** The middles of Zig and of the minis, and how far the letters after Zig (g, m) and after the first mini (n) stand to the right. */
const ZIG_X = 473 + GAP + WIDE * UNIT, AFTER_ZIG = ZIG_X + WIDE * UNIT + GAP - 600;
const FIRST_X = 1252 + AFTER_ZIG + MINI_GAP + SLIM * UNIT, AFTER_MINI = FIRST_X + SLIM * UNIT + MINI_GAP - 1389;
const SECOND_X = 1642 + AFTER_MINI + MINI_GAP + SLIM * UNIT;
const MINI_X = [FIRST_X, SECOND_X];
/** The space of the drawing. Every picture has this box, so they lie on each other exactly. */
const BOX = { x: 244, y: 50, width: Math.round(SECOND_X + SLIM * UNIT + 24 - 244), height: 540 };
const SCALE = WIDTH / BOX.width;
/** Where the water begins in the box. */
const WATER_TOP = 62;

/** The strokes of the letters and their width: z, g with its tail, the line under all of them, m, n. */
const g = (x) => F(x + AFTER_ZIG), n = (x) => F(x + AFTER_MINI);
const STROKES = [
	[`M305 266H438L300 452H${g(829)}`, 70], [`M${g(814)} 352a91 91 0 1 1-182 0a91 91 0 1 1 182 0`, 64],
	[`M${g(829)} 266V440C${g(829)} 518 ${g(792)} 549 ${g(735)} 549C${g(710)} 549 ${g(692)} 543 ${g(682)} 533`, 70],
	[`M${g(829)} 462.5H${F(SECOND_X)}`, 49], [`M${g(922)} 452V333a72.5 73 0 0 1 145 0V452M${g(1067)} 333a75 73 0 0 1 150 0V452`, 70],
	[`M${n(1424)} 452V351a91.5 91.5 0 0 1 183 0V452`, 70],
];

const GREEN = { veil: [["#a8f2ca", 0.88], ["#5fdd9b", 0.92], ["#4FD18B", 0.9], ["#37d68b", 0.82], ["#28cf80", 0.78]], dense: "#1c8a54", denseStrength: 0.16, upper: "#dcfbe9", lower: "#128a4c", plain: ["#74dfa6", "#4FD18B"] };
const BLUE = { veil: [["#b8e3ff", 0.88], ["#62c1ff", 0.92], ["#4FB8FF", 0.9], ["#36a8fb", 0.82], ["#2499f2", 0.78]], dense: "#1a6cba", denseStrength: 0.16, upper: "#dff2ff", lower: "#1467bd", plain: ["#7ccaff", "#4FB8FF"] };
/**
 * The colours. `mode`: the water. `glass` and `core`: the rim and the middle of a stroke. `veil`: the thin glass of a body from its head
 * to its feet; it is dense where the face is, and lets the water show below. `plain`: the low-spec logo.
 */
const LOOKS = {
	light: {
		minis: [GREEN, BLUE], mode: "ultra", light: "#F2EFFF", spark: "#ffe794", glass: ["#b1a2f8", "#6847dc"], core: ["#3a2a8a", "#241466"], coreStrength: 0.85, middle: 0.95, outer: 1.35, upper: "#f0ecff", lower: "#6f49ee", gold: ["#ffe29a", "#f5b700", "#d99418"],
		zig: { veil: [["#dcd5ff", 0.66], ["#b5a9ff", 0.74], ["#a99cff", 0.7], ["#a08fff", 0.34], ["#8f7bff", 0.22]], dense: "#8b7bf0", denseStrength: 0.3, upper: "#e9e3ff", lower: "#6f49ee", ink: C.night },
		plain: { top: ["#5b3fd0", "#4a30b4"], water: "#3a2a8a", gold: "#f5b700", mini: ["#5b3fd0", "#3a2a8a"], zig: ["#c3b9ff", "#a99cff"] },
	},
	dark: {
		minis: [GREEN, BLUE], mode: "ultra", light: "#ffffff", spark: "#fff6d2", glass: ["#b9a9ff", "#7a57f2"], core: ["#4d2ac4", "#36169c"], coreStrength: 0.62, middle: 0.72, outer: 1.35, upper: "#f1ecff", lower: "#a58dff", gold: ["#fff0b8", "#ffcf5c", "#eda927"],
		zig: { veil: [["#e2dcff", 0.66], ["#bdb2ff", 0.74], ["#b1a5ff", 0.7], ["#a99cff", 0.34], ["#a08fff", 0.22]], dense: "#7a57f2", denseStrength: 0.28, upper: "#ffffff", lower: "#c3b5ff", ink: C.night },
		plain: { top: ["#a995ff", "#8a6bff"], water: "#7550f5", gold: "#ffcf5c", mini: ["#7550f5", "#6240e0"], zig: ["#d9d1ff", "#c0b5ff"] },
	},
};

// ---- The weekend: the whole rule and its colours. Without this part and `weekendLook` in drawLiquid the logo is violet every day. ----
const GREEN_WEEKEND = { veil: [["#9fe3bf", 0.9], ["#4cc387", 0.94], ["#3db67a", 0.93], ["#2fb173", 0.88], ["#25a769", 0.85]], dense: "#17764a", denseStrength: 0.16, upper: "#d6f5e4", lower: "#0f7a43" };
const BLUE_WEEKEND = { veil: [["#abd6f3", 0.9], ["#50a9e6", 0.94], ["#3f9cde", 0.93], ["#3190d6", 0.88], ["#2684cb", 0.85]], dense: "#175c9e", denseStrength: 0.16, upper: "#d9edfb", lower: "#125a9f" };
const WEEKEND_INK = "#2a060c";
const WEEKEND_LOOKS = {
	light: {
		minis: [GREEN_WEEKEND, BLUE_WEEKEND], mode: "swarm", light: "#ffeeea", spark: "#ffe794", glass: ["#dc9aa0", "#b3414f"], core: ["#4a1119", "#32050c"], coreStrength: 0.85, middle: 0.95, outer: 1.35, upper: "#ffe9e6", lower: "#d01c30", gold: ["#ffe29a", "#f2b632", "#d99418"],
		zig: { veil: [["#fbe3e1", 0.7], ["#eebfc0", 0.78], ["#e5abae", 0.72], ["#dc9aa0", 0.34], ["#d98088", 0.2]], dense: "#b3414f", denseStrength: 0.22, upper: "#ffe4e1", lower: "#d01c30", ink: WEEKEND_INK },
	},
	dark: {
		minis: [GREEN_WEEKEND, BLUE_WEEKEND], mode: "swarm", light: "#ffffff", spark: "#fff6d2", glass: ["#ffb3b5", "#dd4d5f"], core: ["#b3263a", "#8e1629"], coreStrength: 0.66, middle: 0.56, outer: 1.05, upper: "#ffeceb", lower: "#ff8f98", gold: ["#fff0b8", "#ffcf5c", "#eda927"],
		zig: { veil: [["#ffe9e7", 0.72], ["#f7c9cb", 0.8], ["#f0b4b8", 0.76], ["#e9989f", 0.42], ["#e2838c", 0.28]], dense: "#d0596a", denseStrength: 0.2, upper: "#ffffff", lower: "#ffb0b6", ink: WEEKEND_INK },
	},
};
/** Saturday and Sunday, by the time zone of the browser. */
export const isWeekend = (date) => date.getDay() % 6 === 0;
const LOOK_AGAIN_MS = 60_000;
/**
 * Calls `show` with every change between weekday and weekend, also past midnight on an open page. The timer of a computer that slept is
 * late, so it looks again when the page is seen again and at least once a minute while it is. The answer ends it.
 */
export function followWeekend({ show, win, now }) {
	const doc = win.document;
	let timer = 0, was = isWeekend(now());
	function look() {
		win.clearTimeout(timer);
		if (doc.hidden) return;
		const time = now(), weekend = isWeekend(time);
		if (weekend !== was) show(was = weekend);
		timer = win.setTimeout(look, Math.min(LOOK_AGAIN_MS, new Date(time.getFullYear(), time.getMonth(), time.getDate() + 1) - time + 50));
	}
	doc.addEventListener("visibilitychange", look);
	look();
	return () => {
		win.clearTimeout(timer);
		doc.removeEventListener("visibilitychange", look);
	};
}
// ---- The end of the weekend. ----

// ---- The pictures that never change: the letters in glass, the light on their edges, and the letters of the low-spec logo. ----
const AREA = { x: 60, y: -160, width: 2340, height: 960 };
const SPAN = Object.entries(AREA).map(([name, value]) => `${name}='${value}'`).join(" ");
const REGION = `maskUnits='userSpaceOnUse' ${SPAN}`, ALL = "x='180' y='0' width='2100' height='660'";

/** The letters in one colour; `share` makes their strokes thinner. */
function letters(colour, share = 1) {
	const lines = STROKES.map(([line, width]) => `<path d='${line}' stroke-width='${width * share}'/>`).join("");
	return `<g fill='none' stroke='${colour}' stroke-linecap='round' stroke-linejoin='round'>${lines}</g>`;
}
function slope(id, from, to, colours) {
	const stops = colours.map((colour, i) => `<stop offset='${i / (colours.length - 1)}' stop-color='${colour}'/>`).join("");
	return `<linearGradient id='${id}' gradientUnits='userSpaceOnUse' x1='0' y1='${from}' x2='0' y2='${to}'>${stops}</linearGradient>`;
}
function picture(parts) {
	const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='${Object.values(BOX).join(" ")}' width='${BOX.width}' height='${BOX.height}' preserveAspectRatio='none'>${parts}</svg>`;
	return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
/** The glass under the water: light at the rim of a stroke, dense along its middle. */
function glass(look) {
	return picture(`<defs>${slope("g", 140, 590, look.glass)}${slope("k", 226, 560, look.core)}<filter id='f' filterUnits='userSpaceOnUse' ${SPAN}><feGaussianBlur stdDeviation='10'/></filter><mask id='m' ${REGION}><g filter='url(#f)'>${letters("#fff", 0.5)}</g></mask></defs><rect ${ALL} fill='url(#g)'/><rect ${ALL} fill='url(#k)' opacity='${look.coreStrength}' mask='url(#m)'/>`);
}
/**
 * The ends of the edge light where two strokes meet in an inner corner: under the bar of the z, at its foot, where the ring of
 * the g stands on the line, and over the tail of the g. The letters moved up or down cut the light there bluntly, so each end is
 * taken off (the first shape) and drawn again to run out into the corner (the second). The third: it stands with the g.
 */
const UPPER_ENDS = [
	["M369 417H392V430H345Z", "M369.6 417H392V428Q380 428 369.6 417Z"], ["M619 417H596V430H645Z", "M618.6 417H596V428Q608 428 618.6 417Z", true],
	["M369 300L340 339V331H366L392 300Z", "M368.4 301L346.1 331H354.3Q364.4 317.4 368.4 301Z"], ["M787 486L768.6 506V522H800V486Z", "M786 487H760V508.3H766L766 519.3L768.5 518L771 516.2L773.5 513.9L776 511.1L778.5 507.7L781 503.1L783.5 497.4L786 487.1Z", true],
];
const LOWER_ENDS = [
	["M369 302H346V289H392Z", "M368.4 301H346V291Q358 291 368.4 301Z"], ["M369.6 418L392 387H375L350 418Z", "M369.6 417L391.9 387H384.5Q374.4 400.6 369.6 417Z"],
	["M619 418L604 387H617L636 418Z", "M618.6 417Q611 403 605.1 387H608.5Q613 402 618.6 417Z", true], ["M787 488H764V475H806Z", "M786 487H764V477Q775 477 786 487Z", true],
];
/** The light on the edges over the water: the letters without themselves a little lower, and a little higher. */
function shine(look) {
	const drawn = (ends) => ends.map(([off, on, moved]) => `<g${moved ? ` transform='translate(${F(AFTER_ZIG)} 0)'` : ""}><path fill='#000' d='${off}'/><path fill='#fff' d='${on}'/></g>`).join("");
	const edge = (id, move, ends) => `<mask id='${id}' ${REGION}>${letters("#fff")}<g transform='translate(0 ${move})'>${letters("#000")}</g><g mask='url(#w)'>${drawn(ends)}</g></mask>`;
	return picture(`<defs><mask id='w' ${REGION}>${letters("#fff")}</mask>${edge("t", 11, UPPER_ENDS)}${edge("b", -10, LOWER_ENDS)}</defs><rect ${ALL} fill='${look.upper}' opacity='.85' mask='url(#t)'/><rect ${ALL} fill='${look.lower}' opacity='.75' mask='url(#b)'/>`);
}
/** The still surface of the low-spec logo. */
const SEA = Array.from({ length: 4 }, (_, i) => `<path transform='translate(60 214) scale(6.1 5.4) translate(${i * SURFACE.period} 0)' d='${SURFACE.line}V90H0Z'/>`).join("");
function plainLetters({ plain: look }) {
	return picture(`<defs>${slope("a", 140, 590, look.top)}<mask id='m' ${REGION}>${letters("#fff")}</mask></defs><g mask='url(#m)'><rect ${ALL} fill='url(#a)'/><g fill='${look.water}'>${SEA}</g></g>`);
}

// ---- Zig and the minis. ----
const MINI_BODY = shape([[-SLIM, TOP + SLIM * 0.16, SLIM * 0.5], [SLIM, TOP - SLIM * 0.16, SLIM * 0.5], [SLIM, 1, SLIM * 0.5], [-SLIM, 1, SLIM * 0.5]]);
/** A body without itself a little moved is the light on its edge. */
const RIM = "M-9-9H9V9H-9Z";
const EYE_Y = TOP + SLIM * 1.5;
/** The voice that Zig hears is drawn smaller than in the brand's own figure: beside the bolt there is only the g. */
const HEARD = (z) => (0.34 + z * 0.5) * 0.62 + 0.12;
let pictures = 0;

/** Draws the figures of one look into `svg`. The answer paints a pose of web/zig.js; `plain` is the low-spec logo. */
function drawFigures(svg, look, plain) {
	const id = `logo${++pictures}-`, url = (name) => `url(#${id}${name})`, defs = el("defs", {}, svg);
	const seatOf = (x) => `translate(${F(x)} ${FOOT - UNIT}) scale(${UNIT})`;
	const line = (colour, width, parent) => el("path", { fill: "none", stroke: colour, "stroke-width": width, "stroke-linecap": "round", "stroke-linejoin": "round" }, parent);
	function fade(name, stops, across = false) {
		const gradient = el("linearGradient", { id: id + name, x1: 0, y1: 0, x2: across ? 1 : 0, y2: across ? 0 : 1 }, defs);
		stops.forEach(([colour, strength, at], i) => el("stop", { offset: at ?? i / (stops.length - 1), "stop-color": colour, "stop-opacity": strength }, gradient));
	}
	fade("gold", look.gold.map((colour) => [colour, 1]));
	fade("dot", [[look.upper, 1], [look.glass[0], 1], [look.glass[1], 1]]);
	const gold = plain ? look.plain.gold : url("gold");
	const clips = [0, 1, 2].map((i) => el("path", {}, el("clipPath", { id: `${id}c${i}` }, defs)));

	/** The holes of the bodies: the water shows through them, and the light on the letters ends at them. */
	const bodies = el("g", { id: `${id}bodies` }, defs), holes = [0, 1, 2].map(() => el("path", {}, bodies));
	if (plain) el("image", { href: plainLetters(look), ...BOX }, svg);
	else {
		const mask = (name, more) => { el("mask", { id: id + name, maskUnits: "userSpaceOnUse", ...AREA }, defs).innerHTML = `<rect ${SPAN} fill='#fff'/>${more}<use href='#${id}bodies' fill='#000'/>`; };
		mask("cover", letters("#000"));
		mask("rest", "");
		el("rect", { x: BOX.x - 24, y: BOX.y - 24, width: BOX.width + 48, height: BOX.height + 48, class: "logo-cover", mask: url("cover") }, svg);
		el("image", { href: shine(look), ...BOX }, el("g", { mask: url("rest") }, svg));
	}

	/** One body in one colour. In glass: the thin glass, the dense middle, and the light at its side, its top and its foot. */
	function body(seat, i, name, tone) {
		const group = el("g", {}, seat);
		if (plain) {
			const parts = [el("path", { fill: tone.plain[0] }, group)], sea = el("g", { fill: tone.plain[1], "clip-path": url(`c${i}`) }, svg);
			sea.innerHTML = SEA;
			return { groups: [group, sea], paint: (d) => put(parts[0], { d }) };
		}
		fade(`veil${name}`, tone.veil);
		fade(`dense${name}`, tone.middle ?? [[tone.dense, 0, 0], [tone.dense, tone.denseStrength * 0.9, 0.3], [tone.dense, tone.denseStrength * 0.9, 0.7], [tone.dense, 0, 1]], true);
		const parts = [el("path", { fill: url(`veil${name}`) }, group), el("path", { fill: url(`dense${name}`) }, group)];
		const inside = el("g", { "clip-path": url(`c${i}`) }, group), { side = 0.5, over = 0.92, under = 0.8 } = tone;
		const rims = [[side, tone.upper, 0.034, 0], [over, tone.upper, 0, 0.063], [under, tone.lower, 0, -0.058]].filter(([strength]) => strength > 0)
			.map(([opacity, fill, x, y]) => el("path", { fill, opacity, "fill-rule": "evenodd", transform: `translate(${x} ${y})` }, inside));
		return { groups: [group], paint(d) {
			for (const part of parts) put(part, { d });
			for (const rim of rims) put(rim, { d: RIM + d });
		} };
	}
	/** Puts the shape and the place of a body everywhere it is needed at once. */
	function stand(i, x, d, pose, tones) {
		const whole = `${seatOf(x)} ${pose}`;
		put(holes[i], { d, transform: whole });
		// In glass the light is cut in the body's own space, in the low-spec logo the sea in the letters'.
		put(clips[i], plain ? { d, transform: whole } : { d });
		for (const tone of tones) {
			put(tone.groups[0], { transform: pose });
			tone.paint(d);
		}
	}
	/** A bolt with the light on its upper edge. */
	function spark(parent, name) {
		const group = el("g", {}, parent), clip = el("path", {}, el("clipPath", { id: id + name }, defs)), whole = el("path", { fill: gold }, group);
		const light = plain ? null : el("path", { fill: look.spark, opacity: 0.85, "fill-rule": "evenodd", transform: "translate(0 .12)" }, el("g", { "clip-path": url(name) }, group));
		return { group, draw(d, attributes) {
			for (const part of [clip, whole]) put(part, { d });
			if (light) put(light, { d: RIM + d });
			put(group, attributes);
		} };
	}

	const seat = el("g", { transform: seatOf(ZIG_X) }, svg);
	const marks = TRACE.map((length, i) => ({ length, path: line(look.gold[1], F(0.085 + 0.012 * i), seat) }));
	const waves = [0, 1, 2].map(() => line(look.gold[1], 0.075, seat));
	const behind = plain ? null : el("g", {}, seat);
	const zigBody = body(seat, 0, "z", plain ? { plain: look.plain.zig } : look.zig);
	const front = plain ? el("g", { transform: seatOf(ZIG_X) }, svg) : seat, face = el("g", {}, front), { ink } = look.zig;
	const eyes = [0, 1].map(() => ({ ring: el("ellipse", { fill: ink }, face), light: el("ellipse", { fill: "#fff" }, face), line: line(ink, 0.075, face) }));
	const mouth = line(ink, 0.058, face), bolt = spark(behind ?? front, "bolt");

	/** A mini has two layers: asleep it is of the letters' glass, and its own colour rises over that from its feet. */
	const asleep = plain ? { plain: look.plain.mini } : {
		veil: [0.3, 0.62, 0.4, 0.08, 0].map((strength) => [look.core[0], strength]), middle: [[look.core[0], 0, 0], [look.core[1], 0.42, 0.5], [look.core[0], 0, 1]],
		upper: look.upper, lower: look.lower, side: 0, over: 0.85, under: 0.75,
	};
	const minis = MINI_X.map((x, k) => {
		const i = k + 1, place = el("g", { transform: seatOf(x) }, svg), sleeping = body(place, i, `s${i}`, asleep), awake = body(place, i, `a${i}`, look.minis[k]);
		const level = el("rect", { x: -1, width: 2, height: 4 }, el("clipPath", { id: `${id}level${i}` }, defs));
		if (!plain) put(awake.groups[0], { "clip-path": url(`level${i}`) });
		const head = el("g", {}, plain ? el("g", { transform: seatOf(x) }, svg) : place);
		return {
			i, k, x, sleeping, awake, level, head, away: (x - ZIG_X) / UNIT,
			eyes: [-1, 1].map((side) => el("ellipse", { cx: F(side * SLIM * 0.47), cy: F(EYE_Y), rx: F(SLIM * 0.27) }, head)),
			dot: el("path", { fill: plain ? look.plain.top[0] : url("dot") }, head), bolt: spark(head, `b${i}`), flying: spark(front, `f${i}`),
		};
	});

	function paintMini(mini, { state, q }, awake, calm) {
		const { k } = mini, since = q - throwAt(k), hand = state === "hand";
		const up = hand && !calm && since > THROW_S ? -0.09 * Math.max(0, Math.sin(q * 5 + k * 2.1)) - 0.22 * hop(since - THROW_S, 0.34) : 0;
		const pose = `translate(0 ${F(up)})`, rise = mix(1.05, TOP - 0.1, cap(awake * 1.04));
		stand(mini.i, mini.x, MINI_BODY, pose, [mini.sleeping, mini.awake]);
		put(mini.level, { y: F(rise) });
		for (const group of mini.awake.groups) put(group, { opacity: awake > 0.01 ? 1 : 0 });
		put(mini.head, { transform: pose });
		const lid = state === "rest" ? 0.16 : mix(0.88, 1.12, awake);
		for (const eye of mini.eyes) put(eye, { ry: F(SLIM * 0.34 * lid), fill: rise < EYE_Y ? C.night : look.light });
		// The dot of the i becomes a bolt.
		const round = 1 - awake, d = boltShape(round), place = at(0.02, mix(TOP - SLIM * 2.05, TOP - 0.39, round), mix(SLIM * 1.32, 0.34, round));
		put(mini.dot, { d, transform: place, opacity: round > 0.04 ? 1 : 0 });
		mini.bolt.draw(d, { transform: place, opacity: F(cap(awake * 2.4)) });
		const t = since / THROW_S, flies = hand && !calm && t > 0 && t < 1;
		mini.flying.draw(boltShape(), flies ? { opacity: 1, transform: at(mix(BASE.bx, mini.away, t), mix(BASE.by, TOP - SLIM * 2, t) - (0.45 + 0.05 * mini.away) * 4 * t * (1 - t), 0.36, t * 360) } : { opacity: 0 });
	}

	return function paint(zig, calm) {
		const { v, q, state, gaze } = zig, pose = `translate(0 ${F(v.dy)}) rotate(${F(v.rot)} 0 ${F(v.bot)})`;
		stand(0, ZIG_X, bodyShape(v), pose, [zigBody]);
		put(face, { transform: pose });
		eyesOf(v, gaze, calm ? v.open : lids(v.open, zig.blink)).forEach((eye, i) => { for (const part in eye) put(eyes[i][part], eye[part]); });
		put(mouth, { d: mouthOf(v, gaze, q) });
		bolt.draw(boltShape(cap(v.bm)), { transform: at(v.bx, v.by, v.bk, v.br), opacity: v.bk < 0.02 ? 0 : 1 });
		for (const { length, path } of marks) put(path, state === "work" ? traceOf(length, q, calm) : { opacity: 0 });
		waves.forEach((path, i) => {
			if (state === "listen") {
				const { d, strength } = voiceWave(i, v, q, calm, HEARD);
				put(path, { d, opacity: F(0.95 * strength), "stroke-width": 0.075 });
			} else if (state === "call") put(path, { ...callWave(i, q, calm), "stroke-width": 0.045 });
			else put(path, { opacity: 0 });
		});
		for (const mini of minis) paintMini(mini, zig, zig.crew[mini.k].awake, calm);
	};
}

/** The states that come to rest, and the seconds after which they have. A waiting Zig still blinks. */
const RESTS = new Set(["wait", "rest", "done"]);
const SETTLED_S = 1.6;

/** The poses and the motion of the logo. Nobody sees this figure: the glass is drawn from its pose. */
const motionOf = (state) => new Zig(el("g"), state, { minis: MINI_X.map((x) => ({ x: (x - ZIG_X) / UNIT, hw: SLIM, top: TOP, color: C.zig })), tight: true, loud: true, follows: false });

function crewOf(look, plain) {
	const svg = el("svg", { viewBox: Object.values(BOX).join(" "), class: "logo-crew" });
	return { svg, paint: drawFigures(svg, look, plain) };
}
function frameOf(doc) {
	const art = doc.createElement("span");
	art.className = "logo-liquid";
	art.style.height = `${F(BOX.height * SCALE)}px`;
	return art;
}
async function decoded(win, addresses) {
	await Promise.all(addresses.map((address) => Object.assign(new win.Image(), { src: address }).decode()));
}

/** The high-spec logo. */
export function drawLiquid(doc, { win, dark, state, random, now }) {
	const art = frameOf(doc), zig = motionOf(state), theme = dark ? "dark" : "light";
	let paint = null;
	/** Draws everything in the colours of the day. The pose is `zig`'s own, so the logo goes on in its state. */
	function wear(weekendLook) {
		const look = (weekendLook ? WEEKEND_LOOKS : LOOKS)[theme], under = doc.createElement("span"), crew = crewOf(look, false);
		under.className = "logo-glass";
		under.style.setProperty("--logo-glass", `url("${glass(look)}")`);
		under.style.setProperty("--down", `${F(WATER_TOP * SCALE)}px`);
		under.append(...water(doc, look.mode, { across: 9.4 * SCALE, down: 9.2 * SCALE, strength: (wave) => (wave.back ? look.middle : look.outer) }, random));
		paint = crew.paint;
		paint(zig, calm);
		art.replaceChildren(under, crew.svg);
		return look;
	}
	let calm = true;
	const look = wear(isWeekend(now()));
	const ends = [followWeekend({ show: wear, win, now }), runWater(art)];
	return {
		el: art,
		fps: FPS,
		ready: decoded(win, [glass(look), shine(look)]),
		get idle() {
			if (!RESTS.has(zig.state) || zig.q < SETTLED_S) return 0;
			return zig.state === "wait" ? Math.max(0, zig.blink - BLINK_S) : Infinity;
		},
		set: (next) => zig.set(next),
		step(dt) {
			calm = false;
			zig.move(dt);
			paint(zig, false);
		},
		settle() {
			calm = true;
			zig.settle();
			paint(zig, true);
		},
		remove() { for (const end of ends) end(); },
	};
}

/** The low-spec logo: one still picture for each state. */
export function drawPlain(doc, { win, dark, state }) {
	const art = frameOf(doc), zig = motionOf(state), look = LOOKS[dark ? "dark" : "light"], { svg, paint } = crewOf(look, true);
	const settle = () => { zig.settle(); paint(zig, true); };
	settle();
	art.append(svg);
	return { el: art, fps: FPS, ready: decoded(win, [plainLetters(look)]), idle: Infinity, set: (next) => zig.set(next), step: settle, settle, remove() {} };
}
