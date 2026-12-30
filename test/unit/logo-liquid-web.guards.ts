import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as LiquidModule from "../../web/logo-liquid.js";
import type { LogoArt } from "../../web/logo.js";
import type { LogoState } from "../../web/logo-state.js";
import type * as ZigModule from "../../web/zig.js";
import { type El, LogoPage, type Moving, withDrawing } from "../fixtures/logo-page.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { STATES } from "./logo-web.guards.ts";

// Work 129dc19a: the glass logo of the high-spec page over the water of the send buttons, its colours by the day of the week, and the
// still logo of the low-spec page (web/logo-liquid.js, web/sendwaves.js).

export interface Modules { readonly liquid: typeof LiquidModule; readonly zig: typeof ZigModule }

const moves = (startTime: number | null, iterations = Number.POSITIVE_INFINITY, ready: Promise<unknown> = Promise.resolve()): Moving => ({ startTime, ready, effect: { getComputedTiming: () => ({ iterations }) } });
/** Local times: 25 December 2026 is a Friday. */
const FRIDAY = (hour: number, minute = 0, second = 0) => new Date(2026, 11, 25, hour, minute, second);
const SUNDAY = (hour: number, minute = 0, second = 0) => new Date(2026, 11, 27, hour, minute, second);

interface Drawn { readonly page: LogoPage; readonly art: LogoArt; readonly el: El }
const drawn = (m: Modules, over: { date?: Date; dark?: boolean; state?: LogoState; random?: () => number; plain?: boolean }, run: (it: Drawn) => Promise<void> | void) => {
	const page = new LogoPage({ date: over.date }), { dark = false, state = "wait", random = () => 0.5 } = over;
	return withDrawing(page, async () => {
		const doc = page.doc as unknown as Document, win = page.win as unknown as Window & typeof globalThis;
		const art = over.plain ? m.liquid.drawPlain(doc, { win, dark, state }) : m.liquid.drawLiquid(doc, { win, dark, state, random, now: () => page.date });
		await run({ page, art, el: art.el as unknown as El });
	});
};
const svg = (address: string) => decodeURIComponent(/data:image\/svg\+xml,([^"]*)/.exec(address)?.[1] ?? "");
const glass = (el: El) => svg(el.named("logo-glass")[0]!.props.get("--logo-glass")!);
const waves = (el: El) => el.named("w").map((layer) => ({ props: layer.props, svg: svg(layer.props.get("--picture")!) }));
/** The colours of the water at the back: Swarm's red, Ultra's violet (web/sendwaves.js). */
const water = (el: El) => (waves(el)[0]!.svg.includes("rgb(186,14,32)") ? "red" : waves(el)[0]!.svg.includes("rgb(104,58,232)") ? "violet" : "none");
const has = (el: El, d: string) => el.tagged("path").some((path) => path.getAttribute("d") === d);
const pose = (m: Modules, state: LogoState) => m.zig.bodyShape(m.zig.poseOf(state, 9, { calm: true, tight: true, loud: true }));
/** The two minis: how high their own colour stands (1 at the feet, below the head at the top), and the colour of their eyes. */
const minis = (el: El) => [1, 2].map((i) => {
	const level = el.tagged("clipPath").find((clip) => clip.getAttribute("id")!.endsWith(`level${i}`))!.children[0]!;
	const body = el.tagged("g").find((g) => g.getAttribute("clip-path")?.endsWith(`level${i})`)), eyes = el.tagged("ellipse").filter((eye) => eye.getAttribute("rx") === "0.068");
	return { level: Number(level.getAttribute("y")), shows: body ? body.getAttribute("opacity") === "1" : null, eye: eyes[(i - 1) * 2]!.getAttribute("fill") };
});
/** Everything of a picture that a pose decides; the colours are left out. */
const picture = (el: El) => el.all().filter((node) => ["path", "ellipse", "rect", "g"].includes(node.tag)).map((node) => ["d", "transform", "opacity", "stroke-width", "cx", "cy", "ry", "y"].map((name) => node.getAttribute(name)));
const go = (art: LogoArt, seconds: number) => { for (let i = 0; i < seconds * art.fps; i++) art.step(1 / art.fps); };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "Q01 the water is the send buttons' own at their speed: three layers that start together on a whole step of the clock, deeper than the letters, and none that waits for a press", run: (m) => drawn(m, { random: () => 0.123 }, ({ el, art }) => {
		const layers = waves(el);
		deepStrictEqual(layers.map(({ props }) => [props.get("--slide-steps"), props.get("--bob-steps"), props.get("--flow")]), [["124", "31", "normal"], ["92", "25", "reverse"], ["160", "37", "normal"]]);
		const starts = new Set(layers.map(({ props }) => props.get("--start")));
		strictEqual(starts.size, 1);
		const steps = Number.parseFloat([...starts][0]!) * -art.fps;
		ok(steps > 0 && Math.abs(steps - Math.round(steps)) < 1e-6);
		const height = Number.parseFloat(String(el.style.height)), top = Number.parseFloat(el.named("logo-glass")[0]!.props.get("--down")!);
		for (const { props } of layers) ok(top + Number.parseFloat(props.get("--depth")!) - Number.parseFloat(props.get("--lift")!) > height);
	}) },
	{ name: "Q02 a colour is never stronger than full, and the middle layer is lighter than in the buttons, so the letters stay readable", async run(m) {
		for (const date of [FRIDAY(12), SUNDAY(12)]) for (const dark of [false, true]) await drawn(m, { date, dark }, ({ el }) => {
			const strengths = waves(el).map((wave) => [...wave.svg.matchAll(/stop-opacity='([\d.]+)'/g)].map((found) => Number(found[1])));
			ok(strengths.flat().every((value) => value > 0 && value <= 1));
			ok(strengths[1]![0]! < (water(el) === "red" ? 0.84 : 0.74));
		});
	} },
	{ name: "Q03 the glass and the light on its edges share one box, and the cover hides all of it but the letters and the bodies", run: (m) => drawn(m, {}, ({ el }) => {
		const crew = el.named("logo-crew")[0]!, box = crew.getAttribute("viewBox")!.split(" ").map(Number) as [number, number, number, number];
		const light = svg(crew.tagged("image")[0]!.getAttribute("href")!);
		for (const picture of [glass(el), light]) strictEqual(/viewBox='([^']+)'/.exec(picture)![1], box.join(" "));
		const cover = el.named("logo-cover")[0]!, at = (name: string) => Number(cover.getAttribute(name));
		ok(at("x") < box[0] && at("y") < box[1] && at("x") + at("width") > box[0] + box[2] && at("y") + at("height") > box[1] + box[3]);
		const mask = crew.tagged("mask").find((node) => cover.getAttribute("mask") === `url(#${node.getAttribute("id")})`)!.innerHTML;
		const strokes = (text: string) => new Set([...text.matchAll(/ d='([^']+)' stroke-width/g)].map((found) => found[1]));
		deepStrictEqual([strokes(mask), strokes(mask).size], [strokes(light), 6]);
		ok(mask.includes(`<use href='#${crew.tagged("g").find((g) => g.getAttribute("id")?.endsWith("bodies"))!.getAttribute("id")}' fill='#000'/>`));
	}) },
	{ name: "Q04 the water stands still while the page is covered; all of it keeps the page's one clock, when it begins and when it is seen again", run: (m) => drawn(m, {}, async ({ page, el }) => {
		const seen = [el.classes.has("away")];
		for (const hidden of [true, false]) { page.cover(hidden); seen.push(el.classes.has("away")); }
		deepStrictEqual(seen, [false, true, false]);
		const step = 1000 / 24, early = moves(24 * step + 9), late = moves(24 * step + 30), held = moves(null), ending = moves(1010, 1), gone = moves(1010, Number.POSITIVE_INFINITY, Promise.reject(new Error("taken away")));
		const layer = page.element("b");
		layer.moving = [early, late, held, ending, gone];
		el.begins!({ target: layer });
		await page.settled();
		deepStrictEqual(layer.moving.map(({ startTime }) => startTime === null ? null : Math.round(startTime * 1000) / 1000), [1000, Math.round(25 * step * 1000) / 1000, null, 1010, 1010]);
		const resumed = moves(2010);
		el.children[0]!.moving = [resumed];
		page.cover(true);
		await page.settled();
		strictEqual(resumed.startTime, 2010, "a covered page is left alone");
		page.cover(false);
		await page.settled();
		strictEqual(resumed.startTime, 2000);
	}) },
	{ name: "Q05 Saturday and Sunday are the weekend by the browser's own clock, whatever day it is elsewhere", run(m) {
		deepStrictEqual([FRIDAY(23, 59, 59), new Date(2026, 11, 26, 0, 0, 0), SUNDAY(23, 59, 59), new Date(2026, 11, 28, 0, 0, 0)].map(m.liquid.isWeekend), [false, true, true, false]);
		// The same moment, 25 December 18:00 UTC: Saturday in Seoul and Friday in London.
		const moment = new Date(Date.UTC(2026, 11, 25, 18)), at = (offset: number) => ({ getDay: () => new Date(+moment + offset * 3_600_000).getUTCDay(), getUTCDay: () => moment.getUTCDay() }) as unknown as Date;
		deepStrictEqual([m.liquid.isWeekend(at(9)), m.liquid.isWeekend(at(0))], [true, false]);
	} },
	{ name: "Q06 an open page changes at midnight, into the weekend and out of it, once each time", run(m) {
		for (const [date, weekend] of [[FRIDAY(23, 58, 30), true], [SUNDAY(23, 58, 30), false]] as const) {
			const page = new LogoPage({ date }), told: boolean[] = [];
			m.liquid.followWeekend({ show: (now) => { told.push(now); }, win: page.win as unknown as Window & typeof globalThis, now: () => page.date });
			page.pass(89_000);
			deepStrictEqual(told, []);
			page.pass(1200);
			deepStrictEqual(told, [weekend]);
			page.pass(180_000);
			deepStrictEqual([told, page.timers.size], [[weekend], 1]);
		}
	} },
	{ name: "Q07 a computer that slept through midnight shows the right colours within a minute, and at once when the page is seen again; a covered page asks for no time", run(m) {
		const follow = () => {
			const page = new LogoPage({ date: FRIDAY(20) }), told: boolean[] = [];
			const stop = m.liquid.followWeekend({ show: (now) => { told.push(now); }, win: page.win as unknown as Window & typeof globalThis, now: () => page.date });
			return { page, told, stop };
		};
		const open = follow();
		open.page.date = new Date(2026, 11, 26, 9);
		open.page.pass(61_000);
		deepStrictEqual(open.told, [true]);
		const covered = follow();
		covered.page.cover(true);
		covered.page.pass(61_000);
		strictEqual(covered.page.timers.size, 0);
		covered.page.date = new Date(2026, 11, 26, 9);
		covered.page.cover(false);
		deepStrictEqual(covered.told, [true]);
		covered.stop();
		deepStrictEqual([covered.page.timers.size, covered.page.heard.get("visibilitychange")!.size], [0, 0]);
	} },
	{ name: "Q08 the glass is violet on weekdays and dark red on the weekend, light and dark; the logo keeps its state and its pose when the colours change", async run(m) {
		const seen: string[] = [];
		for (const date of [FRIDAY(12), SUNDAY(12)]) for (const dark of [false, true]) await drawn(m, { date, dark }, ({ el }) => { seen.push(water(el), glass(el)); });
		deepStrictEqual([seen[0], seen[2], seen[4], seen[6], new Set([seen[1], seen[3], seen[5], seen[7]]).size], ["violet", "violet", "red", "red", 4]);
		await drawn(m, { date: FRIDAY(23, 59, 50), state: "wait" }, ({ page, art, el }) => {
			art.set("hand");
			go(art, 3);
			const before = { shapes: el.tagged("path").map((path) => path.getAttribute("d")).filter(Boolean), minis: minis(el) };
			page.pass(11_000);
			deepStrictEqual([water(el), el.children.length, el.named("logo-crew").length], ["red", 2, 1]);
			deepStrictEqual({ shapes: el.tagged("path").map((path) => path.getAttribute("d")).filter(Boolean), minis: minis(el) }, before);
			go(art, 1);
			ok(has(el, m.zig.bodyShape(m.zig.poseOf("hand", 9, { calm: true, tight: true }))) || minis(el).every(({ shows }) => shows), "it goes on in the new colours");
		});
	} },
	{ name: "Q09 the minis are of the letters' glass; with running works their own colour rises from their feet over their eyes, one after the other, and sinks again", run: (m) => drawn(m, {}, ({ art, el }) => {
		const asleep = { level: 1.05, shows: false, eye: "#F2EFFF" };
		for (const state of STATES.filter((name) => name !== "hand")) {
			art.set(state);
			go(art, 2);
			deepStrictEqual(minis(el), [asleep, asleep], state);
		}
		art.set("hand");
		go(art, 0.5);
		const [first, second] = minis(el) as [ReturnType<typeof minis>[0], ReturnType<typeof minis>[0]];
		ok(first.level < 1 && first.shows && second.level > first.level, `${first.level} ${second.level}`);
		go(art, 2);
		for (const mini of minis(el)) deepStrictEqual([mini.level < -0.5, mini.shows, mini.eye], [true, true, m.zig.C.night]);
		art.set("wait");
		go(art, 3);
		deepStrictEqual(minis(el), [asleep, asleep]);
		// Two layers, each of its own colour all the time: nothing is mixed.
		const greens = el.tagged("stop").map((stop) => stop.getAttribute("stop-color"));
		ok(greens.includes(m.zig.MINI[0]!) && greens.includes(m.zig.MINI[1]!));
	}) },
	{ name: "Q10 settle is the still picture of every state for Zig and the minis; moving again starts from there", run: (m) => drawn(m, { state: "work" }, ({ art, el }) => {
		for (const state of STATES) {
			art.set(state);
			art.settle();
			const once = el.tagged("path").map((path) => [path.getAttribute("d"), path.getAttribute("transform"), path.getAttribute("opacity")]);
			art.settle();
			deepStrictEqual(el.tagged("path").map((path) => [path.getAttribute("d"), path.getAttribute("transform"), path.getAttribute("opacity")]), once, state);
			ok(has(el, pose(m, state)), state);
			ok(minis(el).every(({ level }) => (state === "hand" ? level < -0.5 : level === 1.05)), state);
		}
		art.set("call");
		go(art, 2);
		ok(!has(el, pose(m, "wait")));
	}) },
	{ name: "Q11 it moves until a state has come to rest: a waiting Zig only blinks, one that rests or is done stands still, and the others go on", run: (m) => drawn(m, { state: "work" }, ({ art }) => {
		for (const state of STATES) {
			art.set(state);
			go(art, 1);
			strictEqual(art.idle, 0, state);
			go(art, 1);
			if (state === "wait") ok(art.idle > 0.5 && art.idle < 6);
			else strictEqual(art.idle, state === "rest" || state === "done" ? Number.POSITIVE_INFINITY : 0, state);
		}
		art.set("wait");
		go(art, 2);
		const before = art.idle;
		art.step(before + 0.05);
		strictEqual(art.idle, 0, "the blink");
	}) },
	{ name: "Q12 the still logo has a picture of its own for every state, no water and no clock, and its minis wake up too", async run(m) {
		const pictures = new Set<string>();
		for (const dark of [false, true]) await drawn(m, { dark, plain: true, date: SUNDAY(12) }, async ({ page, art, el }) => {
			for (const state of STATES) {
				art.set(state);
				art.settle();
				ok(has(el, pose(m, state)), state);
				pictures.add(JSON.stringify([dark, el.tagged("path").map((path) => [path.getAttribute("d"), path.getAttribute("transform"), path.getAttribute("opacity"), path.getAttribute("fill")])]));
				strictEqual(minis(el).every(({ eye }) => eye === m.zig.C.night), state === "hand", state);
				const { d, opacity } = m.zig.traceOf(m.zig.TRACE[0]!, 9, true);
				ok(opacity > 0);
				strictEqual(el.tagged("path").some((path) => path.getAttribute("d") === d && path.getAttribute("opacity") === String(opacity)), state === "work", `${state}: the trace of the still pose`);
			}
			await art.ready;
			deepStrictEqual([el.named("w").length + el.named("logo-cover").length, el.named("logo-glass").length, page.timers.size, page.frames.size, art.idle], [0, 0, 0, 0, Number.POSITIVE_INFINITY]);
		});
		strictEqual(pictures.size, 2 * STATES.length);
	} },
	{ name: "Q13 a drawing that is taken away leaves no timer and hears of no day and of no covered page any more", run: (m) => drawn(m, { date: FRIDAY(23, 59, 50) }, ({ page, art, el }) => {
		strictEqual(page.timers.size, 1);
		strictEqual(page.heard.get("visibilitychange")!.size, 2);
		art.remove();
		deepStrictEqual([page.timers.size, page.heard.get("visibilitychange")!.size], [0, 0]);
		page.cover(true);
		page.date = new Date(2026, 11, 26, 9);
		page.cover(false);
		deepStrictEqual([water(el), page.timers.size], ["violet", 0]);
	}) },
	{ name: "Q14 before anything moves the picture is the still one of its state, also in the colours of a new day", async run(m) {
		for (const state of STATES) await drawn(m, { date: FRIDAY(23, 59, 50), state }, ({ page, art, el }) => {
			const first = picture(el);
			art.settle();
			deepStrictEqual(picture(el), first, state);
			go(art, 1);
			art.settle();
			page.pass(11_000);
			strictEqual(water(el), "red");
			deepStrictEqual(picture(el), first, `${state} on the next day`);
		});
	} },
	{ name: "Q15 the waves of a voice go on while it listens, and a new day does not stop them", run: (m) => drawn(m, { date: FRIDAY(23, 59, 50), state: "listen" }, ({ page, art, el }) => {
		go(art, 4);
		const seen = new Set<string>();
		for (let i = 0; i < 5; i++) { seen.add(JSON.stringify(picture(el))); go(art, 0.25); }
		strictEqual(seen.size, 5);
		const before = picture(el);
		page.pass(11_000);
		deepStrictEqual([water(el), picture(el)], ["red", before]);
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/logo-liquid.js", anchor: "export const isWeekend = ", lines: 1 },
	{ file: "web/logo-liquid.js", anchor: "export function followWeekend(" },
	{ file: "web/logo-liquid.js", anchor: "export function drawLiquid(" },
	{ file: "web/logo-liquid.js", anchor: "export function drawPlain(" },
	{ file: "web/sendwaves.js", anchor: "export function water(" },
	{ file: "web/sendwaves.js", anchor: "function keepTime(" },
	{ file: "web/sendwaves.js", anchor: "export function runWater(" },
];

export const load = async (_src: string, root: string): Promise<Modules> => ({
	liquid: await import(join(root, "web/logo-liquid.js")) as Modules["liquid"], zig: await import(join(root, "web/zig.js")) as Modules["zig"],
});
