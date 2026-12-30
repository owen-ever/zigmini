// Zig and the minis of the brand (BI): their shapes, the pose of every state and the motion between two poses. The work status
// drawing (web/workstatus-zig.js) and the logo (web/logo.js) both draw them from here, so a state looks the same wherever it shows.
// This file has no clock: a drawing calls draw(dt) as often as it needs. One BI unit is half of Zig's height; Zig stands on y = 1.
// The app has the same numbers (ui/ZigFigure.kt).

const NS = "http://www.w3.org/2000/svg";
export const C = Object.freeze({ zig: "#A99CFF", bolt: "#FFD02E", night: "#1E1838", day: "#F2EFFF", boltDay: "#F5B700" });
/** The two colours of the logo's minis. */
export const MINI = Object.freeze(["#4FD18B", "#4FB8FF"]);

export const mix = (a, b, t) => a + (b - a) * t;
export const cap = (x, low = 0, high = 1) => Math.max(low, Math.min(high, x));
/** A number as a drawing writes it. */
export const F = (x) => +x.toFixed(3);
const channels = (colour) => [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
export function tint(a, b, t) {
	const to = channels(b);
	return `rgb(${channels(a).map((value, i) => Math.round(mix(value, to[i], t)))})`;
}

export function el(name, attributes = {}, parent = null) {
	const node = document.createElementNS(NS, name);
	for (const key in attributes) node.setAttribute(key, attributes[key]);
	parent?.append(node);
	return node;
}
/** Writes only what changed: a figure that stands still costs the browser nothing. */
export function put(node, attributes) {
	for (const key in attributes) {
		const value = String(attributes[key]);
		if (node.getAttribute(key) !== value) node.setAttribute(key, value);
	}
}

/** One construction for the body, the bolt and every letter: straight lines between points [x, y, radius of the corner]. */
export function shape(points) {
	let d = "";
	const n = points.length;
	points.forEach((b, i) => {
		const a = points[(i + n - 1) % n], c = points[(i + 1) % n];
		const u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]], lu = Math.hypot(...u), lv = Math.hypot(...v);
		const half = Math.acos(cap((u[0] * v[0] + u[1] * v[1]) / lu / lv, -1, 1)) / 2, most = Math.min(lu, lv) * 0.5;
		let r = b[2] || 0, t = r / Math.tan(half);
		if (t > most) { t = most; r = t * Math.tan(half); }
		d += `${i ? "L" : "M"}${F(b[0] + u[0] / lu * t)} ${F(b[1] + u[1] / lu * t)}`;
		if (r > 0.001) d += `A${F(r)} ${F(r)} 0 0 ${u[0] * v[1] - u[1] * v[0] < 0 ? 1 : 0} ${F(b[0] + v[0] / lv * t)} ${F(b[1] + v[1] / lv * t)}`;
	});
	return `${d}Z`;
}
const BOLT = [[0.42, -1], [-0.66, 0.2], [-0.05, 0.2], [-0.42, 1], [0.66, -0.2], [0.05, -0.2]];
const DOT = [-90, -150, -210, -270, -330, -390].map((angle) => [0.66 * Math.cos(angle * Math.PI / 180), 0.66 * Math.sin(angle * Math.PI / 180)]);
/** The bolt; `round` turns it into the dot of an i or of the exclamation mark. */
export const boltShape = (round = 0) => shape(BOLT.map(([x, y], i) => [mix(x, DOT[i][0], round), mix(y, DOT[i][1], round), mix(0.14, 0.5716, round)]));
/** The two halves of a broken bolt. */
const HALVES = [
	shape([[0.42, -1, 0.14], [-0.66, 0.2, 0.14], [-0.05, 0.2, 0.03], [0.05, -0.2, 0.03]]),
	shape([[-0.42, 1, 0.14], [0.66, -0.2, 0.14], [0.05, -0.2, 0.03], [-0.05, 0.2, 0.03]]),
];
export const bodyShape = (v) => shape([[-v.wt + v.lean, v.top + v.sl, 0.3], [v.wt + v.lean, v.top - v.sl, 0.3], [v.wb, v.bot, 0.27], [-v.wb, v.bot, 0.27]]);
export const at = (x, y, scale, turn = 0) => `translate(${F(x)} ${F(y)}) rotate(${F(turn)}) scale(${F(Math.max(scale, 0.0001))})`;

