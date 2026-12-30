import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as i18n from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import * as manual from "../../web/manual.js";
import { settingsSection } from "../fixtures/web-page.ts";
import { GUARDS } from "./heavy-slots-web.guards.ts";
import { appFunction } from "./settings-i18n-web.guards.ts";

// Improvement 514, todos 14 and 20: the 헤비슬롯 auto-sizing switch of the settings dialog and the manual that a manual
// link opens at its section. The behaviour is guarded in heavy-slots-web.guards.ts (web/app.js); this file checks the
// page it is bound to: the section of index.html and the lines of app.js that read, follow and redraw the switch and
// that hear a manual link.

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const app = read("web/app.js");
const html = read("web/index.html");

afterEach(() => i18n.setLanguage("en", null));

for (const guard of GUARDS) test(`heavy-slots-web guard: ${guard.name}`, async () => { await guard.run({ app, i18n, strings: mainStrings, manual }); });

test("the settings hold the 헤비슬롯 section with the scheduled runs in the pane of automatic work: a switch that starts off, its label and the explanation under it", () => {
	const { pane, markup: section } = settingsSection(html, "heavy-slots-settings");
	expect(section).toMatch(/^<section [^>]*aria-labelledby="heavy-slots-title">/);
	const sections = [...html.matchAll(/<section class="settings-section[^"]*" id="([^"]+)"/g)].map((match) => match[1]!);
	expect([sections[sections.indexOf("heavy-slots-settings") - 1], settingsSection(html, "scheduled-runs-settings").pane]).toEqual(["scheduled-runs-settings", pane]);
	expect([...section.matchAll(/ id="([^"]+)"/g)].map((match) => match[1])).toEqual(["heavy-slots-settings", "heavy-slots-title", "toggle-heavy-slots-label", "toggle-heavy-slots-summary", "toggle-heavy-slots"]);
	expect(section).toContain('<div class="section-label"><span id="heavy-slots-title" data-i18n="settings.heavySlots.section">');
	expect(section).toContain('<span class="switch-label" id="toggle-heavy-slots-label" data-i18n="settings.heavySlots.title">');
	const tag = section.match(/<button[^>]*id="toggle-heavy-slots"[^>]*>/)?.[0] ?? "";
	for (const part of ['type="button"', 'class="switch"', 'role="switch"', 'aria-checked="false"', 'aria-labelledby="toggle-heavy-slots-label"', 'aria-describedby="toggle-heavy-slots-summary"']) expect(tag).toContain(part);
	expect(tag).not.toContain("aria-pressed");
	// The explanation is the line under the name, which describes the switch, and nothing else: no info icon repeats it.
	expect(section).toContain('<p class="switch-summary" id="toggle-heavy-slots-summary" data-i18n="settings.heavySlots.explain"></p>');
	expect(section).not.toContain("info-tip");
	expect(html.match(/settings\.heavySlots\.explain/g)).toHaveLength(1);
});

test("app.js builds the switch off, reads it on every connect, follows its event and redraws it with the language", () => {
	expect(app).toContain('const heavySlots = setupSwitch({ path: "/api/settings/heavy-slots", button: $("toggle-heavy-slots"), nameKey: "settings.heavySlots.title", enabled: false });');
	expect(appFunction(app, "connect")).toContain("void heavySlots.read();");
	expect(appFunction(app, "onServerEvent")).toMatch(/case "heavy-slots\.updated":\n\t\t\theavySlots\.apply\(e\.data\);\n\t\t\treturn;/);
	expect(appFunction(app, "rerenderLanguage")).toContain("heavySlots.render();");
	// The other switches keep the start value they had: on.
	expect(app).toContain('const mainGoal = setupSwitch({ path: "/api/settings/main-goal", button: $("toggle-main-goal"), nameKey: "settings.mainGoal.title" });');
	expect(app).toContain('const repoSecurity = setupSwitch({ path: "/api/settings/repo-security-check", button: $("toggle-repo-security"), nameKey: "settings.security.repo.title" });');
});

test("app.js hears a manual link anywhere on the page with one document listener, and looks the section up after the manual is drawn", () => {
	expect(app.match(/document\.addEventListener\("click", openManualLink\);/g)).toHaveLength(1);
	expect(appFunction(app, "loadManual")).toMatch(/renderMarkdown\(manualEls\.body, text\);\n\tconst section = manualSection\(anchor\);/);
	// The Manual button keeps its handler: the click event it passes is no section.
	expect(app).toContain("manualEls.open.onclick = openManual;");
	expect(appFunction(app, "openManual")).not.toContain("anchor");
});
