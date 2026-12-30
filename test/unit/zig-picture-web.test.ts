import { expect, test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load, picture } from "./zig-picture-web.guards.ts";

// Improvement 933: the guard cases of the built-in picture on the shipped files.

const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));

test("the guards' reading of a path finds the corners and the round sides of a shape", () => {
	// A circle of radius 1 drawn as two relative arcs, as the eyes are, and a square.
	const { zigs } = picture('<svg viewBox="0 0 4 4"><g transform="translate(1 2)"><path d="M-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0z"/><path d="M0 0L2 0L2 3Z"/></g></svg>');
	expect(zigs.map(({ box }) => box.map((n) => Math.round(n * 100) / 100))).toEqual([[0, 1, 3, 5]]);
});
