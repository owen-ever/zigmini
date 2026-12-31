import { expect, test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./typed-web.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);
const css = await Bun.file(join(ROOT, "web/style.css")).text();

for (const guard of GUARDS) test(`typed message guard: ${guard.name}`, () => guard.run(modules));

test("my bubble keeps typed spaces only where words stand, and its blank lines are the only gaps between paragraphs", () => {
	expect(css).toContain(".msg.mine .msg-text :is(p, h1, h2, h3, h4, h5, h6, th, td) { white-space: pre-wrap; }");
	expect(css).toContain(".msg.mine .msg-text p { margin: 0; }");
});
