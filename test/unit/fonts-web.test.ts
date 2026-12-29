import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as server from "../../src/fonts.ts";
// @ts-expect-error plain browser module without type declarations
import { describeEvent } from "../../web/devlog.js";
import * as web from "../../web/fonts.js";
import type { Dictionary } from "../../web/i18n.js";
import * as i18n from "../../web/i18n.js";
import { GUARDS, LIMITS, REFUSALS } from "./fonts-web.guards.ts";
import { dictionaryProblems } from "./i18n-dictionaries.ts";
import { appFunction } from "./settings-i18n-web.guards.ts";

// The user's font on the web (work 2818469f). The rules of web/fonts.js are guarded in fonts-web.guards.ts; this file checks
// the page they are bound to: index.html, boot.js, app.js, devlog.js, font.css, the typings and the dictionary.

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const html = read("web/index.html");
const app = read("web/app.js");
const boot = read("web/boot.js");
const css = read("web/font.css");
const strings = (await import(join(ROOT, "web/i18n/fonts.js"))).default as Dictionary;

afterEach(() => void i18n.setLanguage("en", null));

for (const guard of GUARDS) test(`web fonts guard: ${guard.name}`, () => guard.run({ web, i18n, strings }));

test("the web and the gateway name the same path, limits and refusals", () => {
	expect(web.FONTS_PATH).toBe(server.FONTS_PATH);
	expect(LIMITS).toEqual({ maxBytes: server.FONT_MAX_BYTES, maxFonts: server.MAX_FONTS });
	const gateway = read("src/fonts.ts");
	const codes = new Set([...gateway.matchAll(/error: "([a-z_]+)"/g)].map((match) => match[1]!).concat([...gateway.matchAll(/^export type FontError = (.+);$/gm)].flatMap((line) => [...line[1]!.matchAll(/"([a-z_]+)"/g)].map((match) => match[1]!))));
	expect([...codes].sort()).toEqual(REFUSALS.map(([code]) => code).sort());
});

