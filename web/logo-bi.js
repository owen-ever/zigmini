// The basic logo: the brand's wordmark (BI). Its first i is Zig, who shows the state, and its other two are the minis, which wake up in
// green and blue while works run. The letters are built like the figures of web/zig.js, in the same units.
import { BLINK_S, C, el, F, MINI, shape, Zig } from "./zig.js";

/** The stroke of the letters, their top, the space between them, and their corners: small, outer and inner. */
const STROKE = 0.36, TOP = -0.5, GAP = 0.235;
const SMALL = 0.05, OUTER = 0.52, INNER = 0.22, NOTCH = 0.14;
const LOW = 1 - STROKE, HIGH = TOP + STROKE, TAIL = 1.62;
const WIDTH = Object.freeze({ z: 1.16, zig: 1.06, g: 1.22, m: 1.84, i: STROKE, n: 1.16 });

/** The letters that never move as one path, the middles of Zig and of the two minis, and where the word ends. */
function word() {
	const contours = [];
	let x = 0;
	const letter = (width, ...parts) => {
		contours.push(...parts.map((points) => points.map(([a, b, r = SMALL]) => [a + x, b, r])));
		x += width + GAP;
	};
	const stem = (width) => {
		x += width + GAP;
		return x - GAP - width / 2;
	};
	letter(WIDTH.z, [[0, TOP], [WIDTH.z, TOP], [WIDTH.z, TOP + 0.35], [0.54, LOW], [WIDTH.z, LOW], [WIDTH.z, 1], [0, 1], [0, 0.65], [0.62, HIGH], [0, HIGH]]);
	const zig = stem(WIDTH.zig), g = WIDTH.g, tail = TAIL - STROKE * 0.94;
	letter(g, [[0, TOP, OUTER], [g, TOP], [g, TAIL, OUTER], [0.1, TAIL], [0.1, tail], [g - STROKE, tail, INNER], [g - STROKE, 1, 0], [0, 1, OUTER]],
		[[STROKE, HIGH, INNER], [STROKE, LOW, INNER], [g - STROKE, LOW, INNER], [g - STROKE, HIGH, INNER]]);
	const m = WIDTH.m, middle = m / 2, half = STROKE / 2;
	letter(m, [[0, 1], [0, TOP], [m, TOP, OUTER], [m, 1], [m - STROKE, 1], [m - STROKE, HIGH, INNER], [middle + half, HIGH, NOTCH], [middle + half, 1], [middle - half, 1], [middle - half, HIGH, INNER], [STROKE, HIGH, NOTCH], [STROKE, 1]]);
	const first = stem(WIDTH.i), n = WIDTH.n;
	letter(n, [[0, 1], [0, TOP], [n, TOP, OUTER], [n, 1], [n - STROKE, 1], [n - STROKE, HIGH, INNER], [STROKE, HIGH, NOTCH], [STROKE, 1]]);
	const second = stem(WIDTH.i);
	return { letters: contours.map(shape).join(""), zig, minis: [first, second], end: x - GAP };
}
const WORD = word();
/** The space of the drawing: above the letters the bolt, below them the tail of the g. */
const BOX = `-0.02 -1.52 ${F(WORD.end + 0.04)} 3.16`;

/** The states that come to rest, and the seconds after which they have. A waiting Zig still blinks. */
const RESTS = new Set(["wait", "rest", "done"]);
const SETTLED_S = 1.6;

export function drawBi({ dark, state }) {
	const ink = dark ? C.day : C.night;
	const svg = el("svg", { viewBox: BOX });
	el("path", { d: WORD.letters, fill: ink, "fill-rule": "evenodd" }, svg);
	const minis = WORD.minis.map((x, i) => ({ x: F(x - WORD.zig), hw: STROKE / 2, top: TOP, r: SMALL, ink, color: MINI[i] }));
	const zig = new Zig(el("g", { transform: `translate(${F(WORD.zig)} 0)` }, svg), state, { minis, gold: dark ? C.bolt : C.boltDay, tight: true, loud: true });
	return {
		el: svg,
		fps: 30,
		get idle() {
			if (!RESTS.has(zig.state) || zig.q < SETTLED_S) return 0;
			return zig.state === "wait" ? Math.max(0, zig.blink - BLINK_S) : Infinity;
		},
		set: (next) => zig.set(next),
		step: (dt) => zig.draw(dt),
		settle: () => zig.settle(),
		remove() {},
	};
}
