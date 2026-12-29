import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as LogoModule from "../../web/logo.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Work 52664c6d: the logo at the top left (web/logo.js) over the water of the send buttons (web/sendwaves.js).

export type Modules = typeof LogoModule;

/** An animation as far as the clock looks at it: when it started (ms on the page's timeline), whether it ends, and when it runs. */
interface Moving { startTime: number | null; readonly ready: Promise<unknown>; readonly effect: { getComputedTiming(): { iterations: number } } }
const moves = (startTime: number | null, iterations = Number.POSITIVE_INFINITY, ready: Promise<unknown> = Promise.resolve()): Moving => ({ startTime, ready, effect: { getComputedTiming: () => ({ iterations }) } });

/** An element of the fake page: its classes, its custom properties and what it holds. */
class El {
	children: El[] = [];
	readonly classes = new Set<string>();
	readonly props = new Map<string, string>();
	readonly attrs = new Map<string, string>();
	readonly dataset: Record<string, string> = {};
	readonly style = { setProperty: (name: string, value: string) => { this.props.set(name, value); } };
	readonly classList = {
		add: (name: string) => { this.classes.add(name); }, remove: (name: string) => { this.classes.delete(name); },
		toggle: (name: string, on: boolean) => { if (on) this.classes.add(name); else this.classes.delete(name); },
	};
	/** How often the element got new content. */
	filled = 0;
	/** What moves in the element, and what hears that something in it begins to move. */
	moving: Moving[] = [];
	begins: ((event: { target: unknown }) => void) | null = null;
	addEventListener(type: string, fn: (event: { target: unknown }) => void) { strictEqual(type, "animationstart"); this.begins = fn; }
	getAnimations(options?: { subtree?: boolean }) { deepStrictEqual(options, { subtree: true }); return this.moving; }
	constructor(readonly ownerDocument: Doc) {}
	set className(value: string) { for (const name of value.split(" ")) this.classes.add(name); }
	setAttribute(name: string, value: string) { this.attrs.set(name, value); }
	append(...nodes: El[]) { this.children.push(...nodes); }
	replaceChildren(...nodes: El[]) { this.children = nodes; this.filled += 1; }
	named(name: string): El { return this.children.find((child) => child.classes.has(name))!; }
}
class Doc {
	hidden = false;
	readonly covers: (() => void)[] = [];
	readonly documentElement = new El(this);
	createElement() { return new El(this); }
	addEventListener(type: string, fn: () => void) { strictEqual(type, "visibilitychange"); this.covers.push(fn); }
}

/** The logo on a page whose device is dark or light; `broken`: this browser cannot draw the pictures. */
function page(m: Modules, over: { dark?: boolean; theme?: string; broken?: boolean; random?: () => number } = {}) {
	const doc = new Doc(), brand = new El(doc), root = doc.documentElement;
	const device = { matches: over.dark === true, changed: null as (() => void) | null, addEventListener: (type: string, fn: () => void) => { strictEqual(type, "change"); device.changed = fn; } };
	let marked: () => void = () => {};
	const watched: unknown[] = [];
	const win = {
		matchMedia: (query: string) => { strictEqual(query, "(prefers-color-scheme: dark)"); return device; },
		Image: class { src = ""; decode() { ok(this.src.startsWith("data:image/svg+xml,")); return over.broken ? Promise.reject(new Error("no pictures")) : Promise.resolve(); } },
		MutationObserver: class { constructor(fn: () => void) { marked = fn; } observe(el: unknown, options: unknown) { strictEqual(el, root); watched.push(options); } },
	};
	if (over.theme) root.dataset.theme = over.theme;
	m.mountLogo(brand as unknown as HTMLElement, { win, random: over.random ?? (() => 0.5) } as unknown as Parameters<Modules["mountLogo"]>[1]);
	const art = brand.named("logo");
	return {
		doc, brand, art, device, watched, glass: art.named("logo-glass"),
		choose: (theme: string | null) => { if (theme === null) delete root.dataset.theme; else root.dataset.theme = theme; marked(); },
		turn: (dark: boolean) => { device.matches = dark; device.changed!(); },
		picture: (name: string) => svg(art.props.get(`--logo-${name}`)!),
		waves: () => art.named("logo-glass").children.map((layer) => ({ props: layer.props, svg: svg(layer.props.get("--picture")!) })),
		cover: (hidden: boolean) => { doc.hidden = hidden; for (const fn of doc.covers) fn(); },
	};
}

