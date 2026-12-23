import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import strings from "../../web/i18n/main.js";
import { lensMap } from "../../web/sendmode.js";
import { cssAnimations, cssRules, cssValue, glassBlock, GUARDS, load } from "./sendmode-web.guards.ts";

// Ultra send and Swarm send (work 013ff0d3): the guard cases on the shipped web files, then the page's static parts.
// Work 270511de: what may move inside the two pills, and what stops it, read from the shipped stylesheet.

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

const glass = cssRules(glassBlock(css));
/** The properties each @keyframes of the block drives. */
const driven = new Map<string, Set<string>>();
for (const rule of glass) {
	const name = /^@keyframes (\S+)$/.exec(rule.at)?.[1];
	if (!name) continue;
	const properties = driven.get(name) ?? new Set<string>();
	for (const found of rule.body.matchAll(/(?:^|;)\s*([\w-]+)\s*:/g)) properties.add(found[1]!);
	driven.set(name, properties);
}
/** The rules outside every at-rule that start an animation, with the names of its keyframes. */
const moving = glass.filter((rule) => rule.at === "").map((rule) => ({ rule, names: cssAnimations(rule).map(([name]) => name!) })).filter((entry) => entry.names.length > 0);
/** The parts a selector ends in: its last word, or each choice of a closing :is(). */
const parts = (selector: string) => selector.split(/,(?![^(]*\))/).flatMap((one) => {
	const last = one.trim().split(/\s+(?![^(]*\))/).at(-1)!;
	return /^:is\((.*)\)$/.exec(last)?.[1]?.split(",").map((choice) => choice.trim()) ?? [last];
});

test("at rest only painted pictures move: every keyframe drives transform, translate or opacity, and two animations of one element never drive the same property", () => {
	expect(driven.size).toBeGreaterThan(0);
	expect(moving.length).toBeGreaterThan(0);
	// A property that is laid out or painted again on every frame (the old ring turned a custom property) costs a core.
	expect([...driven].flatMap(([name, properties]) => [...properties].filter((property) => !["transform", "translate", "opacity"].includes(property)).map((property) => `${name}: ${property}`))).toEqual([]);
	expect(moving.flatMap((entry) => entry.names.filter((name) => !driven.has(name)))).toEqual([]);
	// Two animations on one property: the later one wins and the other never shows.
	expect(moving.filter((entry) => {
		const all = entry.names.flatMap((name) => [...driven.get(name)!]);
		return new Set(all).size !== all.length;
	}).map((entry) => entry.rule.selector)).toEqual([]);
});

test("nothing moves unless the group is open, and a hidden button, a covered page and reduced motion each stop every part that moves", () => {
	const movers = moving.flatMap((entry) => parts(entry.rule.selector));
	expect(movers.length).toBeGreaterThan(0);
	expect(moving.filter((entry) => !entry.rule.selector.startsWith(".send-modes.open ")).map((entry) => entry.rule.selector)).toEqual([]);
	// A hidden button is not drawn, so none of its pictures runs.
	expect(glass.filter((rule) => rule.at === "" && rule.selector === ".send-mode[hidden]").map((rule) => cssValue(rule, "display"))).toEqual(["none"]);
	const paused = glass.filter((rule) => rule.at === "" && cssValue(rule, "animation-play-state") === "paused");
	expect(paused.map((rule) => rule.selector.startsWith(".send-modes.open.away "))).toEqual([true]);
	expect(parts(paused[0]!.selector)).toEqual(expect.arrayContaining(movers));
	const calm = glass.filter((rule) => rule.at === "@media (prefers-reduced-motion: reduce)");
	const still = calm.filter((rule) => cssValue(rule, "animation") === "none");
	expect(still.map((rule) => rule.selector.startsWith(".send-modes.open "))).toEqual([true]);
	expect(parts(still[0]!.selector)).toEqual(expect.arrayContaining(movers));
	// Neither a press nor the pointer moves the water there: the press has no shape of its own, and no change takes time.
	const calmed = (part: string, property: string) => calm.filter((rule) => parts(rule.selector).includes(part)).map((rule) => [rule.selector, cssValue(rule, property)]);
	expect(calmed(".waves", "transform")).toEqual([[".send-mode .waves, .send-mode:active .waves", "none"]]);
	expect(calmed(".waves", "transition")).toEqual([[".send-mode .waves, .send-mode:active .waves", "none"]]);
	expect(calmed(".surge", "transition")).toEqual([[".send-mode .surge, .send-mode:active .surge", "none"]]);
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
