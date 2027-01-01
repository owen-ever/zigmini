import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as I18nModule from "../../web/i18n.js";
import { registerStrings, subjectName, type UiLanguage } from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import tourStrings from "../../web/i18n/tour.js";
import type * as WebModule from "../../web/tour.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { dblclick, type FakeEl, FakeEvent, press, tourPage, typeText } from "../fixtures/tour-dom.ts";

// Mutation guard tests for plan agent-ux todo 23 (web/tour.js, the first-run tour): the done flag that stops the
// automatic start, the steps in their order, the step progression and skip, the 다음 fallback, the 다음 button of the
// sidebar step, the profile step that leaves the nickname editable, the steps with lines, a manual link or a web page
// link, the stand-in of a target the page shows only at times, the steps left out while agents are locked, the hole,
// shade and bubble geometry, the step label and the Korean subject particle.
// They take the module as a parameter so the mutation run can execute them against a mutated copy.

/** The tour, with the i18n module it draws from. */
export type Modules = typeof WebModule & { readonly i18n: typeof I18nModule };

// The page registers web/i18n/main.js (app.js does); the 헤비슬롯 step takes its sentence from that dictionary.
registerStrings(mainStrings);

const UI_LANGS: readonly UiLanguage[] = ["en", "ko"];
const EXPLAIN = "settings.heavySlots.explain";
const MANUAL_ANCHORS = { en: "heavy-slots", ko: "헤비슬롯" };
const ALL_STEPS = ["input", "aside", "sendModes", "workStatus", "sidebar", "profile", "newSession", "inbox", "agents", "agentCreate", "settings", "accounts", "heavySlots", "scheduledRuns", "manual"];
const AGENT_STEPS = ["sidebar", "agents", "agentCreate"];

const VIEW = { width: 400, height: 300 };
const HOLE = { left: 100, top: 50, right: 140, bottom: 70 };

class FakeStorage {
	items = new Map<string, string>();
	getItem(key: string) { return this.items.get(key) ?? null; }
	setItem(key: string, value: string) { this.items.set(key, value); }
}

/** The installed controller on the fixture page, with the readers the keyboard guards need. */
export function runTour(m: typeof WebModule, options: { phone?: boolean; locked?: boolean; disabledInput?: boolean; noModes?: boolean } = {}) {
	const page = tourPage(options);
	if (options.disabledInput) page.input.disabled = true;
	const tour = m.installTour(page.doc as unknown as Document, page.win as unknown as Window & typeof globalThis, page.storage, page.open, page.showModes);
	tour.start();
	const query = (selector: string) => page.doc.querySelector(selector);
	const tab = (shift = false) => { press(page.doc, page.doc.activeElement, "Tab", shift); return page.doc.activeElement; };
	const key = (el: FakeEl, name: string, shift = false) => { const result = press(page.doc, el, name, shift); page.win.flush(); return result; };
	const at = () => page.doc.body.getAttribute("data-tour-step");
	const next = () => query("#zgw-tour .tour-next")!;
	/** Each step's own way on; the others go on with 다음. */
	const ways: Readonly<Record<string, () => void>> = {
		input: () => { typeText(page.doc, page.input, "ㄱ"); }, sidebar: () => { page.rows()[0]!.click(); }, inbox: () => { page.toggleInbox.click(); },
		agents: () => { (options.phone ? page.headMore : page.manageAgents).click(); }, agentCreate: () => { query("#pe-new")!.click(); }, settings: () => { page.toggleSettings.click(); },
	};
	const goOn = () => {
		(ways[at() ?? ""] ?? (() => { next().click(); }))();
		page.win.flush();
	};
	return {
		...page, tour, query, tab, key, at, next, goOn,
		count: () => query("#zgw-tour .tour-count")?.textContent ?? "",
		active: () => page.doc.activeElement,
		skip: () => query("#zgw-tour .tour-skip")!,
		/** What the hole frames, as [left, top, right, bottom] without the padding around it. */
		framed: () => {
			const px = (name: string) => Number.parseInt(query("#zgw-tour .tour-ring")!.style[name] ?? "", 10);
			return [px("left") + m.HOLE_PAD, px("top") + m.HOLE_PAD, px("left") + px("width") - m.HOLE_PAD, px("top") + px("height") - m.HOLE_PAD];
		},
		cycle: () => {
			const start = page.doc.activeElement;
			const seen: FakeEl[] = [];
			for (let i = 0; i < 12; i++) {
				seen.push(tab());
				if (page.doc.activeElement === start) break;
			}
			return seen;
		},
		/** Walks the tour as a user does until the step [id] shows. */
		to: (id: string) => {
			for (let i = 0; at() !== id; i++) {
				if (at() === null || i > ALL_STEPS.length) throw new Error(`the tour never shows the step ${id}`);
				goOn();
			}
		},
	};
}

