// The 작업 상태 hub as a WebGL particle formation (three.js, vendored): dots that gather into Zig and walk to the pose of each
// state, or, where the user chose a picture for the agent, into that picture; two orbit rings and a faint dust field around it. The SVG drawing above the canvas
// keeps every card, link, signal and control; this layer only replaces the hub's look and reacts to its signals.
//
// Power: the render loop runs only while the region is shown, the page is visible, the canvas is on screen and something
// moves (main is working, Zig takes another pose, a burst is fading or the first formation is gathering). Otherwise it draws one still frame and
// stops. prefers-reduced-motion draws still frames only. Without WebGL the caller keeps the SVG hub.

import { C, el, Zig } from "./zig.js";

const ICON_URL = "zigmini-profile.svg";
/** A custom icon's points come from the opaque pixels inside this circle, as the round avatar shows it. */
const CUSTOM_RADIUS = 0.48;
const ICON_SAMPLE = 200;
const MAX_POINTS = 3200;
const THREE_URL = "./vendor/three.points.min.js";
/** The dots walk this long from one pose to the next. */
const MORPH_S = 0.7;
const RING_POINTS = 640;
const DUST_POINTS = 170;
/** The figure's size as a multiple of the hub radius. */
const FIGURE = 2.5;
const FORM_S = 1.8;
const STEADY_FPS = 30;
const BURST_COLORS = { "ws-receive": [1, 0.81, 0.36], "ws-hear": [0.89, 0.91, 1], "ws-pulse": [0.64, 0.67, 1] };
const BURST_GAIN = { "ws-receive": 1, "ws-hear": 0.85, "ws-pulse": 0.55 };

/**
 * The dotted Zig: the still pose of a state, sampled into dots at even distances so that the gaps of the eyes and the mouth keep
 * their shape. It has the wide body and the big face of the brand's icon (`base`), and its face stands in the middle of the ring.
 * `unit`: one unit of web/zig.js in the drawing; the rest are the distances between dots, from an edge, and their sizes.
 */
const ZIG = Object.freeze({ unit: 58, base: { wt: 0.62, wb: 0.62, fs: 1.13, eye: 0.14 }, gap: 1.72, fineGap: 0.98, boltGap: 1.6, clear: 1, dot: 1.95, finer: 0.8 });
export const DOT_LIMIT = 2773;
/** The picture a pose is sampled from: the units of web/zig.js it shows, and its side in pixels. */
export const VIEW = { x: -1.8, y: -2.1, size: 3.6 }, RASTER = 1152;
const DOT = { body: 0, bolt: 1, light: 2 };

function posed(state) {
	const svg = el("svg", { width: RASTER, height: RASTER, viewBox: `${VIEW.x} ${VIEW.y} ${VIEW.size} ${VIEW.size}` });
	const zig = new Zig(svg, state, { base: ZIG.base, calm: true });
	// The dots take the colours of the parts; grey and faint lines are told by the shader and left out.
	zig.body.setAttribute("fill", C.zig);
	for (const part of [zig.bolt, ...zig.halves]) part.setAttribute("fill", C.bolt);
	for (const part of [...zig.waves, ...zig.marks.map((mark) => mark.path)]) part.remove();
	return { svg, pose: zig.v };
}

async function sampleState(state) {
	const { svg, pose } = posed(state);
	const img = new Image();
	img.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
	await img.decode();
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = RASTER;
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	ctx.drawImage(img, 0, 0, RASTER, RASTER);
	return packed(dotsOf(ctx.getImageData(0, 0, RASTER, RASTER).data, pose), pose);
}

