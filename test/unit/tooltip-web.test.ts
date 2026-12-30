import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as web from "../../web/tooltip.js";
import { FakeEvent, tourPage } from "../fixtures/tour-dom.ts";
import { cssDeclared, settingsSection } from "../fixtures/web-page.ts";
import { GUARDS } from "./tooltip-web.guards.ts";

// Bug 90: the web draws its own tooltip instead of relying on the browser's title tooltip.
// Bug 161: only 새 세션, the microphone, 확인함, 이벤트 and (improvement af188563) the settings info icons keep a tooltip.

for (const guard of GUARDS) test(`tooltip-web guard: ${guard.name}`, () => guard.run(web));

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

test("app.js installs the page tooltip once at start", () => {
	const app = read("web/app.js");
	expect(app).toMatch(/import \{[^}]*installTooltips[^}]*\} from "\.\/tooltip\.js";/);
	expect(app.match(/installTooltips\(document, window\)/g)?.length).toBe(1);
});

/** The radial skill buttons: web/sendmode.js writes each tip when they open, because it names the shortcut of the platform (guard S05 of sendmode-web). */
const RADIAL = ["send-plain", "send-swarm", "send-ultra"];
const KEPT = ["rotate-session", "mic", "toggle-inbox", "toggle-dev", ...RADIAL];
/** The settings info icons: each keeps the full description of its switch as the tip (improvement af188563). */
const KEPT_INFO_TIPS = ["settings.security.message.detail", "settings.security.repo.detail"];
/** The switches whose explanation is a line under their name, not a tip. */
const EXPLAINED = [["voice-settings", "toggle-voice", "head.voice.tip"], ["voice-settings", "toggle-tts", "head.tts.tip"], ["voice-settings", "toggle-wake", "head.wake.tip"],
	["voice-settings", "toggle-clap", "head.clap.tip"], ["heavy-slots-settings", "toggle-heavy-slots", "settings.heavySlots.explain"]] as const;

test("the voice controls and the 헤비슬롯 switch, which kept a tooltip, say the same on the page, and each switch is described by its line", () => {
	const html = read("web/index.html");
	for (const [section, id, key] of EXPLAINED) {
		const { markup } = settingsSection(html, section);
		expect(markup, id).toContain(`<p class="switch-summary" id="${id}-summary" data-i18n="${key}"></p>`);
		expect(markup.match(new RegExp(`<button[^>]* id="${id}"[^>]*>`))?.[0], id).toMatch(new RegExp(`aria-describedby="${id}-summary[ "]`));
	}
	const install = settingsSection(html, "voice-install-settings").markup;
	expect(install).toContain('<p class="switch-summary" data-i18n="head.voiceInstall.tip"></p>');
	expect(install).toContain('id="voice-install"');
});

test("only 새 세션, the microphone, 확인함, 이벤트, the radial skill buttons and the settings info icons are marked to keep a tooltip, each with its text", () => {
	const html = read("web/index.html");
	const ids: string[] = [];
	const tips: string[] = [];
	for (const [tag] of html.matchAll(/<[^>]*\bdata-tip-keep\b[^>]*>/g)) {
		const id = tag.match(/ id="([^"]+)"/)?.[1];
		if (!RADIAL.includes(id ?? "")) expect(tag).toMatch(/ (?:title|data-i18n-tip)="[^"]+"/);
		if (id) ids.push(id);
		else {
			expect(tag).toContain('class="info-tip"');
			tips.push(tag.match(/ data-i18n-tip="([^"]+)"/)?.[1] ?? "");
		}
	}
	expect(ids.sort()).toEqual([...KEPT].sort());
	expect(tips.sort()).toEqual([...KEPT_INFO_TIPS].sort());
	expect(html).not.toMatch(/<textarea id="input"[^>]*data-tip-keep/);
});

test("the 정리 list has no tooltip: no overflow mark, the full path stays as a title for aria-description", () => {
	const app = read("web/app.js");
	const row = app.slice(app.indexOf("function gcRow("), app.indexOf("const loadGc ="));
	expect(app).not.toContain("tipOverflow");
	expect(row).not.toContain("dataset.tip");
	expect(row).toContain("name.title = row.title");
	// app.js keeps a visible tip only at these spots: the info icons of the per-tool formal rows (infoTipButton), in the agent
	// editor (agent-ux todos 10 and 12) the can/cannot lines, the skill rows' descriptions and the not-installed tag, and the
	// upload zone's 파일 고르기 button with the size limit (todo 14). A use anywhere else fails the count below.
	expect(app.match(/data-tip-keep/g)).toHaveLength(5);
	for (const [name, uses] of [["infoTipButton", 1], ["renderCapabilities", 1], ["renderSkillsControl", 2], ["renderUploadZone", 1]] as const) {
		const start = app.indexOf(`function ${name}(`);
		expect(app.slice(start, app.indexOf("\n}", start)).match(/setAttribute\("data-tip-keep", ""\)/g)).toHaveLength(uses);
	}
});

test("F3 V2: while the page carries the tour's quiet mark no tip is drawn, and hovering draws one again once the mark is gone", () => {
	const page = tourPage();
	for (const el of [page.toggleInbox, page.toggleAgents]) {
		el.setAttribute("data-tip-keep", "");
		el.setAttribute("data-tip", `${el.id} tip`);
	}
	web.installTooltips(page.doc as unknown as Document, page.win as unknown as Window & typeof globalThis);
	const tip = () => page.doc.querySelector(`#${web.TIP_ID}`)!;
	const hover = (el: { id: string }) => {
		page.doc.dispatch(el as never, new FakeEvent("pointerover"));
		page.win.flush();
	};
	hover(page.toggleInbox);
	expect([tip().hidden, tip().textContent, page.toggleInbox.getAttribute("aria-describedby")]).toEqual([false, "toggle-inbox tip", web.TIP_ID]);
	page.doc.body.setAttribute(web.TIP_QUIET_ATTR, "");
	hover(page.toggleAgents);
	expect([tip().hidden, page.toggleAgents.getAttribute("aria-describedby"), page.toggleInbox.getAttribute("aria-describedby")]).toEqual([true, null, null]);
	hover(page.toggleInbox);
	expect(tip().hidden).toBe(true);
	page.doc.body.removeAttribute(web.TIP_QUIET_ATTR);
	hover(page.toggleAgents);
	expect([tip().hidden, tip().textContent]).toEqual([false, "toggle-agents tip"]);
});

test("web/tooltip.d.ts declares every export of web/tooltip.js", () => {
	const types = read("web/tooltip.d.ts");
	for (const name of Object.keys(web)) expect(types).toMatch(new RegExp(`export (?:const|function) ${name}\\b`));
});

test("the stylesheet draws the tooltip above every layer and hides it until shown", () => {
	const css = read("web/style.css");
	const rule = css.slice(css.indexOf(".zgw-tip {"), css.indexOf("}", css.indexOf(".zgw-tip {")));
	expect(rule).toContain("position: fixed");
	expect(rule).toContain("pointer-events: none");
	expect(rule).toMatch(/z-index: \d{4,}/);
	expect(cssDeclared(css, "[hidden]", "display")).toBe("none !important");
});