const label = (el: FakeEl) => el.id || (el.tag === "li" ? el.textContent : el.className);
/** The hint key the bubble shows, in either language (the unit run reads English, the mutation run Korean). */
const hintOf = (run: { query: (selector: string) => FakeEl | null }) => {
	const text = run.query("#zgw-tour .tour-hint")!.textContent;
	return Object.keys(tourStrings.en).find((key) => key.startsWith("tour.hint.") && (tourStrings.en[key] === text || tourStrings.ko[key] === text)) ?? text;
};
const ids = (list: FakeEl[]) => list.map(label);
const sides = (el: FakeEl) => { const { left, top, right, bottom } = el.rect!; return [left, top, right, bottom]; };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "완료 뒤 자동 시작 안 함: the done flag written at the end stops the automatic start in this browser", run: (m) => {
		const storage = new FakeStorage();
		strictEqual(m.TOUR_DONE_KEY, "zgw.tour.done");
		deepStrictEqual([m.readTourDone(storage), m.autoStartWanted(storage)], [false, true]);
		m.writeTourDone(storage);
		deepStrictEqual([storage.getItem("zgw.tour.done"), m.readTourDone(storage), m.autoStartWanted(storage)], ["1", true, false]);
		deepStrictEqual([m.autoStartWanted({ getItem: () => "0" }), m.autoStartWanted({ getItem: () => "" }), m.autoStartWanted({ getItem: () => "1" })], [true, true, false]);
	} },
	{ name: "the steps keep their order, each with its real element, the way it ends and whether it also shows 다음; a step with more to say links to the manual, and the steps about agents need a page without the lock's mark", run: (m) => {
		deepStrictEqual(m.TOUR_STEPS.map((step) => [step.id, step.target, step.advance]), [
			["input", "#input", "input"], ["aside", "#composer", "next"], ["sendModes", ".send-modes.open .send-mode", "next"], ["workStatus", "#work-status", "next"],
			["sidebar", "#conv-list, #agent-group", "click"], ["profile", "#owner-profile", "edit"], ["newSession", "#rotate-session", "next"], ["inbox", "#toggle-inbox", "click"],
			["agents", "#agent-manage", "click"], ["agentCreate", "#pe-new", "click"], ["settings", "#toggle-settings", "click"], ["accounts", "#accounts", "next"],
			["heavySlots", "#heavy-slots-settings", "next"], ["scheduledRuns", "#scheduled-runs-settings", "next"], ["manual", "#manual-open", "next"],
		]);
		const having = (key: keyof WebModule.TourStep) => m.TOUR_STEPS.filter((step) => step[key] !== undefined).map((step) => [step.id, step[key]]);
		deepStrictEqual(having("next"), [["input", true], ["sidebar", true]]);
		deepStrictEqual(having("screen"), [["input", "chat"], ["aside", "chat"], ["sendModes", "chat"], ["workStatus", "chat"], ["profile", "chat"], ["newSession", "chat"], ["agents", "chat"],
			["accounts", "settings"], ["heavySlots", "settings"], ["scheduledRuns", "settings"], ["manual", "settings"]]);
		deepStrictEqual(having("pane"), [["accounts", "accounts"], ["heavySlots", "auto"], ["scheduledRuns", "auto"]]);
		deepStrictEqual(having("elsewhere"), [["profile", "settings"]]);
		deepStrictEqual(having("or"), [["sendModes", "#send"], ["workStatus", "#toggle-status"], ["agents", "#head-more"]]);
		deepStrictEqual(having("needs"), AGENT_STEPS.map((id) => [id, "#toggle-agents:not([data-tour-text])"]));
		deepStrictEqual(having("macOnly"), [["aside", true]]);
		deepStrictEqual(having("opens"), [["sendModes", "sendModes"], ["agentCreate", "agents"]]);
		deepStrictEqual(having("within"), [["agentCreate", "#agents-body"]]);
		deepStrictEqual(having("hit"), [["sidebar", "#conv-list .nav-item, #agent-list li[data-conv]"]]);
		deepStrictEqual(having("site"), [["aside", { href: "https://aside.com/download", text: "tour.link.aside" }]]);
		deepStrictEqual(having("link"), [
			["aside", { en: "55-aside-browser-recommended", ko: "55-aside-브라우저-추천" }], ["sendModes", { en: "ultra-send-and-swarm-send", ko: "울트라-전송과-스웜-전송" }],
			["accounts", { en: "model-accounts", ko: "모델-계정" }], ["heavySlots", MANUAL_ANCHORS], ["manual", { en: "11-getting-started", ko: "11-처음-시작하기" }],
		]);
		strictEqual(m.TOUR_TEXT_ATTR, "data-tour-text");
		strictEqual(Object.isFrozen(m.TOUR_STEPS), true);
	} },
	{ name: "the layers close outermost first, each by its own close control", run: (m) => {
		deepStrictEqual(m.COVERS.map((cover) => cover.id), ["manual", "agents"]);
		deepStrictEqual(m.COVERS.map((cover) => cover.close), ["#manual-close", "#agents-close"]);
		deepStrictEqual(m.COVERS.map((cover) => cover.open), ["#manual:not([hidden])", "#agents:not([hidden])"]);
	} },
	{ name: "advance walks every step and finishes after the last; skip ends where it is; an ended tour does not move", run: (m) => {
		let state = m.startState();
		deepStrictEqual(state, { at: 0, done: false, reason: "running" });
		const seen = [state.at];
		for (let i = 1; i < ALL_STEPS.length; i++) {
			state = m.tourTransition(state, "advance");
			seen.push(state.at);
		}
		deepStrictEqual([seen, state.done, state.reason], [[...ALL_STEPS.keys()], false, "running"]);
		state = m.tourTransition(state, "advance");
		deepStrictEqual(state, { at: ALL_STEPS.length, done: true, reason: "finished" });
		deepStrictEqual(m.tourTransition(state, "advance"), state);
		deepStrictEqual(m.tourTransition(state, "skip"), state);
		const skipped = m.tourTransition(m.tourTransition(m.startState(), "advance"), "skip");
		deepStrictEqual(skipped, { at: 1, done: true, reason: "skipped" });
		deepStrictEqual(m.tourTransition(skipped, "advance"), skipped);
		deepStrictEqual(m.tourTransition({ at: 2, done: false, reason: "running" }, "advance", 3), { at: 3, done: true, reason: "finished" });
		deepStrictEqual(m.tourTransition({ at: 1, done: false, reason: "running" }, "advance", 3), { at: 2, done: false, reason: "running" });
	} },
	{ name: "a click, input or edit step without a usable element falls back to 다음; a 다음 step stays 다음; the hint names every way the step goes on", run: (m) => {
		deepStrictEqual([m.advanceMode({ advance: "click" }, true), m.advanceMode({ advance: "click" }, false)], ["click", "next"]);
		deepStrictEqual([m.advanceMode({ advance: "input" }, true), m.advanceMode({ advance: "input" }, false)], ["input", "next"]);
		deepStrictEqual([m.advanceMode({ advance: "edit" }, true), m.advanceMode({ advance: "edit" }, false)], ["edit", "next"]);
		deepStrictEqual([m.advanceMode({ advance: "next" }, true), m.advanceMode({ advance: "next" }, false)], ["next", "next"]);
		deepStrictEqual([m.hintKey("input"), m.hintKey("input", true), m.hintKey("click"), m.hintKey("click", false), m.hintKey("click", true), m.hintKey("next"), m.hintKey("next", true), m.hintKey("edit", true)],
			["tour.hint.input", "tour.hint.input", "tour.hint.click", "tour.hint.click", "tour.hint.clickNext", "tour.hint.next", "tour.hint.next", "tour.hint.edit"]);
		for (const key of ["tour.hint.clickNext", "tour.hint.edit"]) deepStrictEqual([typeof tourStrings.en[key], typeof tourStrings.ko[key]], ["string", "string"]);
	} },
	{ name: "a key does one thing: Esc skips, Tab cycles, Enter or Space on the shielded element is swallowed, Enter in the composer is swallowed unless Shift, Enter or Space on a row clicks it, anything else is the page's", run: (m) => {
		deepStrictEqual([m.keyAction("click", "Escape", "other"), m.keyAction("next", "Escape", "shielded"), m.keyAction("input", "Escape", "input", true)], ["skip", "skip", "skip"]);
		deepStrictEqual([m.keyAction("input", "Tab", "input"), m.keyAction("next", "Tab", "other", true), m.keyAction("click", "Tab", "row")], ["tab", "tab", "tab"]);
		deepStrictEqual([m.keyAction("next", "Enter", "shielded"), m.keyAction("next", " ", "shielded"), m.keyAction("next", "Spacebar", "shielded"), m.keyAction("next", "Enter", "shielded", true)], ["block", "block", "block", "block"]);
		deepStrictEqual([m.keyAction("next", "Enter", "other"), m.keyAction("click", "Enter", "shielded"), m.keyAction("input", " ", "shielded")], [null, null, null]);
		deepStrictEqual([m.keyAction("input", "Enter", "input"), m.keyAction("input", "Enter", "input", false), m.keyAction("input", "Enter", "input", true), m.keyAction("input", " ", "input"), m.keyAction("input", "Enter", "other"), m.keyAction("click", "Enter", "input")], ["block", "block", null, null, null, null]);
		deepStrictEqual([m.keyAction("click", "Enter", "row"), m.keyAction("click", " ", "row"), m.keyAction("click", "Spacebar", "row", true)], ["activate", "activate", "activate"]);
		deepStrictEqual([m.keyAction("click", "Enter", "other"), m.keyAction("next", "Enter", "row"), m.keyAction("input", "Enter", "row"), m.keyAction("click", "ArrowDown", "row"), m.keyAction("click", "a", "row"), m.keyAction("next", "a", "shielded")], [null, null, null, null, null, null]);
	} },
	{ name: "the profile step's keys: Esc and Enter in the open nickname field are the page's (keep or save the name), Esc anywhere else still skips, Tab still cycles", run: (m) => {
		deepStrictEqual([m.keyAction("edit", "Escape", "input"), m.keyAction("edit", "Enter", "input"), m.keyAction("edit", " ", "input"), m.keyAction("edit", "Enter", "input", true)], [null, null, null, null]);
		deepStrictEqual([m.keyAction("edit", "Escape", "other"), m.keyAction("click", "Escape", "input"), m.keyAction("next", "Escape", "input"), m.keyAction("edit", "Tab", "input"), m.keyAction("edit", "Enter", "other")], ["skip", "skip", "skip", "tab", null]);
	} },
	{ name: "the focus cycle wraps both ways and a focus outside it enters at the first or last stop", run: (m) => {
		deepStrictEqual([m.cycleIndex(3, -1, false), m.cycleIndex(3, -1, true), m.cycleIndex(3, 0, false), m.cycleIndex(3, 1, false), m.cycleIndex(3, 2, false)], [0, 2, 1, 2, 0]);
		deepStrictEqual([m.cycleIndex(3, 0, true), m.cycleIndex(3, 1, true), m.cycleIndex(3, 2, true), m.cycleIndex(1, 0, false), m.cycleIndex(1, 0, true), m.cycleIndex(2, 1, false)], [2, 0, 1, 0, 0, 0]);
	} },
	{ name: "the composer step: the textarea has the focus, the cycle is the textarea, 다음 and 건너뛰기, Enter sends nothing and stays, typing goes on", run: (m) => {
		const run = runTour(m);
		strictEqual(run.at(), "input");
		strictEqual(run.active(), run.input);
		deepStrictEqual(run.doc.lastFocusOptions, { preventScroll: true });
		strictEqual(run.query("#zgw-tour .tour-shield")!.hidden, true);
		deepStrictEqual(ids(run.cycle()), ["text-btn tour-next", "text-btn tour-skip", "input"]);
		deepStrictEqual(run.doc.lastFocusOptions, { preventScroll: true });
		const enter = run.key(run.input, "Enter");
		deepStrictEqual([enter.down.defaultPrevented, run.sent(), run.at()], [true, [], "input"]);
		const shiftEnter = run.key(run.input, "Enter", true);
		deepStrictEqual([shiftEnter.down.defaultPrevented, run.at()], [false, "input"]);
		typeText(run.doc, run.input, "안");
		run.win.flush();
		deepStrictEqual([run.at(), run.sent(), run.input.value], ["aside", [], "안"]);
		const viaSkip = runTour(m);
		strictEqual(viaSkip.tab(), viaSkip.next());
		strictEqual(viaSkip.tab(), viaSkip.skip());
		viaSkip.key(viaSkip.skip(), "Enter");
		deepStrictEqual([viaSkip.tour.active(), viaSkip.storage.getItem("zgw.tour.done"), viaSkip.sent()], [false, "1", []]);
	} },
	{ name: "the sidebar step: an agent's row gets a tab stop, the menu's row is a button already, and both make up the cycle with 다음 and 건너뛰기, the first row has the focus, Enter or Space on a row does its click and goes on, and the tab stops are gone afterwards", run: (m) => {
		const run = runTour(m);
		run.to("sidebar");
		deepStrictEqual(run.opened(), [], "a target on the screen opens no other screen");
		const rows = run.rows();
		deepStrictEqual(rows.map((row) => [row.getAttribute("tabindex"), row.hasAttribute("data-tour-focus")]), [[null, false], ["0", true]]);
		strictEqual(run.query("#agent-list li.agent-empty")!.hasAttribute("tabindex"), false);
		strictEqual(run.active(), rows[0]);
		deepStrictEqual(ids(run.cycle()), ["면접관", "text-btn tour-next", "text-btn tour-skip", "nav-item"]);
		strictEqual(run.active(), rows[0]);
		strictEqual(label(run.tab(true)), "text-btn tour-skip");
		strictEqual(label(run.tab(true)), "text-btn tour-next");
		strictEqual(label(run.tab(true)), "면접관");
		const enter = run.key(rows[1]!, "Enter");
		deepStrictEqual([enter.down.defaultPrevented, run.selected(), run.at()], [true, ["agent:interviewer"], "profile"]);
		strictEqual(run.rows().some((row) => row.hasAttribute("tabindex") || row.hasAttribute("data-tour-focus")), false);
		const again = runTour(m);
		again.to("sidebar");
		again.key(again.rows()[0]!, " ");
		deepStrictEqual([again.selected(), again.at()], [["main"], "profile"]);
		const hiddenRow = runTour(m);
		hiddenRow.to("sidebar");
		hiddenRow.rows()[1]!.hidden = true;
		deepStrictEqual(ids(hiddenRow.cycle()), ["text-btn tour-next", "text-btn tour-skip", "nav-item"]);
	} },
	{ name: "the next target is checked with the tour hidden, so the tour's own shade never counts as covering it", run: (m) => {
		const run = runTour(m);
		run.to("sidebar");
		const shade = run.query("#zgw-tour .tour-shade")!;
		shade.rect = { left: 0, top: 0, right: run.win.innerWidth, bottom: run.win.innerHeight };
		shade.z = 10_000;
		run.next().click();
		run.win.flush();
		deepStrictEqual([run.at(), run.tour.active()], ["profile", true]);
	} },
	{ name: "the sidebar step's 다음: shown beside the rows with the hint that names both ways, it goes on without choosing a conversation, by click, Enter or Space, and frees the rows", run: (m) => {
		const run = runTour(m);
		run.to("sidebar");
		deepStrictEqual([run.next().hidden, hintOf(run), run.query("#zgw-tour .tour-shield")!.hidden, run.query("#conv-list")!.hasAttribute("inert")],
			[false, "tour.hint.clickNext", true, false]);
		run.next().click();
		run.win.flush();
		deepStrictEqual([run.at(), run.selected(), run.rows().some((row) => row.hasAttribute("tabindex") || row.hasAttribute("data-tour-focus"))], ["profile", [], false]);
		const byEnter = runTour(m);
		byEnter.to("sidebar");
		const enter = byEnter.key(byEnter.next(), "Enter");
		deepStrictEqual([enter.down.defaultPrevented, byEnter.at(), byEnter.selected()], [false, "profile", []]);
		const bySpace = runTour(m);
		bySpace.to("sidebar");
		bySpace.key(bySpace.next(), " ");
		deepStrictEqual([bySpace.at(), bySpace.selected()], ["profile", []]);
	} },
	{ name: "the profile step: it frames #owner-profile and leaves it usable (no shield, no inert mark), 다음 has the focus, a double-click opens the nickname field inside the hole, Enter saves through the page and Esc keeps the old name without ending the tour, and only 다음 goes on", run: (m) => {
		const run = runTour(m, { locked: true });
		run.to("profile");
		const shield = run.query("#zgw-tour .tour-shield")!;
		deepStrictEqual([run.next().hidden, run.active(), shield.hidden, run.ownerProfile.hasAttribute("inert"), run.ownerProfile.hasAttribute("data-tour-inert")],
			[false, run.next(), true, false, false]);
		deepStrictEqual([hintOf(run), ids(run.cycle())], ["tour.hint.edit", ["text-btn tour-skip", "text-btn tour-next"]]);
		dblclick(run.doc, run.ownerProfile);
		run.win.flush();
		const field = run.query("#owner-profile .me-name-input")!;
		deepStrictEqual([run.active(), run.at(), run.tour.active()], [field, "profile", true]);
		field.value = "길동";
		const save = run.key(field, "Enter");
		deepStrictEqual([save.down.defaultPrevented, run.nicknames(), run.query("#owner-profile .me-name")!.textContent, run.at(), run.tour.active()], [true, ["길동"], "길동", "profile", true]);
		dblclick(run.doc, run.ownerProfile);
		const again = run.query("#owner-profile .me-name-input")!;
		again.value = "다른 이름";
		const keep = run.key(again, "Escape");
		deepStrictEqual([keep.down.defaultPrevented, run.nicknames(), run.query("#owner-profile .me-name")!.textContent, run.at(), run.tour.active(), run.storage.getItem("zgw.tour.done")], [true, ["길동"], "길동", "profile", true, null]);
		dblclick(run.doc, run.ownerProfile);
		const open = run.query("#owner-profile .me-name-input")!;
		strictEqual(run.active(), open);
		strictEqual(run.tab(), run.next());
		run.key(run.next(), "Enter");
		deepStrictEqual([run.at(), run.rotate.hasAttribute("inert"), run.nicknames()], ["newSession", true, ["길동", "길동"]]);
		const untouched = runTour(m);
		untouched.to("profile");
		untouched.key(untouched.next(), "Enter");
		deepStrictEqual([untouched.at(), untouched.nicknames()], ["newSession", []]);
		const skipped = runTour(m);
		skipped.to("profile");
		skipped.key(skipped.next(), "Escape");
		deepStrictEqual([skipped.tour.active(), skipped.storage.getItem("zgw.tour.done")], [false, "1"]);
	} },
	{ name: "the 새 세션 step: the real button is inert and outside the cycle, 다음 has the focus, Shift+Tab lands on 건너뛰기, the button cannot take the focus, Enter or Space aimed at it never rotates, Enter on 다음 goes on and the mark is removed", run: (m) => {
		const run = runTour(m);
		run.to("newSession");
		deepStrictEqual([run.rotate.hasAttribute("inert"), run.rotate.hasAttribute("data-tour-inert"), run.active()], [true, true, run.next()]);
		deepStrictEqual(ids(run.cycle()), ["text-btn tour-skip", "text-btn tour-next"]);
		strictEqual(run.tab(true), run.skip());
		strictEqual(run.tab(true), run.next());
		run.rotate.focus();
		strictEqual(run.active(), run.next());
		const enter = run.key(run.rotate, "Enter");
		const space = run.key(run.rotate, " ");
		deepStrictEqual([enter.down.defaultPrevented, enter.up.defaultPrevented, space.down.defaultPrevented, space.up.defaultPrevented, run.rotated(), run.at()], [true, true, true, true, 0, "newSession"]);
		strictEqual(run.key(run.rotate, "a").up.defaultPrevented, false);
		run.rotate.removeAttribute("inert");
		// Work 63902443 (bug 607 sweep): the tour's keyup and focusin handlers run in the capture phase, so a page handler on
		// the button that stops the event never gets in before them.
		const pageSaw: string[] = [];
		for (const type of ["keyup", "focusin"]) run.rotate.addEventListener(type, (event: { stopPropagation(): void }) => { pageSaw.push(type); event.stopPropagation(); });
		run.doc.lastFocusOptions = null;
		run.rotate.focus();
		deepStrictEqual([run.active(), run.doc.lastFocusOptions], [run.next(), { preventScroll: true }]);
		const stopped = run.key(run.rotate, " ");
		deepStrictEqual([stopped.up.defaultPrevented, run.rotated(), pageSaw.includes("keyup")], [true, 0, false]);
		run.key(run.next(), " ");
		deepStrictEqual([run.at(), run.rotated(), run.rotate.hasAttribute("inert"), run.rotate.hasAttribute("data-tour-inert")], ["inbox", 0, false, false]);
	} },
	// Work 63902443 (sweep verification run, seed 1411451230): agents opened on the editor are sent back to the list for the
	// add button; agents opened on the list are left alone.
	{ name: "the agent step goes back to the agent list when the agents dialog opens on the editor", run: (m) => {
		const run = runTour(m);
		run.to("agents");
		const body = run.query("#agents-body")!;
		const lists: string[] = [];
		const navList = run.query("#agents-nav-list")!;
		const showList = navList.onclick!;
		navList.onclick = (event) => { lists.push("list"); return showList.call(navList, event); };
		run.manageAgents.onclick = () => { run.agents.hidden = false; body.replaceChildren(run.doc.createElement("form")); };
		run.key(run.manageAgents, "Enter");
		deepStrictEqual([run.at(), run.active(), lists], ["agentCreate", run.query("#pe-new"), ["list"]]);
		const plain = runTour(m);
		plain.to("agents");
		const plainList = plain.query("#agents-nav-list")!;
		const plainShow = plainList.onclick!;
		const plainLists: string[] = [];
		plainList.onclick = (event) => { plainLists.push("list"); return plainShow.call(plainList, event); };
		plain.key(plain.manageAgents, "Enter");
		deepStrictEqual([plain.at(), plain.active(), plainLists], ["agentCreate", plain.query("#pe-new"), []]);
	} },
	{ name: "the header steps: each real button is the first stop of its cycle with no added attributes, Enter on it does the click and goes on, the settings click opens the settings and goes on to the sections in them, and 다음 on the last step ends the tour with the done flag, the settings open and their title focused, and frees the keys", run: (m) => {
		const run = runTour(m);
		run.to("inbox");
		deepStrictEqual([run.active(), ids(run.cycle()), run.toggleInbox.hasAttribute("data-tour-focus"), run.toggleInbox.hasAttribute("tabindex")], [run.toggleInbox, ["text-btn tour-skip", "toggle-inbox"], false, false]);
		run.key(run.toggleInbox, " ");
		deepStrictEqual([run.at(), run.inbox.hidden, run.active()], ["agents", false, run.manageAgents]);
		run.key(run.manageAgents, "Enter");
		const add = run.query("#pe-new")!;
		deepStrictEqual([run.at(), run.agents.hidden, run.active(), ids(run.cycle())], ["agentCreate", false, add, ["text-btn tour-skip", "pe-new"]]);
		run.key(add, "Enter");
		deepStrictEqual([run.at(), run.editorOpened(), run.agents.hidden, run.active()], ["settings", 1, true, run.toggleSettings]);
		run.key(run.toggleSettings, "Enter");
		const passed: FakeEl[] = [];
		for (const [id, target] of [["accounts", "#accounts"], ["heavySlots", "#heavy-slots-settings"], ["scheduledRuns", "#scheduled-runs-settings"], ["manual", "#manual-open"]] as const) {
			const section = run.query(target)!;
			deepStrictEqual([run.at(), run.settings.hidden, run.active(), section.hasAttribute("inert"), run.query("#zgw-tour .tour-shield")!.hidden, run.framed(), passed.at(-1)?.hasAttribute("inert") ?? false, run.storage.getItem("zgw.tour.done")],
				[id, false, run.next(), true, false, sides(section), false, null]);
			passed.push(section);
			run.key(run.next(), "Enter");
		}
		deepStrictEqual([run.tour.active(), run.settings.hidden, run.storage.getItem("zgw.tour.done"), run.query("#zgw-tour")!.hidden, passed.some((section) => section.hasAttribute("inert") || section.hasAttribute("data-tour-inert"))], [false, false, "1", true, false]);
		// The settings stay open, so the keyboard stays in them: the focus is on their title, not on an element of another screen.
		strictEqual(run.active(), run.query("#settings .settings-title"));
		strictEqual(press(run.doc, run.toggleSettings, "Tab").down.defaultPrevented, false);
		strictEqual(press(run.doc, run.input, "Enter").down.defaultPrevented, true);
		deepStrictEqual(run.sent(), ["ㄱ"]);
	} },
	// Improvement 477: a step in the settings needs them open on its pane, also when the user left them meanwhile.
	{ name: "the steps in Settings open the settings on the pane they name, and a step whose part already shows opens nothing", run: (m) => {
		const run = runTour(m);
		run.to("settings");
		deepStrictEqual(run.opened(), []);
		run.toggleSettings.click();
		run.rows()[0]!.click();
		strictEqual(run.settings.hidden, true);
		run.win.flush();
		deepStrictEqual([run.at(), run.settings.hidden, run.opened(), run.active()], ["accounts", false, ["settings/accounts"], run.next()]);
		run.next().click();
		run.win.flush();
		deepStrictEqual([run.at(), run.opened()], ["heavySlots", ["settings/accounts", "settings/auto"]]);
		run.to("manual");
		deepStrictEqual([run.settings.hidden, run.opened(), run.active()], [false, ["settings/accounts", "settings/auto"], run.next()]);
	} },
	// The section is still loading when the step is drawn and grows when its list arrives. A 다음 step's element cannot be
	// scrolled by the user, so the tour keeps it in view; an element the user works in is never scrolled by the tour.
	{ name: "a 다음 step keeps its element in view when the page changes under it, and a step the user works in is not scrolled", run: (m) => {
		const run = runTour(m);
		run.to("scheduledRuns");
		const section = run.query("#scheduled-runs-settings")!;
		const scrolled: unknown[] = [];
		section.scrollIntoView = (...options: unknown[]) => { scrolled.push(options[0]); };
		section.rect = { ...section.rect!, bottom: section.rect!.bottom + 130 };
		run.win.mutate(section);
		run.win.flush();
		deepStrictEqual([scrolled.length > 0, scrolled[0], run.at(), run.framed()], [true, { block: "nearest", inline: "nearest" }, "scheduledRuns", sides(section)]);
		const typing = runTour(m);
		let moved = 0;
		typing.input.scrollIntoView = () => { moved += 1; };
		typing.win.mutate(typing.input);
		typing.win.flush();
		deepStrictEqual([moved, typing.at()], [0, "input"]);
	} },
	{ name: "Esc on a step in Settings ends the tour with the settings open and the focus on their title; in the chat the focus goes back to where it was", run: (m) => {
		const run = runTour(m);
		run.to("scheduledRuns");
		run.key(run.next(), "Escape");
		deepStrictEqual([run.tour.active(), run.settings.hidden, run.active()], [false, false, run.query("#settings .settings-title")]);
		const plain = tourPage();
		plain.rotate.focus();
		const tour = m.installTour(plain.doc as unknown as Document, plain.win as unknown as Window & typeof globalThis, plain.storage, plain.open, plain.showModes);
		tour.start();
		strictEqual(plain.doc.activeElement, plain.input);
		press(plain.doc, plain.doc.activeElement, "Escape");
		deepStrictEqual([tour.active(), plain.doc.activeElement], [false, plain.rotate]);
	} },
	{ name: "Esc skips from any step, also with nothing focused, and removes every tab stop and inert mark the tour added", run: (m) => {
		const atRows = runTour(m);
		atRows.to("sidebar");
		atRows.key(atRows.rows()[0]!, "Escape");
		deepStrictEqual([atRows.tour.active(), atRows.rows().some((row) => row.hasAttribute("tabindex")), atRows.storage.getItem("zgw.tour.done")], [false, false, "1"]);
		const atShield = runTour(m);
		atShield.to("newSession");
		const handler = atShield.doc.listenersFor("keydown", true)[0]!;
		let prevented = false;
		handler({ target: null, key: "Escape", shiftKey: false, preventDefault: () => { prevented = true; }, stopPropagation: () => {} } as never);
		deepStrictEqual([prevented, atShield.tour.active(), atShield.rotate.hasAttribute("inert"), atShield.rotate.hasAttribute("data-tour-inert")], [true, false, false, false]);
		const afterwards = atShield.key(atShield.rotate, "Enter");
		deepStrictEqual([afterwards.down.defaultPrevented, afterwards.up.defaultPrevented, atShield.rotated()], [false, false, 1]);
	} },
	{ name: "a step whose element is missing is skipped on the keyboard path too", run: (m) => {
		const run = runTour(m);
		run.toggleInbox.remove();
		run.to("newSession");
		run.key(run.next(), "Enter");
		deepStrictEqual([run.at(), run.active()], ["agents", run.manageAgents]);
	} },
	{ name: "on the phone the menu shows on every screen: the sidebar step frames it where the user is, the profile step goes to the settings, where the profiles stand, the next step goes back to the chat, and the inbox gives way before the chat's own menu button stands in for the missing agent group", run: (m) => {
		const run = runTour(m, { phone: true });
		deepStrictEqual([run.ownerProfile.isShown(), run.manageAgents.isShown()], [false, false]);
		run.to("sidebar");
		deepStrictEqual([run.rows()[0]!.isShown(), run.settings.hidden, run.active()], [true, true, run.rows()[0]]);
		run.key(run.rows()[0]!, "Enter");
		deepStrictEqual([run.at(), run.opened().at(-1), run.ownerProfile.isShown(), run.framed(), run.active()], ["profile", "settings", true, sides(run.ownerProfile), run.next()]);
		dblclick(run.doc, run.ownerProfile);
		deepStrictEqual([run.active(), run.at()], [run.query("#owner-profile .me-name-input"), "profile"]);
		run.key(run.active(), "Escape");
		run.key(run.next(), "Enter");
		deepStrictEqual([run.at(), run.opened().at(-1), run.settings.hidden, run.ownerProfile.isShown(), run.rotate.isShown(), run.nicknames()], ["newSession", "chat", true, false, true, []]);
		run.key(run.next(), "Enter");
		run.key(run.toggleInbox, "Enter");
		deepStrictEqual([run.at(), run.inbox.hidden, run.framed(), run.active()], ["agents", true, sides(run.headMore), run.headMore]);
		run.key(run.headMore, "Enter");
		deepStrictEqual([run.at(), run.agents.hidden, run.active()], ["agentCreate", false, run.query("#pe-new")]);
	} },
	{ name: "T23-B3 composer disabled then enabled: the step starts as 다음 with the composer inert, and once the composer is enabled the mark goes, 다음 stays, the composer is focused and typing goes on", run: (m) => {
		const run = runTour(m, { disabledInput: true });
		deepStrictEqual([run.at(), run.next().hidden, run.query("#zgw-tour .tour-shield")!.hidden, run.input.hasAttribute("inert"), run.input.hasAttribute("data-tour-inert"), run.active(), ids(run.cycle())],
			["input", false, false, true, true, run.next(), ["text-btn tour-skip", "text-btn tour-next"]]);
		run.input.disabled = false;
		run.win.mutate(run.input);
		run.win.flush();
		deepStrictEqual([run.next().hidden, run.input.hasAttribute("inert"), run.input.hasAttribute("data-tour-inert"), run.active(), run.doc.lastFocusOptions, ids(run.cycle())],
			[false, false, false, run.input, { preventScroll: true }, ["text-btn tour-next", "text-btn tour-skip", "input"]]);
		typeText(run.doc, run.input, "ㄱ");
		run.win.flush();
		deepStrictEqual([run.at(), run.sent()], ["aside", []]);
	} },
	{ name: "T23-B3 composer enabled then disabled: 다음 appears with the focus, Enter on it goes on and the mark is released; the sentence follows the agent's name while the step is shown", run: (m) => {
		const run = runTour(m);
		run.query(".agent-name")!.text = "지민";
		run.win.mutate(run.query(".agent-name")!);
		run.win.flush();
		const renamed = run.query("#zgw-tour .tour-text")!.textContent;
		deepStrictEqual([renamed.includes("지민"), renamed.includes("Zig")], [true, false]);
		run.input.disabled = true;
		run.win.mutate(run.input);
		run.win.flush();
		deepStrictEqual([run.at(), run.next().hidden, run.query("#zgw-tour .tour-shield")!.hidden, run.input.hasAttribute("data-tour-inert"), run.active(), ids(run.cycle())],
			["input", false, false, true, run.next(), ["text-btn tour-skip", "text-btn tour-next"]]);
		run.key(run.next(), "Enter");
		deepStrictEqual([run.at(), run.input.hasAttribute("inert"), run.input.hasAttribute("data-tour-inert")], ["aside", false, false]);
	} },
	{ name: "T23-B3 sidebar step: rows that arrive late turn the 다음-only step into the row click (다음 stays) with the lists freed, rows that vanish turn it back into 다음 with the lists inert, and a target without a size does not break the paint", run: (m) => {
		const late = runTour(m);
		for (const row of late.rows()) row.remove();
		late.to("sidebar");
		const lists = () => [late.query("#conv-list")!, late.query("#agent-group")!].map((el) => el.hasAttribute("inert") && el.hasAttribute("data-tour-inert"));
		deepStrictEqual([late.next().hidden, lists(), late.active()], [false, [true, true], late.next()]);
		const row = late.doc.createElement("li");
		row.setAttribute("data-conv", "agent:late");
		row.rect = { left: 18, top: 369, right: 242, bottom: 401 };
		late.query("#agent-list")!.append(row);
		late.win.mutate(row);
		late.win.flush();
		deepStrictEqual([late.next().hidden, lists(), row.getAttribute("tabindex"), row.hasAttribute("data-tour-focus"), late.active()], [false, [false, false], "0", true, row]);
		late.key(row, "Enter");
		strictEqual(late.at(), "profile");
		// Bug 431: a focus already inside the new cycle (here 건너뛰기) stays where it is; only a focus on 다음 or outside moves.
		const onSkip = runTour(m);
		for (const old of onSkip.rows()) old.remove();
		onSkip.to("sidebar");
		onSkip.skip().focus();
		const arrived = onSkip.doc.createElement("li");
		arrived.setAttribute("data-conv", "agent:late");
		arrived.rect = { left: 18, top: 369, right: 242, bottom: 401 };
		onSkip.query("#agent-list")!.append(arrived);
		onSkip.win.mutate(arrived);
		onSkip.win.flush();
		deepStrictEqual([arrived.getAttribute("tabindex"), onSkip.active()], ["0", onSkip.skip()]);
		const gone = runTour(m);
		gone.to("sidebar");
		for (const old of gone.rows()) old.remove();
		gone.win.mutate(gone.query("#conv-list")!);
		gone.win.flush();
		deepStrictEqual([gone.at(), gone.next().hidden, gone.query("#conv-list")!.hasAttribute("inert"), gone.active()], ["sidebar", false, true, gone.next()]);
		const list = gone.query("#conv-list")!;
		const keep = list.rect;
		list.rect = null;
		gone.query("#agent-group")!.rect = null;
		gone.win.mutate(list);
		gone.win.flush();
		list.rect = keep;
		gone.key(gone.next(), "Enter");
		deepStrictEqual([gone.at(), list.hasAttribute("inert")], ["profile", false]);
	} },
	{ name: "다음 shows on 다음 and profile steps and on the steps marked with it (composer, sidebar), never on another click step; it goes on without sending or typing, and the step mark that draws the composer outline follows the step and goes when the tour ends", run: (m) => {
		deepStrictEqual([m.nextShown("input", { next: true }), m.nextShown("input", {}), m.nextShown("next", {}), m.nextShown("edit", {}), m.nextShown("click", {}), m.nextShown("click", { next: true }), m.nextShown("click", { next: false }), m.TOUR_STEP_ATTR],
			[true, false, true, true, false, true, false, "data-tour-step"]);
		const run = runTour(m);
		deepStrictEqual([run.next().hidden, run.at()], [false, "input"]);
		run.key(run.next(), "Enter");
		deepStrictEqual([run.sent(), run.input.value, run.next().hidden, run.at()], [[], "", false, "aside"]);
		run.to("agents");
		strictEqual(run.next().hidden, true);
		run.next().click();
		run.win.flush();
		strictEqual(run.at(), "agents");
		run.key(run.manageAgents, "Escape");
		deepStrictEqual([run.tour.active(), run.doc.body.hasAttribute("data-tour-step")], [false, false]);
	} },
	{ name: "the step label counts from one", run: (m) => {
		deepStrictEqual([m.stepLabel(0, 12), m.stepLabel(11, 12), m.stepLabel(1, 3)], ["1/12", "12/12", "2/3"]);
	} },
	{ name: "improvement 700: on a Windows PC the tour leaves out the Aside step and counts without it", run: (m) => {
		m.i18n.setWindows(true);
		try {
			const run = runTour(m);
			const seen: string[] = [];
			while (run.tour.active() && seen.length <= ALL_STEPS.length) {
				seen.push(`${run.at()} ${run.count()}`);
				run.goOn();
			}
			const shipped = ALL_STEPS.filter((id) => id !== "aside");
			deepStrictEqual(seen, shipped.map((id, i) => `${id} ${i + 1}/${shipped.length}`));
		} finally {
			m.i18n.setWindows(false);
		}
	} },
	{ name: "improvement 592: while agents are locked the tour leaves out its steps about agents and counts without them, on an open gateway it holds them, and a lock the page hears of late changes the count on the step shown", run: (m) => {
		const walk = (locked: boolean) => {
			const run = runTour(m, { locked });
			const seen: string[] = [];
			while (run.tour.active() && seen.length <= ALL_STEPS.length) {
				seen.push(`${run.at()} ${run.count()}`);
				run.goOn();
			}
			return seen;
		};
		const shipped = ALL_STEPS.filter((id) => !AGENT_STEPS.includes(id));
		deepStrictEqual(walk(true), shipped.map((id, i) => `${id} ${i + 1}/${shipped.length}`));
		deepStrictEqual(walk(false), ALL_STEPS.map((id, i) => `${id} ${i + 1}/${ALL_STEPS.length}`));
		const late = runTour(m);
		strictEqual(late.count(), "1/15");
		late.toggleAgents.setAttribute(m.TOUR_TEXT_ATTR, "agents.locked.side");
		late.win.mutate(late.toggleAgents);
		late.win.flush();
		deepStrictEqual([late.at(), late.count()], ["input", "1/12"]);
	} },
	{ name: "the step about the radial skill buttons holds them open and frames them, with a text in the composer or without one, never presses them, and closes them on the way on and on a skip; where none can open it frames the send button", run: (m) => {
		const open = (run: ReturnType<typeof runTour>) => run.sendModes.classList.contains("open");
		for (const typed of [true, false]) {
			const run = runTour(m);
			if (!typed) {
				run.next().click();
				run.win.flush();
			}
			strictEqual(open(run), false);
			run.to("sendModes");
			const [plain, swarm, ultra] = run.sendModes.children;
			const inert = () => [plain, swarm, ultra].map((el) => el!.hasAttribute("inert"));
			deepStrictEqual([run.input.value === "", run.framed(), inert(), run.query("#zgw-tour .tour-shield")!.hidden, run.active()],
				[!typed, [sides(ultra!)[0], sides(swarm!)[1], sides(plain!)[2], sides(plain!)[3]], [true, true, true], false, run.next()]);
			const enter = run.key(plain!, "Enter");
			const space = run.key(swarm!, " ");
			deepStrictEqual([enter.down.defaultPrevented, space.up.defaultPrevented, run.started(), run.at(), open(run)], [true, true, [], "sendModes", true]);
			run.next().click();
			run.win.flush();
			deepStrictEqual([run.at(), inert(), open(run)], ["workStatus", [false, false, false], false]);
		}
		const left = runTour(m);
		left.to("sendModes");
		left.key(left.next(), "Escape");
		deepStrictEqual([left.tour.active(), open(left), left.started()], [false, false, []]);
		// Where another screen covers the chat, the chat comes first and then the ring.
		const elsewhere = runTour(m);
		elsewhere.query("#send")!.visibleIf = () => elsewhere.opened().includes("chat");
		elsewhere.to("sendModes");
		deepStrictEqual([elsewhere.opened(), open(elsewhere)], [["chat"], true]);
		const none = runTour(m, { noModes: true });
		none.to("sendModes");
		const send = none.query("#send")!;
		deepStrictEqual([open(none), none.framed(), send.hasAttribute("inert"), none.active()], [false, sides(send), true, none.next()]);
		none.next().click();
		none.win.flush();
		deepStrictEqual([none.at(), send.hasAttribute("inert")], ["workStatus", false]);
	} },
	{ name: "the work status step frames the panel in the side column; on the phone, which has none, it frames the menu's button that opens the work screen, and stays in the chat", run: (m) => {
		const run = runTour(m);
		run.to("workStatus");
		const panel = run.query("#work-status")!;
		deepStrictEqual([run.framed(), panel.hasAttribute("inert"), run.query("#toggle-status")!.hasAttribute("inert")], [sides(panel), true, false]);
		const phone = runTour(m, { phone: true });
		phone.to("workStatus");
		const face = phone.query("#toggle-status")!;
		deepStrictEqual([phone.framed(), face.hasAttribute("inert"), phone.input.isShown(), phone.next().hidden], [sides(face), true, true, false]);
		phone.next().click();
		phone.win.flush();
		deepStrictEqual([phone.at(), face.hasAttribute("inert")], ["sidebar", false]);
	} },
	{ name: "the Aside step recommends and never holds the tour up: its link opens the download page in a tab of its own and keeps the step, Tab reaches it before the manual button, and 다음 goes on without it", run: (m) => {
		const run = runTour(m);
		run.to("aside");
		const [site, link] = run.doc.querySelectorAll("#zgw-tour .tour-link");
		deepStrictEqual([site!.tag, site!.getAttribute("href"), site!.getAttribute("target"), site!.getAttribute("rel"), UI_LANGS.some((lang) => tourStrings[lang]["tour.link.aside"] === site!.textContent)],
			["a", "https://aside.com/download", "_blank", "noopener noreferrer", true]);
		deepStrictEqual([run.framed(), run.query("#zgw-tour .tour-more")!.children.map((el) => el.tag)], [sides(run.query("#composer")!), ["p", "p", "a", "button"]]);
		strictEqual(run.active(), run.next());
		deepStrictEqual([run.tab(), run.tab(), run.tab(), run.tab()], [run.skip(), site, link, run.next()]);
		const click = site!.click();
		run.win.flush();
		deepStrictEqual([click.defaultPrevented, run.at(), run.tour.active()], [false, "aside", true]);
		run.key(run.next(), "Enter");
		deepStrictEqual([run.at(), run.query("#zgw-tour .tour-more")!.children.some((el) => el.tag === "a")], ["sendModes", false]);
	} },
	{ name: "the composer sentence takes the agent's name with exactly one particle in Korean and bare in English", run: () => {
		const ko = tourStrings.ko["tour.step.input"]!.replace("{name}", subjectName("지그", "ko"));
		strictEqual(ko.includes("지그가 "), true);
		strictEqual(/가가|이가|가이/.test(ko), false);
		const en = tourStrings.en["tour.step.input"]!.replace("{name}", subjectName("Zig", "en"));
		deepStrictEqual([en.includes("Zig "), en.includes("Zig가")], [true, false]);
		for (const [name, subject] of [["가", "가가"], ["각", "각이"], ["힣", "힣이"], ["Zig", "Zig가"]] as const) {
			strictEqual(subjectName(name, "ko"), subject);
			strictEqual(subjectName(name, "en"), name);
		}
	} },
	{ name: "the hole is the padded union of the sized target boxes, clamped to the screen", run: (m) => {
		strictEqual(m.HOLE_PAD, 6);
		deepStrictEqual(m.holeBox([HOLE], VIEW), { left: 94, top: 44, right: 146, bottom: 76 });
		deepStrictEqual(m.holeBox([HOLE, { left: 120, top: 80, right: 200, bottom: 90 }, { left: 10, top: 10, right: 10, bottom: 40 }], VIEW), { left: 94, top: 44, right: 206, bottom: 96 });
		deepStrictEqual(m.holeBox([{ left: 2, top: 3, right: 398, bottom: 297 }], VIEW), { left: 0, top: 0, right: 400, bottom: 300 });
		deepStrictEqual(m.holeBox([HOLE], VIEW, 0), HOLE);
		strictEqual(m.holeBox([], VIEW), null);
		strictEqual(m.holeBox([{ left: 10, top: 10, right: 10, bottom: 40 }, { left: 10, top: 40, right: 50, bottom: 40 }], VIEW), null);
	} },
	{ name: "the four shades leave only the hole open", run: (m) => {
		deepStrictEqual(m.shadeRects(HOLE, VIEW), {
			top: { left: 0, top: 0, right: 400, bottom: 50 },
			bottom: { left: 0, top: 70, right: 400, bottom: 300 },
			left: { left: 0, top: 50, right: 100, bottom: 70 },
			right: { left: 140, top: 50, right: 400, bottom: 70 },
		});
	} },
	{ name: "the bubble sits below the hole, centred with the gap; above when below does not fit; clamped inside the screen", run: (m) => {
		deepStrictEqual([m.BUBBLE_GAP, m.BUBBLE_MARGIN], [12, 8]);
		deepStrictEqual(m.placeBubble(HOLE, { width: 60, height: 20 }, VIEW), { left: 90, top: 82, side: "below" });
		deepStrictEqual(m.placeBubble({ left: 100, top: 260, right: 140, bottom: 280 }, { width: 60, height: 20 }, VIEW), { left: 90, top: 228, side: "above" });
		deepStrictEqual(m.placeBubble({ left: 100, top: 250, right: 140, bottom: 270 }, { width: 60, height: 10 }, VIEW), { left: 90, top: 282, side: "below" });
		strictEqual(m.placeBubble({ left: 100, top: 250, right: 140, bottom: 270 }, { width: 60, height: 11 }, VIEW).side, "above");
		deepStrictEqual(m.placeBubble({ left: 100, top: 40, right: 140, bottom: 60 }, { width: 60, height: 20 }, { width: 400, height: 80 }), { left: 90, top: 8, side: "above" });
		deepStrictEqual(m.placeBubble({ left: 100, top: 40, right: 140, bottom: 60 }, { width: 60, height: 21 }, { width: 400, height: 80 }), { left: 90, top: 51, side: "below" });
		deepStrictEqual(m.placeBubble({ left: 0, top: 50, right: 10, bottom: 70 }, { width: 120, height: 20 }, VIEW).left, 8);
		deepStrictEqual(m.placeBubble({ left: 390, top: 50, right: 400, bottom: 70 }, { width: 120, height: 20 }, VIEW).left, 272);
		deepStrictEqual(m.placeBubble({ left: 0, top: 0, right: 10, bottom: 10 }, { width: 50, height: 400 }, VIEW).top, 8);
	} },
	{ name: "F3 V2: a running tour marks the page quiet, so the highlighted button's own tip is never drawn over the bubble, and the mark goes when the tour ends or is skipped", run: (m) => {
		const run = runTour(m);
		strictEqual(run.doc.body.hasAttribute("data-tip-quiet"), true);
		run.to("inbox");
		strictEqual(run.doc.body.hasAttribute("data-tip-quiet"), true);
		run.key(run.active(), "Escape");
		deepStrictEqual([run.tour.active(), run.doc.body.hasAttribute("data-tip-quiet")], [false, false]);
		const whole = runTour(m);
		whole.to("manual");
		strictEqual(whole.doc.body.hasAttribute("data-tip-quiet"), true);
		whole.next().click();
		whole.win.flush();
		deepStrictEqual([whole.tour.active(), whole.doc.body.hasAttribute("data-tip-quiet")], [false, false]);
		const replayed = runTour(m);
		replayed.key(replayed.active(), "Escape");
		replayed.tour.start();
		strictEqual(replayed.doc.body.hasAttribute("data-tip-quiet"), true);
	} },
	{ name: "a step's lines are its own sentence unless it lists keys, and a step links to the manual section of the UI language or to none", run: (m) => {
		deepStrictEqual([m.lineKeys({ id: "inbox" }), m.lineKeys({ id: "x", text: ["a.b", "c.d"] })], [["tour.step.inbox"], ["a.b", "c.d"]]);
		// Every sentence is the step's own but the 헤비슬롯 one, which exists once, in the settings.
		deepStrictEqual(m.TOUR_STEPS.map((step) => m.lineKeys(step)[0]).filter((key, i) => key !== `tour.step.${m.TOUR_STEPS[i]!.id}`), [EXPLAIN]);
		deepStrictEqual([m.linkAnchor({}, "en"), m.linkAnchor({}, "ko"), m.linkAnchor({ link: MANUAL_ANCHORS }, "en"), m.linkAnchor({ link: MANUAL_ANCHORS }, "ko")], [null, null, "heavy-slots", "헤비슬롯"]);
		strictEqual(m.MANUAL_ANCHOR_ATTR, "data-manual-anchor");
	} },
	{ name: "a step with more to say: it shows its sentence, its lines and the manual link of the language under it, starts on 다음 with the link last in the cycle, and on the next step the lines and the link are gone", run: (m) => {
		const run = runTour(m);
		const more = () => run.query("#zgw-tour .tour-more")!;
		deepStrictEqual([run.at(), more().hidden, more().children.length], ["input", true, 0]);
		run.to("accounts");
		const step = m.TOUR_STEPS.find((each) => each.id === "accounts")!;
		const link = run.query("#zgw-tour .tour-link")!;
		const lang = UI_LANGS.find((code) => tourStrings[code]["tour.link.manual"] === link.textContent);
		if (!lang) throw new Error(`the link has no text of the dictionary: ${link.textContent}`);
		deepStrictEqual([more().hidden, more().children.map((el) => el.textContent)], [false, [...step.text!.slice(1).map((key) => tourStrings[lang][key]), tourStrings[lang]["tour.link.manual"]]]);
		deepStrictEqual([link.type, link.getAttribute("data-manual-anchor"), hintOf(run)], ["button", step.link![lang], "tour.hint.next"]);
		deepStrictEqual([run.active(), ids(run.cycle())], [run.next(), ["text-btn tour-skip", "text-btn tour-link", "text-btn tour-next"]]);
		run.next().click();
		run.win.flush();
		const explained = run.query("#zgw-tour .tour-text")!.textContent;
		deepStrictEqual([run.at(), explained, link.getAttribute("data-manual-anchor"), more().children], ["heavySlots", mainStrings[lang][EXPLAIN], MANUAL_ANCHORS[lang], [link]]);
		run.next().click();
		run.win.flush();
		deepStrictEqual([run.at(), more().hidden, more().children.length, ids(run.cycle())], ["scheduledRuns", true, 0, ["text-btn tour-skip", "text-btn tour-next"]]);
	} },
	{ name: "a step says one more line only while the page has what the line is about: a press on a slot opens the conversation where the gateway offers it", run: (m) => {
		deepStrictEqual(m.TOUR_STEPS.filter((step) => step.also !== undefined).map((step) => [step.id, step.also]), [["workStatus", { text: "tour.step.workStatus.talk", needs: "#work-status[data-talk]" }]]);
		const run = runTour(m);
		const more = () => run.query("#zgw-tour .tour-more")!;
		run.to("workStatus");
		deepStrictEqual([more().hidden, more().children.length], [true, 0]);
		const open = runTour(m);
		open.query("#work-status")!.setAttribute("data-talk", "");
		open.to("workStatus");
		const lines = open.query("#zgw-tour .tour-more")!.children.map((el) => el.textContent);
		deepStrictEqual([open.query("#zgw-tour .tour-more")!.hidden, lines.length, UI_LANGS.some((code) => tourStrings[code]["tour.step.workStatus.talk"] === lines[0])], [false, 1, true]);
	} },
	{ name: "the manual link ends the tour before the page hears the click: the link still names the section, the tour is gone, the done flag is written and the settings section takes input again", run: (m) => {
		const leave = (press: (run: ReturnType<typeof runTour>, link: FakeEl) => void) => {
			const run = runTour(m);
			run.to("heavySlots");
			const link = run.query("#zgw-tour .tour-link")!;
			const heard: unknown[] = [];
			// app.js listens on the document, so it hears the click after the tour's own listener on the link.
			run.doc.addEventListener("click", (event) => {
				const named = event.target?.closest("[data-manual-anchor]");
				if (named) heard.push([named.getAttribute("data-manual-anchor"), run.tour.active(), run.query("#zgw-tour")!.hidden]);
			});
			press(run, link);
			run.win.flush();
			const section = run.query("#heavy-slots-settings")!;
			deepStrictEqual([heard, run.tour.active(), run.storage.getItem("zgw.tour.done"), run.settings.hidden, section.hasAttribute("inert"), section.hasAttribute("data-tour-inert")],
				[[[Object.values(MANUAL_ANCHORS).find((anchor) => anchor === link.getAttribute("data-manual-anchor")), false, true]], false, "1", false, false, false]);
			deepStrictEqual([run.doc.body.hasAttribute("data-tip-quiet"), run.doc.body.hasAttribute("data-tour-step"), run.active()], [false, false, run.query("#settings .settings-title")]);
		};
		leave((_run, link) => { link.click(); });
		leave((run, link) => { strictEqual(run.key(link, "Enter").down.defaultPrevented, false); });
		leave((run, link) => { strictEqual(run.key(link, " ").up.defaultPrevented, false); });
	} },
	{ name: "a hidden settings section is skipped like any missing target: 다음 on the accounts step goes straight to the scheduled runs step", run: (m) => {
		const run = runTour(m);
		run.to("accounts");
		run.query("#heavy-slots-settings")!.hidden = true;
		run.key(run.next(), "Enter");
		deepStrictEqual([run.at(), run.settings.hidden, run.query("#zgw-tour .tour-more")!.hidden], ["scheduledRuns", false, true]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/tour.js", anchor: "export const TOUR_DONE_KEY", lines: 2 },
	// The hole, the shade and the bubble's place moved to the spotlight that the tour draws (work 47ca2c5d); the tour's guards watch them there.
	{ file: "web/spotlight.js", anchor: "export const HOLE_PAD", lines: 3 },
	{ file: "web/spotlight.js", anchor: "export function drawHole(" },
	{ file: "web/tour.js", anchor: "export const TOUR_STEPS", lines: 17 },
	{ file: "web/tour.js", anchor: "export const COVERS", lines: 4 },
	{ file: "web/tour.js", anchor: "export function readTourDone(" },
	{ file: "web/tour.js", anchor: "export function autoStartWanted(" },
	{ file: "web/tour.js", anchor: "export function startState(" },
	{ file: "web/tour.js", anchor: "export function tourTransition(" },
	{ file: "web/tour.js", anchor: "export function stepLabel(" },
	{ file: "web/tour.js", anchor: "export function advanceMode(" },
	{ file: "web/tour.js", anchor: "export function nextShown(" },
	{ file: "web/tour.js", anchor: "export function hintKey(" },
	{ file: "web/tour.js", anchor: "export function keyAction(" },
	{ file: "web/tour.js", anchor: "export function cycleIndex(" },
	{ file: "web/tour.js", anchor: "const offered = () =>", lines: 1 },
	{ file: "web/tour.js", anchor: "const framed = () =>", lines: 1 },
	{ file: "web/tour.js", anchor: "const reveal = (current) => {" },
	{ file: "web/tour.js", anchor: "const prepareHits = () => {" },
	{ file: "web/tour.js", anchor: "const releaseHits = () => {" },
	{ file: "web/tour.js", anchor: "const focusCycle = () => {" },
	{ file: "web/tour.js", anchor: "const placeOf = (el) => {" },
	{ file: "web/tour.js", anchor: "const hitMode = () =>", lines: 1 },
	{ file: "web/tour.js", anchor: "const switchMode = (wanted) => {" },
	{ file: "web/tour.js", anchor: "const paint = () => {" },
	{ file: "web/tour.js", anchor: "const render = () => {" },
	{ file: "web/tour.js", anchor: "const show = () => {" },
	{ file: "web/tour.js", anchor: 'doc.addEventListener("keydown", (event) => {' },
	{ file: "web/tour.js", anchor: 'doc.addEventListener("keyup", (event) => {' },
	{ file: "web/tour.js", anchor: 'doc.addEventListener("focusin", (event) => {' },
	{ file: "web/spotlight.js", anchor: "export function holeBox(" },
	{ file: "web/spotlight.js", anchor: "export function shadeRects(" },
	{ file: "web/spotlight.js", anchor: "export function placeBubble(" },
	{ file: "web/tour.js", anchor: "export function lineKeys(" },
	{ file: "web/tour.js", anchor: "export function linkAnchor(" },
	{ file: "web/tour.js", anchor: "const sentence = () =>", lines: 2 },
	{ file: "web/tour.js", anchor: "const drawMore = () => {" },
	{ file: "web/tour.js", anchor: "if (current.opens === \"sendModes\" && visibleBoxes(doc, current.or).length === 0) open(current.screen);", lines: 2 },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "i18n.js"));
	i18n.registerStrings(mainStrings);
	i18n.setLanguage("ko");
	return { ...await import(join(root, "tour.js")), i18n } as Modules;
};
