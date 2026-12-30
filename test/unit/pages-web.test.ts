import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GUARDS, load } from "./pages-web.guards.ts";

// Work 52664c6d: the guard cases of web/pages.js and web/menu.js on the shipped files, then the widths that the stylesheet repeats.

const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));

const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

test("the stylesheet changes the page at the widths where web/pages.js does: a phone's, the one up to which the menu is always narrow, and the one below which a column lies over the chat", () => {
	const css = read("web/style.css");
	const widths = new Set([...css.matchAll(/@media \(max-width: (\d+)px\)/g)].map((found) => Number(found[1])));
	// Two are the stylesheet's own: 700px, a chat head without the picture, and 359px, a memo button without its word.
	expect([...widths].sort((a, b) => a - b)).toEqual([359, modules.pages.PHONE, 700, 900]);
	expect([900, 901].map((width) => modules.pages.layoutOf(width).rail)).toEqual([true, false]);
	expect([...css.matchAll(/@media \(min-width: (\d+)px\) and \(max-width: (\d+)px\)/g)].map((found) => [Number(found[1]), Number(found[2])])).toEqual([[modules.pages.PHONE + 1, 1023]]);
	expect([modules.pages.PHONE, modules.pages.PHONE + 1, 1023, 1024].map((width) => modules.pages.layoutOf(width).over)).toEqual([false, true, true, false]);
	expect(read("web/app.js")).toContain("matchMedia(`(max-width: ${PHONE}px)`)");
});

test("every screen but the chat is a labelled part of the page that starts hidden, and the menu has a control for each", () => {
	const html = read("web/index.html");
	for (const [screen, control] of [["inbox", "toggle-inbox"], ["work-page", "toggle-status"], ["settings", "toggle-settings"]] as const) {
		expect(html).toMatch(new RegExp(`<[a-z]+ class="page[^"]*" id="${screen}"[^>]* aria-labelledby="[^"]+"[^>]* hidden>`));
		expect(html).toMatch(new RegExp(`<button type="button" class="nav-item[^"]*" id="${control}"[^>]* aria-controls="${screen}"`));
	}
});
