import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as i18n from "../../web/i18n.js";
import { setLanguage } from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import tourStrings from "../../web/i18n/tour.js";
import * as web from "../../web/tour.js";
import { press, tourPage, typeText } from "../fixtures/tour-dom.ts";
import { dictionaryProblems } from "./i18n-dictionaries.ts";
import { GUARDS, runTour } from "./tour-web.guards.ts";

// Plan agent-ux todo 23: the first-run tour of the app (web/tour.js). The decisions are guarded in tour-web.guards.ts;
// this file checks the page it is bound to: the targets, the settings button, the single start at boot behind the
// done flag, the stylesheet's stacking and the phone's place of the profiles, the typings and the dictionary.

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const html = read("web/index.html");
const app = read("web/app.js");
const css = read("web/style.css");

afterEach(() => setLanguage("en"));

for (const guard of GUARDS) test(`tour-web guard: ${guard.name}`, () => guard.run({ ...web, i18n }));

test("every target of a step, and its stand-in, is an element of index.html, except + 에이전트, which app.js draws into the agents layer, and every line a step shows exists in both languages", () => {
	for (const step of web.TOUR_STEPS) {
		for (const selector of [step.target, step.or ?? ""].flatMap((list) => list.split(",")).map((part) => part.trim()).filter(Boolean)) {
			if (selector === ".send-modes.open .send-mode") {
				expect(html).toMatch(/<div class="send-modes"[^>]*>(?:\s*<i [^>]*><\/i>)*\s*<button type="button" role="menuitem" class="send-mode plain"/);
				expect(read("web/sendmode.js")).toContain('group.classList.add("open");');
				continue;
			}
			expect(selector).toMatch(/^#[a-z-]+$/);
			if (step.within) {
				expect(html).toContain(`id="${step.within.slice(1)}"`);
				expect(app).toContain(`"${selector.slice(1)}"`);
			} else expect(html).toContain(`id="${selector.slice(1)}"`);
		}
		// The settings show one pane at a time: the pane a step names is the one its target stands in.
		if (step.pane) expect(html).toMatch(new RegExp(`<section class="[^"]*" id="${step.target.slice(1)}" data-pane="${step.pane}"`));
		for (const key of [...web.lineKeys(step), ...(step.site ? [step.site.text] : [])]) {
			const dictionary = key.startsWith("tour.") ? tourStrings : mainStrings;
			expect(dictionary.en[key], key).toBeTruthy();
			expect(dictionary.ko[key], key).toBeTruthy();
		}
	}
	for (const cover of web.COVERS) expect(html).toContain(`id="${cover.close.slice(1)}"`);
});

test("the settings hold 안내 투어 다시 보기, and app.js installs the tour once, starts it once at boot only without the done flag, and replays it from that button", () => {
	expect(html).toMatch(/<section class="settings-section" id="tour-settings" data-pane="display" aria-labelledby="tour-title">\n\s*<div class="section-label"><span id="tour-title" data-i18n="settings\.tour\.title">[^<]+<\/span><\/div>/);
	expect(html).toContain('<button type="button" class="text-btn" id="tour-replay" data-i18n="settings.tour.replay">');
	expect(app).toMatch(/^import \{ autoStartWanted, installTour \} from "\.\/tour\.js";$/m);
	expect(app.match(/installTour\(/g)).toHaveLength(1);
	expect(app).toContain("const tour = installTour(document, window, localStorage, (screen, pane) => {\n\tif (screen === \"settings\") openSettings(pane);\n\telse pages.show(screen);\n}, sendModes.show);");
	expect(app.match(/tour\.start\(\)/g)).toHaveLength(2);
	expect(app).toContain("if (autoStartWanted(localStorage)) tour.start();");
	const hook = app.slice(app.indexOf('$("tour-replay").onclick'), app.indexOf("if (autoStartWanted(localStorage))"));
	expect(hook).toContain("closeSettings();");
	expect(hook).toContain("tour.start();");
});

test("the stylesheet draws the tour above every layer and below the page tooltip, and on a phone the profiles stand under the list of the settings' panes, where the profile step looks for them", () => {
	const rule = (selector: string) => css.slice(css.indexOf(`\n${selector} {`), css.indexOf("}", css.indexOf(`\n${selector} {`)));
	const z = (selector: string) => Number(/z-index: (\d+)/.exec(rule(selector))?.[1]);
	expect(z(".layer")).toBe(30);
	expect(z(".tour")).toBeGreaterThan(z(".layer"));
	expect(z(".tour")).toBeLessThan(z(".zgw-tip"));
	expect(rule(".tour")).toContain("pointer-events: none");
	expect(rule(".tour-shade")).toContain("pointer-events: auto");
	expect(rule(".tour-ring")).toContain("pointer-events: none");
	// One rule keeps every hidden element out of the page, whatever display its own class sets.
	expect(css).toContain("\n[hidden] { display: none !important; }\n");
	expect(css.match(/[^\n]*#input:focus-visible[^\n]*/g)).toContain('body[data-tour-step="input"] #input:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }');
	const footShown = css.indexOf('.app[data-page="settings"]:has(.settings:not(.pane-open):not(.onboarding)) .sidebar-foot { display: flex;');
	const media = css.lastIndexOf("@media (max-width: 640px)", footShown);
	expect([media > -1, css.slice(media, footShown).includes("\n}\n"), css.indexOf(".app .sidebar-foot { display: none; }", media) < footShown]).toEqual([true, false, true]);
});

test("gate review T23-B1/T23-B2: the whole tour can be walked with Tab and Enter only, every step's cycle holds its real elements before 다음 and 건너뛰기, and the 새 세션 step never rotates from the keyboard", () => {
	const page = tourPage();
	const tour = web.installTour(page.doc as unknown as Document, page.win as unknown as Window & typeof globalThis, page.storage, page.open, page.showModes);
	const at = () => page.doc.body.getAttribute("data-tour-step");
	const name = (el: { id: string; className: string; textContent: string; tag: string }) => el.id || (el.tag === "li" ? el.textContent : el.className);
	const cycle = () => {
		const start = page.doc.activeElement;
		const seen: string[] = [];
		for (let i = 0; i < 12; i++) {
			press(page.doc, page.doc.activeElement, "Tab");
			seen.push(name(page.doc.activeElement));
			if (page.doc.activeElement === start) break;
		}
		return seen;
	};
	const enter = () => { press(page.doc, page.doc.activeElement, "Enter"); page.win.flush(); };
	tour.start();
	const plain = ["text-btn tour-skip", "text-btn tour-next"];
	const linked = ["text-btn tour-skip", "text-btn tour-link", "text-btn tour-next"];
	expect([at(), name(page.doc.activeElement), cycle()]).toEqual(["input", "input", ["text-btn tour-next", "text-btn tour-skip", "input"]]);
	enter();
	expect([at(), page.sent()]).toEqual(["input", []]);
	typeText(page.doc, page.input, "ㄱ");
	page.win.flush();
	expect([at(), name(page.doc.activeElement), cycle()]).toEqual(["aside", "text-btn tour-next", ["text-btn tour-skip", "text-btn tour-link", "text-btn tour-link", "text-btn tour-next"]]);
	enter();
	expect([at(), name(page.doc.activeElement), cycle()]).toEqual(["sendModes", "text-btn tour-next", linked]);
	enter();
	expect([at(), page.started(), name(page.doc.activeElement), cycle()]).toEqual(["workStatus", [], "text-btn tour-next", plain]);
	enter();
	expect([at(), name(page.doc.activeElement), cycle()]).toEqual(["sidebar", "nav-item", ["면접관", "text-btn tour-next", "text-btn tour-skip", "nav-item"]]);
	enter();
	expect([at(), page.selected(), name(page.doc.activeElement), cycle()]).toEqual(["profile", ["main"], "text-btn tour-next", plain]);
	enter();
	expect([at(), page.nicknames(), name(page.doc.activeElement), cycle()]).toEqual(["newSession", [], "text-btn tour-next", plain]);
	press(page.doc, page.doc.activeElement, "Tab", true);
	expect(name(page.doc.activeElement)).toBe("text-btn tour-skip");
	press(page.doc, page.doc.activeElement, "Tab", true);
	expect(name(page.doc.activeElement)).toBe("text-btn tour-next");
	const onShield = press(page.doc, page.rotate, "Enter");
	expect([onShield.down.defaultPrevented, page.rotated(), at(), page.rotate.hasAttribute("inert")]).toEqual([true, 0, "newSession", true]);
	enter();
	expect([at(), page.rotated(), name(page.doc.activeElement), cycle()]).toEqual(["inbox", 0, "toggle-inbox", ["text-btn tour-skip", "toggle-inbox"]]);
	enter();
	expect([at(), name(page.doc.activeElement), cycle()]).toEqual(["agents", "agent-manage", ["text-btn tour-skip", "agent-manage"]]);
	enter();
	expect([at(), name(page.doc.activeElement), cycle()]).toEqual(["agentCreate", "pe-new", ["text-btn tour-skip", "pe-new"]]);
	enter();
	expect([at(), page.editorOpened(), name(page.doc.activeElement), cycle()]).toEqual(["settings", 1, "toggle-settings", ["text-btn tour-skip", "toggle-settings"]]);
	for (const [id, stops] of [["accounts", linked], ["heavySlots", linked], ["scheduledRuns", plain], ["manual", linked]] as const) {
		enter();
		expect([at(), page.settings.hidden, name(page.doc.activeElement), cycle()]).toEqual([id, false, "text-btn tour-next", [...stops]]);
	}
	enter();
	expect([tour.active(), page.settings.hidden, page.storage.getItem("zgw.tour.done"), page.rotated(), page.sent(), page.started()]).toEqual([false, false, "1", 0, [], []]);
	expect([page.doc.querySelectorAll("[data-tour-focus], [data-tour-inert], [inert]"), page.nicknames()]).toEqual([[], []]);
});

test("the 헤비슬롯 step says what the line under the settings switch says through one dictionary key, in both languages, and its link names the manual section of the language shown", () => {
	const explain = "settings.heavySlots.explain";
	// One text: the line and the step's sentence name the same key, and the tour dictionary holds no copy of it.
	expect(html).toContain(`data-i18n="${explain}"`);
	expect(web.TOUR_STEPS.filter((step) => web.lineKeys(step)[0] === explain).map((step) => step.id)).toEqual(["heavySlots"]);
	for (const lang of ["en", "ko"] as const) expect(Object.values(tourStrings[lang])).not.toContain(mainStrings[lang][explain]);
	const run = runTour(web);
	run.to("heavySlots");
	const shown = () => ({
		sentence: run.query("#zgw-tour .tour-text")?.textContent,
		link: run.query("#zgw-tour .tour-link")?.textContent,
		anchor: run.query("#zgw-tour .tour-link")?.getAttribute("data-manual-anchor"),
	});
	const told = (lang: "en" | "ko", anchor: string): ReturnType<typeof shown> => ({
		sentence: mainStrings[lang][explain],
		link: tourStrings[lang]["tour.link.manual"],
		anchor,
	});
	expect(shown()).toEqual(told("en", "heavy-slots"));
	setLanguage("ko");
	expect(shown()).toEqual(told("ko", "헤비슬롯"));
	setLanguage("en");
	expect(shown()).toEqual(told("en", "heavy-slots"));
	expect(told("ko", "").sentence).not.toBe(told("en", "").sentence);
	run.tour.skip();
});

test("the stylesheet gives the block of a step's extra lines a display, and the page's one rule for hidden elements still keeps the block out of the bubble while it is hidden", () => {
	expect(css).toMatch(/\n\.tour-more \{[^}]*display: /);
	expect(css).not.toMatch(/\n\.tour-more \{[^}]*!important/);
	expect(css).toContain("\n[hidden] { display: none !important; }\n");
});

test("the stylesheet sets the type of a step's extra lines on the lines, not on their block: a button takes its parent's line height, so the manual button stays as tall as 다음 and 건너뛰기", () => {
	expect(css).toMatch(/\n\.tour-more p \{[^}]*line-height: /);
	expect(css).not.toMatch(/\n\.tour-more \{[^}]*(?:line-height|font-size): /);
});

test("F3 V2: the tour marks the page quiet and the stylesheet keeps every page tooltip out of sight while that mark is there", () => {
	const tour = read("web/tour.js");
	expect(tour).toMatch(/^import \{ TIP_QUIET_ATTR \} from "\.\/tooltip\.js";$/m);
	expect(tour).toContain('doc.body.setAttribute(TIP_QUIET_ATTR, "");');
	expect(tour).toContain("doc.body.removeAttribute(TIP_QUIET_ATTR);");
	expect(css).toContain("body[data-tip-quiet] .zgw-tip { display: none; }");
	expect(css.indexOf("body[data-tip-quiet] .zgw-tip")).toBeGreaterThan(css.indexOf(".tour {"));
});

test("web/tour.d.ts declares every export of web/tour.js", () => {
	const types = read("web/tour.d.ts");
	for (const name of Object.keys(web)) expect(types).toMatch(new RegExp(`export (?:const|function) ${name}\\b`));
});

test("the tour dictionary has the same keys, no blank text and the same placeholders in English and Korean", () => {
	expect(dictionaryProblems(tourStrings)).toEqual([]);
	const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
	for (const key of Object.keys(tourStrings.en)) expect(names(tourStrings.ko[key]!), key).toEqual(names(tourStrings.en[key]!));
	expect(Object.keys(tourStrings.en).filter((key) => !key.startsWith("tour."))).toEqual([]);
	setLanguage("ko");
	expect(web.stepLabel(2, 12)).toBe("3/12");
	setLanguage("en");
	expect(web.stepLabel(2, 12)).toBe("3/12");
});
