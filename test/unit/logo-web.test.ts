import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cssRules, cssValue } from "./sendmode-web.guards.ts";
import { GUARDS, load } from "./logo-web.guards.ts";

// Work 52664c6d: the guard cases of web/logo.js on the shipped files, then what the stylesheet does with the parts.

const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));

const css = readFileSync(join(ROOT, "web/logo.css"), "utf8");
const declared = (selector: string, property: string, at = "") => cssRules(css).filter((rule) => rule.at === at && rule.selector === selector).map((rule) => cssValue(rule, property)).filter(Boolean).at(-1);

test("the low-spec look and a device that asks for less motion each stop the logo: one with its plain picture, the other with the glass standing still", () => {
	expect(declared(":root[data-lite] .logo > :is(.logo-glass, .logo-cover, .logo-shine)", "display")).toBe("none");
	expect([declared(".logo-plain", "display"), declared(":root[data-lite] .logo > .logo-plain", "display")]).toEqual(["none", "block"]);
	expect(declared(".logo .w", "animation", "@media (prefers-reduced-motion: reduce)")).toBe("none");
	expect(declared(".logo.away .w", "animation-play-state")).toBe("paused");
});

test("the page shows the name in letters until the logo is drawn, and keeps it for a screen reader after that", () => {
	expect(readFileSync(join(ROOT, "web/index.html"), "utf8")).toContain('<header class="brand"><span class="sidebar-title logo-name">zigmini</span></header>');
	expect([declared(".logo", "visibility"), declared(".drawn > .logo", "visibility")]).toEqual(["hidden", "visible"]);
	expect(declared(".drawn > .logo-name", "clip")).toBe("rect(0 0 0 0)");
	expect(declared(".drawn > .logo-name", "display")).toBeUndefined();
});
