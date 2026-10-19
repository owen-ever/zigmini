import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as web from "../../web/tooltip.js";
import { GUARDS } from "./tooltip-web.guards.ts";

// Bug 90 and improvement 143: the web draws its own tooltip instead of relying on the browser's title tooltip.

for (const guard of GUARDS) test(`tooltip-web guard: ${guard.name}`, () => guard.run(web));

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

test("app.js installs the page tooltip once at start", () => {
	const app = read("web/app.js");
	expect(app).toMatch(/import \{[^}]*installTooltips[^}]*\} from "\.\/tooltip\.js";/);
	expect(app.match(/installTooltips\(document, window\)/g)?.length).toBe(1);
});

test("the 정리 list marks its name and detail lines for an overflow-only tooltip", () => {
	const app = read("web/app.js");
	const row = app.slice(app.indexOf("function gcRow("), app.indexOf("async function loadGc("));
	expect(row.match(/dataset\.tipOverflow = ""/g)?.length).toBe(2);
	expect(row).toContain("name.dataset.tip = row.title");
	expect(row).not.toContain(".title =");
});

test("the stylesheet draws the tooltip above every layer and hides it until shown", () => {
	const css = read("web/style.css");
	const rule = css.slice(css.indexOf(".zgw-tip {"), css.indexOf("}", css.indexOf(".zgw-tip {")));
	expect(rule).toContain("position: fixed");
	expect(rule).toContain("pointer-events: none");
	expect(rule).toMatch(/z-index: \d{4,}/);
	expect(css).toContain(".zgw-tip[hidden]");
});