/**
 * Standing and waiting. Body: wt, wb the half width at the top and the bottom, top, bot, sl the slope of the head, lean, rot, dy.
 * Face: eye the height of the eyes, open, happy, gx and gy where Zig looks, mw and md the mouth, mz the mouth as a zigzag, fs its size.
 * Bolt: bx, by, bk its size, br its turn, bm how round, bs how broken. gray: the colour is gone.
 */
export const BASE = Object.freeze({
	wt: 0.53, wb: 0.53, top: -0.5, bot: 1, sl: 0.085, lean: 0, rot: 0, dy: 0, eye: 0.16, open: 1, happy: 0, gx: 0, gy: 0,
	mw: 0.112, md: 0.072, mz: 0, bx: 0.05, by: -1.06, bk: 0.42, br: 0, bm: 0, bs: 0, gray: 0, fs: 1,
});
/** What moves like on a spring. The rest glides, the bolt faster than the face. */
const SPRING = new Set(["wt", "wb", "top", "bot", "dy", "eye", "sl"]);
const BOLT_WAY = new Set(["bx", "by", "br"]);

/** While Zig works the bolt darts zig, zag, zig, zag and drops: its trace is the letter z. A beat is one dart, in seconds. */
const ZIGZAG = [[-0.44, -0.88], [0.5, -1], [-0.4, -1.36], [0.46, -1.54]];
const BEAT = 0.34, ROUND = BEAT * 5, STILL_AT = BEAT * 3.2;
function dart(t) {
	const beats = ((t % ROUND) + ROUND) % ROUND / BEAT, i = Math.floor(beats), e = beats - i;
	const k = e < 0.5 ? 4 * e ** 3 : 1 - (2 - 2 * e) ** 3 / 2;
	if (i === 3) return ZIGZAG[3];
	const from = ZIGZAG[Math.min(i, 3)], to = ZIGZAG[i === 4 ? 0 : i + 1];
	return [mix(from[0], to[0], k), mix(from[1], to[1], k)];
}
export const hop = (q, length) => (q > 0 && q < length ? 4 * (q / length) * (1 - q / length) : 0);
/** How far the mouth of a speaking Zig is open. */
const voice = (q) => Math.abs(Math.sin(q * 5.2) * Math.cos(q * 1.9));

/**
 * The states. `pose(q, calm)` is what differs from BASE after q seconds; `calm` is the one still pose of the state. `tight` holds
 * for a figure with others close beside it (the logo, a mini). `loud` is a talk that reads at the size of the logo. In a state with
 * `you` Zig looks at the pointer.
 */
const STATE = {
	wait: { pose: () => ({}) },
	rest: { pose: (q, calm) => ({ open: 0, bx: 0.02, by: -0.735, br: 48, bk: 0.36, md: 0.05, mw: 0.095, top: -0.47 + (calm ? 0 : 0.018 * Math.sin(q * 1.6)) }) },
	listen: { you: true, tight: { bx: 0.56, by: -0.98, br: 30, lean: 0.03, rot: 2 }, pose: () => ({ bx: 0.98, by: 0.1, br: -14, bk: 0.4, open: 1.16, lean: 0.07, rot: 4, md: 0.035, mw: 0.07 }) },
	work: { pose: (q, calm) => { const [x, y] = dart(calm ? STILL_AT : q); return { bx: x, by: y, br: x * 26, bk: 0.34, gx: x * 0.13, gy: -0.055, lean: x * 0.05, md: 0.06, mw: 0.1 }; } },
	hand: { tight: { gx: 0.08, gy: -0.01, rot: 2 }, pose: (q, calm) => { const s = calm ? 1 : Math.sin(q * 1.35 + 1.2); return { bk: 0, by: -1.3, gx: 0.075 * cap(s * 2.4, -1, 1), gy: 0.035, rot: 2 * cap(s * 2, -1, 1) }; } },
	call: { you: true, pose: (q, calm) => ({ wt: 0.66, wb: 0.37, sl: 0, top: -1.3, bot: 0.36, eye: -0.68, by: 0.8, bx: 0, bk: 0.47, bm: 1, open: 1.12, md: 0.085, mw: 0.125, dy: calm ? 0 : -0.1 * hop(q % 1.9, 0.42) }) },
	talk: {
		you: true,
		pose: (q, calm) => { const a = calm ? 0.8 : voice(q); return { mz: 1, md: 0.06 + 0.11 * a, mw: 0.16, by: -1.02 - 0.22 * a, br: 10 * Math.sin(q * 5.2) }; },
		loud: (q) => { const a = voice(q); return { md: 0.1 + 0.19 * a, mw: 0.21, top: -0.48 - 0.1 * a, by: -1.04 - 0.42 * a, br: 20 * Math.sin(q * 5.2), bk: 0.46 }; },
	},
	done: { pose: (q, calm) => ({ happy: 1, dy: calm ? 0 : -0.42 * hop(q - 0.08, 0.52), by: -1.06 - (calm ? 0.16 : 0.55 * hop(q - 0.05, 0.95)), br: calm ? 0 : 360 * cap((q - 0.05) / 0.95), md: 0.105, mw: 0.155 }) },
	hurt: { pose: () => ({ bs: 1, by: -0.98, bx: 0.02, gx: 0.02, gy: -0.075, open: 0.92, md: -0.06, mw: 0.11, top: -0.42, sl: 0.03 }) },
	lost: { tight: { bx: 0.1, by: 1.3, br: 50 }, pose: () => ({ gray: 1, bx: 1.02, by: 0.8, br: 50, bk: 0.37, gx: 0.07, gy: 0.055, open: 0.8, md: -0.035, mw: 0.09, sl: 0.02, top: -0.44, rot: 2 }) },
};
/** The second of a state at which its still pose is taken: every movement that happens once is over. */
const SETTLED = 9;

