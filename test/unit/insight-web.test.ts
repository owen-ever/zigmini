import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as i18n from "../../web/i18n.js";
import * as insight from "../../web/insight.js";
import { GUARDS } from "./insight-web.guards.ts";

i18n.setLanguage("ko");

for (const guard of GUARDS) test(`insight-web guard: ${guard.name}`, () => guard.run({ insight, i18n }));

const WEB = join(import.meta.dir, "../../web");
const read = (name: string): string => readFileSync(join(WEB, name), "utf8");
const names = (text: string, pattern: RegExp): Set<string> => new Set([...text.matchAll(pattern)].map((match) => match[1]!));

test("insight.css takes every colour and shape from the theme, and nothing in it moves or blurs", () => {
	const css = read("insight.css").replace(/\/\*[\s\S]*?\*\//g, "").replace(/url\("data:[^"]*"\)/g, "url()");
	// A colour written out here would have one value for both themes: every one is a name of theme.css.
	expect(css.match(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|color-mix|light-dark)\(/g) ?? []).toEqual([]);
	expect(css.match(/\b(?:transition|animation|backdrop-filter|filter)\s*:|@keyframes|\bblur\(/g) ?? []).toEqual([]);
	const defined = new Set(["theme.css", "icons.css", "style.css", "insight.css"].flatMap((file) => [...names(read(file), /(--[\w-]+)\s*:/g)]));
	expect([...names(css, /var\((--[\w-]+)/g)].filter((name) => !defined.has(name))).toEqual([]);
});

test("index.html loads insight.css after style.css and names each section by the title its module draws", () => {
	const html = read("index.html");
	expect(html.indexOf('href="/insight.css"')).toBeGreaterThan(html.indexOf('href="/style.css"'));
	expect(html).toMatch(/<section class="usage" id="usage" aria-labelledby="usage-title">/);
	expect(html).toMatch(/<section class="todo" id="todo" aria-labelledby="todo-title">/);
	for (const id of ["insight-strip", "work-counts", "work-notes", "work-detail"]) expect(html).toContain(`id="${id}"`);
	// The titles themselves come from the modules: a second element with one of these ids in the page would name the section twice.
	expect(html).not.toContain('id="usage-title"');
	expect(html).not.toContain('id="todo-title"');
});
