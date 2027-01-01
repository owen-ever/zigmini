import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as i18n from "../../web/i18n.js";
import accountsStrings from "../../web/i18n/accounts.js";
import * as onboarding from "../../web/onboarding.js";
import { dictionaryProblems } from "./i18n-dictionaries.ts";
import { GUARDS } from "./onboarding-web.guards.ts";
import { appFunction } from "./settings-i18n-web.guards.ts";

// Web onboarding todo 7: the setup steps of /setup. The rules are guarded in
// onboarding-web.guards.ts (web/onboarding.js); this file checks the page they are bound to: index.html, app.js and the
// stylesheet rule that shows one step at a time. The elements are found by their ids, whatever look their classes give them.

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const html = read("web/index.html");
const app = read("web/app.js");
const css = read("web/style.css");
const modules = { onboarding, i18n, source: read("web/onboarding.js") };

afterEach(() => i18n.setLanguage("en", null));

for (const guard of GUARDS) test(`onboarding-web guard: ${guard.name}`, async () => { await guard.run(modules); });

test("every section a setup step shows is a settings section of index.html, and the step list, the step controls and the summary start hidden or empty", () => {
	for (const step of onboarding.SETUP_STEPS) {
		for (const id of step.sections) expect(html).toMatch(new RegExp(`<section class="settings-section[^"]*" id="${id}" `));
	}
	const settings = html.slice(html.indexOf('id="settings"'), html.indexOf("</footer>", html.indexOf('id="setup-foot"')));
	// The setup shows the step list, the line under the title and the foot; it draws the list and the summary itself.
	expect(settings).toMatch(/<nav [^>]*id="setup-steps"[^>]*data-i18n-attr="aria-label:setup\.steps\.label"[^>]* hidden><\/nav>/);
	expect(settings).toMatch(/<p [^>]*id="setup-intro"[^>]* hidden><\/p>/);
	expect(settings).toMatch(/<footer [^>]*id="setup-foot"[^>]* hidden>/);
	expect(settings).toMatch(/<span [^>]*id="setup-count"[^>]*role="status"[^>]*><\/span>/);
	expect(settings).toMatch(/<button type="button" [^>]*id="setup-back" data-i18n="setup\.back">Back<\/button>/);
	expect(settings).toMatch(/<button type="button" [^>]*id="setup-skip" data-i18n="setup\.skip" hidden>Skip for now<\/button>/);
	expect(settings).toMatch(/<button type="button" [^>]*id="setup-next" data-i18n="setup\.next">Next<\/button>/);
	// The closing step is a section like the others; outside setup the stylesheet never shows it.
	const done = settings.slice(settings.indexOf('id="setup-done"'), settings.indexOf("</section>", settings.indexOf('id="setup-done"')));
	expect(settings).toMatch(/<section class="settings-section setup-done" id="setup-done" /);
	expect(done).toMatch(/<ul [^>]*id="setup-summary"[^>]*><\/ul>/);
	const hidden = (selector: string) => new RegExp(`(?:^|[\\n,}])[^{}\\n]*${selector.replace(/[.()]/g, "\\$&")}[^{}\\n]*\\{ display: none; \\}`);
	expect(css).toMatch(hidden(".settings.onboarding .settings-section:not(.setup-current)"));
	expect(css).toMatch(hidden(".settings:not(.onboarding) .setup-done"));
});

test("app.js binds the setup steps to the page, starts setup instead of the tour at /setup, and leaves setup when the settings close", () => {
	expect(app).toContain('from "./onboarding.js"');
	const mount = app.slice(app.indexOf("const setup = mountSetup({"), app.indexOf("});", app.indexOf("const setup = mountSetup({")));
	for (const part of ["pathname: location.pathname", "navigate: (path) => location.assign(path)", "open: () => openSettings()", "document", "settings: settings.el", "title: settings.title",
		'intro: $("setup-intro")', 'foot: $("setup-foot")', 'count: $("setup-count")', 'back: $("setup-back")', 'skip: $("setup-skip")', 'next: $("setup-next")', 'steps: $("setup-steps")', 'summary: $("setup-summary")',
		"section: (id) => $(id)",
		"logo: (brand) => mountLogo(brand, { win: window })"]) expect(mount).toContain(part);
	expect(app).toContain("setup.phones(");
	expect(appFunction(app, "closeSettings")).toContain("setup.closed();");
	// The tour would cover the setup card, so it starts only outside setup; the page reloads at "/" when setup ends.
	// The guide of the first setup starts there alone: who adds an account later in the settings has none.
	expect(app).toMatch(/\nif \(setup\.active\) \{\n\tsetup\.start\(\);\n(?:\t[^\n]*\n)*\twatchGuide\([^\n]*\n\} else if \(autoStartWanted\(localStorage\)\) tour\.start\(\);/);
	expect(app.match(/watchGuide\(/g)).toHaveLength(1);
	expect(app.indexOf("if (setup.active) {")).toBeGreaterThan(app.indexOf("const tour = installTour(document, window, localStorage);"));
});

test("the accounts dictionary has every key in both languages", () => {
	expect(dictionaryProblems(accountsStrings)).toEqual([]);
});
