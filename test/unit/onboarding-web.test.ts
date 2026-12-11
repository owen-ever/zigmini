import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as i18n from "../../web/i18n.js";
import accountsStrings from "../../web/i18n/accounts.js";
import * as onboarding from "../../web/onboarding.js";
import { dictionaryProblems } from "./i18n-dictionaries.ts";
import { GUARDS } from "./onboarding-web.guards.ts";
import { appFunction } from "./settings-i18n-web.guards.ts";

// Web onboarding todo 7: the setup steps of /setup and the Notion token field. The rules are guarded in
// onboarding-web.guards.ts (web/onboarding.js); this file checks the page they are bound to: index.html, app.js and the
// stylesheet rule that shows one step at a time.

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const html = read("web/index.html");
const app = read("web/app.js");
const css = read("web/style.css");
const modules = { onboarding, i18n, source: read("web/onboarding.js") };

afterEach(() => i18n.setLanguage("en", null));

for (const guard of GUARDS) test(`onboarding-web guard: ${guard.name}`, async () => { await guard.run(modules); });

test("every section a setup step shows is a settings section of index.html, and the step controls start hidden", () => {
	for (const step of onboarding.SETUP_STEPS) {
		for (const id of step.sections) expect(html).toMatch(new RegExp(`<section class="settings-section[^"]*" id="${id}" `));
	}
	expect(html).toContain('<p class="update-note setup-intro" id="setup-intro" hidden></p>');
	const foot = html.slice(html.indexOf('<footer class="setup-foot" id="setup-foot" hidden>'), html.indexOf("</footer>", html.indexOf('id="setup-foot"')));
	expect(foot).toContain('<span class="setup-count" id="setup-count" role="status"></span>');
	expect(foot).toContain('<button type="button" class="text-btn" id="setup-back" data-i18n="setup.back">Back</button>');
	expect(foot).toContain('<button type="button" class="text-btn" id="setup-skip" data-i18n="setup.skip" hidden>Skip for now</button>');
	expect(foot).toContain('<button type="button" class="update-run" id="setup-next" data-i18n="setup.next">Next</button>');
	// The closing step is a section like the others; outside setup the stylesheet never shows it.
	expect(html).toContain('<section class="settings-section setup-done" id="setup-done" aria-labelledby="setup-done-title">');
	expect(html).toContain('<p class="update-line" id="setup-done-line"></p>');
	expect(css).toContain(".settings:not(.onboarding) .setup-done, .settings.onboarding .settings-body > .settings-section:not(.setup-current) { display: none; }");
});

test("the Notion section is a write-only password field: no value in the page, saved through its form", () => {
	const start = html.indexOf('<section class="settings-section" id="notion-settings" aria-labelledby="notion-title">');
	expect(start).toBeGreaterThan(0);
	const section = html.slice(start, html.indexOf("</section>", start));
	expect(section).toContain('<p class="update-line" id="notion-status" role="status" aria-live="polite"></p>');
	expect(section).toContain('<form class="access-form" id="notion-form" aria-labelledby="notion-title">');
	const input = section.match(/<input[^>]*id="notion-token"[^>]*>/)?.[0] ?? "";
	expect(input).toContain('type="password"');
	expect(input).toContain('autocomplete="off"');
	expect(input).not.toContain("value=");
	expect(section).toContain('<button type="submit" class="text-btn" id="notion-save" data-i18n="common.save">Save</button>');
	expect(section).toContain('<p class="enroll-message" id="notion-message" role="status" aria-live="polite"></p>');
});

test("app.js binds the setup steps and the Notion field to the page, starts setup instead of the tour at /setup, and leaves setup when the settings close", () => {
	expect(app).toContain('from "./onboarding.js"');
	expect(app).toContain('const notionToken = mountNotion({ status: $("notion-status"), form: $("notion-form"), input: $("notion-token"), save: $("notion-save"), message: $("notion-message"), request: accountsRequest });');
	const mount = app.slice(app.indexOf("const setup = mountSetup({"), app.indexOf("});", app.indexOf("const setup = mountSetup({")));
	for (const part of ["pathname: location.pathname", "navigate: (path) => location.assign(path)", "open: () => openSettings()", "settings: settings.el", "title: settings.title",
		'intro: $("setup-intro")', 'foot: $("setup-foot")', 'count: $("setup-count")', 'back: $("setup-back")', 'skip: $("setup-skip")', 'next: $("setup-next")', 'doneLine: $("setup-done-line")',
		"section: (id) => $(id)", 'enroll: $("enroll")', "access: [$(\"access-title\").parentElement, accessEls.current, accessEls.form, accessEls.message]"]) expect(mount).toContain(part);
	// The four nodes the phone step moves are the access block of index.html, in this order, at the end of #enroll.
	const block = html.slice(html.indexOf('<div class="section-label"><span id="access-title"'), html.indexOf("</section>", html.indexOf('id="access-title"')));
	expect([...block.matchAll(/ id="(access-(?:title|current|form|message))"/g)].map((match) => match[1])).toEqual(["access-title", "access-current", "access-form", "access-message"]);
	expect(appFunction(app, "openSettings")).toContain("void notionToken.start();");
	expect(appFunction(app, "closeSettings")).toContain("setup.closed();");
	// The tour would cover the setup card, so it starts only outside setup; the page reloads at "/" when setup ends.
	expect(app).toContain("if (setup.active) setup.start();\nelse if (autoStartWanted(localStorage)) tour.start();");
	expect(app.indexOf("if (setup.active) setup.start();")).toBeGreaterThan(app.indexOf("const tour = installTour(document, window, localStorage);"));
});

test("the accounts dictionary has every key in both languages", () => {
	expect(dictionaryProblems(accountsStrings)).toEqual([]);
});
