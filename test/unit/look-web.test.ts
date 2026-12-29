import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GUARDS, load } from "./look-web.guards.ts";

// Work 52664c6d: the guard cases of web/look.js on the shipped file, then what the page and its stylesheets do with the marks.

const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));

const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const rulesOf = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "");
const theme = rulesOf("web/theme.css"), style = ["web/logo.css", "web/style.css", "web/insight.css"].map(rulesOf).join("\n");

test("the marks are on the page before it is painted, and a change in another tab reaches it", () => {
	const html = read("web/index.html");
	expect(html.slice(0, html.indexOf("</head>"))).toMatch(/<script type="module" src="[^"]*look-boot\.js" blocking="render"><\/script>/);
	expect(read("web/look-boot.js")).toContain('window.addEventListener("storage", apply);');
});

test("every colour of the page has a light and a dark value, and a chosen look wins over the device's", () => {
	expect(theme).toMatch(/:root \{\s*color-scheme: light dark;/);
	for (const look of ["light", "dark"]) expect(theme).toContain(`:root[data-theme="${look}"] { color-scheme: ${look}; }`);
	// No rule asks the device by itself: it would miss the choice in the settings.
	expect(theme + style).not.toContain("prefers-color-scheme");
});

test("only the two send buttons blur what is behind them, and only they, the logo and the work status drawing keep moving while the page rests", () => {
	const rules = [...style.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((found) => ({ selector: found[1]!.trim(), body: found[2]! }));
	const on = (pattern: RegExp) => rules.filter((rule) => pattern.test(rule.body)).map((rule) => rule.selector);
	expect(on(/backdrop-filter: (?!none)/).filter((selector) => !selector.includes(".send-mode"))).toEqual([]);
	expect(on(/animation: [^;]*infinite/).filter((selector) => !/\.send-mode|\.logo |\.ws-/.test(selector))).toEqual([]);
	expect(theme).not.toMatch(/backdrop-filter|animation/);
});