/** The whole pose of a state after q seconds. */
export function poseOf(state, q, { calm = false, tight = false, loud = false, base = null } = {}) {
	const S = STATE[state];
	return { ...BASE, ...base, ...S.pose(calm ? SETTLED : q, calm), ...(tight && S.tight), ...(loud && S.loud?.(calm ? SETTLED : q)) };
}

/** Moves the pose `v` towards `to`; `speed` holds what is on a spring, `q` is the time in the state: a bolt starts gently. */
export function approach(v, speed, to, q, dt) {
	const glide = 1 - Math.exp(-dt * 9), dash = 1 - Math.exp(-dt * (10 + Math.min(70, q * 120)));
	for (const n in BASE) {
		if (SPRING.has(n)) {
			speed[n] = (speed[n] || 0) + ((to[n] - v[n]) * 190 - (speed[n] || 0) * 17) * dt;
			v[n] += speed[n] * dt;
		} else v[n] += (to[n] - v[n]) * (BOLT_WAY.has(n) ? dash : glide);
	}
}

/** The seconds until the next blink, and how far open the eyes are while one passes. */
export const BLINK_S = 0.15;
export const nextBlink = () => (Math.random() < 0.18 ? 0.32 : 2.8 + Math.random() * 3.6);
export const lids = (open, blink) => (open > 0.3 && blink < BLINK_S ? open * (Math.abs(blink - BLINK_S / 2) / (BLINK_S / 2) * 0.92 + 0.08) : open);

