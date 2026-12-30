import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GUARDS, load, picture } from "./zig-picture-web.guards.ts";

// Improvement 933: the guard cases of the built-in picture on the shipped files.

const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));

test("the app has one drawing of the profile, and it is the main view of the web's picture (improvement 937)", () => {
	const app = readFileSync(join(ROOT, "android/app/src/main/res/drawable/zigmini_profile.xml"), "utf8"), web = readFileSync(join(ROOT, "web/zigmini-profile.svg"), "utf8");
	const main = /<g transform="translate\(0 0\)">.*?<\/g>/.exec(web)![0];
	const defined = (id: string) => new RegExp(`<path id="${id}"[^>]* d="([^"]*)"`).exec(web)![1]!;
	// The body, the eyes, the pupils, the mouth and the bolt, in this order.
	expect([...app.matchAll(/android:pathData="([^"]*)"/g)].map((match) => match[1])).toEqual([defined("body"), ...[...main.matchAll(/ d="([^"]*)"/g)].map((match) => match[1]!), defined("bolt")]);
	const number = (name: string) => [...app.matchAll(new RegExp(`android:${name}="([^"]*)"`, "g"))].map((match) => Number(match[1]));
	const [left, top, width] = /viewBox="([^"]*)"/.exec(web)![1]!.split(" ").map(Number) as [number, number, number];
	const [, x, y, scale] = /<use href="#bolt"[^>]*translate\(([^ ]+) ([^)]+)\) scale\(([^)]+)\)/.exec(main)!.map(Number) as [number, number, number, number];
	const unit = number("viewportWidth")[0]! / width;
	expect(number("scaleX")).toEqual([unit, scale]);
	expect([number("translateX")[0]! / unit, number("translateY")[0]! / unit].map((n) => n.toFixed(4))).toEqual([(-left).toFixed(4), (-top).toFixed(4)]);
	expect([number("translateX")[1], number("translateY")[1], number("strokeWidth")[0]]).toEqual([x, y, Number(/stroke-width="([^"]*)"/.exec(main)![1])]);
});

test("the guards' reading of a path finds the corners and the round sides of a shape", () => {
	// A circle of radius 1 drawn as two relative arcs, as the eyes are, and a square.
	const { zigs } = picture('<svg viewBox="0 0 4 4"><g transform="translate(1 2)"><path d="M-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0z"/><path d="M0 0L2 0L2 3Z"/></g></svg>');
	expect(zigs.map(({ box }) => box.map((n) => Math.round(n * 100) / 100))).toEqual([[0, 1, 3, 5]]);
});