/** The dots of the picture of a pose, by part (body, bolt, lights of the eyes), each [x, y, size] in the drawing around the hub. */
export function dotsOf(data, pose) {
	const part = (x, y) => {
		const i = (Math.round((y - VIEW.y) / VIEW.size * RASTER) * RASTER + Math.round((x - VIEW.x) / VIEW.size * RASTER)) * 4;
		if (!(data[i + 3] >= 140)) return 0;
		const lum = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
		// The bolt is told by its yellow: the soft edge of a white pupil is as bright as the bolt.
		return data[i] > 180 && data[i + 2] < 130 ? 3 : lum < 0.4 ? 1 : lum < 0.8 ? 2 : 4;
	};
	const { unit } = ZIG, { fs } = pose;
	const round = (clear) => Array.from({ length: 12 }, (_, i) => [Math.cos(i * Math.PI / 6) * clear / unit, Math.sin(i * Math.PI / 6) * clear / unit]);
	const mouthY = pose.eye + 0.15 * fs + Math.max(0, -pose.md) * fs;
	const atMouth = (x, y) => Math.abs(x - pose.lean) < (pose.mw + 0.07) * fs && y > mouthY + (Math.min(0, pose.md) - 0.09) * fs && y < mouthY + (Math.max(0, pose.md) + 0.09) * fs;
	const lay = (kind, gap, size, clear, fine) => {
		const dots = [], near = round(clear), step = gap / unit, loose = step * (fine ? 0.15 : 0.4), across = Math.ceil(1.8 / step);
		for (let row = 0, y = VIEW.y; y < VIEW.y + VIEW.size; y += step * 0.866, row++) for (let column = -across; column <= across; column++) {
			const px = (column + (row % 2) / 2) * step + (Math.random() - 0.5) * loose, py = y + (Math.random() - 0.5) * loose;
			if (part(px, py) !== kind || (kind === 2 && (atMouth(px, py) !== fine || near.some(([dx, dy]) => part(px + dx, py + dy) === 1)))) continue;
			dots.push([px * unit, py * unit, size]);
		}
		return dots;
	};
	return [
		[...lay(2, ZIG.gap, ZIG.dot, ZIG.clear, false), ...lay(2, ZIG.fineGap, ZIG.dot - ZIG.finer, 0, true)],
		lay(3, ZIG.boltGap, ZIG.dot + 0.3, 0, false),
		lay(4, 1.2, ZIG.dot - 0.2, 0, false),
	];
}

/** Where (x, y) of the unit square lies on a Hilbert curve of 64 x 64 cells. */
function along(x, y) {
	let [px, py, at] = [Math.min(63, Math.floor(x * 64)), Math.min(63, Math.floor(y * 64)), 0];
	for (let side = 32; side > 0; side >>= 1) {
		const right = (px & side) > 0 ? 1 : 0, low = (py & side) > 0 ? 1 : 0;
		at += side * side * ((3 * right) ^ low);
		if (low === 0) { if (right === 1) { px = 63 - px; py = 63 - py; } [px, py] = [py, px]; }
	}
	return at;
}

/** The dots of each part, the same number for every state: a state with fewer lays some on each other. */
const SHARE = [2359, 340, 74];
export function packed(parts, pose) {
	const at = new Float32Array(DOT_LIMIT * 2), size = new Float32Array(DOT_LIMIT);
	let n = 0;
	parts.forEach((dots, kind) => {
		const room = SHARE[kind];
		for (let i = dots.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [dots[i], dots[j]] = [dots[j], dots[i]]; }
		const kept = dots.slice(0, room), count = kept.length;
		// Along a curve that fills the part, so that dots of one place in one pose come to the same place in the next.
		const spans = [0, 1].map((axis) => { const all = kept.map((dot) => dot[axis]), low = Math.min(...all); return [low, Math.max(...all) - low || 1]; });
		const place = new Map(kept.map((dot) => [dot, along((dot[0] - spans[0][0]) / spans[0][1], (dot[1] - spans[1][0]) / spans[1][1])]));
		kept.sort((a, b) => place.get(a) - place.get(b));
		for (let i = 0; i < room; i++, n++) {
			const dot = kept[Math.floor(i * count / room)] ?? [pose.bx * ZIG.unit, pose.by * ZIG.unit, 0];
			at[n * 2] = dot[0];
			at[n * 2 + 1] = dot[1];
			size[n] = dot[2];
		}
	});
	return { at, size, pose };
}
const KINDS = Float32Array.from({ length: DOT_LIMIT }, (_, i) => (i < SHARE[0] ? DOT.body : i < SHARE[0] + SHARE[1] ? DOT.bolt : DOT.light));

