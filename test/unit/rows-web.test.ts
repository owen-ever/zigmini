import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cssDeclared } from "../fixtures/web-page.ts";
import { GUARDS, load } from "./rows-web.guards.ts";

// Work 52664c6d: the guard cases of web/rows.js on the shipped file.

const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));

test("the picture of a row takes its height from the row, so on the first row of a day it stands under the day", () => {
	const css = readFileSync(join(ROOT, "web/style.css"), "utf8"), picture = ".msg:not(.mine) > .avatar";
	// The day is a block at the top of the row. A picture with a top of its own stood on it.
	expect([cssDeclared(css, ".messages > [data-day]::before", "display"), cssDeclared(css, ".messages > [data-day]::before", "position")]).toEqual(["block", ""]);
	expect([cssDeclared(css, picture, "position"), cssDeclared(css, picture, "top"), cssDeclared(css, picture, "inset")]).toEqual(["absolute", "", ""]);
});
