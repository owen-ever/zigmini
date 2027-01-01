import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { GUARDS, load } from "./look-web.guards.ts";

// Work 52664c6d: the guard cases of web/look.js on the shipped file, then what the page and its stylesheets do with the marks.

const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));

const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const rulesOf = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "");
// Every stylesheet of the page but the theme, so a new file is held to the same rules.
const theme = rulesOf("web/theme.css"), style = readdirSync(join(ROOT, "web")).filter((name) => name.endsWith(".css") && name !== "theme.css").sort().map((name) => rulesOf(`web/${name}`)).join("\n");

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
	// Work 47ca2c5d: the mark of a step that runs turns too, and so do the mark of a wait in the guide of the first setup and the mark of a
	// model account sign-in while it starts or waits. Each stands still in the low-spec look and with reduced motion.
	const marks = on(/animation: [^;]*infinite/).filter((selector) => !/\.send-mode|\.logo[ -]|\.ws-/.test(selector));
	expect(marks).toEqual([".guide-turning", ".account-turning::before", ".wc-turning"]);
	const calmed = [...style.matchAll(/@media \(prefers-reduced-motion: reduce\) \{((?:[^{}]|\{[^{}]*\})*)\}/g)].map((found) => found[1]!).join("\n");
	for (const mark of marks) {
		expect(style).toContain(`:root[data-lite] ${mark} { animation: none; }`);
		expect(calmed).toContain(`${mark} { animation: none; }`);
	}
	expect(theme).not.toMatch(/backdrop-filter|animation/);
});

test("the line around my message stands out from the page in both looks, and its words come first", () => {
	type Colour = readonly [number, number, number, number];
	const colour = (text: string): Colour => {
		const hex = /^#([0-9a-f]{6})$/.exec(text);
		if (hex) return [0, 2, 4].map((at) => parseInt(hex[1]!.slice(at, at + 2), 16)).concat(1) as unknown as Colour;
		const [, r, g, b, a] = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(text)!.map(Number);
		return [r!, g!, b!, a!];
	};
	const token = (name: string, look: 0 | 1) => colour(new RegExp(`--${name}: light-dark\\((.+?), (#[0-9a-f]+|rgb\\(.+?\\))\\);`).exec(theme)![look + 1]!);
	const over = (top: Colour, under: Colour): Colour => [0, 1, 2].map((i) => top[i]! * top[3] + under[i]! * (1 - top[3])).concat(1) as unknown as Colour;
	const light = (c: Colour) => [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => sum + weight * (c[i]! / 255 <= 0.04045 ? c[i]! / 255 / 12.92 : ((c[i]! / 255 + 0.055) / 1.055) ** 2.4), 0);
	const contrast = (a: Colour, b: Colour) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
	for (const look of [0, 1] as const) {
		const page = token("page", look), bubble = over(token("bubble", look), page), line = over(token("bubble-line", look), bubble);
		expect(contrast(line, page)).toBeGreaterThanOrEqual(3);
		expect(contrast(token("ink-strong", look), bubble)).toBeGreaterThan(2 * contrast(line, bubble));
	}
	expect(style).toMatch(/\.msg\.mine \.msg-text \{[^}]*border: 1px solid var\(--bubble-line\);/);
});