const HUB_VERTEX = `
uniform float uTime, uLive, uBurst, uForm, uUnit, uSize, uMorph, uGray, uHop;
uniform vec2 uCenter;
uniform vec3 uBurstColor;
uniform vec4 uBolt, uBoltHome, uBoltPast;
attribute vec2 aHome, aFrom;
attribute vec4 aSeed;
attribute float aDot, aDotFrom, aKind;
varying vec3 vColor;
varying float vAlpha;
void main() {
	vec2 there = aHome;
	if (aKind > 0.5 && aKind < 1.5) {
		// Every fourth dot of the bolt lags behind it and draws its trace.
		vec4 bolt = mix(uBolt, uBoltPast, step(aSeed.y, 0.25) * aSeed.x);
		vec2 b = (aHome - uBoltHome.xy) * bolt.z / uBoltHome.z;
		float turn = bolt.w - uBoltHome.w;
		there = bolt.xy + mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * b;
	}
	there.y += uHop;
	float m = smoothstep(aSeed.w * 0.35, aSeed.w * 0.35 + 0.65, uMorph);
	vec2 way = mix(aFrom, there, m);
	way += vec2(cos(aSeed.x * 6.2831853), sin(aSeed.x * 6.2831853)) * sin(3.1415927 * m) * (3.0 + aSeed.y * 9.0);
	vec2 home = uCenter + vec2(way.x, -way.y);
	float ang = aSeed.x * 6.2831853;
	vec2 scatter = uCenter + vec2(cos(ang), sin(ang)) * uSize * (0.8 + aSeed.y * 1.3);
	float f = smoothstep(aSeed.z * 0.45, aSeed.z * 0.45 + 0.55, uForm);
	vec2 p = mix(scatter, home, f);
	p += vec2(sin(uTime * 1.9 + aSeed.w * 40.0), cos(uTime * 1.6 + aSeed.x * 40.0)) * 0.3 * uLive;
	vec2 d = p - uCenter;
	float r = length(d);
	vec2 dir = r > 0.001 ? d / r : vec2(0.0, 1.0);
	p += dir * uBurst * (2.0 + aSeed.y * 11.0);
	gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
	gl_PointSize = (mix(aDotFrom, aDot, m) + uBurst * 0.9) * uUnit;
	vec3 skin = mix(vec3(0.663, 0.612, 1.0), vec3(0.675, 0.663, 0.741), uGray);
	vec3 gold = mix(vec3(1.0, 0.816, 0.18), vec3(0.612, 0.62, 0.69), uGray);
	vColor = mix(aKind < 0.5 ? skin : aKind < 1.5 ? gold : vec3(1.0), uBurstColor, uBurst * 0.6);
	vAlpha = (0.3 + 0.7 * f) * step(0.1, gl_PointSize);
}`;

/** A picture the user chose for the agent, gathered from dots. */
const PORTRAIT_VERTEX = `
uniform float uTime, uLive, uBurst, uForm, uUnit, uSize;
uniform vec2 uCenter;
uniform vec3 uBurstColor;
attribute vec2 aHome;
attribute vec4 aSeed;
attribute float aLum;
varying vec3 vColor;
varying float vAlpha;
void main() {
	vec2 home = uCenter + vec2(aHome.x, -aHome.y) * uSize;
	float ang = aSeed.x * 6.2831853;
	vec2 scatter = uCenter + vec2(cos(ang), sin(ang)) * uSize * (0.8 + aSeed.y * 1.3);
	float f = smoothstep(aSeed.z * 0.45, aSeed.z * 0.45 + 0.55, uForm);
	vec2 p = mix(scatter, home, f);
	p += vec2(sin(uTime * 1.9 + aSeed.w * 40.0), cos(uTime * 1.6 + aSeed.x * 40.0)) * 0.55 * uLive;
	vec2 d = p - uCenter;
	float r = length(d);
	float sw = uLive * 0.05 * sin(uTime * 0.9 - r * 0.09);
	p = uCenter + mat2(cos(sw), sin(sw), -sin(sw), cos(sw)) * d;
	vec2 dir = r > 0.001 ? d / r : vec2(0.0, 1.0);
	p += dir * uBurst * (2.0 + aSeed.y * 11.0);
	gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
	gl_PointSize = (1.4 + aLum * 0.6 + uBurst * 0.9) * uUnit;
	vec3 dark = vec3(0.47, 0.52, 1.0);
	vec3 light = vec3(0.93, 0.95, 1.0);
	vColor = mix(mix(dark, light, aLum), uBurstColor, uBurst * 0.75);
	float twinkle = 1.0 - 0.25 * uLive * (0.5 + 0.5 * sin(uTime * 3.1 + aSeed.w * 60.0));
	vAlpha = (0.78 + 0.22 * aLum) * (0.3 + 0.7 * f) * twinkle;
}`;