const svg = (value: string) => decodeURIComponent(/^url\("data:image\/svg\+xml,(.*)"\)$/.exec(value)?.[1] ?? "");
const settled = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
/** The colours of the water at the back: Swarm's red, Ultra's violet (web/sendwaves.js). */
const RED = "rgb(186,14,32)", VIOLET = "rgb(104,58,232)";
const over = (p: ReturnType<typeof page>) => [RED, VIOLET].filter((colour) => p.waves()[0]!.svg.includes(colour));

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "G01 a light page has the dark red glass over Swarm's water, a dark page the violet glass over Ultra's; the last dot is yellow in both", run(m) {
		const light = page(m), dark = page(m, { dark: true });
		deepStrictEqual([over(light), over(dark)], [[RED], [VIOLET]]);
		const yellow = /fill='(#[0-9a-f]{6})'\/>$/;
		for (const p of [light, dark]) {
			const [, r, g, b] = /#(..)(..)(..)/.exec(yellow.exec(p.picture("plain").replace("</svg>", ""))![1]!)!.map((part) => Number.parseInt(part, 16));
			ok(r! > 200 && g! > 150 && b! < 120);
		}
		ok(light.picture("glass") !== dark.picture("glass") && light.picture("plain") !== dark.picture("plain") && light.picture("shine") !== dark.picture("shine"));
	} },
	{ name: "G02 the colours chosen in the settings win over the device's and change the logo at once; without a choice the device's change does", run(m) {
		const p = page(m, { dark: true, theme: "light" });
		deepStrictEqual([over(p), p.watched], [[RED], [{ attributes: true, attributeFilter: ["data-theme"] }]]);
		p.turn(false);
		strictEqual(p.glass.filled, 1, "what is on screen is not drawn again");
		p.choose("dark");
		deepStrictEqual([over(p), p.glass.filled], [[VIOLET], 2]);
		p.choose(null);
		deepStrictEqual(over(p), [RED]);
		p.turn(true);
		deepStrictEqual(over(p), [VIOLET]);
	} },
	{ name: "G03 the name stays on screen until every picture can be drawn, and for good in a browser that cannot; a screen reader never hears the art", async run(m) {
		const p = page(m), broken = page(m, { broken: true });
		deepStrictEqual([p.brand.classes.has("drawn"), p.art.attrs.get("aria-hidden")], [false, "true"]);
		await settled();
		deepStrictEqual([p.brand.classes.has("drawn"), broken.brand.classes.has("drawn")], [true, false]);
	} },
	{ name: "G04 the water is the send buttons' own at their speed: three layers that start together on a whole step of the clock, and none that waits for a press", run(m) {
		const p = page(m, { random: () => 0.123 });
		const waves = p.waves();
		deepStrictEqual(waves.map(({ props }) => [props.get("--slide-steps"), props.get("--bob-steps"), props.get("--flow")]), [["124", "31", "normal"], ["92", "25", "reverse"], ["160", "37", "normal"]]);
		deepStrictEqual(waves.map(({ props }) => Number.parseFloat(props.get("--slide")!) * 24).map((steps) => Math.round(steps * 1000) / 1000), [124, 92, 160]);
		const starts = new Set(waves.map(({ props }) => props.get("--start")));
		strictEqual(starts.size, 1);
		const steps = Number.parseFloat([...starts][0]!) * -24;
		ok(steps > 0 && Math.abs(steps - Math.round(steps)) < 1e-6);
		// The water is as deep as the letters are high, also at the highest point of its bob.
		for (const { props } of waves) ok(Number.parseFloat(props.get("--depth")!) - Number.parseFloat(props.get("--lift")!) > 43.2);
	} },
	{ name: "G05 a colour is never stronger than full, and the middle layer stays lighter than in the pills, so the letters stay readable", run(m) {
		for (const dark of [false, true]) {
			const strengths = page(m, { dark }).waves().map((wave) => [...wave.svg.matchAll(/stop-opacity='([\d.]+)'/g)].map((found) => Number(found[1])));
			ok(strengths.flat().every((value) => value > 0 && value <= 1));
			const own = dark ? [0.62, 0.74, 0.48] : [0.58, 0.84, 0.28];
			deepStrictEqual(strengths.map(([crest], i) => Math.sign(Number((crest! - own[i]!).toFixed(3)))), [1, -1, 1]);
		}
	} },
	{ name: "G06 all pictures share one box, so the glass, the light on its edges and the cut lie on each other, and the still picture covers the last letter", run(m) {
		const p = page(m);
		const names = ["glass", "cover", "shine", "plain"];
		strictEqual(new Set(names.map((name) => /viewBox='([^']+)'/.exec(p.picture(name))![1])).size, 1);
		const [, across] = /scale\(([\d.]+) /.exec(p.picture("plain"))!;
		const last = [...p.picture("plain").matchAll(/translate\(([\d.]+) 0\)/g)].map((found) => Number(found[1])).at(-1)!;
		ok(60 + (last + 118) * Number(across) >= 1785);
	} },
	{ name: "G07 the water stands still while the page is covered, and goes on when it is seen again", run(m) {
		const p = page(m);
		const seen = [p.art.classes.has("away")];
		for (const hidden of [true, false]) { p.cover(hidden); seen.push(p.art.classes.has("away")); }
		deepStrictEqual(seen, [false, true, false]);
	} },
	{ name: "G08 the cover over the water hides the whole box except the letters, which have the shape of the still picture's", run(m) {
		const p = page(m), cover = p.picture("cover"), strokes = (text: string) => [...text.matchAll(/<path d='([^']+)' stroke-width='([\d.]+)'\/>|<circle [^>]+>/g)].map((found) => found[0]);
		const [x, y, width, height] = /viewBox='([^']+)'/.exec(cover)![1]!.split(" ").map(Number) as [number, number, number, number];
		const rects = [...cover.matchAll(/<rect x='([\d.]+)' y='([\d.]+)' width='([\d.]+)' height='([\d.]+)' fill='#fff'/g)].map((found) => found.slice(1).map(Number) as [number, number, number, number]);
		strictEqual(rects.length, 2, "the page, and the page in its own mask");
		for (const [left, top, wide, high] of rects) ok(left <= x && top <= y && left + wide >= x + width && top + high >= y + height);
		strictEqual(strokes(cover).length, 11);
		deepStrictEqual(strokes(cover), strokes(p.picture("plain")));
		const [, holes] = /<mask id='m'[^>]*><rect [^>]+>(.*)<\/mask>/.exec(cover)!;
		deepStrictEqual([...holes!.matchAll(/#[0-9a-f]{3}/g)].map((found) => found[0]), ["#000", "#000"]);
	} },
	{ name: "G09 all water keeps the page's one clock: a start moves to the nearest whole step, once, when it begins and when the page is seen again", async run(m) {
		const p = page(m), step = 1000 / 24;
		const early = moves(24 * step + 9), late = moves(24 * step + 30), held = moves(null), ending = moves(1010, 1), gone = moves(1010, Number.POSITIVE_INFINITY, Promise.reject(new Error("taken away")));
		const layer = new El(p.doc);
		layer.moving = [early, late, held, ending, gone];
		const at = () => layer.moving.map(({ startTime }) => startTime === null ? null : Math.round(startTime * 1000) / 1000);
		const want = [1000, Math.round(25 * step * 1000) / 1000, null, 1010, 1010];
		for (let i = 0; i < 2; i++) { p.art.begins!({ target: layer }); await settled(); deepStrictEqual(at(), want); }
		// Water that was held starts anew from where it stood, and no animation tells it.
		const resumed = moves(2010);
		p.art.moving = [resumed];
		p.cover(true);
		await settled();
		strictEqual(resumed.startTime, 2010, "a covered page is left alone");
		p.cover(false);
		await settled();
		strictEqual(resumed.startTime, 2000);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/logo.js", anchor: "function cover() {" },
	{ file: "web/logo.js", anchor: "function fit(look) {" },
	{ file: "web/logo.js", anchor: "function plain({ plain: look }) {" },
	{ file: "web/logo.js", anchor: "export function mountLogo(" },
	{ file: "web/sendwaves.js", anchor: "export function water(" },
	{ file: "web/sendwaves.js", anchor: "function keepTime(" },
	{ file: "web/sendwaves.js", anchor: "export function runWater(" },
];

export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "web/logo.js")) as Modules;
