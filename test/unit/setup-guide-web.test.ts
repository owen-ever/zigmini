import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as guide from "../../web/setup-guide.js";
import * as spot from "../../web/spotlight.js";
import * as tour from "../../web/tour.js";
import { GUARDS, load } from "./setup-guide-web.guards.ts";

// The guide of the first setup (web/setup-guide.js, work 47ca2c5d). Its rules are the guards of setup-guide-web.guards.ts, which
// test/mutation/setup-guide-web.test.ts runs against mutated copies. This file adds what a guard cannot see in a fake document:
// the stylesheet's promise that the guide takes no press, and that the tour and the guide draw one spotlight.

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const modules = await load("", ROOT);

for (const guard of GUARDS) test(`setup-guide guard: ${guard.name}`, async () => { await guard.run(modules); });

test("the guide's panels and ring let every press through to the page, only its bubble takes one, and its mark stands still where less motion is asked for", () => {
	const css = read("web/setup-guide.css").replace(/\/\*[\s\S]*?\*\//g, "");
	const rule = (selector: string) => new RegExp(`(?:^|\\n)${selector.replaceAll(".", "\\.")} \\{([^}]*)\\}`).exec(css)?.[1] ?? "";
	expect(rule(".guide")).toContain("pointer-events: none");
	expect(rule(".guide-bubble")).toContain("pointer-events: auto");
	expect([rule(".guide-shade"), rule(".guide-ring")].map((body) => body === "" || body.includes("pointer-events"))).toEqual([false, false]);
	expect(rule(".guide-turning")).toContain("infinite");
	expect(css).toContain("@media (prefers-reduced-motion: reduce) { .guide-turning { animation: none; } }");
	// Nothing else of the guide moves: no other animation and no transition.
	expect(css.match(/\banimation: (?!none)|\btransition\b/g)).toEqual(["animation: "]);
});

test("the tour and the guide draw one spotlight: what the tour gives out of its hole, shade and bubble place is the spotlight's own", () => {
	for (const name of ["HOLE_PAD", "BUBBLE_GAP", "BUBBLE_MARGIN", "holeBox", "shadeRects", "placeBubble"] as const) expect(tour[name], name).toBe(spot[name]);
	const source = read("web/tour.js");
	expect(source.match(/\bfunction (?:holeBox|shadeRects|placeBubble|setBox|visibleBoxes)\b/g)).toBeNull();
});

test("web/setup-guide.d.ts and web/spotlight.d.ts declare every export of their modules", () => {
	for (const [file, module] of [["web/setup-guide.d.ts", guide], ["web/spotlight.d.ts", spot]] as const) {
		const types = read(file);
		for (const name of Object.keys(module)) expect(types, `${file}: ${name}`).toMatch(new RegExp(`export (?:const|function) ${name}\\b`));
	}
});