const RING_VERTEX = `
uniform float uSpin, uLive, uBurst, uUnit, uSize, uForm;
uniform vec2 uCenter;
uniform vec3 uBurstColor;
attribute vec4 aSeed;
varying vec3 vColor;
varying float vAlpha;
void main() {
	float ring = step(0.55, aSeed.x);
	float a = aSeed.y * 6.2831853 + uSpin * mix(1.0, -0.62, ring);
	vec2 e = mix(vec2(0.47, 0.47), vec2(0.6, 0.2), ring) * uSize * (1.0 + (aSeed.z - 0.5) * 0.05 + uBurst * 0.06);
	vec2 q = vec2(cos(a) * e.x, sin(a) * e.y);
	float tilt = ring * -0.42;
	q = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * q;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(uCenter + q, 0.0, 1.0);
	// Two bright arcs per ring travel with the points, so the turning reads at a glance; at rest they stand still.
	float lead = pow(0.5 + 0.5 * sin(aSeed.y * 6.2831853 * 2.0), 4.0);
	gl_PointSize = (1.0 + aSeed.w * 0.9 + lead * 1.4 * uLive) * uUnit;
	vColor = mix(mix(vec3(0.5, 0.55, 0.95), vec3(0.85, 0.9, 1.0), lead * uLive), uBurstColor, uBurst * 0.6);
	vAlpha = (0.16 + 0.1 * lead + uLive * (0.25 + 0.6 * lead) + 0.3 * uBurst) * uForm;
}`;

const DUST_VERTEX = `
uniform float uDrift, uUnit, uLive;
uniform vec2 uView;
attribute vec4 aSeed;
varying vec3 vColor;
varying float vAlpha;
void main() {
	vec2 p = aSeed.xy * uView + vec2(cos(aSeed.z * 6.2831853), sin(aSeed.z * 6.2831853)) * uDrift * (2.0 + aSeed.w * 6.0);
	p = mod(p, uView);
	gl_Position = projectionMatrix * modelViewMatrix * vec4(p.x, -p.y, 0.0, 1.0);
	gl_PointSize = (0.7 + aSeed.w * 1.0) * uUnit;
	vColor = vec3(0.6, 0.64, 0.95);
	vAlpha = 0.12 + 0.22 * aSeed.w + 0.08 * uLive;
}`;

const FRAGMENT = `
uniform float uEdge;
varying vec3 vColor;
varying float vAlpha;
void main() {
	float d = length(gl_PointCoord - 0.5);
	if (d > 0.5) discard;
	gl_FragColor = vec4(vColor, smoothstep(0.5, uEdge, d) * vAlpha);
}`;

function seeded(count) {
	const seeds = new Float32Array(count * 4);
	for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
	return seeds;
}

/**
 * Points of the opaque pixels of the picture at [url], centred and scaled to a unit square, with each point's luminance. It is
 * clipped to a circle first, so an opaque photo forms a round figure like its avatar.
 */
