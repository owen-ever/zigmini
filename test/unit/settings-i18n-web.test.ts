import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as i18n from "../../web/i18n.js";
import accountStrings from "../../web/i18n/accounts.js";
import agentStrings from "../../web/i18n/agents.js";
import bookmarkStrings from "../../web/i18n/bookmark.js";
// @ts-expect-error plain browser module without type declarations
import fontStrings from "../../web/i18n/fonts.js";
import workTodoStrings from "../../web/i18n/worktodo.js";
import insightStrings from "../../web/i18n/insight.js";
import mainStrings from "../../web/i18n/main.js";
import manualStrings from "../../web/i18n/manual.js";
import scheduleStrings from "../../web/i18n/schedules.js";
import updateStrings from "../../web/i18n/update.js";
import { cssDeclared, settingsSection } from "../fixtures/web-page.ts";
import { cssRules, cssValue } from "./sendmode-web.guards.ts";
import { appFunction, GUARDS } from "./settings-i18n-web.guards.ts";

// Improvement af188563: the settings switches (role=switch, summary, info-icon tooltip), the Language select and the
// English/Korean texts of web/index.html and web/app.js.

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const app = read("web/app.js");
const boot = read("web/boot.js");
const html = read("web/index.html");
const css = read("web/style.css");
const HANGUL = /[\uAC00-\uD7A3]/;

for (const guard of GUARDS) test(`settings i18n guard: ${guard.name}`, () => guard.run({ app, boot, i18n, strings: mainStrings }));

const SWITCHES = [
	{ id: "toggle-security", on: "true", title: "settings.security.message.title", summary: "settings.security.message.summary", detail: "settings.security.message.detail" },
	{ id: "toggle-repo-security", on: "true", title: "settings.security.repo.title", summary: "settings.security.repo.summary", detail: "settings.security.repo.detail" },
];

test("the message check and the output check are role=switch buttons with a label, a 1-2 line summary and an info icon holding the full description", () => {
	for (const sw of SWITCHES) {
		const tag = html.match(new RegExp(`<button[^>]*id="${sw.id}"[^>]*>`))?.[0] ?? "";
		expect(tag).toContain('class="switch"');
		expect(tag).toContain('role="switch"');
		expect(tag).toContain(`aria-checked="${sw.on}"`);
		expect(tag).toContain(`aria-labelledby="${sw.id}-label"`);
		expect(tag).toContain(`aria-describedby="${sw.id}-summary"`);
		expect(tag).not.toContain("aria-pressed");
		expect(html).toContain(`id="${sw.id}-label" data-i18n="${sw.title}"`);
		expect(html).toContain(`class="switch-summary" id="${sw.id}-summary" data-i18n="${sw.summary}"`);
		const at = html.indexOf(`id="${sw.id}"`);
		const row = html.slice(html.lastIndexOf('<div class="set-row">', at), at);
		expect(row).toContain(`<button type="button" class="info-tip" data-tip-keep data-i18n-tip="${sw.detail}" data-i18n-attr="aria-label:common.details">i</button>`);
		for (const lang of ["en", "ko"] as const) {
			for (const key of [sw.title, sw.summary, sw.detail]) expect(mainStrings[lang][key]).toBeTruthy();
			expect(mainStrings[lang][sw.summary]!.length).toBeLessThan(mainStrings[lang][sw.detail]!.length);
			expect(mainStrings[lang][sw.summary]!.length).toBeLessThan(170);
		}
	}
	expect(appFunction(app, "renderSecurityToggle")).toContain("renderSwitch(securityButton, security.enabled)");
	expect(appFunction(app, "setupSwitch")).toContain("renderSwitch(button, sw.enabled)");
	const formal = appFunction(app, "renderFormal");
	expect(formal).toContain('button.setAttribute("role", "switch")');
	expect(formal).toContain("renderSwitch(button, tool.enabled, busy)");
	expect(formal).toContain("infoTipButton(formalToolDetail(tool))");
	expect(formal).not.toContain("aria-pressed");
});

