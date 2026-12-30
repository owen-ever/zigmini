import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cssRules, cssValue } from "./sendmode-web.guards.ts";
import { GUARDS, load } from "./logo-web.guards.ts";

// Work 129dc19a: the guard cases of web/logo.js and web/logo-bi.js on the shipped files, then what the stylesheet does with the parts.

const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));

const css = readFileSync(join(ROOT, "web/logo.css"), "utf8");
const declared = (selector: string, property: string, at = "") => cssRules(css).filter((rule) => rule.at === at && rule.selector === selector).map((rule) => cssValue(rule, property)).filter(Boolean).at(-1);

test("a device that asks for less motion and a covered page each stop the water of the glass logo", () => {
	expect(declared(".logo-glass > .w", "animation", "@media (prefers-reduced-motion: reduce)")).toBe("none");
	expect(declared(".logo-liquid.away .w", "animation-play-state")).toBe("paused");
});

test("the page shows the name in letters until the logo is drawn, and keeps it for a screen reader after that", () => {
	expect(readFileSync(join(ROOT, "web/index.html"), "utf8")).toContain('<header class="brand"><span class="sidebar-title logo-name">zigmini</span></header>');
	expect([declared(".logo", "visibility"), declared(".drawn > .logo", "visibility")]).toEqual(["hidden", "visible"]);
	expect(declared(".drawn > .logo-name", "clip")).toBe("rect(0 0 0 0)");
	expect(declared(".drawn > .logo-name", "display")).toBeUndefined();
});

test("the cover around the glass letters has the colour of the page, which lies behind the logo in the menu and in the setup", () => {
	expect(declared(".logo-cover", "fill")).toBe("var(--page)");
	const rules = cssRules(["web/style.css", "web/setup-steps.css", "web/onboarding-bootstrap/style.css"].map((file) => readFileSync(join(ROOT, file), "utf8")).join("\n"));
	const painted = rules.filter((rule) => /(^|, |\s)\.(sidebar|brand|setup-steps|setup-brand)$/.test(rule.selector)).map((rule) => cssValue(rule, "background") || cssValue(rule, "background-color")).filter(Boolean);
	expect(painted.filter((value) => value !== "var(--page)")).toEqual([]);
});
