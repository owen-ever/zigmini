import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import strings from "../../web/i18n/main.js";
import { lensMap } from "../../web/sendmode.js";
import { GUARDS, load } from "./sendmode-web.guards.ts";

// Ultra send and Swarm send (work 013ff0d3): the guard cases on the shipped web files, then the page's static parts.

const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));

const html = readFileSync(join(ROOT, "web/index.html"), "utf8");
const css = readFileSync(join(ROOT, "web/style.css"), "utf8");
const button = (mode: string) => html.match(new RegExp(`<button[^>]*data-mode="${mode}"[^>]*>`))?.[0] ?? "";

test("the two buttons stand in the message area, so no attachment, reference or document row lies under them, and never submit the form", () => {
	const wrap = html.slice(html.indexOf('<div class="messages-wrap">'), html.indexOf('<div class="ref-tray"'));
	for (const mode of ["ultra", "swarm"]) {
		expect(wrap).toContain(button(mode));
		expect(button(mode)).toContain('type="button"');
		// The page's own tip shows the help, beside the button: below it lies the other button or the text field.
		expect(button(mode)).toMatch(/data-tip-keep data-tip-beside/);
	}
	expect(button("ultra")).toContain('aria-keyshortcuts="Meta+Enter Control+Enter"');
	expect(button("swarm")).toContain('aria-keyshortcuts="Alt+Enter"');
});

test("both languages name the modes and say that a mode uses more tokens than a plain send", () => {
	expect([strings.en["sendmode.ultra"], strings.en["sendmode.swarm"], strings.ko["sendmode.ultra"], strings.ko["sendmode.swarm"]])
		.toEqual(["Ultra send", "Swarm send", "울트라 전송", "스웜 전송"]);
	for (const mode of ["ultra", "swarm"]) {
		expect(strings.en[`sendmode.${mode}.tip`]).toContain("tokens");
		expect(strings.ko[`sendmode.${mode}.tip`]).toContain("토큰");
	}
});

test("reduced motion and reduced transparency have their own rules, and the bending glass needs the class only Chromium gets", () => {
	const glass = css.slice(css.indexOf("/* Ultra send and Swarm send"));
	expect(glass).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.send-mode/);
	expect(glass).toMatch(/@media \(prefers-reduced-transparency: reduce\) \{\s*\.send-mode/);
	expect(glass.match(/url\(#send-lens\)/g)).toHaveLength(1);
	expect(glass).toMatch(/\.send-modes\.refract \.send-mode \{[^}]*url\(#send-lens\)/);
});

test("the lens map is one SVG image of the pill's size", () => {
	const map = lensMap(170);
	expect(map.startsWith("data:image/svg+xml,")).toBe(true);
	expect(decodeURIComponent(map)).toContain('width="170" height="44"');
});

test("the scroll buttons step aside exactly where their place above the two buttons does not fit the message area", () => {
	const number = (pattern: RegExp) => Number(pattern.exec(css)?.[1]);
	const lift = number(/\.messages-wrap:has\(\.send-modes\.open\) \.scroll-nav \{ transform: translateY\(-(\d+)px\)/);
	const size = number(/\.nav-btn \{[^}]*height: (\d+)px/), gap = number(/\.scroll-nav \{[^}]*gap: (\d+)px/);
	const limit = number(/@container \(max-height: (\d+)px\) \{ \.messages-wrap:has\(\.send-modes\.open\) \.nav-btn \{ visibility: hidden/);
	expect(limit).toBe(lift + 2 * size + gap - 1);
});