async function sampleIcon(url) {
	const img = new Image();
	img.src = url;
	await img.decode();
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = ICON_SAMPLE;
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	ctx.beginPath();
	ctx.arc(ICON_SAMPLE / 2, ICON_SAMPLE / 2, ICON_SAMPLE * CUSTOM_RADIUS, 0, Math.PI * 2);
	ctx.clip();
	ctx.drawImage(img, 0, 0, ICON_SAMPLE, ICON_SAMPLE);
	const { data } = ctx.getImageData(0, 0, ICON_SAMPLE, ICON_SAMPLE);
	const points = [];
	for (let y = 0; y < ICON_SAMPLE; y += 2) {
		for (let x = 0; x < ICON_SAMPLE; x += 2) {
			const i = (y * ICON_SAMPLE + x) * 4;
			if (data[i + 3] < 140) continue;
			const lum = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
			points.push([x + Math.random() * 1.6, y + Math.random() * 1.6, lum]);
		}
	}
	for (let i = points.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[points[i], points[j]] = [points[j], points[i]];
	}
	const kept = points.slice(0, MAX_POINTS);
	const xs = kept.map((p) => p[0]);
	const ys = kept.map((p) => p[1]);
	const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
	const span = Math.max(maxX - minX, maxY - minY) || 1;
	const home = new Float32Array(kept.length * 2);
	const lum = new Float32Array(kept.length);
	kept.forEach(([x, y, l], i) => {
		home[i * 2] = (x - (minX + maxX) / 2) / span;
		home[i * 2 + 1] = (y - (minY + maxY) / 2) / span;
		lum[i] = l;
	});
	return { home, lum, count: kept.length };
}

function webglAvailable() {
	try {
		const probe = document.createElement("canvas");
		return Boolean(probe.getContext("webgl2") ?? probe.getContext("webgl"));
	} catch {
		return false;
	}
}

/**
 * Starts the particle hub inside [graph] (the region's `.ws-graph`). Resolves to the effects handle, or null when WebGL,
 * or the library is unavailable (the SVG hub then stays). [figures] is the drawing's Zig (web/workstatus-zig.js), which the dots
 * follow while the agent has the built-in icon. [onLost] runs if the GPU context is lost later.
 */
