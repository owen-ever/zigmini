import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GUARDS, load } from "./motion-web.guards.ts";

// Work 52664c6d, opening and closing, and work 2a31df47, the switches that slide: the guard cases of web/motion.js on the shipped
// file, then the one rule of web/DESIGN.md 6 as the stylesheets hold it. What a browser does with these rules is checked in a browser
// (.omo/evidence/ui-renewal-52664c6d/motion/motion-check.ts); here only what a stylesheet says is read.

const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));

const rulesOf = (path: string) => readFileSync(join(ROOT, path), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const theme = rulesOf("web/theme.css");
const parts = ["web/style.css", "web/insight.css", "web/logo.css", "web/font.css", "web/icons.css", "web/setup-steps.css", "web/workchat.css", "web/worktodo.css"].map(rulesOf).join("\n");
/** Every value a stylesheet gives to a name. */
const given = (css: string, name: string) => [...css.matchAll(new RegExp(`(?<![\\w-])${name}\\s*:\\s*([^;{}]+)`, "g"))].map((found) => found[1]!.trim());
/** The rules that hold only declarations: a selector and what it sets. */
const flat = [...parts.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((found) => ({ selector: found[1]!.trim(), body: found[2]! }));
/** Every declaration that takes one of the three names of the pace. */
const paced = [...parts.matchAll(/(?<![\w-])([\w-]+)\s*:\s*([^;{}]*var\(--move-(?:open|close|ease)\)[^;{}]*)/g)].map((found) => ({ property: found[1]!, value: found[2]!.trim() }));

test("the pace of opening and closing stands once, in theme.css, and is 0 in its three exceptions", () => {
	expect(given(theme, "--move-open")).toEqual(["240ms", "0s", "0s", "0s"]);
	expect(given(theme, "--move-close")).toEqual(["180ms", "0s", "0s", "0s"]);
	expect(given(theme, "--move-ease")).toEqual(["cubic-bezier(0, 0, 0.58, 1)"]);
	const zero = "\\{ --move-open: 0s; --move-close: 0s; \\}";
	expect(theme).toMatch(new RegExp(`:root\\[data-lite\\] ${zero}`));
	expect(theme).toMatch(new RegExp(`@media \\(prefers-reduced-motion: reduce\\) \\{ :root ${zero} \\}`));
	// A browser that cannot keep a closing part out of reach lets nothing glide, so no part is reachable while it leaves.
	expect(theme).toMatch(new RegExp(`@supports not \\(interactivity: inert\\) \\{ :root ${zero} \\}`));
});

test("no part sets the pace or repeats an exception: the low-spec switch and reduced motion are told in theme.css alone", () => {
	expect(given(parts, "--move-(?:open|close|ease)")).toEqual([]);
	expect(flat.filter((rule) => rule.selector.includes("data-lite") && rule.body.includes("--move-")).map((rule) => rule.selector)).toEqual([]);
	// What a part says for reduced motion is about its own moves; none of those blocks names the shared pace.
	const calmed = [...parts.matchAll(/@media \(prefers-reduced-motion: reduce\) \{((?:[^{}]|\{[^{}]*\})*)\}/g)].map((found) => found[1]!);
	expect(calmed.length).toBeGreaterThan(0);
	expect(calmed.filter((block) => block.includes("--move-"))).toEqual([]);
});

test("the pace is a transition's alone, so nothing with it keeps running, and it never moves a width", () => {
	expect(paced.length).toBeGreaterThan(10);
	// The radial skill buttons have the app's pace, which is none where this one is none (test/unit/sendmode-web.test.ts).
	expect([...new Set(paced.map((use) => use.property))].sort()).toEqual(["--ring-away", "--ring-open", "transition", "transition-duration", "transition-timing-function"]);
	const moved = new Set(paced.filter((use) => use.property === "transition").flatMap((use) => use.value.split(",").map((piece) => piece.trim().split(/\s+/)[0]!)));
	expect(moved.has("transform") && moved.has("opacity")).toBe(true);
	// A width that glides would lay the text beside it out again on every frame: the chat gets its final width at once.
	const widths = ["all", "width", "min-width", "max-width", "inline-size", "grid-template-columns", "flex-basis", "flex", "left", "right", "inset", "margin-inline", "padding-inline", "font-size"];
	expect([...moved].filter((property) => widths.includes(property))).toEqual([]);
	expect(flat.filter((rule) => rule.selector === ".app").length).toBeGreaterThan(0);
	expect(flat.filter((rule) => rule.selector === ".app" && /transition/.test(rule.body))).toEqual([]);
});

/** What the rule with exactly this selector sets, by property. */
const rule = (selector: string) => Object.fromEntries(flat.filter((one) => one.selector === selector)
	.flatMap((one) => one.body.split(";")).map((line) => line.trim()).filter(Boolean).map((line) => [line.slice(0, line.indexOf(":")).trim(), line.slice(line.indexOf(":") + 1).trim()]));

test("every switch slides at the page's pace: the knob, the track and the words of a choice take the shared names, and no rule of a switch has a time of its own", () => {
	const pace = "var(--move-open) var(--move-ease)";
	expect(rule(".switch").transition).toBe(`--on ${pace}`);
	expect(rule(".switch::before").transition).toBe(`transform ${pace}`);
	expect(rule(".segment").transition).toBe(`--on ${pace}`);
	const own = flat.filter((one) => /\.(?:switch|segments?)(?![\w-])/.test(one.selector));
	expect(own.length).toBeGreaterThan(10);
	expect(own.filter((one) => /(?<![\w.])[\d.]+m?s\b|cubic-bezier|(?<![\w-])ease|animation/.test(one.body)).map((one) => one.selector)).toEqual([]);
	// The three rules above are the only ones: another transition on a switch would be a second pace, or a way to stop this one.
	expect(own.filter((one) => /transition/.test(one.body)).map((one) => one.selector).sort()).toEqual([".segment", ".switch", ".switch::before"]);
});

test("how far a switch is on is one number that glides, and its colours are mixed by it from the theme's own two, so a new theme recolours a switch at once", () => {
	// Registered as a number: a browser cannot glide a name it knows no kind of. Inherited: the icon of a segment follows its segment.
	expect(rule("@property --on")).toEqual({ syntax: '"<number>"', inherits: "true", "initial-value": "0" });
	expect([rule('.switch[aria-checked="true"]')["--on"], rule('.segment:is([aria-checked="true"], [aria-selected="true"])')["--on"]]).toEqual(["1", "1"]);
	const mixed = (on: string, off: string) => `color-mix(in srgb, var(${on}) calc(var(--on) * 100%), ${off})`;
	expect(rule(".switch").background).toBe(mixed("--accent", "var(--switch-off)"));
	expect(rule(".segment").color).toBe(mixed("--ink-strong", "var(--ink-rest, var(--ink))"));
	expect(rule(".segment > .i").color).toBe(mixed("--accent-ink", "var(--icon)"));
	// No state of a switch names a colour of its own: it would jump, or stay behind in the old theme.
	expect(flat.filter((one) => /^(?:\.switch|(?::is\([^)]*\) )?\.segment)(?:\[|:is\()[^:]*$/.test(one.selector) && /(?:^|[\s;])(?:color|background)\s*:/.test(one.body)).map((one) => one.selector)).toEqual([]);
});

test("a choice switch has one mark, the ground of the chosen segment, which at rest stands right by the layout alone", () => {
	const mark = '.segment:is([aria-checked="true"], [aria-selected="true"])::before';
	// web/motion.js moves the mark's left and right edge from its rest, which is 0 on both sides (inset).
	expect(rule(mark)).toEqual({ content: '""', position: "absolute", "z-index": "-1", inset: "0", "border-radius": "inherit", background: "var(--knob)", "box-shadow": "var(--knob-edge)" });
	expect(flat.filter((one) => /\.segment(?![\w-]).*::before/.test(one.selector)).map((one) => one.selector)).toEqual([mark]);
	// The mark is placed by its segment and stands under the words of all of them, and still over the ground of the switch.
	expect([rule(".segment").position, rule(".segments").isolation]).toEqual(["relative", "isolate"]);
	// The segments themselves have no ground, so nothing covers the mark on its way.
	expect(rule(".segment").background).toBe("none");
});

test("a part that takes no key takes no press either: wherever a stylesheet says the one, it says the other", () => {
	const inert = flat.filter((rule) => /interactivity:\s*inert/.test(rule.body));
	expect(inert.length).toBeGreaterThan(5);
	expect(inert.filter((rule) => !/pointer-events:\s*none/.test(rule.body)).map((rule) => rule.selector)).toEqual([]);
	// A rule that opens a part never gives the press back by itself: a part inside a closing part stays out of reach.
	expect(flat.filter((rule) => /pointer-events:\s*auto/.test(rule.body) && /interactivity|--move-/.test(rule.body)).map((rule) => rule.selector)).toEqual([]);
});

test("nothing is left after a move: no part that glides asks the browser to keep a layer for it or blurs what is behind it", () => {
	const gliding = flat.filter((rule) => rule.body.includes("--move-"));
	// The glass of Ultra and Swarm is the approved exception (web/DESIGN.md 13); closed, they are not drawn (test/unit/sendmode-web.test.ts).
	expect(gliding.filter((rule) => /will-change|backdrop-filter|animation/.test(rule.body) && !/\.send-mode\[data-mode\]/.test(rule.selector)).map((rule) => rule.selector)).toEqual([]);
	expect(flat.filter((rule) => /will-change/.test(rule.body) && !/\.send-mode|\.logo/.test(rule.selector)).map((rule) => rule.selector)).toEqual([]);
});

test("a layer keeps its shape while it leaves: no rule gives the detail of a work its place or its look only while a work is picked", () => {
	// The pick is over from the first moment of the way out. A sheet that lost its rules there grew to the whole screen before it left.
	expect(flat.filter((rule) => rule.selector.includes(".work-detail")).length).toBeGreaterThan(5);
	expect(flat.filter((rule) => rule.selector.split(",").some((one) => /\.work-detail(?![\w-])/.test(one) && one.replace(/:not\([^)]*\)/g, "").includes("[data-picked]"))).map((rule) => rule.selector)).toEqual([]);
});