test("the font is one row of the Display card directly under low-spec mode, with a status line, a file input for .ttf and .otf and a question before a delete", () => {
	const start = html.indexOf('id="look-settings"');
	const card = html.slice(start, html.indexOf("</section>", start));
	expect([...card.matchAll(/<div class="set-row"(?: id="([^"]+)")?>/g)].map((match) => match[1])).toEqual([undefined, "toggle-lite-row", "font-settings"]);
	expect(html.match(/id="font-settings"/g)).toHaveLength(1);
	const section = card.slice(card.indexOf('id="font-settings"'));
	expect(section).toContain('<div class="set-name"><label id="font-title" for="font-choice" data-i18n="fonts.title">Font</label></div>');
	expect(section).toContain('<select class="access-input" id="font-choice" aria-describedby="font-summary font-note" disabled></select>');
	expect(section).toContain('<p class="font-sample" id="font-sample" data-i18n="fonts.sample"></p>');
	expect(section).toContain('<button type="button" class="text-btn primary" id="font-use" data-i18n="fonts.use" disabled>');
	expect(section).toContain('<button type="button" class="text-btn" id="font-upload" data-i18n="fonts.upload" disabled>');
	expect(section).toContain('<button type="button" class="text-btn" id="font-delete" data-i18n="fonts.delete" hidden>');
	expect(section).toContain('<input type="file" id="font-file" accept=".ttf,.otf" hidden>');
	expect(section).toContain('<div class="inbox-dismiss mode-cancel" id="font-confirm" hidden>');
	expect(section).toContain('<button type="button" class="text-btn danger" id="font-delete-confirm" data-i18n="fonts.delete.confirm">');
	expect(section).toContain('<button type="button" class="text-btn" id="font-delete-keep" data-i18n="common.keep">');
	expect(section).toContain('<p class="enroll-message" id="font-status" role="status" aria-live="polite"></p>');
	expect(section).toContain('<p class="update-note" id="font-note" hidden></p>');
	for (const key of [...section.matchAll(/data-i18n="(fonts\.[^"]+)"/g)].map((match) => match[1]!)) {
		expect(strings.en[key], key).toBeTruthy();
		expect(strings.ko[key], key).toBeTruthy();
	}
});

test("app.js binds every node of the section to the page's fonts, follows fonts.updated and reads again after a reconnect", () => {
	expect(app).toContain('import { mountFontSettings, pageFonts } from "./fonts.js";');
	const mount = app.slice(app.indexOf("const fonts = pageFonts();"), app.indexOf("});", app.indexOf("mountFontSettings(fonts, {")));
	expect(mount.startsWith("const fonts = pageFonts();\nmountFontSettings(fonts, {\n\tdocument, ")).toBe(true);
	const bound = [...mount.matchAll(/\$\("([^"]+)"\)/g)].map((match) => match[1]!).sort();
	const section = html.slice(html.indexOf('id="font-settings"'), html.indexOf("</section>", html.indexOf('id="font-settings"')));
	const nodes = [...section.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]!).filter((id) => !["font-settings", "font-title", "font-summary"].includes(id)).sort();
	expect(bound).toEqual(nodes);
	expect(app.indexOf("const fonts = pageFonts();")).toBeGreaterThan(app.indexOf("await readUiLanguage(true);"));
	expect(app).toContain(`\t\tcase "${server.FONTS_EVENT}":\n\t\t\tfonts.updated(e.data);\n\t\t\treturn;\n`);
	expect(appFunction(app, "connect")).toContain("\t\tvoid readUiLanguage();\n\t\tvoid fonts.read();\n");
});

test("boot.js starts the fonts beside the language, waits for neither answer of theirs and says when the app is up, also after an app that failed", () => {
	expect(boot).toContain('import { pageFonts } from "./fonts.js";');
	const start = boot.indexOf("\nvoid pageFonts().start();\n");
	expect(start).toBeGreaterThan(0);
	expect(start).toBeLessThan(boot.indexOf("\nawait pickLanguage();\n"));
	expect(boot.endsWith('\nawait pickLanguage();\ntry {\n\tawait import("./app.js");\n} finally {\n\tvoid pageFonts().appReady();\n}\n')).toBe(true);
	expect(boot).not.toMatch(/await pageFonts\(\)/);
});

test("the script behind the link of the default font reads the key and the address that web/fonts.js writes", () => {
	const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((match) => match[1]!);
	const gate = `<link rel="stylesheet" href="${links[0]}"><script id="font-default-gate">{ const link = document.currentScript.previousElementSibling; `
		+ `link.disabled = localStorage.getItem("${web.FONT_DEFAULT_KEY}") != link.getAttribute("href"); }</script>\n<link rel="stylesheet" href="/font.css">`;
	expect(html).toContain(gate);
	expect(html.match(/font-default-gate/g)).toHaveLength(1);
	const fonts = read("web/fonts.js");
	expect(fonts).toContain('sheet: document.getElementById("font-default-gate").previousElementSibling,');
	// The family that web/fonts.js loads is the one font.css names first, in the sheet of that link.
	const family = /^const DEFAULT_FACE = '16px "([^"]+)"';$/m.exec(fonts)?.[1];
	expect(family).toBeTruthy();
	expect(css).toContain(`--font-default: "${family}",`);
	expect(read(`web${links[0]}`)).toContain(`font-family: '${family}';`);
});

test("only web/fonts.js writes --font-ui, and no script of the web sets a font family but the sample's", () => {
	const scripts = [...new Bun.Glob("**/*.js").scanSync(join(ROOT, "web"))].filter((file) => !file.startsWith("vendor/")).sort();
	expect(scripts).toContain("fonts.js");
	expect(scripts.filter((file) => read(`web/${file}`).includes("--font-ui"))).toEqual(["fonts.js"]);
	expect(scripts.filter((file) => /\.fontFamily\s*=/.test(read(`web/${file}`)))).toEqual(["fonts.js"]);
	expect(read("web/fonts.js").match(/\.fontFamily\s*=/g)).toHaveLength(1);
});

test("the event log files fonts.updated under system", () => {
	expect(describeEvent("in", { type: server.FONTS_EVENT, data: { selected: null, fonts: [], limits: LIMITS } }).cat).toBe("system");
});

test("the rules of the font row stand at the end of font.css, each above a class rule of style.css, and name no font and no colour", () => {
	const rules = css.slice(css.indexOf("/* The font item of the settings (web/fonts.js)")).replace(/^\/\*[\s\S]*?\*\/\n/, "").trimEnd().split("\n");
	expect(rules.length).toBeGreaterThan(0);
	for (const rule of rules) {
		// font.css comes before style.css, so a rule of the row wins only with an id in its selector.
		expect(rule.replace(/^@media[^{]+\{\s*/, ""), rule).toMatch(/^#font-settings\b/);
		expect(rule).not.toMatch(/font-family|#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch|light-dark)\(/);
	}
	const theme = read("web/theme.css");
	for (const [, name] of rules.join("\n").matchAll(/var\((--[\w-]+)\)/g)) expect(theme, name).toContain(`\t${name}: `);
	expect(read("web/style.css")).not.toMatch(/font-sample|font-more|#font-settings|#font-confirm/);
});

test("the fonts dictionary has the same keys and placeholders in English and Korean and uses no long dash", () => {
	expect(dictionaryProblems(strings)).toEqual([]);
	const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
	for (const key of Object.keys(strings.en)) expect(names(strings.ko[key]!), key).toEqual(names(strings.en[key]!));
	expect(Object.keys(strings.en).filter((key) => !key.startsWith("fonts."))).toEqual([]);
	for (const lang of ["en", "ko"] as const) expect(Object.entries(strings[lang]).filter(([, text]) => /[\u2013\u2014]/.test(text)).map(([key]) => key), lang).toEqual([]);
});

test("web/fonts.d.ts declares every export of web/fonts.js", () => {
	const types = read("web/fonts.d.ts");
	for (const name of Object.keys(web)) expect(types, name).toMatch(new RegExp(`export (?:const|function) ${name}\\b`));
});
