import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import strings from "../../web/i18n/main.js";
import { lensMap } from "../../web/sendmode.js";
import { cssAnimations, cssRules, cssValue, glassBlock, GUARDS, load } from "./sendmode-web.guards.ts";

// Ultra send and Swarm send (work 013ff0d3): the guard cases on the shipped web files, then the page's static parts.
// Work 270511de: what may move inside the two buttons, and what stops it, read from the shipped stylesheet.
// Work 8f3d9769: where the radial skill buttons stand and what they stand over.

const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));

const html = readFileSync(join(ROOT, "web/index.html"), "utf8");
const css = ["web/logo.css", "web/style.css"].map((file) => readFileSync(join(ROOT, file), "utf8")).join("\n");
const button = (mode: string) => html.match(new RegExp(`<button[^>]*data-mode="${mode}"[^>]*>`))?.[0] ?? "";

const declared = (selector: string, property: string, at = "") => glass.filter((rule) => rule.at === at && rule.selector === selector).map((rule) => cssValue(rule, property)).filter(Boolean);

test("the ring is a menu around the send button, at every width the same: Plain on it, then Swarm above and Ultra at its left, none of which submits the form", () => {
	const spot = html.slice(html.indexOf('<div class="send-spot">'), html.indexOf('id="attach-menu"'));
	const items = [...spot.matchAll(/<button [^>]*>/g)].map(String);
	expect(items.map((item) => / id="([^"]+)"/.exec(item)?.[1])).toEqual(["send", "send-plain", "send-swarm", "send-ultra"]);
	expect(spot).toMatch(/<div class="send-modes" id="send-modes" role="menu"/);
	for (const item of items.slice(1)) expect(item).toMatch(/^<button type="button" role="menuitem" .*data-tip-keep/);
	expect(items.slice(1).map((item) => / aria-keyshortcuts="([^"]+)"/.exec(item)?.[1])).toEqual(["Enter", "Alt+Enter", "Meta+Enter Control+Enter"]);
	// Below Swarm lies Ultra, and beside it at the left too; what Ultra's tip would cover above and below it is Swarm and the text.
	expect([button("swarm").includes("data-tip-above"), button("ultra").includes("data-tip-beside")]).toEqual([true, true]);
	expect([declared(".send-modes", "left"), declared(".send-modes", "top"), declared(".send-modes", "--radius")]).toEqual([["50%"], ["50%"], ["124px"]]);
	expect([declared(".send-mode.swarm", "--at"), declared(".send-mode.ultra", "--at"), declared(".send-mode.swarm[hidden] + .ultra", "--at")]).toEqual([["calc(102deg + var(--lean))"], ["calc(138deg + var(--lean))"], ["calc(102deg + var(--lean))"]]);
	expect([declared(".send-mode", "width"), declared(".send-mode.plain", "width")]).toEqual([["60px"], ["54px"]]);
	// All three have the corners of the send button's look; Plain grows out of that button by its scale alone.
	expect([declared(".send-modes", "--corner"), declared(".send-mode", "border-radius"), declared(".send-face", "border-radius"), declared(".send-modes.open .plain .send-face", "scale")])
		.toEqual([["14px"], ["var(--corner)"], ["var(--corner)"], ["1"]]);
	const phone = "@media (max-width: 640px)";
	for (const property of ["left", "top", "--radius", "position"]) expect(declared(".send-modes", property, phone), property).toEqual([]);
});

test("what takes a press beside the ring lies unseen over the page and its open side column but under every dialog, and the stop button lies over it", () => {
	const sheet = cssRules(css), level = (selector: string) => Number(sheet.filter((rule) => rule.at === "" && rule.selector === selector).map((rule) => cssValue(rule, "z-index")).find(Boolean));
	const column = Number(sheet.filter((rule) => rule.selector.startsWith(".app:not(.insight-folded) .insight")).map((rule) => cssValue(rule, "z-index")).find(Boolean));
	const ring = level(".send-modes"), stop = level(".composer-tools:has(.send-modes.open) .stop"), dialog = level(".layer");
	expect([column, ring, stop, dialog].every((value, i, all) => value > (all[i - 1] ?? 0))).toBe(true);
	// The page behind the ring keeps its look: this has a place and nothing that could be seen.
	expect(glass.filter((rule) => rule.selector === ".send-outside").map((rule) => rule.body.replace(/\s+/g, " "))).toEqual(["position: fixed; inset: var(--lost, 0px) 0 0;"]);
});

test("the scroll buttons step up only while the ring is open, by what web/sendmode.js measured, and are away where there is no room for that", () => {
	const open = ".chat:has(.send-modes.open) .scroll-nav";
	expect([declared(".scroll-nav", "translate"), declared(open, "translate"), declared(`${open}.no-room`, "opacity")]).toEqual([[], ["0 calc(var(--step) * -1)"], ["0"]]);
});

test("both languages name the three ways and say that a mode uses more tokens than a plain send", () => {
	expect(["plain", "swarm", "ultra"].flatMap((way) => [strings.en[`sendmode.${way}`], strings.ko[`sendmode.${way}`]])).toEqual(["Plain send", "일반 전송", "Swarm send", "스웜 전송", "Ultra send", "울트라 전송"]);
	expect(["plain", "swarm", "ultra"].map((way) => strings.ko[`sendmode.tag.${way}`])).toEqual(["일반", "스웜", "울트라"]);
	for (const mode of ["ultra", "swarm"]) {
		expect(strings.en[`sendmode.${mode}.tip`]).toContain("tokens");
		expect(strings.ko[`sendmode.${mode}.tip`]).toContain("토큰");
	}
});

