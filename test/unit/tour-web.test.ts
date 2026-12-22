import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setLanguage } from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import tourStrings from "../../web/i18n/tour.js";
import * as web from "../../web/tour.js";
import { press, tourPage, typeText } from "../fixtures/tour-dom.ts";
import { dictionaryProblems } from "./i18n-dictionaries.ts";
import { GUARDS, runTour } from "./tour-web.guards.ts";

// Plan agent-ux todo 23: the first-run tour of the app (web/tour.js). The decisions are guarded in tour-web.guards.ts;
// this file checks the page it is bound to: the ten targets, the settings button, the single start at boot behind the
// done flag, the stylesheet's stacking and phone drawer, the typings and the dictionary.

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const html = read("web/index.html");
const app = read("web/app.js");
const css = read("web/style.css");

afterEach(() => setLanguage("en"));

for (const guard of GUARDS) test(`tour-web guard: ${guard.name}`, () => guard.run(web));

test("every target of the ten steps is an element of index.html, except + 에이전트, which app.js draws into the agents dialog, and every line a step shows exists in both languages", () => {
	expect(web.TOUR_STEPS).toHaveLength(10);
	for (const step of web.TOUR_STEPS) {
		for (const selector of step.target.split(",").map((part) => part.trim())) {
			expect(selector).toMatch(/^#[a-z-]+$/);
			if (step.within) {
				expect(html).toContain(`id="${step.within.slice(1)}"`);
				expect(app).toContain(`"${selector.slice(1)}"`);
			} else expect(html).toContain(`id="${selector.slice(1)}"`);
		}
		for (const key of web.lineKeys(step)) {
			const dictionary = key.startsWith("tour.") ? tourStrings : mainStrings;
			expect(dictionary.en[key], key).toBeTruthy();
			expect(dictionary.ko[key], key).toBeTruthy();
		}
	}
	for (const cover of web.COVERS) expect(html).toContain(`id="${cover.close.slice(1)}"`);
});

test("the settings dialog holds 안내 투어 다시 보기, and app.js installs the tour once, starts it once at boot only without the done flag, and replays it from that button", () => {
	expect(html).toMatch(/<section class="settings-section tour-settings" id="tour-settings" aria-labelledby="tour-title">\n\s*<div class="section-label"><span id="tour-title" data-i18n="settings\.tour\.title">[^<]+<\/span><\/div>/);
	expect(html).toContain('<button type="button" class="text-btn" id="tour-replay" data-i18n="settings.tour.replay">');
	expect(app).toMatch(/^import \{ autoStartWanted, installTour \} from "\.\/tour\.js";$/m);
	expect(app.match(/installTour\(/g)).toHaveLength(1);
	expect(app).toContain("const tour = installTour(document, window, localStorage);");
	expect(app.match(/tour\.start\(\)/g)).toHaveLength(2);
	expect(app).toContain("if (autoStartWanted(localStorage)) tour.start();");
	const hook = app.slice(app.indexOf('$("tour-replay").onclick'), app.indexOf("if (autoStartWanted(localStorage))"));
	expect(hook).toContain("closeSettings();");
	expect(hook).toContain("tour.start();");
});

test("the stylesheet draws the tour above every dialog and below the page tooltip, and shows the sidebar drawer only at phone widths", () => {
	const rule = (selector: string) => css.slice(css.indexOf(`\n${selector} {`), css.indexOf("}", css.indexOf(`\n${selector} {`)));
	const z = (selector: string) => Number(/z-index: (\d+)/.exec(rule(selector))?.[1]);
	expect(z(".settings")).toBe(30);
	expect(z(".tour")).toBeGreaterThan(z(".settings"));
	expect(z(".tour")).toBeLessThan(z(".zgw-tip"));
	expect(rule(".tour")).toContain("pointer-events: none");
	expect(rule(".tour-shade")).toContain("pointer-events: auto");
	expect(rule(".tour-ring")).toContain("pointer-events: none");
	expect(css).toContain(".tour[hidden] { display: none; }");
	expect(css).toContain(".tour-shield[hidden] { display: none; }");
	expect(css.match(/[^\n]*#input:focus-visible[^\n]*/g)).toEqual(['body[data-tour-step="input"] #input:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }']);
	const drawerAt = css.indexOf(".app.tour-drawer .sidebar {");
	const media = css.lastIndexOf("@media (max-width: 640px)", drawerAt);
	expect(media).toBeGreaterThan(-1);
	expect(css.slice(media, drawerAt)).not.toContain("\n}\n");
	expect(css.slice(drawerAt, css.indexOf("}", drawerAt))).toContain("display: flex");
	const footHidden = css.indexOf(".app.tour-drawer .work-status, .app.tour-drawer .sidebar-foot { display: none; }");
	const footShown = css.indexOf('body[data-tour-step="profile"] .app.tour-drawer .sidebar-foot { display: grid; }');
	expect([footHidden > drawerAt, footShown > footHidden, css.slice(media, footShown).includes("\n}\n")]).toEqual([true, true, false]);
	expect(css.indexOf(".tour {")).toBeGreaterThan(css.lastIndexOf(".security-card"));
});

test("gate review T23-B1/T23-B2: the whole tour can be walked with Tab and Enter only, every step's cycle holds its real elements before 다음 and 건너뛰기, and the 새 세션 step never rotates from the keyboard", () => {
	const page = tourPage();
	const tour = web.installTour(page.doc as unknown as Document, page.win as unknown as Window & typeof globalThis, page.storage);
	const count = () => page.doc.querySelector("#zgw-tour .tour-count")?.textContent;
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
	expect([count(), name(page.doc.activeElement), cycle()]).toEqual(["1/10", "input", ["text-btn tour-next", "text-btn tour-skip", "input"]]);
	enter();
	expect([count(), page.sent()]).toEqual(["1/10", []]);
	typeText(page.doc, page.input, "ㄱ");
	page.win.flush();
	expect([count(), name(page.doc.activeElement), cycle()]).toEqual(["2/10", "main", ["면접관", "text-btn tour-next", "text-btn tour-skip", "main"]]);
	enter();
	expect([count(), page.selected(), name(page.doc.activeElement), cycle()]).toEqual(["3/10", ["main"], "text-btn tour-next", ["text-btn tour-skip", "text-btn tour-next"]]);
	enter();
	expect([count(), page.nicknames(), name(page.doc.activeElement), cycle()]).toEqual(["4/10", [], "text-btn tour-next", ["text-btn tour-skip", "text-btn tour-next"]]);
	press(page.doc, page.doc.activeElement, "Tab", true);
	expect(name(page.doc.activeElement)).toBe("text-btn tour-skip");
	press(page.doc, page.doc.activeElement, "Tab", true);
	expect(name(page.doc.activeElement)).toBe("text-btn tour-next");
	const onShield = press(page.doc, page.rotate, "Enter");
	expect([onShield.down.defaultPrevented, page.rotated(), count(), page.rotate.hasAttribute("inert")]).toEqual([true, 0, "4/10", true]);
	enter();
	expect([count(), page.rotated(), name(page.doc.activeElement), cycle()]).toEqual(["5/10", 0, "toggle-inbox", ["text-btn tour-skip", "toggle-inbox"]]);
	enter();
	expect([count(), name(page.doc.activeElement), cycle()]).toEqual(["6/10", "toggle-agents", ["text-btn tour-skip", "toggle-agents"]]);
	enter();
	expect([count(), name(page.doc.activeElement), cycle()]).toEqual(["7/10", "pe-new", ["text-btn tour-skip", "pe-new"]]);
	enter();
	expect([count(), page.editorOpened(), name(page.doc.activeElement), cycle()]).toEqual(["8/10", 1, "toggle-settings", ["text-btn tour-skip", "toggle-settings"]]);
	enter();
	expect([count(), page.settings.hidden, name(page.doc.activeElement), cycle()]).toEqual(["9/10", false, "text-btn tour-next", ["text-btn tour-skip", "text-btn tour-link", "text-btn tour-next"]]);
	enter();
	expect([count(), page.settings.hidden, name(page.doc.activeElement), cycle()]).toEqual(["10/10", false, "text-btn tour-next", ["text-btn tour-skip", "text-btn tour-next"]]);
	enter();
	expect([tour.active(), page.settings.hidden, page.storage.getItem("zgw.tour.done"), page.rotated(), page.sent()]).toEqual([false, false, "1", 0, []]);
	expect([page.doc.querySelectorAll("[data-tour-focus], [data-tour-inert], [inert]"), page.nicknames()]).toEqual([[], []]);
});

test("the 헤비슬롯 step says what the settings info icon says through one dictionary key, in both languages, and its link names the manual section of the language shown", () => {
	const explain = "settings.heavySlots.explain";
	// One text: the icon's tip and the step's sentence name the same key, and the tour dictionary holds no copy of it.
	expect(html).toContain(`data-i18n-tip="${explain}"`);
	expect(web.lineKeys(web.TOUR_STEPS[8]!)[0]).toBe(explain);
	for (const lang of ["en", "ko"] as const) expect(Object.values(tourStrings[lang])).not.toContain(mainStrings[lang][explain]);
	const run = runTour(web);
	run.toStep(9);
	const shown = () => ({
		sentence: run.query("#zgw-tour .tour-text")?.textContent,
		lines: run.doc.querySelectorAll("#zgw-tour .tour-more p").map((line) => line.textContent),
		link: run.query("#zgw-tour .tour-link")?.textContent,
		anchor: run.query("#zgw-tour .tour-link")?.getAttribute("data-manual-anchor"),
	});
	const told = (lang: "en" | "ko", anchor: string): ReturnType<typeof shown> => ({
		sentence: mainStrings[lang][explain],
		lines: [tourStrings[lang]["tour.step.heavySlots.mutation"] ?? "", tourStrings[lang]["tour.step.heavySlots.half"] ?? ""],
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

test("the stylesheet gives the block of a step's extra lines a display, so it also keeps the block out of the bubble while it is hidden", () => {
	expect(css).toMatch(/\n\.tour-more \{[^}]*display: /);
	expect(css).toContain(".tour-more[hidden] { display: none; }");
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
	expect(web.stepLabel(2)).toBe("3/10");
	setLanguage("en");
	expect(web.stepLabel(2)).toBe("3/10");
});