const middle = (v) => v.lean * cap((1 - v.eye) / 1.5);
/** The two eyes: a ring, the light in it where Zig looks, and a line for a closed or a smiling eye. */
export function eyesOf(v, [gx, gy], open) {
	const lid = v.happy > 0.5 ? 0 : open, r = 0.148 * v.fs, light = 0.06 * v.fs;
	return [-1, 1].map((side) => {
		const x = middle(v) + side * 0.282 * v.fs + gx * 0.55, y = v.eye + gy * 0.55;
		return {
			ring: { cx: F(x), cy: F(y), rx: F(r * (1 + 0.06 * (open - 1))), ry: F(Math.max(0.001, r * lid)), opacity: lid > 0.1 ? 1 : 0 },
			light: { cx: F(x + gx * 0.85), cy: F(y + gy * 0.85 * Math.min(1, lid)), rx: F(light), ry: F(Math.min(light, Math.max(0.001, r * lid * 0.55))), opacity: lid > 0.16 ? 1 : 0 },
			line: {
				d: v.happy > 0.5 ? `M${F(x - 0.12)} ${F(y + 0.05)}Q${F(x)} ${F(y - 0.16)} ${F(x + 0.12)} ${F(y + 0.05)}` : `M${F(x - 0.11)} ${F(y + 0.02)}Q${F(x)} ${F(y + 0.1)} ${F(x + 0.11)} ${F(y + 0.02)}`,
				opacity: lid > 0.1 ? 0 : 1,
			},
		};
	});
}
/** The mouth is always a w: round when Zig is quiet, a zigzag when it speaks, upside down when something is wrong. */
export function mouthOf(v, [gx, gy], q) {
	const f = v.fs, x = middle(v) + gx * 0.5, y = v.eye + 0.15 * f + gy * 0.5 + (v.md < 0 ? -v.md * f : 0);
	let d = "";
	for (let i = 0; i <= 36; i++) {
		const a = Math.PI * (i % 18) / 18, last = i === 36, along = last ? 1 : (i < 18 ? 0 : 1) - (1 + Math.cos(a)) / 2, round = last ? 0 : Math.sin(a);
		const t = (along + 1) * 1.5, k = Math.min(2, Math.floor(t)), saw = (1 - Math.abs((t - k) * 2 - 1)) * (0.62 + 0.38 * Math.sin(q * 11 + k * 2.2));
		d += `${i ? "L" : "M"}${F(x + along * v.mw * f)} ${F(y + mix(round, saw, v.mz) * v.md * f)}`;
	}
	return d;
}
/** The four strokes of the trace of a working bolt, the longest first. */
export const TRACE = Object.freeze([30, 21, 13, 7]);
export function traceOf(length, q, calm, strength = 0.26) {
	const t = calm ? STILL_AT : q, from = Math.floor(t / ROUND) * ROUND;
	let d = "";
	for (let i = 0; i <= length; i++) {
		const [x, y] = dart(Math.max(from, Math.min(t, from + BEAT * 3) - i * (calm ? 0.036 : 0.024)));
		d += `${i ? "L" : "M"}${F(x)} ${F(y)}`;
	}
	return { d, opacity: calm || q > 0.1 ? F(strength * cap(1 - (t - from - BEAT * 3.6) / (BEAT * 1.2))) : 0 };
}
/** The three waves: a voice that reaches the bolt, or the rings around the dot of the exclamation mark that calls. */
const travel = (i, q, speed) => (q * speed + i / 3) % 1;
export function voiceWave(i, v, q, calm, reach = (z) => 0.34 + z * 0.5) {
	const z = calm ? i / 3 : 1 - travel(i, q, 0.75), a = reach(z);
	return { d: `M${F(v.bx + a * 0.72)} ${F(v.by - a * 0.72)}A${F(a)} ${F(a)} 0 0 1 ${F(v.bx + a * 0.72)} ${F(v.by + a * 0.72)}`, strength: Math.sin(Math.PI * cap(1 - z * 0.92)) };
}
export function callWave(i, q, calm) {
	const z = calm ? 0.3 + i * 0.3 : travel(i, q, 0.55), a = 0.3 + z * 0.46, across = `A${F(a)} ${F(a * 0.52)} 0 1 0`;
	return { d: `M${F(-a)} .80${across} ${F(a)} .80${across} ${F(-a)} .80`, opacity: calm || q > 0.25 ? F(0.7 * (1 - z)) : 0 };
}

/** A bolt that Zig throws to the mini number i: when it leaves and how long it flies, in seconds of the state `hand`. */
export const throwAt = (i) => 0.12 + i * 0.16;
export const THROW_S = 0.34;

let pointer = null;
/** Zig looks at the pointer while it listens, speaks or asks. A page calls this once. */
export function followPointer() {
	addEventListener("pointermove", (ev) => { pointer = [ev.clientX, ev.clientY]; }, { passive: true });
	document.addEventListener("pointerleave", () => { pointer = null; });
}
/** Where a figure drawn in `node` looks in this state, or null where the pose says it. */
export function gazeAt(node, state) {
	if (!pointer || !STATE[state].you) return null;
	const box = node.getBoundingClientRect(), dx = pointer[0] - box.left - box.width / 2, dy = pointer[1] - box.top - box.height * 0.5;
	const far = Math.hypot(dx, dy) || 1, n = Math.min(1, far / 240);
	return [dx / far * 0.085 * n, dy / far * 0.065 * n];
}