export async function createHubEffects(graph, { reducedMotion, onLost, figures, iconUrl }) {
	if (!webglAvailable()) return null;
	let THREE, first, own;
	/** The state the dots show or walk to. */
	let shape = figures.hub.state;
	const samples = new Map();
	const sample = async (state) => {
		if (!samples.has(state)) samples.set(state, await sampleState(state));
		return samples.get(state);
	};
	const picture = iconUrl === ICON_URL ? null : sampleIcon(iconUrl).catch((error) => {
		console.warn("work status particles: custom icon unavailable, using the default:", error);
		return null;
	});
	try {
		[THREE, first, own] = await Promise.all([import(THREE_URL), sample(shape), picture]);
	} catch (error) {
		console.warn("work status particles unavailable:", error);
		return null;
	}
	const canvas = document.createElement("canvas");
	canvas.className = "ws-gl-canvas";
	canvas.setAttribute("aria-hidden", "true");
	let renderer;
	try {
		renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: "low-power", premultipliedAlpha: false });
	} catch (error) {
		console.warn("work status particles unavailable:", error);
		return null;
	}
	renderer.setClearColor(0x000000, 0);
	const scene = new THREE.Scene();
	const camera = new THREE.OrthographicCamera(0, 1, 0, -1, -10, 10);
	const uniforms = {
		uTime: { value: 0 }, uLive: { value: 0 }, uBurst: { value: 0 }, uForm: { value: 0 }, uUnit: { value: 1 }, uSize: { value: 100 },
		uSpin: { value: 0 }, uDrift: { value: 0 }, uCenter: { value: [0, 0] }, uView: { value: [1, 1] }, uBurstColor: { value: new THREE.Color(1, 1, 1) },
		uMorph: { value: 1 }, uGray: { value: 0 }, uHop: { value: 0 }, uBolt: { value: [0, 0, 1, 0] }, uBoltHome: { value: [0, 0, 1, 0] }, uBoltPast: { value: [0, 0, 1, 0] },
	};
	// The dots of Zig lie over each other without adding up to white, so they keep the BI's colours.
	const material = (vertexShader) => new THREE.ShaderMaterial({
		uniforms: { ...uniforms, uEdge: { value: vertexShader === HUB_VERTEX ? 0.25 : 0.08 } }, vertexShader, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, depthTest: false, blending: vertexShader === HUB_VERTEX ? 1 : THREE.AdditiveBlending,
	});
	const cloud = (count, attrs, vertexShader) => {
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
		for (const [name, array, size] of attrs) geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
		const points = new THREE.Points(geometry, material(vertexShader));
		points.frustumCulled = false;
		scene.add(points);
		return points;
	};
	cloud(DUST_POINTS, [["aSeed", seeded(DUST_POINTS), 4]], DUST_VERTEX);
	cloud(RING_POINTS, [["aSeed", seeded(RING_POINTS), 4]], RING_VERTEX);
	const portraitOf = (points) => cloud(points.count, [["aHome", points.home, 2], ["aLum", points.lum, 1], ["aSeed", seeded(points.count), 4]], PORTRAIT_VERTEX);
	let portrait = own && portraitOf(own), shownUrl = own ? iconUrl : ICON_URL, iconRequest = 0;
	const grains = seeded(DOT_LIMIT);
	const cells = { aHome: first.at.slice(), aFrom: first.at.slice(), aDot: first.size.slice(), aDotFrom: first.size.slice() };
	const figure = cloud(DOT_LIMIT, [["aHome", cells.aHome, 2], ["aFrom", cells.aFrom, 2], ["aDot", cells.aDot, 1], ["aDotFrom", cells.aDotFrom, 1], ["aKind", KINDS, 1], ["aSeed", grains, 4]], HUB_VERTEX);
	/** One of the two stands at the hub: the user's own picture, or Zig. */
	function choose() {
		figure.visible = !portrait;
		figures.setHub(portrait ? "none" : "dots");
	}
	choose();
	const boltOf = (pose) => [pose.bx * ZIG.unit, pose.by * ZIG.unit, Math.max(0.01, pose.bk), pose.br * Math.PI / 180];
	/** The last places of the bolt; its trace lags behind it. */
	const past = [];
	function standAt(pose) {
		uniforms.uBoltHome.value = uniforms.uBolt.value = uniforms.uBoltPast.value = boltOf(pose);
		past.length = 0;
	}
	standAt(first.pose);

	/** Every dot starts from where it is seen now, also in the middle of a walk: the same sum as in HUB_VERTEX. */
	function leaveFromHere() {
		const [bx, by, bk, br] = uniforms.uBolt.value, [hx, hy, hk, hr] = uniforms.uBoltHome.value, turn = br - hr;
		for (let i = 0; i < DOT_LIMIT; i++) {
			const [x, y, , w] = grains.subarray(i * 4, i * 4 + 4);
			const t = Math.min(1, Math.max(0, (uniforms.uMorph.value - w * 0.35) / 0.65)), m = t * t * (3 - 2 * t);
			let tx = cells.aHome[i * 2], ty = cells.aHome[i * 2 + 1];
			if (KINDS[i] === DOT.bolt) {
				const px = (tx - hx) * bk / hk, py = (ty - hy) * bk / hk;
				[tx, ty] = [bx + Math.cos(turn) * px - Math.sin(turn) * py, by + Math.sin(turn) * px + Math.cos(turn) * py];
			}
			const out = Math.sin(Math.PI * m) * (3 + y * 9);
			cells.aFrom[i * 2] += (tx - cells.aFrom[i * 2]) * m + Math.cos(x * 2 * Math.PI) * out;
			cells.aFrom[i * 2 + 1] += (ty + uniforms.uHop.value - cells.aFrom[i * 2 + 1]) * m + Math.sin(x * 2 * Math.PI) * out;
			cells.aDotFrom[i] += (cells.aDot[i] - cells.aDotFrom[i]) * m;
		}
	}

	/** The same dots walk from where they stand to the pose of `state`. */
	async function shapeTo(state) {
		if (state === shape) return;
		shape = state;
		const next = await sample(state);
		if (state !== shape || controls.destroyed) return;
		leaveFromHere();
		cells.aHome.set(next.at);
		cells.aDot.set(next.size);
		for (const name of Object.keys(cells)) figure.geometry.getAttribute(name).needsUpdate = true;
		standAt(next.pose);
		uniforms.uMorph.value = reduced() ? 1 : 0;
		wake();
	}

	const reduced = () => Boolean(reducedMotion?.matches);
	const controls = { live: false, active: true, pageVisible: !document.hidden, inView: true, layout: null, frame: 0, last: 0, steadyAt: 0, destroyed: false };
	// The gathering plays only for a viewer: a page opened in the background starts formed.
	if (reduced() || document.hidden) uniforms.uForm.value = 1;
	graph.prepend(canvas);
	graph.classList.add("ws-gl");

	function fit() {
		const svg = graph.querySelector(":scope > svg.ws-svg");
		if (!svg || !controls.layout) return;
		const box = svg.getBoundingClientRect();
		const area = graph.getBoundingClientRect();
		if (box.width === 0 || box.height === 0) return;
		canvas.style.left = `${box.left - area.left}px`;
		canvas.style.top = `${box.top - area.top}px`;
		canvas.style.width = `${box.width}px`;
		canvas.style.height = `${box.height}px`;
		// Always two pixels a side: on a display with one, the dots of Zig would beat against its pixels and show stripes.
		const ratio = 2;
		renderer.setPixelRatio(ratio);
		renderer.setSize(box.width, box.height, false);
		uniforms.uUnit.value = (box.width / controls.layout.width) * ratio;
	}

	function draw() {
		renderer.render(scene, camera);
	}

	function moving() {
		if (reduced()) return false;
		return controls.live || uniforms.uLive.value > 0.002 || uniforms.uBurst.value > 0.002 || uniforms.uForm.value < 1 || uniforms.uMorph.value < 1 || controls.posed;
	}

	function shouldRun() {
		return !controls.destroyed && controls.active && controls.pageVisible && controls.inView && controls.layout !== null;
	}

	function tick(now) {
		controls.frame = 0;
		if (!shouldRun()) return;
		const dt = Math.min(0.05, controls.last ? (now - controls.last) / 1000 : 0);
		const steady = uniforms.uBurst.value <= 0.002 && uniforms.uForm.value >= 1 && uniforms.uMorph.value >= 1;
		if (steady && controls.last && now - controls.last < 1000 / STEADY_FPS - 1) {
			controls.frame = requestAnimationFrame(tick);
			return;
		}
		controls.last = now;
		uniforms.uTime.value += dt;
		uniforms.uForm.value = Math.min(1, uniforms.uForm.value + dt / FORM_S);
		uniforms.uMorph.value = Math.min(1, uniforms.uMorph.value + dt / MORPH_S);
		uniforms.uGray.value += ((shape === "lost" ? 1 : 0) - uniforms.uGray.value) * Math.min(1, dt * 7);
		controls.posed = false;
		const target = controls.live ? 1 : 0;
		uniforms.uLive.value += (target - uniforms.uLive.value) * Math.min(1, dt * 4);
		if (Math.abs(target - uniforms.uLive.value) < 0.01) uniforms.uLive.value = target;
		uniforms.uSpin.value += dt * 1.9 * uniforms.uLive.value;
		uniforms.uDrift.value += dt * 0.35 * uniforms.uLive.value;
		uniforms.uBurst.value = Math.max(0, uniforms.uBurst.value - dt * 1.6);
		draw();
		if (moving()) controls.frame = requestAnimationFrame(tick);
		else controls.last = 0;
	}

	/** Draws the current frame and keeps the loop running only while something moves and the hub can be seen. */
	function wake() {
		if (!shouldRun()) {
			if (controls.frame) cancelAnimationFrame(controls.frame);
			controls.frame = 0;
			controls.last = 0;
			return;
		}
		if (reduced()) {
			uniforms.uForm.value = 1;
			uniforms.uMorph.value = 1;
			uniforms.uGray.value = shape === "lost" ? 1 : 0;
			uniforms.uBurst.value = 0;
			uniforms.uLive.value = controls.live ? 1 : 0;
			draw();
			return;
		}
		if (!controls.frame) {
			draw();
			if (moving()) controls.frame = requestAnimationFrame(tick);
		}
	}

	const resize = new ResizeObserver(() => { fit(); wake(); draw(); });
	resize.observe(graph);
	const seen = new IntersectionObserver((entries) => {
		controls.inView = entries.some((entry) => entry.isIntersecting);
		wake();
	});
	seen.observe(graph);
	const onVisibility = () => { controls.pageVisible = !document.hidden; wake(); };
	document.addEventListener("visibilitychange", onVisibility);
	const onMotion = () => wake();
	reducedMotion?.addEventListener?.("change", onMotion);

	function destroy() {
		if (controls.destroyed) return;
		controls.destroyed = true;
		if (controls.frame) cancelAnimationFrame(controls.frame);
		resize.disconnect();
		seen.disconnect();
		figures.onPose = figures.onStep = null;
		document.removeEventListener("visibilitychange", onVisibility);
		reducedMotion?.removeEventListener?.("change", onMotion);
		scene.traverse((node) => { node.geometry?.dispose(); node.material?.dispose(); });
		renderer.dispose();
		canvas.remove();
		graph.classList.remove("ws-gl");
	}

	figures.onPose = (state) => void shapeTo(state);
	figures.onPose(figures.hub.state);
	// The dots follow the moving bolt and the hop; the rest of a pose they take once.
	figures.onStep = () => {
		if (portrait) return;
		const { v } = figures.hub, bolt = boltOf(v), hop = v.dy * ZIG.unit, was = uniforms.uBolt.value;
		if (Math.abs(hop - uniforms.uHop.value) < 0.02 && bolt.every((value, i) => Math.abs(value - was[i]) < 0.02)) return;
		past.push(bolt);
		if (past.length > 6) past.shift();
		uniforms.uBolt.value = bolt;
		uniforms.uBoltPast.value = shape === "work" ? past[0] : bolt;
		uniforms.uHop.value = hop;
		controls.posed = true;
		wake();
	};

	canvas.addEventListener("webglcontextlost", (event) => {
		event.preventDefault();
		destroy();
		onLost?.();
	});

	return {
		/** The drawing's size and hub (SVG units) and whether main is working; called on every render. */
		update({ width, height, hub, live }) {
			const changed = !controls.layout || controls.layout.width !== width || controls.layout.height !== height || controls.layout.hub.x !== hub.x || controls.layout.hub.y !== hub.y || controls.layout.hub.r !== hub.r;
			controls.layout = { width, height, hub };
			controls.live = live;
			if (changed) {
				camera.left = 0;
				camera.right = width;
				camera.top = 0;
				camera.bottom = -height;
				camera.updateProjectionMatrix();
				uniforms.uCenter.value = [hub.x, -hub.y];
				uniforms.uSize.value = hub.r * FIGURE;
				uniforms.uView.value = [width, height];
				fit();
			}
			wake();
		},
		/** A signal reached Zig: the formation flares out and gathers again, tinted like the signal. */
		pulse(kind) {
			if (reduced() || controls.destroyed) return;
			const color = BURST_COLORS[kind] ?? BURST_COLORS["ws-pulse"];
			uniforms.uBurstColor.value.setRGB(color[0], color[1], color[2]);
			uniforms.uBurst.value = Math.max(uniforms.uBurst.value, BURST_GAIN[kind] ?? 0.5);
			wake();
		},
		/** The built-in icon is the dotted Zig that follows the states; a picture of the user's own gathers from dots. A url that fails to load keeps what is shown. */
		async setIcon(url) {
			if (controls.destroyed || url === shownUrl) return;
			const request = ++iconRequest;
			let next = null;
			try {
				if (url !== ICON_URL) next = await sampleIcon(url);
			} catch (error) {
				console.warn("work status particles: icon unavailable, keeping the current one:", error);
				return;
			}
			if (controls.destroyed || request !== iconRequest) return;
			shownUrl = url;
			if (portrait) {
				scene.remove(portrait);
				portrait.geometry.dispose();
				portrait.material.dispose();
			}
			portrait = next && portraitOf(next);
			choose();
			if (!reduced() && !document.hidden) uniforms.uForm.value = 0;
			wake();
			if (!controls.frame) draw();
		},
		/** False while the region is folded to its head: the loop stops until it is shown again. */
		setActive(active) {
			controls.active = active;
			wake();
		},
		destroy,
	};
}
