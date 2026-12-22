import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import { registerStrings, subjectName, type UiLanguage } from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import tourStrings from "../../web/i18n/tour.js";
import type * as WebModule from "../../web/tour.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { dblclick, type FakeEl, press, type TourPage, tourPage, typeText } from "../fixtures/tour-dom.ts";

// Mutation guard tests for plan agent-ux todo 23 (web/tour.js, the first-run tour): the done flag that stops the
// automatic start, the ten steps in the operator's order, the step progression and skip, the 다음 fallback, the 다음
// button of the sidebar step, the profile step that leaves the nickname editable, the 헤비슬롯 step with its lines and its
// manual link (improvement 514), the hole, shade and bubble geometry, the step label and the Korean subject particle.
// They take the module as a parameter so the mutation run can execute them against a mutated copy.

export type Modules = typeof WebModule;

// The page registers web/i18n/main.js (app.js does); the 헤비슬롯 step takes its sentence from that dictionary.
registerStrings(mainStrings);

const UI_LANGS: readonly UiLanguage[] = ["en", "ko"];
const EXPLAIN = "settings.heavySlots.explain";
const HEAVY_LINES = ["tour.step.heavySlots.mutation", "tour.step.heavySlots.half"];
const MANUAL_ANCHORS = { en: "heavy-slots", ko: "헤비슬롯" };

const VIEW = { width: 400, height: 300 };
const HOLE = { left: 100, top: 50, right: 140, bottom: 70 };

class FakeStorage {
	items = new Map<string, string>();
	getItem(key: string) { return this.items.get(key) ?? null; }
	setItem(key: string, value: string) { this.items.set(key, value); }
}