// Bug 259: "Formal verification" is only the group title (like "Security check"); under it one row per tool, built by
// app.js, each with its own Install button (POST .../tools/<id>/install) when the tool is not installed or its install failed.
test("the formal verification group is only a title over the tools list; the master switch, its info icon, its summary, the busy mark and the status line are gone", () => {
	// Bug 377: the section carries `hidden` until improvement 375 shows it again; its markup inside stays the same.
	const { pane, markup: section } = settingsSection(html, "formal-verification");
	expect(pane).toBe("security");
	expect(section).toMatch(/^<section [^>]*aria-labelledby="formal-verification-title" hidden>/);
	expect(section).toContain('<div class="section-label"><span id="formal-verification-title" data-i18n="settings.formal.title">Formal verification</span></div>');
	expect(section).toContain('<ul class="formal-tools" id="formal-tools" data-i18n-attr="aria-label:settings.formal.tools.label"></ul>');
	for (const gone of ["switch-row", "switch-summary", "info-tip", "switch-status"]) expect(section).not.toContain(gone);
	// The master row is gone: the section's only ids are its own, the title and the list; no toggle-* id in the page names formal.
	expect([...section.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]!)).toEqual(["formal-verification", "formal-verification-title", "formal-tools"]);
	expect([...html.matchAll(/ id="(toggle-[^"]+)"/g)].map((match) => match[1]!).filter((id) => id.includes("formal"))).toEqual([]);
	for (const gone of ["formal-busy", "formal-status"]) expect(html).not.toContain(gone);
	for (const key of ["settings.formal.switch", "settings.formal.summary", "settings.formal.installing", "settings.formal.detail"]) {
		expect(mainStrings.en[key]).toBeUndefined();
		expect(mainStrings.ko[key]).toBeUndefined();
		expect(html).not.toContain(key);
		expect(app).not.toContain(key);
	}
	for (const lang of ["en", "ko"] as const) {
		for (const key of ["settings.formal.install", "settings.formal.installFailed", "settings.formal.toolSummary.tla-tlc", "settings.formal.tool.tla-tlc.detail"]) expect(mainStrings[lang][key]).toBeTruthy();
		expect(mainStrings[lang]["settings.formal.installFailed"]).toContain("{error}");
		expect(mainStrings[lang]["settings.formal.toolSummary.tla-tlc"]!.length).toBeLessThan(mainStrings[lang]["settings.formal.tool.tla-tlc.detail"]!.length);
		expect(mainStrings[lang]["settings.formal.toolSummary.tla-tlc"]!.length).toBeLessThan(170);
	}
	const render = appFunction(app, "renderFormal");
	expect(render).toContain("const action = formalInstallAction(tool.status);");
	expect(render).toContain('make("button", "text-btn formal-install", t("settings.formal.install"))');
	expect(render).toContain('install.setAttribute("aria-describedby", label.id);');
	expect(render).toContain("install.disabled = busy;");
	expect(render).toContain("install.onclick = () => installFormal(tool.id);");
	expect(render).toContain('make("p", "update-note switch-summary", formalToolSummary(tool))');
	expect(app).not.toContain("formalButton");
	expect(app).not.toContain("changeFormal(FORMAL_PATH");
	expect(appFunction(app, "installFormal")).toContain('fetch(`${FORMAL_PATH}/tools/${encodeURIComponent(id)}/install`, { method: "POST" })');
	expect(css).toContain(".formal-install { flex: none;");
	expect(css).toMatch(/#formal-verification \.text-btn \{ min-height: 44px; \}/);
});

test("the stylesheet draws a switch from aria-checked with the existing tokens, and the info icon and the last-sent prefix follow", () => {
	// Turned on, the track takes the accent and the knob stands as far from the right edge as it stood from the left. The track is mixed
	// from two tokens by how far the switch is on (--on): nothing of the accent at the value the name starts with, all of it at the other.
	const [, whenOn, whenOff] = /^color-mix\(in srgb, var\((--[\w-]+)\) calc\(var\(--on\) \* 100%\), var\((--[\w-]+)\)\)$/.exec(cssDeclared(css, ".switch", "background")) ?? [];
	const on = [/@property --on \{[^}]*initial-value: ([\d.]+);/.exec(css)?.[1], cssDeclared(css, '.switch[aria-checked="true"]', "--on")];
	expect(on.map((share) => (share === "0" ? whenOff : share === "1" ? whenOn : `mixed by ${share}`))).toEqual(["--switch-off", "--accent"]);
	expect(cssDeclared(css, '.switch[aria-checked="true"]', "background")).toBe("");
	const px = (selector: string, property: string) => Number.parseFloat(cssDeclared(css, selector, property));
	expect(cssDeclared(css, '.switch[aria-checked="true"]::before', "transform")).toBe(`translateX(${px(".switch", "width") - px(".switch::before", "width") - 2 * px(".switch::before", "left")}px)`);
	expect([cssDeclared(css, ".switch:disabled", "opacity"), cssDeclared(css, "button:disabled", "cursor")]).toEqual(["0.5", "default"]);
	// One rule draws the focus ring of every control, the switch and the info icon among them (both are buttons).
	expect(css).toMatch(/^:is\(button, [^{]*\):focus-visible \{ outline: 2px solid var\(--focus\); outline-offset: 2px; \}$/m);
	for (const control of [".switch", ".info-tip"]) expect(cssDeclared(css, control, "outline") + cssDeclared(css, `${control}:focus-visible`, "outline"), control).toBe("");
	// In low-spec mode and with reduced motion a switch changes at once: the time of its moves is a name of theme.css, which is 0 there.
	const theme = read("web/theme.css");
	for (const part of [".switch", ".switch::before"]) {
		const [, time] = /^[\w-]+ var\((--[\w-]+)\) var\(--[\w-]+\)$/.exec(cssDeclared(css, part, "transition")) ?? [];
		expect(time, part).toBeDefined();
		expect([cssDeclared(theme, ":root[data-lite]", time!), cssDeclared(theme, ":root", time!, "@media (prefers-reduced-motion: reduce)")], part).toEqual(["0s", "0s"]);
		// The rest of the page's root stands before both, so it does not win over the 0 of reduced motion.
		expect(theme.lastIndexOf(`${time}: 0s`)).toBeGreaterThan(theme.lastIndexOf(`${time}: 240ms`));
	}
	// Nothing else gives a switch a time, in any stylesheet of the page: no other transition, no animation.
	const timed = ["style", "theme", "insight", "logo", "font", "icons", "setup-steps", "workchat", "worktodo"].flatMap((name) => cssRules(read(`web/${name}.css`)))
		.filter((rule) => /\.switch(?![\w-])/.test(rule.selector) && ["transition", "transition-duration", "transition-delay", "animation", "animation-name"].some((property) => cssValue(rule, property)));
	expect(timed.map((rule) => [rule.at, rule.selector])).toEqual([["", ".switch"], ["", ".switch::before"]]);
	expect(css).toContain(".last-sent::before { content: attr(data-label); }");
	expect(appFunction(app, "setLastSent")).toContain('lastSent.el.dataset.label = t("chat.lastSent.prefix");');
});

test("the settings have a Language select that app.js fills from UI_LANGUAGES, saves with PUT /api/settings/language, reads before the first render and follows ui-language.updated", () => {
	expect(settingsSection(html, "language-settings").markup).toMatch(/^<section [^>]*aria-labelledby="language-title"[^>]*>/);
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
	for (const call of ["renderLanguageSelect()", "renderConn()", "renderOmo()", "if (modelInfo && modelReady && modelConv === state.current) renderModels(modelInfo)", "renderTtsToggle()", "renderClapToggle()",
		"setWakeStatus(wake.status)", "setMicState(micState)", "renderSendButton()", 'els.input.placeholder = t("composer.placeholder")', "updateScrollNav()",
		"arrangeRows()", "renderConversations()", "renderLook()", "renderTray()", "renderDeviceRequests()", "renderInboxBadge()", "renderInboxOnline()", "renderInboxList()", "renderSecuritySurfaces()",
		"renderSecurityToggle()", "repoSecurity.render()", "renderFormal()", "renderAllowedValues()", "renderSecurityBaseline()", "renderUpdate(updateStatus)", "if (accessEls.body) renderAccess(accessEls.body)", "enrollment.paint()", "appDownload.paint()", 'if ("body" in gcEls) renderGc(gcEls.body)',
		"renderAgentGroup()", "renderAgentHeader()", "rerenderAgentDialog()", "renderSessionTransition()", "renderForceCard()", "if (manualView.open) void loadManual(getLanguage())"]) expect(rerender).toContain(call);
	// The page redraws the work status control's name and title itself: both are keys on its element.
	expect(html).toMatch(/<button [^>]*id="toggle-status" data-i18n-attr="title:nav\.work\.tip"[^>]*>(?:(?!<\/button>).)*<span class="nav-text" data-i18n="nav\.work">/);
	expect(appFunction(app, "setWakeStatus")).toContain("renderComposerMode();");
	expect(appFunction(app, "openManual")).toContain("void loadManual(getLanguage());");
	expect(app).toMatch(/const manualView = \{ open: false, lang: getLanguage\(\), load: 0 \};/);
});

test("index.html and app.js carry no hard-coded Korean outside comments, every key they name exists in both languages, and dates use the UI locale", () => {
	expect(html.split("\n").filter((line) => HANGUL.test(line))).toEqual([]);
	expect(app.split("\n").filter((line) => HANGUL.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line))).toEqual([]);
	expect(html).toMatch(/^<html lang="en">$/m);
	// app.js names keys of four dictionaries: main.js, manual.js, since the agent screens (agent-ux todos 14-18) agents.js, and
	// since the model accounts and setup screens (web onboarding todo 7) accounts.js, whose keys index.html names too, and
	// since the scheduled runs section (improvement 477) schedules.js, whose title index.html names, and since the side column
	// (work 52664c6d) insight.js, whose usage title index.html names, and update.js for the short notice of a phone, and since the
	// font item (work 2818469f) fonts.js, whose labels index.html names, and since the detail of a work has the work's to-do list as a
	// tab (work 5417268e) worktodo.js, whose tab app.js names, and since the bookmark (improvement 996) bookmark.js, whose button index.html names.
	const keys = new Set([...Object.keys(mainStrings.en), ...Object.keys(manualStrings.en), ...Object.keys(agentStrings.en), ...Object.keys(accountStrings.en), ...Object.keys(scheduleStrings.en), ...Object.keys(insightStrings.en), ...Object.keys(updateStrings.en), ...Object.keys(fontStrings.en), ...Object.keys(workTodoStrings.en), ...Object.keys(bookmarkStrings.en)]);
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
	for (const lang of ["en", "ko"] as const) for (const key of named) expect(mainStrings[lang][key] ?? manualStrings[lang][key] ?? agentStrings[lang][key] ?? accountStrings[lang][key] ?? scheduleStrings[lang][key] ?? insightStrings[lang][key] ?? updateStrings[lang][key] ?? fontStrings[lang][key] ?? workTodoStrings[lang][key] ?? bookmarkStrings[lang][key], `${lang}:${key}`).toBeTruthy();
	expect(app.match(/"ko-KR"/g)).toHaveLength(1);
	expect(app.match(/toLocale(?:Time|Date)?String\(/g)?.length).toBe(app.match(/toLocale(?:Time|Date)?String\((?:uiLocale\(\)|"en-GB")/g)?.length);
});
