import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as web from "../../web/tooltip.js";
import { GUARDS } from "./tooltip-web.guards.ts";

// Bug 90: the web draws its own tooltip instead of relying on the browser's title tooltip.
// Bug 161: only 새 세션, the voice buttons, 확인함 and 이벤트 keep a tooltip.

for (const guard of GUARDS) test(`tooltip-web guard: ${guard.name}`, () => guard.run(web));

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

test("app.js installs the page tooltip once at start", () => {
	const app = read("web/app.js");
	expect(app).toMatch(/import \{[^}]*installTooltips[^}]*\} from "\.\/tooltip\.js";/);
	expect(app.match(/installTooltips\(document, window\)/g)?.length).toBe(1);
});

const KEPT = ["rotate-session", "toggle-voice", "voice-install", "toggle-clap", "toggle-wake", "toggle-tts", "mic", "toggle-inbox", "toggle-dev"];

test("only 새 세션, the voice buttons, 확인함 and 이벤트 are marked to keep a tooltip, each with a title", () => {
	const html = read("web/index.html");
	const marked = [...html.matchAll(/<[^>]*\bdata-tip-keep\b[^>]*>/g)].map((tag) => {
		expect(tag[0]).toMatch(/ title="[^"]+"/);
		return tag[0].match(/ id="([^"]+)"/)?.[1];
	});
	expect(marked.sort()).toEqual([...KEPT].sort());
	expect(html).not.toMatch(/<textarea id="input"[^>]*data-tip-keep/);
});

test("the 정리 list has no tooltip: no overflow mark, the full path stays as a title for aria-description", () => {
	const app = read("web/app.js");
	const row = app.slice(app.indexOf("function gcRow("), app.indexOf("async function loadGc("));
	expect(app).not.toContain("tipOverflow");
	expect(row).not.toContain("dataset.tip");
	expect(row).toContain("name.title = row.title");
	expect(app).not.toContain("data-tip-keep");
});

test("the stylesheet draws the tooltip above every layer and hides it until shown", () => {
	const css = read("web/style.css");
	const rule = css.slice(css.indexOf(".zgw-tip {"), css.indexOf("}", css.indexOf(".zgw-tip {")));
	expect(rule).toContain("position: fixed");
	expect(rule).toContain("pointer-events: none");
	expect(rule).toMatch(/z-index: \d{4,}/);
	expect(css).toContain(".zgw-tip[hidden]");
});
