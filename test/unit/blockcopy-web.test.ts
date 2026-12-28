import { expect, test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./blockcopy-web.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);
const css = await Bun.file(join(ROOT, "web/style.css")).text();

for (const guard of GUARDS) test(`block copy guard: ${guard.name}`, () => guard.run(modules));

test("an answer that is still written keeps the place of the buttons and shows none", () => {
	expect(css).toContain(".msg-text.streaming .block-copy { visibility: hidden; }");
	// Both events of a live answer draw the message with its buttons.
	expect(modules.app).toContain('renderMessage(item.text, (item.text.dataset.raw ?? "") + e.data.delta);');
	expect(modules.app).toContain("renderMessage(item.text, e.data.text);");
});