const line = (stroke, width) => ({ fill: "none", stroke, "stroke-width": width, "stroke-linecap": "round", "stroke-linejoin": "round" });

/**
 * The longest step of a figure at once: a picture 24 or 30 times a second takes two, as the approved drawing does. A spring that takes
 * 0.09 s or more in one step is thrown out instead of pulled in, and a quiet drawing changes every 0.1 s.
 */
const STEP_S = 0.025;

/** The figure as a flat picture, drawn into an SVG node. */
export class Zig {
	/**
	 * `minis`: the small ones beside it, which take a bolt and wake up in the state `hand`: x, hw the half width, top, r the corner,
	 * color, and `grow` (out of the ground) or `ink` (the colour of a letter that wakes up). `skin`, `gold`, `ink`: colours. `tight`,
	 * `loud`, `base`: see poseOf. `mouth: false`: the face of a mini. `follows: false`: it never looks at the pointer. `calm`: still
	 * pictures only.
	 */
	constructor(into, state, { minis = [], skin = C.zig, gold = C.bolt, ink = C.night, tight = false, loud = false, base = null, mouth = true, follows = true, calm = false } = {}) {
		Object.assign(this, { into, skin, gold, tight, loud, base, follows, calm });
		const g = el("g", {}, into);
		this.marks = TRACE.map((length, i) => ({ length, path: el("path", { ...line(gold, F(0.085 + 0.012 * i)), opacity: 0 }, g) }));
		this.waves = [0, 1, 2].map(() => el("path", { ...line(gold, 0.055), opacity: 0 }, g));
		this.crew = minis.map((mini) => this.#mini(mini, g));
		const back = el("g", {}, g);
		this.me = el("g", {}, g);
		this.body = el("path", {}, this.me);
		this.eyes = [0, 1].map(() => ({ ring: el("ellipse", { fill: ink }, this.me), light: el("ellipse", { fill: "#fff" }, this.me), line: el("path", line(ink, 0.07), this.me) }));
		this.mouth = mouth ? el("path", line(ink, F(0.058 * (base?.fs ?? 1))), this.me) : null;
		this.bolt = el("path", {}, back);
		this.halves = HALVES.map((d) => el("path", { d, opacity: 0 }, back));
		this.speed = {};
		this.gaze = [0, 0];
		this.blink = 1.5 + Math.random() * 4;
		this.state = state;
		this.settle();
	}

	#mini(mini, g) {
		const { hw, top, r = hw * 0.5, color } = mini, seat = el("g", {}, g);
		const body = el("path", { d: shape([[-hw, top + hw * 0.16, hw * 0.5], [hw, top - hw * 0.16, hw * 0.5], [hw, 1, r], [-hw, 1, r]]) }, seat);
		const eyes = [-1, 1].map((side) => el("ellipse", { fill: C.night, cx: F(side * hw * 0.46), cy: F(top + hw * 1.45), rx: F(hw * 0.24) }, seat));
		return { ...mini, color, seat, body, eyes, dot: el("path", {}, seat), flying: el("path", { fill: this.gold, d: boltShape(), opacity: 0 }, g), awake: 0 };
	}

	set(state) {
		if (this.state === state) return;
		this.state = state;
		this.q = 0;
	}

	/** Takes the still pose of its state at once. */
	settle() {
		this.v = poseOf(this.state, SETTLED, { ...this, calm: true });
		this.speed = {};
		this.q = SETTLED;
		this.gaze = [this.v.gx, this.v.gy];
		for (const mini of this.crew) mini.awake = this.state === "hand" ? 1 : 0;
		this.#paint(true);
	}

	/** One picture, dt seconds after the last one. */
	draw(dt) {
		if (this.calm) return this.settle();
		this.move(dt);
		this.#paint(false);
	}

	/** The pose dt seconds later, for a drawing that shows it in its own way. */
	move(dt) {
		const steps = Math.max(1, Math.ceil(dt / STEP_S));
		for (let i = 0; i < steps; i++) this.#move(dt / steps);
	}

