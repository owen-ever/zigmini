import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as i18n from "../../web/i18n.js";
import * as steps from "../../web/install-steps.js";
import { cssDeclared, settingsSection } from "../fixtures/web-page.ts";
import { GUARDS } from "./install-steps-web.guards.ts";

i18n.setLanguage("ko");

// The mutation guards also run here against the real code as regression tests; the mutant run is in test/mutation only.
for (const guard of GUARDS) test(`install-steps-web guard: ${guard.name}`, () => guard.run({ steps, i18n }));

const ROOT = join(import.meta.dir, "../..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");

test("the download area of the settings holds the steps under its line, across the whole card, and app.js shows them with each paint", () => {
	const html = read("web/index.html");
	const { markup } = settingsSection(html, "app-download");
	expect(markup).toContain('<div class="apk-steps" id="apk-steps" hidden></div>');
	expect(markup.indexOf('id="apk-message"')).toBeLessThan(markup.indexOf('id="apk-steps"'));
	expect(html).toContain('<link rel="stylesheet" href="/install-steps.css">');
	const css = read("web/style.css");
	const beside = ".set-card:has(> .enroll-qr:not([hidden])) > :not(.enroll-qr)";
	const across = ".set-card:has(> .enroll-qr:not([hidden])) > .apk-steps";
	expect([cssDeclared(css, beside, "grid-column"), cssDeclared(css, across, "grid-column")]).toEqual(["2", "1 / -1"]);
	// The two rules weigh the same, so the later one decides: the steps must come after the rule that puts a part beside the QR code.
	expect(css.indexOf(`${across} {`)).toBeGreaterThan(css.indexOf(`${beside} {`));
	const app = read("web/app.js");
	expect(app).toContain('const apkSteps = mountInstallSteps($("apk-steps"), document);');
	const paint = app.slice(app.indexOf("function renderAppDownload("), app.indexOf("const appDownload = createAppDownload("));
	expect(paint).toContain("\tapkSteps.show(view.steps);");
});

test("the sheet of the steps asks only for names that theme.css, icons.css, font.css or the sheet itself gives, and names no font: the phone's page has no other sheet", () => {
	const sheet = read("web/install-steps.css");
	const given = new Set([...["web/theme.css", "web/icons.css", "web/font.css"].map(read).join("\n").matchAll(/^\t(--[\w-]+): /gm)].map((match) => match[1]));
	const own = new Set([...sheet.matchAll(/[{;] *(--[\w-]+): /g)].map((match) => match[1]));
	const asked = [...sheet.matchAll(/var\((--[\w-]+)/g)].map((match) => match[1]!);
	expect(asked).toContain("--accent");
	expect([...new Set(asked)].filter((name) => !given.has(name) && !own.has(name))).toEqual([]);
	// Only font.css names a font (web/DESIGN.md 2); this sheet takes its name.
	expect([...sheet.matchAll(/font(?:-family)?: ([^;]+);/g)].map((match) => match[1])).toEqual(["var(--font-ui)"]);
	// The pages of the app follow the theme the user chose (web/look.js); no sheet of theirs asks the device by itself.
	expect(sheet).not.toContain("prefers-color-scheme");
});
