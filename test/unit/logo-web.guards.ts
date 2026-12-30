import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as LogoModule from "../../web/logo.js";
import type { LogoState } from "../../web/logo-state.js";
import type * as ZigModule from "../../web/zig.js";
import { type El, LogoPage, withDrawing } from "../fixtures/logo-page.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Work 129dc19a: the logo of the page: which drawing stands in which look, the letters of the brand, and the clock they all share
// (web/logo.js, web/logo-bi.js). The glass and the still logo are logo-liquid-web.guards.ts.

export interface Modules { readonly logo: typeof LogoModule; readonly zig: typeof ZigModule }

export const STATES: readonly LogoState[] = ["wait", "rest", "listen", "talk", "work", "call", "hand", "done"];

/** Opens a page with the logo and gives it to the case once the drawing had its time to load. */
const on = (over: ConstructorParameters<typeof LogoPage>[0], run: (m: Modules, page: LogoPage, show: (state: LogoState) => void) => Promise<void> | void, prepare: (page: LogoPage) => void = () => {}) => async (m: Modules) => {
	const page = new LogoPage(over);
	prepare(page);
	await withDrawing(page, async () => {
		const { show } = m.logo.mountLogo(page.brand as unknown as HTMLElement, { win: page.win, random: () => 0.5, now: () => page.date } as unknown as Parameters<Modules["logo"]["mountLogo"]>[1]);
		await page.settled();
		await run(m, page, show);
	});
};
/** Which drawing stands there: the letters of the brand, the glass, or the still one. */
const kind = (page: LogoPage) => page.art.children.map((art) => (art.tag === "svg" ? "brand" : art.named("w").length > 0 ? "glass" : "still"));
/** The letters of the brand, Zig's body and the bodies of the two minis. */
const brand = (page: LogoPage) => {
	const svg = page.art.children[0]!, zig = (d: string) => svg.tagged("path").find((path) => path.getAttribute("d") === d);
	const stands = (m: Modules, state: LogoState) => {
		const v = m.zig.poseOf(state, 9, { calm: true, tight: true, loud: true }), bolt = m.zig.at(v.bx, v.by, v.bk, v.br);
		return zig(m.zig.bodyShape(v)) !== undefined && svg.tagged("path").some((path) => path.getAttribute("transform") === bolt);
	};
	return { letters: svg.children[0]!, stands };
};
const waits = (page: LogoPage) => [page.frames.size, page.timers.size];
const minis = (page: LogoPage) => page.art.children[0]!.tagged("g").filter((g) => g.children.filter((part: El) => part.tag === "ellipse").length === 2 && g.children[0]!.tag === "path" && g.children.length === 4).map((g) => g.children[0]!.getAttribute("fill"));

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "G01 each look has its drawing, and a change of the look changes it at once: the brand's letters, glass over water, or the still logo", run: on({}, async (_, page) => {
		deepStrictEqual(kind(page), ["brand"]);
		await page.mark({ "data-high": "" });
		deepStrictEqual(kind(page), ["glass"]);
		await page.mark({ "data-high": null, "data-lite": "" });
		deepStrictEqual(kind(page), ["still"]);
		await page.mark({ "data-lite": null });
		deepStrictEqual(kind(page), ["brand"]);
	}) },
	{ name: "G02 the colours chosen in the settings win over the device's; without a choice the device's change does", run: on({ dark: true }, async (m, page) => {
		const ink = () => brand(page).letters.getAttribute("fill"), { day, night } = m.zig.C;
		strictEqual(ink(), day);
		await page.mark({ "data-theme": "light" });
		strictEqual(ink(), night);
		await page.device("color-scheme: dark", false);
		await page.mark({ "data-theme": "dark" });
		strictEqual(ink(), day);
		await page.mark({ "data-theme": null });
		strictEqual(ink(), night);
		await page.device("color-scheme: dark", true);
		strictEqual(ink(), day);
	}) },
	{ name: "G03 the name stays in letters until a drawing is ready; where the glass cannot be drawn the brand's letters stand; a screen reader never hears the art", async run(m) {
		await on({}, (_, page) => { deepStrictEqual([page.brand.classes.has("drawn"), page.art.getAttribute("aria-hidden")], [true, "true"]); })(m);
		const warn = console.warn, heard: unknown[] = [];
		console.warn = (...words: unknown[]) => { heard.push(words[0]); };
		try {
			for (const mark of ["data-high", "data-lite"]) await on({ marks: [mark] }, (_, page) => {
				deepStrictEqual([page.brand.classes.has("drawn"), kind(page), page.heard.get("visibilitychange")!.size], [true, ["brand"], 1]);
			}, (page) => { page.broken = true; })(m);
		} finally { console.warn = warn; }
		deepStrictEqual(heard, ["logo:", "logo:"]);
	} },
	{ name: "G04 the logo goes on in its state when the look or the colours change", run: on({}, async (m, page, show) => {
		show("call");
		page.pass(3000);
		ok(!brand(page).stands(m, "wait"));
		await page.mark({ "data-theme": "dark" });
		ok(brand(page).stands(m, "call"));
		await page.mark({ "data-high": "" });
		show("done");
		await page.mark({ "data-high": null });
		ok(brand(page).stands(m, "done"));
	}) },
	{ name: "G05 a waiting Zig costs one timer until its next blink and is drawn only while it blinks; one that rests or is done costs nothing", run: on({}, (_, page, show) => {
		deepStrictEqual(waits(page), [0, 1]);
		const { due } = [...page.timers.values()][0]!;
		ok(due > 1000 && due < 6000);
		strictEqual(page.pass(due - 20), 0, "nothing is drawn before the blink");
		const drawn = page.pass(400);
		ok(drawn >= 3 && drawn <= 8, `${drawn} pictures of a blink`);
		deepStrictEqual(waits(page), [0, 1]);
		for (const state of ["rest", "done"] as const) {
			show(state);
			ok(page.pass(1000) > 20);
			page.pass(1500);
			deepStrictEqual([waits(page), page.pass(60_000)], [[0, 0], 0], state);
		}
	}) },
	{ name: "G06 what moves is drawn 30 times a second, also on a display with more frames, and only what changed is written", run: on({}, (_, page, show) => {
		for (const state of ["work", "talk", "listen", "call", "hand"] as const) {
			show(state);
			page.pass(2000);
			for (const hertz of [60, 120]) {
				// While they hand work on, the figures stand still for moments between two bobs.
				const drawn = page.pass(2000, hertz), least = state === "hand" ? 40 : 56;
				ok(drawn >= least && drawn <= 62, `${state} at ${hertz}: ${drawn}`);
			}
		}
	}) },
	{ name: "G07 nothing is drawn while the page is covered or the logo is not on the screen, and it goes on when it is seen again", run: on({}, (_, page, show) => {
		show("work");
		page.pass(500);
		for (const [away, back] of [[() => page.cover(true), () => page.cover(false)], [() => page.see(false), () => page.see(true)]] as const) {
			away();
			deepStrictEqual([waits(page), page.pass(5000)], [[0, 0], 0]);
			show("wait");
			show("work");
			deepStrictEqual(waits(page), [0, 0]);
			back();
			ok(page.pass(1000) >= 28);
		}
	}) },
	{ name: "G08 a device that asks for less motion and the low-spec look show the still picture of every state and ask for no clock", async run(m) {
		await on({ reduced: true }, async (_, page, show) => {
			for (const state of STATES) {
				show(state);
				deepStrictEqual([brand(page).stands(m, state), waits(page)], [true, [0, 0]], state);
			}
			show("work");
			await page.device("reduced-motion: reduce", false);
			ok(page.pass(1000) >= 28);
			await page.device("reduced-motion: reduce", true);
			deepStrictEqual([brand(page).stands(m, "work"), waits(page), page.pass(1000)], [true, [0, 0], 0]);
			await page.mark({ "data-high": "" });
			show("talk");
			deepStrictEqual([kind(page), page.frames.size, page.pass(1000)], [["glass"], 0, 0]);
		})(m);
		await on({ marks: ["data-lite"] }, (_, page, show) => {
			for (const state of STATES) {
				show(state);
				deepStrictEqual([kind(page), waits(page), page.pass(100)], [["still"], [0, 0], 0], state);
			}
		})(m);
	} },
	{ name: "G09 the two minis are letters in every state but the one with running works, where the first wakes up green and the second blue", async run(m) {
		for (const dark of [false, true]) await on({ dark }, (_, page, show) => {
			const ink = m.zig.tint(dark ? m.zig.C.day : m.zig.C.night, "#000000", 0), awake = m.zig.MINI.map((colour) => m.zig.tint(colour, "#000000", 0));
			for (const state of STATES) {
				show(state);
				page.pass(3000);
				deepStrictEqual(minis(page), state === "hand" ? awake : [ink, ink], state);
			}
		})(m);
	} },
	{ name: "G10 the letters are the brand's: five contours in one path, 8.57 units long, with Zig between z and g", run: on({}, (_, page) => {
		const svg = page.art.children[0]!, d = brand(page).letters.getAttribute("d")!;
		deepStrictEqual([svg.getAttribute("viewBox"), d.split("Z").length - 1, svg.children[1]!.getAttribute("transform")], ["-0.02 -1.52 8.61 3.16", 5, "translate(1.925 0)"]);
		ok(d.startsWith("M0 -0.45A0.05 0.05 0 0 1 0.05 -0.5L1.11 -0.5A0.05 0.05 0 0 1 1.16 -0.45"));
	}) },
	{ name: "G11 a state that comes after a long quiet shows from its beginning: the time the clock slept does not count for it", run: on({}, (m, page, show) => {
		const asleep = m.zig.tint(m.zig.C.night, "#000000", 0), awake = m.zig.MINI.map((colour) => m.zig.tint(colour, "#000000", 0));
		for (const before of ["wait", "rest", "done"] as const) {
			show(before);
			page.pass(50_000);
			show("hand");
			page.pass(300);
			deepStrictEqual(minis(page), [asleep, asleep], `${before}: no bolt has come yet`);
			page.pass(3000);
			deepStrictEqual(minis(page), awake);
		}
	}) },
	{ name: "G12 a look that changes while the logo moves does not give the new drawing the time the page has been open", run: on({}, async (m, page, show) => {
		const asleep = m.zig.tint(m.zig.C.day, "#000000", 0);
		show("work");
		page.pass(50_000);
		await page.mark({ "data-theme": "dark" });
		show("hand");
		page.pass(300);
		deepStrictEqual(minis(page), [asleep, asleep]);
	}) },
	{ name: "G13 a look that is chosen while another one still loads is the one that stays, and the late drawing leaves nothing behind", run: on({}, async (_, page) => {
		void page.mark({ "data-high": "" });
		await page.mark({ "data-high": null });
		deepStrictEqual([kind(page), page.heard.get("visibilitychange")!.size], [["brand"], 1]);
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/logo.js", anchor: "export function mountLogo(" },
	{ file: "web/logo-bi.js", anchor: "export function drawBi(" },
];

export const load = async (_src: string, root: string): Promise<Modules> => {
	// The page loads this one when a look asks for it. Loaded before, it is there after a turn, and no case waits for the disk.
	await import(join(root, "web/logo-liquid.js"));
	return { logo: await import(join(root, "web/logo.js")) as Modules["logo"], zig: await import(join(root, "web/zig.js")) as Modules["zig"] };
};
