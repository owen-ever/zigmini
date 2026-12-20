import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setLanguage } from "../../web/i18n.js";
import tourStrings from "../../web/i18n/tour.js";
import * as web from "../../web/tour.js";
import { press, tourPage, typeText } from "../fixtures/tour-dom.ts";
import { dictionaryProblems } from "./i18n-dictionaries.ts";
import { GUARDS } from "./tour-web.guards.ts";

// Plan agent-ux todo 23: the first-run tour of the app (web/tour.js). The decisions are guarded in tour-web.guards.ts;
// this file checks the page it is bound to: the nine targets, the settings button, the single start at boot behind the
// done flag, the stylesheet's stacking and phone drawer, the typings and the dictionary.

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const html = read("web/index.html");
const app = read("web/app.js");
const css = read("web/style.css");

afterEach(() => setLanguage("en"));

for (const guard of GUARDS) test(`tour-web guard: ${guard.name}`, () => guard.run(web));

test("every target of the nine steps is an element of index.html, except + 에이전트, which app.js draws into the agents dialog", () => {
	expect(web.TOUR_STEPS).toHaveLength(9);
	for (const step of web.TOUR_STEPS) {
		for (const selector of step.target.split(",").map((part) => part.trim())) {
			expect(selector).toMatch(/^#[a-z-]+$/);
			if (step.within) {
				expect(html).toContain(`id="${step.within.slice(1)}"`);
				expect(app).toContain(`"${selector.slice(1)}"`);
			} else expect(html).toContain(`id="${selector.slice(1)}"`);
		}
		expect(tourStrings.en[`tour.step.${step.id}`]).toBeTruthy();
		expect(tourStrings.ko[`tour.step.${step.id}`]).toBeTruthy();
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
	expect([count(), name(page.doc.activeElement), cycle()]).toEqual(["1/9", "input", ["text-btn tour-next", "text-btn tour-skip", "input"]]);
	enter();
	expect([count(), page.sent()]).toEqual(["1/9", []]);
	typeText(page.doc, page.input, "ㄱ");
	page.win.flush();
	expect([count(), name(page.doc.activeElement), cycle()]).toEqual(["2/9", "main", ["면접관", "text-btn tour-next", "text-btn tour-skip", "main"]]);
	enter();
	expect([count(), page.selected(), name(page.doc.activeElement), cycle()]).toEqual(["3/9", ["main"], "text-btn tour-next", ["text-btn tour-skip", "text-btn tour-next"]]);
	enter();
	expect([count(), page.nicknames(), name(page.doc.activeElement), cycle()]).toEqual(["4/9", [], "text-btn tour-next", ["text-btn tour-skip", "text-btn tour-next"]]);
	press(page.doc, page.doc.activeElement, "Tab", true);
	expect(name(page.doc.activeElement)).toBe("text-btn tour-skip");
	press(page.doc, page.doc.activeElement, "Tab", true);
	expect(name(page.doc.activeElement)).toBe("text-btn tour-next");
	const onShield = press(page.doc, page.rotate, "Enter");
	expect([onShield.down.defaultPrevented, page.rotated(), count(), page.rotate.hasAttribute("inert")]).toEqual([true, 0, "4/9", true]);
	enter();
	expect([count(), page.rotated(), name(page.doc.activeElement), cycle()]).toEqual(["5/9", 0, "toggle-inbox", ["text-btn tour-skip", "toggle-inbox"]]);
	enter();
	expect([count(), name(page.doc.activeElement), cycle()]).toEqual(["6/9", "toggle-agents", ["text-btn tour-skip", "toggle-agents"]]);
	enter();
	expect([count(), name(page.doc.activeElement), cycle()]).toEqual(["7/9", "pe-new", ["text-btn tour-skip", "pe-new"]]);
	enter();
	expect([count(), page.editorOpened(), name(page.doc.activeElement), cycle()]).toEqual(["8/9", 1, "toggle-settings", ["text-btn tour-skip", "toggle-settings"]]);
	enter();
	expect([count(), page.settings.hidden, name(page.doc.activeElement), cycle()]).toEqual(["9/9", false, "text-btn tour-next", ["text-btn tour-skip", "text-btn tour-next"]]);
	enter();
	expect([tour.active(), page.settings.hidden, page.storage.getItem("zgw.tour.done"), page.rotated(), page.sent()]).toEqual([false, false, "1", 0, []]);
	expect([page.doc.querySelectorAll("[data-tour-focus], [data-tour-inert], [inert]"), page.nicknames()]).toEqual([[], []]);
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
	expect(web.stepLabel(2)).toBe("3/9");
	setLanguage("en");
	expect(web.stepLabel(2)).toBe("3/9");
});