	#move(dt) {
		this.q += dt;
		const v = this.v;
		approach(v, this.speed, poseOf(this.state, this.q, this), this.q, dt);
		const [gx, gy] = (this.follows && gazeAt(this.into, this.state)) || [v.gx, v.gy], turn = 1 - Math.exp(-dt * 11);
		this.gaze = [mix(this.gaze[0], gx, turn), mix(this.gaze[1], gy, turn)];
		this.blink -= dt;
		if (this.blink < 0) this.blink = nextBlink();
		this.crew.forEach((mini, i) => {
			const hit = this.state === "hand" && this.q > throwAt(i) + THROW_S;
			mini.awake = mix(mini.awake, hit ? 1 : 0, 1 - Math.exp(-dt * (hit ? 13 : 8)));
		});
	}

	#paint(calm) {
		const { v, q, state } = this, skin = tint(this.skin, "#ACA9BD", v.gray), gold = tint(this.gold, "#9C9EB0", v.gray);
		put(this.body, { d: bodyShape(v), fill: skin });
		put(this.me, { transform: `translate(0 ${F(v.dy)}) rotate(${F(v.rot)} 0 ${F(v.bot)})` });
		eyesOf(v, this.gaze, calm ? v.open : lids(v.open, this.blink)).forEach((eye, i) => { for (const part in eye) put(this.eyes[i][part], eye[part]); });
		if (this.mouth) put(this.mouth, { d: mouthOf(v, this.gaze, q) });

		const broken = v.bs > 0.5;
		put(this.bolt, { d: boltShape(cap(v.bm)), transform: at(v.bx, v.by, v.bk, v.br), fill: gold, opacity: broken || v.bk < 0.02 ? 0 : 1 });
		// The lower half of a broken bolt flickers.
		const flicker = !calm && Math.sin(q * 31) * Math.sin(q * 7.3) > 0.55 ? 0.45 : 0;
		this.halves.forEach((half, i) => {
			const side = i ? -1 : 1;
			put(half, broken ? { fill: gold, opacity: i ? 1 - flicker : 1, transform: at(v.bx + side * 0.16 * v.bs, v.by - side * 0.11 * v.bs, 0.46, side * 13 * v.bs) } : { opacity: 0 });
		});
		for (const { length, path } of this.marks) put(path, state === "work" ? traceOf(length, q, calm) : { opacity: 0 });
		this.waves.forEach((path, i) => {
			if (state === "listen") {
				const { d, strength } = voiceWave(i, v, q, calm);
				put(path, { d, opacity: F(0.85 * strength), "stroke-width": 0.06 });
			} else if (state === "call") put(path, { ...callWave(i, q, calm), "stroke-width": 0.045 });
			else put(path, { opacity: 0 });
		});
		this.crew.forEach((mini, i) => this.#paintMini(mini, i, calm));
	}

	/** A mini takes the bolt Zig throws, wakes up and bobs. */
	#paintMini(mini, i, calm) {
		const { hw, top, x, awake, ink, grow } = mini, since = this.q - throwAt(i), hand = this.state === "hand";
		const up = hand && !calm && since > THROW_S ? -0.05 * Math.max(0, Math.sin(this.q * 5 + i * 2.1)) - 0.22 * hop(since - THROW_S, 0.34) : 0;
		put(mini.seat, { transform: `translate(${x} ${F(up)}) translate(0 1) scale(${F(Math.max(grow ? awake : 1, 0.0001))}) translate(0 -1)`, opacity: grow && awake < 0.02 ? 0 : 1 });
		put(mini.body, { fill: ink ? tint(ink, mini.color, awake) : mini.color });
		for (const eye of mini.eyes) put(eye, { ry: F(hw * 0.29 * cap(awake * 1.6 - 0.6)), opacity: awake > 0.4 ? 1 : 0 });
		put(mini.dot, {
			d: boltShape(ink ? 1 - awake : 0), fill: ink ? tint(ink, this.gold, awake) : this.gold,
			transform: at(0.02, top - hw * (ink ? 2.05 : 1.95), mix(ink ? hw * 1.36 : 0.001, hw * 1.32, awake)),
		});
		const k = since / THROW_S, flies = hand && !calm && k > 0 && k < 1;
		put(mini.flying, flies ? { opacity: 1, transform: at(mix(BASE.bx, x, k), mix(BASE.by, top - hw * 2, k) - (0.45 + 0.05 * Math.abs(x)) * 4 * k * (1 - k), 0.36, k * 360 * Math.sign(x)) } : { opacity: 0 });
	}
}
