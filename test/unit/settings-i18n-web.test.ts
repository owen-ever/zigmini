import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as i18n from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import manualStrings from "../../web/i18n/manual.js";
import { appFunction, GUARDS } from "./settings-i18n-web.guards.ts";

// Improvement af188563: the settings switches (role=switch, summary, info-icon tooltip), the Language select and the
// English/Korean texts of web/index.html and web/app.js.

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const app = read("web/app.js");
const html = read("web/index.html");
const css = read("web/style.css");
const HANGUL = /[\uAC00-\uD7A3]/;

for (const guard of GUARDS) test(`settings i18n guard: ${guard.name}`, () => guard.run({ app, i18n, strings: mainStrings }));

const SWITCHES = [
	{ id: "toggle-security", on: "true", title: "settings.security.message.title", summary: "settings.security.message.summary", detail: "settings.security.message.detail" },
	{ id: "toggle-repo-security", on: "true", title: "settings.security.repo.title", summary: "settings.security.repo.summary", detail: "settings.security.repo.detail" },
	{ id: "toggle-formal", on: "false", title: "settings.formal.switch", summary: "settings.formal.summary", detail: "settings.formal.detail" },
];

test("the message check, the output check and the formal verification master are role=switch buttons with a label, a 1-2 line summary and an info icon holding the full description", () => {
	for (const sw of SWITCHES) {
		const tag = html.match(new RegExp(`<button[^>]*id="${sw.id}"[^>]*>`))?.[0] ?? "";
		expect(tag).toContain('class="switch"');
		expect(tag).toContain('role="switch"');
		expect(tag).toContain(`aria-checked="${sw.on}"`);
		expect(tag).toContain(`aria-labelledby="${sw.id}-label"`);
		expect(tag).toContain(`aria-describedby="${sw.id}-summary"`);
		expect(tag).not.toContain("aria-pressed");
		expect(html).toContain(`id="${sw.id}-label" data-i18n="${sw.title}"`);
		expect(html).toContain(`class="update-note switch-summary" id="${sw.id}-summary" data-i18n="${sw.summary}"`);
		const at = html.indexOf(`id="${sw.id}"`);
		const row = html.slice(html.lastIndexOf('<div class="switch-row">', at), at);
		expect(row).toContain(`<button type="button" class="info-tip" data-tip-keep data-i18n-tip="${sw.detail}" data-i18n-attr="aria-label:common.details">i</button>`);
		for (const lang of ["en", "ko"] as const) {
			for (const key of [sw.title, sw.summary, sw.detail]) expect(mainStrings[lang][key]).toBeTruthy();
			expect(mainStrings[lang][sw.summary]!.length).toBeLessThan(mainStrings[lang][sw.detail]!.length);
			expect(mainStrings[lang][sw.summary]!.length).toBeLessThan(170);
		}
	}
	expect(html).toContain('<span class="switch-status" id="formal-busy" data-i18n="settings.formal.installing" hidden>');
	expect(appFunction(app, "renderSecurityToggle")).toContain("renderSwitch(securityButton, security.enabled)");
	expect(appFunction(app, "setupSwitch")).toContain("renderSwitch(button, sw.enabled)");
	const formal = appFunction(app, "renderFormal");
	expect(formal).toContain("renderSwitch(formalButton, enabled, s === null || s.busy === true)");
	expect(formal).toContain('button.setAttribute("role", "switch")');
	expect(formal).toContain("renderSwitch(button, tool.enabled, s.busy === true)");
	expect(formal).toContain("infoTipButton(formalToolDetail(tool))");
	expect(formal).not.toContain("aria-pressed");
});

test("the stylesheet draws a switch from aria-checked with the existing tokens, and the info icon and the last-sent prefix follow", () => {
	expect(css).toContain('.switch[aria-checked="true"] { background: var(--ok); }');
	expect(css).toContain('.switch[aria-checked="true"]::before { transform: translateX(16px); }');
	expect(css).toContain(".switch:disabled { opacity: 0.5; cursor: default; }");
	expect(css).toContain(".switch:focus-visible, .info-tip:focus-visible { outline: 2px solid #a3acff; outline-offset: 2px; }");
	expect(css).toMatch(/\.switch, \.switch::before \{ transition: none; \}/);
	expect(css).toContain(".last-sent::before { content: attr(data-label); }");
	expect(appFunction(app, "setLastSent")).toContain('lastSent.el.dataset.label = t("chat.lastSent.prefix");');
});