test("reduced motion and reduced transparency have their own rules, and the bending glass needs the class only Chromium gets", () => {
	const glass = glassBlock(css);
	expect(glass).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.send-mode/);
	expect(glass).toMatch(/@media \(prefers-reduced-transparency: reduce\) \{\s*\.send-mode/);
	expect(glass.match(/url\(#send-lens\)/g)).toHaveLength(1);
	expect(glass).toMatch(/\.send-modes\.refract \.send-mode\[data-mode\] \.send-face \{[^}]*url\(#send-lens\)/);
});

const glass = cssRules(glassBlock(css));
/** The properties each @keyframes of the buttons and of their water drives; the logo shares the water, so its two stand in logo.css. */
const driven = new Map<string, Set<string>>();
for (const rule of cssRules(css)) {
	const name = /^@keyframes (send-\S+)$/.exec(rule.at)?.[1];
	if (!name) continue;
	const properties = driven.get(name) ?? new Set<string>();
	for (const found of rule.body.matchAll(/(?:^|;)\s*([\w-]+)\s*:/g)) properties.add(found[1]!);
	driven.set(name, properties);
}
/** The rules outside every at-rule that start an animation without an end, with the names of its keyframes. */
const moving = glass.filter((rule) => rule.at === "" && /\binfinite\b/.test(cssValue(rule, "animation"))).map((rule) => ({ rule, names: cssAnimations(rule).map(([name]) => name!) })).filter((entry) => entry.names.length > 0);
/** The parts a selector ends in: its last word, or each choice of a closing :is(). */
const parts = (selector: string) => selector.split(/,(?![^(]*\))/).flatMap((one) => {
	const last = one.trim().split(/\s+(?![^(]*\))/).at(-1)!;
	return /^:is\((.*)\)$/.exec(last)?.[1]?.split(",").map((choice) => choice.trim()) ?? [last];
});

test("at rest only painted pictures move: every keyframe drives transform, translate, scale or opacity, and two animations of one element never drive the same property", () => {
	expect(driven.size).toBeGreaterThan(0);
	expect(moving.length).toBeGreaterThan(0);
	// A property that is laid out or painted again on every frame (the old ring turned a custom property) costs a core.
	expect([...driven].flatMap(([name, properties]) => [...properties].filter((property) => !["transform", "translate", "scale", "opacity"].includes(property)).map((property) => `${name}: ${property}`))).toEqual([]);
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
	// Reduced motion draws none of the pictures (they all lie in .mat, below): plain colours, there and gone at once.
	const calm = "@media (prefers-reduced-motion: reduce)", face = ".send-modes .send-mode[data-mode] .send-face";
	expect([declared(".send-mode .mat", "display", calm), declared(face, "background", calm), declared(face, "transition", calm), declared(face, "transform", calm)]).toEqual([["none"], ["var(--solid)"], ["none"], ["none"]]);
});

test("the ring has the app's pace, 320ms out, 200ms back and 340ms after a choice, and no time at all where the page's pace is none", () => {
	expect([declared(".chat", "--ring-open"), declared(".chat", "--ring-away"), declared(".chat:has(.send-modes:not(.open) .picked)", "--ring-away")])
		.toEqual([["min(320ms, var(--move-open) * 999)"], ["min(200ms, var(--move-close) * 999)"], ["min(340ms, var(--move-close) * 999)"]]);
	// Closed, nothing of it is drawn: no glass stays on the page after the move.
	expect([declared(".send-modes", "visibility"), declared(".send-modes.open", "visibility")]).toEqual([["hidden"], ["visible"]]);
	const timed = [".send-modes", ".scroll-nav", ".send-band", ".send-mode.plain .send-face", ".send-mode[data-mode] .send-face"];
	for (const selector of timed) for (const change of declared(selector, "transition").flatMap((value) => value.split(/,(?![^(]*\))/))) expect(change, selector).toMatch(/var\(--ring-away\)|^\s*transform var\(--push/);
	expect([declared(".send-modes.open .send-band", "transition-duration"), declared(".send-modes.open .plain .send-face", "transition-duration"), declared(".send-modes.open .send-mode[data-mode] .send-face", "--time")])
		.toEqual([["var(--ring-open)"], ["var(--ring-open)"], ["calc(var(--ring-open) * 0.87)"]]);
});

test("the lens map is one SVG image of a button's size and corner", () => {
	const map = lensMap();
	expect(map.startsWith("data:image/svg+xml,")).toBe(true);
	expect(decodeURIComponent(map)).toContain('width="60" height="60" rx="14"');
});

test("the low-spec look draws none of the pictures that move, bends and blurs nothing behind the buttons, and moves no button", () => {
	const low = glass.filter((rule) => rule.selector.startsWith(":root[data-lite] "));
	const said = (selector: string, property: string) => low.filter((rule) => rule.selector.split(", ").includes(`:root[data-lite] ${selector}`)).map((rule) => cssValue(rule, property)).filter(Boolean);
	// Every moving picture is a layer inside .mat (web/index.html and web/sendwaves.js).
	expect(said(".send-mode .mat", "display")).toEqual(["none"]);
	for (const mode of ["ultra", "swarm"]) expect(html.slice(html.indexOf(button(mode)))).toMatch(/^<button[^>]*><span class="send-face">\s*<span class="mat"/);
	const face = ".send-modes .send-mode[data-mode] .send-face";
	expect([said(face, "backdrop-filter"), said(face, "transition"), said(face, "transform")]).toEqual([["none"], ["none"], ["none"]]);
});

test("on a page too narrow for the whole row the memo button shows its icon alone, so the send button and the ring stay on the page", () => {
	const narrow = cssRules(css).filter((rule) => rule.at === "@media (max-width: 359px)" && rule.selector === "#toggle-memo");
	expect(narrow.map((rule) => cssValue(rule, "font-size"))).toEqual(["0"]);
});