/** The installed controller on the fixture page, with the readers the keyboard guards need. */
export function runTour(m: Modules, options: { phone?: boolean; disabledInput?: boolean } = {}) {
	const page = tourPage(options);
	if (options.disabledInput) page.input.disabled = true;
	const tour = m.installTour(page.doc as unknown as Document, page.win as unknown as Window & typeof globalThis, page.storage);
	tour.start();
	const query = (selector: string) => page.doc.querySelector(selector);
	const tab = (shift = false) => { press(page.doc, page.doc.activeElement, "Tab", shift); return page.doc.activeElement; };
	const key = (el: FakeEl, name: string, shift = false) => { const result = press(page.doc, el, name, shift); page.win.flush(); return result; };
	return {
		...page, tour, query, tab, key,
		count: () => query("#zgw-tour .tour-count")?.textContent ?? "",
		active: () => page.doc.activeElement,
		next: () => query("#zgw-tour .tour-next")!,
		skip: () => query("#zgw-tour .tour-skip")!,
		cycle: () => {
			const start = page.doc.activeElement;
			const seen: FakeEl[] = [];
			for (let i = 0; i < 12; i++) {
				seen.push(tab());
				if (page.doc.activeElement === start) break;
			}
			return seen;
		},
		toStep: (n: number) => {
			if (n >= 2) { typeText(page.doc, page.input, "ㄱ"); page.win.flush(); }
			if (n >= 3) { page.rows()[0]!.click(); page.win.flush(); }
			if (n >= 4) { query("#zgw-tour .tour-next")!.click(); page.win.flush(); }
			if (n >= 5) { query("#zgw-tour .tour-next")!.click(); page.win.flush(); }
			if (n >= 6) { page.toggleInbox.click(); page.win.flush(); }
			if (n >= 7) { page.toggleAgents.click(); page.win.flush(); }
			if (n >= 8) { query("#pe-new")!.click(); page.win.flush(); }
			if (n >= 9) { page.toggleSettings.click(); page.win.flush(); }
			if (n >= 10) { query("#zgw-tour .tour-next")!.click(); page.win.flush(); }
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

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "완료 뒤 자동 시작 안 함: the done flag written at the end stops the automatic start in this browser", run: (m) => {
		const storage = new FakeStorage();
		strictEqual(m.TOUR_DONE_KEY, "zgw.tour.done");
		deepStrictEqual([m.readTourDone(storage), m.autoStartWanted(storage)], [false, true]);
		m.writeTourDone(storage);
		deepStrictEqual([storage.getItem("zgw.tour.done"), m.readTourDone(storage), m.autoStartWanted(storage)], ["1", true, false]);
		deepStrictEqual([m.autoStartWanted({ getItem: () => "0" }), m.autoStartWanted({ getItem: () => "" }), m.autoStartWanted({ getItem: () => "1" })], [true, true, false]);
	} },
	{ name: "the ten steps keep the operator's order, each with its real element, the way it ends and whether it also shows 다음; only the 헤비슬롯 step lists its lines and links to the manual", run: (m) => {
		deepStrictEqual(m.TOUR_STEPS.map((step) => step.id), ["input", "sidebar", "profile", "newSession", "inbox", "agents", "agentCreate", "settings", "heavySlots", "scheduledRuns"]);
		deepStrictEqual(m.TOUR_STEPS.map((step) => step.target), ["#input", "#conv-list, #agent-group", "#owner-profile", "#rotate-session", "#toggle-inbox", "#toggle-agents", "#pe-new", "#toggle-settings", "#heavy-slots-settings", "#scheduled-runs-settings"]);
		deepStrictEqual(m.TOUR_STEPS.map((step) => step.advance), ["input", "click", "edit", "next", "click", "click", "click", "click", "next", "next"]);
		deepStrictEqual(m.TOUR_STEPS.map((step) => step.next === true), [true, true, false, false, false, false, false, false, false, false]);
		deepStrictEqual(m.TOUR_STEPS.map((step) => step.drawer === true), [false, true, true, false, false, false, false, false, false, false]);
		deepStrictEqual(m.TOUR_STEPS.map((step) => step.opens ?? null), [null, null, null, null, null, null, "agents", null, "settings", "settings"]);
		deepStrictEqual(m.TOUR_STEPS.map((step) => step.within ?? null), [null, null, null, null, null, null, "#agents-body", null, null, null]);
		deepStrictEqual(m.TOUR_STEPS.map((step) => [step.id, step.text ?? null, step.link ?? null]).filter(([, text, link]) => text !== null || link !== null),
			[["heavySlots", [EXPLAIN, ...HEAVY_LINES], MANUAL_ANCHORS]]);
		strictEqual(m.TOUR_STEPS[1]!.hit, "#conv-list li, #agent-list li[data-conv]");
		strictEqual(Object.isFrozen(m.TOUR_STEPS), true);
	} },
	{ name: "the dialogs close outermost first, each by its own close control", run: (m) => {
		deepStrictEqual(m.COVERS.map((cover) => cover.id), ["settings", "manual", "agents", "inbox", "status"]);
		deepStrictEqual(m.COVERS.map((cover) => cover.close), ["#settings-close", "#manual-close", "#agents-close", "#inbox-close", "#status-back"]);
		deepStrictEqual(m.COVERS.map((cover) => cover.open), ["#settings:not([hidden])", "#manual:not([hidden])", "#agents:not([hidden])", '#toggle-inbox[aria-expanded="true"]', ".app.status-open"]);
	} },
	{ name: "advance walks the ten steps and finishes after the last; skip ends where it is; an ended tour does not move", run: (m) => {
		let state = m.startState();
		deepStrictEqual(state, { at: 0, done: false, reason: "running" });
		const seen = [state.at];
		for (let i = 0; i < 9; i++) {
			state = m.tourTransition(state, "advance");
			seen.push(state.at);
		}
		deepStrictEqual([seen, state.done, state.reason], [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9], false, "running"]);
		state = m.tourTransition(state, "advance");
		deepStrictEqual(state, { at: 10, done: true, reason: "finished" });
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
		strictEqual(run.count(), "1/10");
		strictEqual(run.active(), run.input);
		deepStrictEqual(run.doc.lastFocusOptions, { preventScroll: true });
		strictEqual(run.query("#zgw-tour .tour-shield")!.hidden, true);
		deepStrictEqual(ids(run.cycle()), ["text-btn tour-next", "text-btn tour-skip", "input"]);
		deepStrictEqual(run.doc.lastFocusOptions, { preventScroll: true });
		const enter = run.key(run.input, "Enter");
		deepStrictEqual([enter.down.defaultPrevented, run.sent(), run.count()], [true, [], "1/10"]);
		const shiftEnter = run.key(run.input, "Enter", true);
		deepStrictEqual([shiftEnter.down.defaultPrevented, run.count()], [false, "1/10"]);
		typeText(run.doc, run.input, "안");
		run.win.flush();
		deepStrictEqual([run.count(), run.sent(), run.input.value], ["2/10", [], "안"]);
		const viaSkip = runTour(m);
		strictEqual(viaSkip.tab(), viaSkip.next());
		strictEqual(viaSkip.tab(), viaSkip.skip());
		viaSkip.key(viaSkip.skip(), "Enter");
		deepStrictEqual([viaSkip.tour.active(), viaSkip.storage.getItem("zgw.tour.done"), viaSkip.sent()], [false, "1", []]);
	} },
	{ name: "the sidebar step: the rows get a tab stop and make up the cycle with 다음 and 건너뛰기, the first row has the focus, Enter or Space on a row does its click and goes on, and the tab stops are gone afterwards", run: (m) => {
		const run = runTour(m);
		run.toStep(2);
		strictEqual(run.count(), "2/10");
		strictEqual(run.app.classList.contains("tour-drawer"), false, "the visible desktop sidebar does not open a drawer");
		const rows = run.rows();
		deepStrictEqual(rows.map((row) => [row.getAttribute("tabindex"), row.hasAttribute("data-tour-focus")]), [["0", true], ["0", true]]);
		strictEqual(run.query("#agent-list li.agent-empty")!.hasAttribute("tabindex"), false);
		strictEqual(run.active(), rows[0]);
		deepStrictEqual(ids(run.cycle()), ["면접관", "text-btn tour-next", "text-btn tour-skip", "main"]);
		strictEqual(run.active(), rows[0]);
		strictEqual(label(run.tab(true)), "text-btn tour-skip");
		strictEqual(label(run.tab(true)), "text-btn tour-next");
		strictEqual(label(run.tab(true)), "면접관");
		const enter = run.key(rows[1]!, "Enter");
		deepStrictEqual([enter.down.defaultPrevented, run.selected(), run.count()], [true, ["agent:interviewer"], "3/10"]);
		strictEqual(run.rows().some((row) => row.hasAttribute("tabindex") || row.hasAttribute("data-tour-focus")), false);
		const again = runTour(m);
		again.toStep(2);
		again.key(again.rows()[0]!, " ");
		deepStrictEqual([again.selected(), again.count()], [["main"], "3/10"]);
		const hiddenRow = runTour(m);
		hiddenRow.toStep(2);
		hiddenRow.rows()[1]!.hidden = true;
		deepStrictEqual(ids(hiddenRow.cycle()), ["text-btn tour-next", "text-btn tour-skip", "main"]);
	} },
	{ name: "the next target is checked with the tour hidden, so the tour's own shade never counts as covering it", run: (m) => {
		const run = runTour(m);
		run.toStep(2);
		const shade = run.query("#zgw-tour .tour-shade")!;
		shade.rect = { left: 0, top: 0, right: run.win.innerWidth, bottom: run.win.innerHeight };
		shade.z = 10_000;
		run.next().click();
		run.win.flush();
		deepStrictEqual([run.count(), run.tour.active()], ["3/10", true]);
	} },
	{ name: "the sidebar step's 다음: shown beside the rows with the hint that names both ways, it goes on without choosing a conversation, by click, Enter or Space, and frees the rows", run: (m) => {
		const run = runTour(m);
		run.toStep(2);
		deepStrictEqual([run.count(), run.next().hidden, hintOf(run), run.query("#zgw-tour .tour-shield")!.hidden, run.query("#conv-list")!.hasAttribute("inert")],
			["2/10", false, "tour.hint.clickNext", true, false]);
		run.next().click();
		run.win.flush();
		deepStrictEqual([run.count(), run.selected(), run.rows().some((row) => row.hasAttribute("tabindex") || row.hasAttribute("data-tour-focus"))], ["3/10", [], false]);
		const byEnter = runTour(m);
		byEnter.toStep(2);
		const enter = byEnter.key(byEnter.next(), "Enter");
		deepStrictEqual([enter.down.defaultPrevented, byEnter.count(), byEnter.selected()], [false, "3/10", []]);
		const bySpace = runTour(m);
		bySpace.toStep(2);
		bySpace.key(bySpace.next(), " ");
		deepStrictEqual([bySpace.count(), bySpace.selected()], ["3/10", []]);
	} },
	{ name: "the profile step: it frames #owner-profile and leaves it usable (no shield, no inert mark), 다음 has the focus, a double-click opens the nickname field inside the hole, Enter saves through the page and Esc keeps the old name without ending the tour, and only 다음 goes on", run: (m) => {
		const run = runTour(m);
		run.toStep(3);
		const shield = run.query("#zgw-tour .tour-shield")!;
		deepStrictEqual([run.count(), run.doc.body.getAttribute("data-tour-step"), run.next().hidden, run.active(), shield.hidden, run.ownerProfile.hasAttribute("inert"), run.ownerProfile.hasAttribute("data-tour-inert")],
			["3/10", "profile", false, run.next(), true, false, false]);
		deepStrictEqual([hintOf(run), ids(run.cycle())], ["tour.hint.edit", ["text-btn tour-skip", "text-btn tour-next"]]);
		dblclick(run.doc, run.ownerProfile);
		run.win.flush();
		const field = run.query("#owner-profile .me-name-input")!;
		deepStrictEqual([run.active(), run.count(), run.tour.active()], [field, "3/10", true]);
		field.value = "길동";
		const save = run.key(field, "Enter");
		deepStrictEqual([save.down.defaultPrevented, run.nicknames(), run.query("#owner-profile .me-name")!.textContent, run.count(), run.tour.active()], [true, ["길동"], "길동", "3/10", true]);
		dblclick(run.doc, run.ownerProfile);
		const again = run.query("#owner-profile .me-name-input")!;
		again.value = "다른 이름";
		const keep = run.key(again, "Escape");
		deepStrictEqual([keep.down.defaultPrevented, run.nicknames(), run.query("#owner-profile .me-name")!.textContent, run.count(), run.tour.active(), run.storage.getItem("zgw.tour.done")], [true, ["길동"], "길동", "3/10", true, null]);
		dblclick(run.doc, run.ownerProfile);
		const open = run.query("#owner-profile .me-name-input")!;
		strictEqual(run.active(), open);
		strictEqual(run.tab(), run.next());
		run.key(run.next(), "Enter");
		deepStrictEqual([run.count(), run.doc.body.getAttribute("data-tour-step"), run.rotate.hasAttribute("inert"), run.nicknames()], ["4/10", "newSession", true, ["길동", "길동"]]);
		const untouched = runTour(m);
		untouched.toStep(3);
		untouched.key(untouched.next(), "Enter");
		deepStrictEqual([untouched.count(), untouched.nicknames()], ["4/10", []]);
		const skipped = runTour(m);
		skipped.toStep(3);
		skipped.key(skipped.next(), "Escape");
		deepStrictEqual([skipped.tour.active(), skipped.storage.getItem("zgw.tour.done")], [false, "1"]);
	} },
	{ name: "the 새 세션 step: the real button is inert and outside the cycle, 다음 has the focus, Shift+Tab lands on 건너뛰기, the button cannot take the focus, Enter or Space aimed at it never rotates, Enter on 다음 goes on and the mark is removed", run: (m) => {
		const run = runTour(m);
		run.toStep(4);
		strictEqual(run.count(), "4/10");
		deepStrictEqual([run.rotate.hasAttribute("inert"), run.rotate.hasAttribute("data-tour-inert"), run.active()], [true, true, run.next()]);
		deepStrictEqual(ids(run.cycle()), ["text-btn tour-skip", "text-btn tour-next"]);
		strictEqual(run.tab(true), run.skip());
		strictEqual(run.tab(true), run.next());
		run.rotate.focus();
		strictEqual(run.active(), run.next());
		const enter = run.key(run.rotate, "Enter");
		const space = run.key(run.rotate, " ");
		deepStrictEqual([enter.down.defaultPrevented, enter.up.defaultPrevented, space.down.defaultPrevented, space.up.defaultPrevented, run.rotated(), run.count()], [true, true, true, true, 0, "4/10"]);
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
		deepStrictEqual([run.count(), run.rotated(), run.rotate.hasAttribute("inert"), run.rotate.hasAttribute("data-tour-inert")], ["5/10", 0, false, false]);
	} },
	// Work 63902443 (sweep verification run, seed 1411451230): agents opened on the editor are sent back to the list for the
	// add button; agents opened on the list are left alone.
	{ name: "the agent step goes back to the agent list when the agents dialog opens on the editor", run: (m) => {
		const run = runTour(m);
		run.toStep(6);
		const body = run.query("#agents-body")!;
		const lists: string[] = [];
		const navList = run.query("#agents-nav-list")!;
		const showList = navList.onclick!;
		navList.onclick = (event) => { lists.push("list"); return showList.call(navList, event); };
		run.toggleAgents.onclick = () => { run.agents.hidden = false; body.replaceChildren(run.doc.createElement("form")); };
		run.key(run.toggleAgents, "Enter");
		deepStrictEqual([run.count(), run.active(), lists], ["7/10", run.query("#pe-new"), ["list"]]);
		const plain = runTour(m);
		plain.toStep(6);
		const plainList = plain.query("#agents-nav-list")!;
		const plainShow = plainList.onclick!;
		const plainLists: string[] = [];
		plainList.onclick = (event) => { plainLists.push("list"); return plainShow.call(plainList, event); };
		plain.key(plain.toggleAgents, "Enter");
		deepStrictEqual([plain.count(), plain.active(), plainLists], ["7/10", plain.query("#pe-new"), []]);
	} },
	{ name: "the header steps: each real button is the first stop of its cycle with no added attributes, Enter on it does the click and goes on, the settings click opens the dialog and goes on to the 헤비슬롯 step and from there to the scheduled runs step, and 다음 there ends the tour with the done flag, the dialog open and its title focused, and frees the keys", run: (m) => {
		const run = runTour(m);
		run.toStep(5);
		deepStrictEqual([run.count(), run.active(), ids(run.cycle()), run.toggleInbox.hasAttribute("data-tour-focus"), run.toggleInbox.hasAttribute("tabindex")], ["5/10", run.toggleInbox, ["text-btn tour-skip", "toggle-inbox"], false, false]);
		run.key(run.toggleInbox, " ");
		deepStrictEqual([run.count(), run.toggleInbox.getAttribute("aria-expanded"), run.active()], ["6/10", "true", run.toggleAgents]);
		run.key(run.toggleAgents, "Enter");
		const add = run.query("#pe-new")!;
		deepStrictEqual([run.count(), run.agents.hidden, run.active(), ids(run.cycle())], ["7/10", false, add, ["text-btn tour-skip", "pe-new"]]);
		run.key(add, "Enter");
		deepStrictEqual([run.count(), run.editorOpened(), run.agents.hidden, run.active()], ["8/10", 1, true, run.toggleSettings]);
		run.key(run.toggleSettings, "Enter");
		const heavy = run.query("#heavy-slots-settings")!;
		deepStrictEqual([run.count(), run.settings.hidden, run.doc.body.getAttribute("data-tour-step"), run.active(), heavy.hasAttribute("inert")], ["9/10", false, "heavySlots", run.next(), true]);
		run.key(run.next(), "Enter");
		const section = run.query("#scheduled-runs-settings")!;
		deepStrictEqual([run.count(), run.settings.hidden, run.doc.body.getAttribute("data-tour-step"), run.active(), ids(run.cycle()), section.hasAttribute("inert"), run.query("#zgw-tour .tour-shield")!.hidden, run.storage.getItem("zgw.tour.done")],
			["10/10", false, "scheduledRuns", run.next(), ["text-btn tour-skip", "text-btn tour-next"], true, false, null]);
		strictEqual(heavy.hasAttribute("inert"), false);
		run.key(run.next(), "Enter");
		deepStrictEqual([run.tour.active(), run.settings.hidden, run.storage.getItem("zgw.tour.done"), run.query("#zgw-tour")!.hidden, section.hasAttribute("inert"), section.hasAttribute("data-tour-inert")], [false, false, "1", true, false, false]);
		// The dialog stays open, so the keyboard stays in it: the focus is on its title, not on an element behind it.
		strictEqual(run.active(), run.query("#settings .settings-title"));
		strictEqual(press(run.doc, run.toggleSettings, "Tab").down.defaultPrevented, false);
		strictEqual(press(run.doc, run.input, "Enter").down.defaultPrevented, true);
		deepStrictEqual(run.sent(), ["ㄱ"]);
	} },
	// Improvement 477: the scheduled runs step needs the settings dialog. The settings button toggles, so the step presses it
	// only while the dialog is closed.
	{ name: "the 헤비슬롯 and 예약 실행 steps open Settings when the dialog is closed and never press the button of a dialog that is already open", run: (m) => {
		const pressed = (run: ReturnType<typeof runTour>) => {
			const presses: string[] = [];
			const open = run.toggleSettings.onclick!;
			run.toggleSettings.onclick = (event) => { presses.push("settings"); open.call(run.toggleSettings, event); };
			return presses;
		};
		const reopened = runTour(m);
		reopened.toStep(8);
		const twice = pressed(reopened);
		reopened.toggleSettings.click();
		reopened.query("#settings-close")!.click();
		reopened.win.flush();
		deepStrictEqual([reopened.count(), reopened.settings.hidden, twice, reopened.active()], ["9/10", false, ["settings", "settings"], reopened.next()]);
		reopened.next().click();
		reopened.win.flush();
		deepStrictEqual([reopened.count(), reopened.settings.hidden, twice], ["10/10", false, ["settings", "settings"]]);
		const open = runTour(m);
		open.toStep(8);
		const once = pressed(open);
		open.toggleSettings.click();
		open.win.flush();
		deepStrictEqual([open.count(), open.settings.hidden, once, open.active()], ["9/10", false, ["settings"], open.next()]);
		open.next().click();
		open.win.flush();
		deepStrictEqual([open.count(), open.settings.hidden, once], ["10/10", false, ["settings"]]);
	} },
	// The section is still loading when the step is drawn and grows when its list arrives. A 다음 step's element cannot be
	// scrolled by the user, so the tour keeps it in view; an element the user works in is never scrolled by the tour.
	{ name: "a 다음 step keeps its element in view when the page changes under it, and a step the user works in is not scrolled", run: (m) => {
		const run = runTour(m);
		run.toStep(10);
		const section = run.query("#scheduled-runs-settings")!;
		const scrolled: unknown[] = [];
		section.scrollIntoView = (...options: unknown[]) => { scrolled.push(options[0]); };
		section.rect = { ...section.rect!, bottom: section.rect!.bottom + 130 };
		run.win.mutate(section);
		run.win.flush();
		deepStrictEqual([scrolled.length > 0, scrolled[0], run.count()], [true, { block: "nearest", inline: "nearest" }, "10/10"]);
		const typing = runTour(m);
		let moved = 0;
		typing.input.scrollIntoView = () => { moved += 1; };
		typing.win.mutate(typing.input);
		typing.win.flush();
		deepStrictEqual([moved, typing.count()], [0, "1/10"]);
	} },
	{ name: "Esc on the 예약 실행 step ends the tour with the dialog open and the focus on its title; without an open dialog the focus goes back to where it was", run: (m) => {
		const run = runTour(m);
		run.toStep(10);
		run.key(run.next(), "Escape");
		deepStrictEqual([run.tour.active(), run.settings.hidden, run.active()], [false, false, run.query("#settings .settings-title")]);
		const plain = tourPage();
		plain.rotate.focus();
		const tour = m.installTour(plain.doc as unknown as Document, plain.win as unknown as Window & typeof globalThis, plain.storage);
		tour.start();
		strictEqual(plain.doc.activeElement, plain.input);
		press(plain.doc, plain.doc.activeElement, "Escape");
		deepStrictEqual([tour.active(), plain.doc.activeElement], [false, plain.rotate]);
	} },
	{ name: "Esc skips from any step, also with nothing focused, and removes every tab stop and inert mark the tour added", run: (m) => {
		const atRows = runTour(m);
		atRows.toStep(2);
		atRows.key(atRows.rows()[0]!, "Escape");
		deepStrictEqual([atRows.tour.active(), atRows.rows().some((row) => row.hasAttribute("tabindex")), atRows.storage.getItem("zgw.tour.done")], [false, false, "1"]);
		const atShield = runTour(m);
		atShield.toStep(4);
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
		run.toStep(4);
		run.key(run.next(), "Enter");
		deepStrictEqual([run.count(), run.active()], ["6/10", run.toggleAgents]);
	} },
	{ name: "on the phone the sidebar step opens the drawer so the rows are shown and focusable, the profile step opens it again with the profile shown, the drawer closes after that step, and the full-screen inbox is closed before the agents button is framed", run: (m) => {
		const run = runTour(m, { phone: true });
		deepStrictEqual([run.ownerProfile.isShown(), run.query(".sidebar")!.isShown()], [false, false]);
		run.toStep(2);
		deepStrictEqual([run.count(), run.app.classList.contains("tour-drawer"), run.rows()[0]!.isShown(), run.ownerProfile.isShown(), run.active()], ["2/10", true, true, false, run.rows()[0]]);
		run.key(run.rows()[0]!, "Enter");
		deepStrictEqual([run.count(), run.app.classList.contains("tour-drawer"), run.ownerProfile.isShown(), run.active()], ["3/10", true, true, run.next()]);
		dblclick(run.doc, run.ownerProfile);
		deepStrictEqual([run.active(), run.count()], [run.query("#owner-profile .me-name-input"), "3/10"]);
		run.key(run.active(), "Escape");
		run.key(run.next(), "Enter");
		deepStrictEqual([run.count(), run.app.classList.contains("tour-drawer"), run.query(".sidebar")!.isShown(), run.ownerProfile.isShown(), run.nicknames()], ["4/10", false, false, false, []]);
		run.key(run.next(), "Enter");
		run.key(run.toggleInbox, "Enter");
		deepStrictEqual([run.count(), run.toggleInbox.getAttribute("aria-expanded"), run.inbox.hidden, run.active()], ["6/10", "false", true, run.toggleAgents]);
	} },
	{ name: "T23-B3 composer disabled then enabled: the step starts as 다음 with the composer inert, and once the composer is enabled the mark goes, 다음 stays, the composer is focused and typing goes on", run: (m) => {
		const run = runTour(m, { disabledInput: true });
		deepStrictEqual([run.count(), run.next().hidden, run.query("#zgw-tour .tour-shield")!.hidden, run.input.hasAttribute("inert"), run.input.hasAttribute("data-tour-inert"), run.active(), ids(run.cycle())],
			["1/10", false, false, true, true, run.next(), ["text-btn tour-skip", "text-btn tour-next"]]);
		run.input.disabled = false;
		run.win.mutate(run.input);
		run.win.flush();
		deepStrictEqual([run.next().hidden, run.input.hasAttribute("inert"), run.input.hasAttribute("data-tour-inert"), run.active(), run.doc.lastFocusOptions, ids(run.cycle())],
			[false, false, false, run.input, { preventScroll: true }, ["text-btn tour-next", "text-btn tour-skip", "input"]]);
		typeText(run.doc, run.input, "ㄱ");
		run.win.flush();
		deepStrictEqual([run.count(), run.sent()], ["2/10", []]);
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
		deepStrictEqual([run.count(), run.next().hidden, run.query("#zgw-tour .tour-shield")!.hidden, run.input.hasAttribute("data-tour-inert"), run.active(), ids(run.cycle())],
			["1/10", false, false, true, run.next(), ["text-btn tour-skip", "text-btn tour-next"]]);
		run.key(run.next(), "Enter");
		deepStrictEqual([run.count(), run.input.hasAttribute("inert"), run.input.hasAttribute("data-tour-inert")], ["2/10", false, false]);
	} },
	{ name: "T23-B3 sidebar step: rows that arrive late turn the 다음-only step into the row click (다음 stays) with the lists freed, rows that vanish turn it back into 다음 with the lists inert, and a target without a size does not break the paint", run: (m) => {
		const late = runTour(m);
		for (const row of late.rows()) row.remove();
		late.toStep(2);
		const lists = () => [late.query("#conv-list")!, late.query("#agent-group")!].map((el) => el.hasAttribute("inert") && el.hasAttribute("data-tour-inert"));
		deepStrictEqual([late.count(), late.next().hidden, lists(), late.active()], ["2/10", false, [true, true], late.next()]);
		const row = late.doc.createElement("li");
		row.rect = { left: 8, top: 64, right: 504, bottom: 96 };
		row.text = "main";
		late.query("#conv-list")!.append(row);
		late.win.mutate(row);
		late.win.flush();
		deepStrictEqual([late.next().hidden, lists(), row.getAttribute("tabindex"), row.hasAttribute("data-tour-focus"), late.active()], [false, [false, false], "0", true, row]);
		late.key(row, "Enter");
		strictEqual(late.count(), "3/10");
		// Bug 431: a focus already inside the new cycle (here 건너뛰기) stays where it is; only a focus on 다음 or outside moves.
		const onSkip = runTour(m);
		for (const old of onSkip.rows()) old.remove();
		onSkip.toStep(2);
		onSkip.skip().focus();
		const arrived = onSkip.doc.createElement("li");
		arrived.rect = { left: 8, top: 64, right: 504, bottom: 96 };
		arrived.text = "main";
		onSkip.query("#conv-list")!.append(arrived);
		onSkip.win.mutate(arrived);
		onSkip.win.flush();
		deepStrictEqual([arrived.getAttribute("tabindex"), onSkip.active()], ["0", onSkip.skip()]);
		const gone = runTour(m);
		gone.toStep(2);
		for (const old of gone.rows()) old.remove();
		gone.win.mutate(gone.query("#conv-list")!);
		gone.win.flush();
		deepStrictEqual([gone.count(), gone.next().hidden, gone.query("#conv-list")!.hasAttribute("inert"), gone.active()], ["2/10", false, true, gone.next()]);
		const list = gone.query("#conv-list")!;
		const keep = list.rect;
		list.rect = null;
		gone.query("#agent-group")!.rect = null;
		gone.win.mutate(list);
		gone.win.flush();
		list.rect = keep;
		gone.key(gone.next(), "Enter");
		deepStrictEqual([gone.count(), list.hasAttribute("inert")], ["3/10", false]);
	} },
	{ name: "다음 shows on 다음 and profile steps and on the steps marked with it (composer, sidebar), never on another click step; it goes on without sending or typing, and the step mark that draws the composer outline follows the step and goes when the tour ends", run: (m) => {
		deepStrictEqual([m.nextShown("input", { next: true }), m.nextShown("input", {}), m.nextShown("next", {}), m.nextShown("edit", {}), m.nextShown("click", {}), m.nextShown("click", { next: true }), m.nextShown("click", { next: false }), m.TOUR_STEP_ATTR],
			[true, false, true, true, false, true, false, "data-tour-step"]);
		const run = runTour(m);
		deepStrictEqual([run.count(), run.next().hidden, run.doc.body.getAttribute("data-tour-step")], ["1/10", false, "input"]);
		run.key(run.next(), "Enter");
		deepStrictEqual([run.count(), run.sent(), run.next().hidden, run.doc.body.getAttribute("data-tour-step")], ["2/10", [], false, "sidebar"]);
		run.toggleInbox.remove();
		run.next().click();
		run.win.flush();
		run.next().click();
		run.win.flush();
		run.next().click();
		run.win.flush();
		deepStrictEqual([run.count(), run.next().hidden, run.doc.body.getAttribute("data-tour-step")], ["6/10", true, "agents"]);
		run.next().click();
		run.win.flush();
		strictEqual(run.count(), "6/10");
		run.key(run.toggleAgents, "Escape");
		deepStrictEqual([run.tour.active(), run.doc.body.hasAttribute("data-tour-step")], [false, false]);
	} },
	{ name: "the step label counts from one of ten", run: (m) => {
		deepStrictEqual([m.stepLabel(0), m.stepLabel(9), m.stepLabel(1, 3)], ["1/10", "10/10", "2/3"]);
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
		run.toStep(5);
		deepStrictEqual([run.count(), run.doc.body.hasAttribute("data-tip-quiet")], ["5/10", true]);
		run.key(run.active(), "Escape");
		deepStrictEqual([run.tour.active(), run.doc.body.hasAttribute("data-tip-quiet")], [false, false]);
		const whole = runTour(m);
		whole.toStep(10);
		deepStrictEqual([whole.count(), whole.doc.body.hasAttribute("data-tip-quiet")], ["10/10", true]);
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
		deepStrictEqual(m.TOUR_STEPS.map((step) => m.lineKeys(step)).filter((keys) => keys.length !== 1 || !keys[0]!.startsWith("tour.step.")), [[EXPLAIN, ...HEAVY_LINES]]);
		deepStrictEqual([m.linkAnchor({}, "en"), m.linkAnchor({}, "ko"), m.linkAnchor({ link: MANUAL_ANCHORS }, "en"), m.linkAnchor({ link: MANUAL_ANCHORS }, "ko")], [null, null, "heavy-slots", "헤비슬롯"]);
		strictEqual(m.MANUAL_ANCHOR_ATTR, "data-manual-anchor");
	} },
	{ name: "the 헤비슬롯 step: it opens Settings and frames the section behind a shield, says the settings explanation (the one shared text) with its two lines and the manual link under it, starts on 다음 with the link last in the cycle, and on the next step the lines and the link are gone", run: (m) => {
		const run = runTour(m);
		const more = () => run.query("#zgw-tour .tour-more")!;
		deepStrictEqual([run.count(), more().hidden, more().children.length], ["1/10", true, 0]);
		run.toStep(9);
		const section = run.query("#heavy-slots-settings")!;
		deepStrictEqual([run.count(), run.doc.body.getAttribute("data-tour-step"), run.settings.hidden, section.hasAttribute("inert"), run.query("#zgw-tour .tour-shield")!.hidden, hintOf(run)],
			["9/10", "heavySlots", false, true, false, "tour.hint.next"]);
		const sentence = run.query("#zgw-tour .tour-text")!.textContent;
		const lang = UI_LANGS.find((code) => mainStrings[code][EXPLAIN] === sentence);
		if (!lang) throw new Error(`the sentence is not the settings explanation: ${sentence}`);
		const link = run.query("#zgw-tour .tour-link")!;
		deepStrictEqual([more().hidden, more().children.map((el) => el.tag), more().children.slice(0, 2).map((el) => el.textContent)],
			[false, ["p", "p", "button"], HEAVY_LINES.map((key) => tourStrings[lang][key])]);
		strictEqual(more().children[2], link);
		deepStrictEqual([link.type, link.textContent, link.getAttribute("data-manual-anchor")], ["button", tourStrings[lang]["tour.link.manual"], MANUAL_ANCHORS[lang]]);
		deepStrictEqual([run.active(), ids(run.cycle())], [run.next(), ["text-btn tour-skip", "text-btn tour-link", "text-btn tour-next"]]);
		run.next().click();
		run.win.flush();
		deepStrictEqual([run.count(), more().hidden, more().children.length, ids(run.cycle())], ["10/10", true, 0, ["text-btn tour-skip", "text-btn tour-next"]]);
	} },
	{ name: "the manual link ends the tour before the page hears the click: the link still names the section, the tour is gone, the done flag is written and the settings section takes input again", run: (m) => {
		const leave = (press: (run: ReturnType<typeof runTour>, link: FakeEl) => void) => {
			const run = runTour(m);
			run.toStep(9);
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
	{ name: "a hidden 헤비슬롯 section is skipped like any missing target: the settings click goes straight to the scheduled runs step", run: (m) => {
		const run = runTour(m);
		run.toStep(8);
		run.query("#heavy-slots-settings")!.hidden = true;
		run.key(run.toggleSettings, "Enter");
		deepStrictEqual([run.count(), run.doc.body.getAttribute("data-tour-step"), run.settings.hidden, run.query("#zgw-tour .tour-more")!.hidden], ["10/10", "scheduledRuns", false, true]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/tour.js", anchor: "export const TOUR_DONE_KEY", lines: 5 },
	{ file: "web/tour.js", anchor: "export const TOUR_STEPS", lines: 12 },
	{ file: "web/tour.js", anchor: "export const COVERS", lines: 7 },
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
	{ file: "web/tour.js", anchor: "export function holeBox(" },
	{ file: "web/tour.js", anchor: "export function shadeRects(" },
	{ file: "web/tour.js", anchor: "export function placeBubble(" },
	{ file: "web/tour.js", anchor: "export function lineKeys(" },
	{ file: "web/tour.js", anchor: "export function linkAnchor(" },
	{ file: "web/tour.js", anchor: "const sentence = () =>", lines: 1 },
	{ file: "web/tour.js", anchor: "const drawMore = () => {" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "i18n.js"));
	i18n.registerStrings(mainStrings);
	i18n.setLanguage("ko");
	return await import(join(root, "tour.js")) as Modules;
};