test("the settings have a Language select that app.js fills from UI_LANGUAGES, saves with PUT /api/settings/language, reads before the first render and follows ui-language.updated", () => {
	expect(html).toContain('<section class="settings-section" id="language-settings" aria-labelledby="language-title">');
	expect(html).toContain('<label id="language-title" for="ui-language" data-i18n="settings.language.title">');
	expect(html).toContain('<select class="access-input" id="ui-language" aria-describedby="language-description"></select>');
	expect(app).toContain('const UI_LANGUAGE_PATH = "/api/settings/language";');
	expect(appFunction(app, "renderLanguageSelect")).toContain("UI_LANGUAGES.map((lang) => new Option(t(`language.name.${lang}`), lang))");
	expect(appFunction(app, "saveUiLanguage")).toContain('fetch(UI_LANGUAGE_PATH, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language }) })');
	expect(app).toContain("languageSelect.onchange = () => void saveUiLanguage(languageSelect.value);");
	expect(app).toMatch(/case "ui-language\.updated":\n\t\t\tapplyUiLanguage\(e\.data\);\n\t\t\treturn;/);
	const firstRead = app.indexOf("await readUiLanguage(true);");
	expect(firstRead).toBeGreaterThan(app.indexOf("registerStrings(mainStrings);"));
	for (const later of ["const els = {", "renderTtsToggle();", "renderClapToggle();", "connect();"]) expect(firstRead).toBeLessThan(app.indexOf(later));
	expect(appFunction(app, "connect")).toContain("void readUiLanguage();");
	expect(app).toContain("onLanguageChange(rerenderLanguage);");
});

test("a language change redraws every text app.js owns, and an open manual reloads in the new language", () => {
	const rerender = appFunction(app, "rerenderLanguage");
	for (const call of ["renderLanguageSelect()", "renderConn()", "renderOmo()", "if (modelInfo) renderModels(modelInfo)", "renderTtsToggle()", "renderClapToggle()",
		"setWakeStatus(wake.status)", "setMicState(micState)", "renderSendButton()", 'els.input.placeholder = t("composer.placeholder")', "updateScrollNav()",
		"renderStatusToggle()", "renderTray()", "renderDeviceRequests()", "renderInboxBadge()", "renderInboxOnline()", "renderInboxList()", "renderSecuritySurfaces()",
		"renderSecurityToggle()", "repoSecurity.render()", "renderFormal()", "renderAllowedValues()", "renderSecurityBaseline()", "renderUpdate(updateStatus)", "if (accessEls.body) renderAccess(accessEls.body)", "enrollment.paint()", "appDownload.paint()", 'if ("body" in gcEls) renderGc(gcEls.body)',
		"renderPersonaGroup()", "renderPersonaHeader()", "rerenderPersonaDialog()", "if (manualView.open) void loadManual(getLanguage())"]) expect(rerender).toContain(call);
	expect(appFunction(app, "openManual")).toContain("void loadManual(getLanguage());");
	expect(app).toMatch(/const manualView = \{ open: false, lang: getLanguage\(\), load: 0 \};/);
});

test("index.html and app.js carry no hard-coded Korean outside comments, every key they name exists in both languages, and dates use the UI locale", () => {
	expect(html.split("\n").filter((line) => HANGUL.test(line))).toEqual([]);
	expect(app.split("\n").filter((line) => HANGUL.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line))).toEqual([]);
	expect(html).toMatch(/^<html lang="en">$/m);
	const keys = new Set([...Object.keys(mainStrings.en), ...Object.keys(manualStrings.en)]);
	const named = new Set<string>();
	for (const match of html.matchAll(/data-i18n(?:-tip)?="([^"]+)"/g)) named.add(match[1]!);
	for (const match of html.matchAll(/data-i18n-attr="([^"]+)"/g)) for (const pair of match[1]!.split(";")) named.add(pair.split(":")[1]!.trim());
	for (const match of app.matchAll(/\bt\("([^"]+)"/g)) named.add(match[1]!);
	for (const match of app.matchAll(/\bt\([^"()]*\?\s*"([^"]+)"\s*:\s*"([^"]+)"\)/g)) named.add(match[1]!).add(match[2]!);
	expect(named.size).toBeGreaterThan(300);
	expect([...named].filter((key) => !keys.has(key))).toEqual([]);
	for (const prefix of [...app.matchAll(/\bt\(`([a-z.]+)\$\{/g)].map((match) => match[1]!)) {
		expect([...keys].some((key) => key.startsWith(prefix)), prefix).toBe(true);
	}
	for (const lang of ["en", "ko"] as const) for (const key of named) expect(mainStrings[lang][key] ?? manualStrings[lang][key], `${lang}:${key}`).toBeTruthy();
	expect(app.match(/"ko-KR"/g)).toHaveLength(1);
	expect(app.match(/toLocale(?:Time|Date)?String\(/g)?.length).toBe(app.match(/toLocale(?:Time|Date)?String\((?:uiLocale\(\)|"en-GB")/g)?.length);
});
