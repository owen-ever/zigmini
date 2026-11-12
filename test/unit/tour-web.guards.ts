import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import tourStrings from "../../web/i18n/tour.js";
import type * as WebModule from "../../web/tour.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { type FakeEl, press, type TourPage, tourPage, typeText } from "../fixtures/tour-dom.ts";

// Mutation guard tests for plan agent-ux todo 23 (web/tour.js, the first-run tour): the done flag that stops the
// automatic start, the seven steps in the operator's order, the step progression and skip, the 다음 fallback, the hole,
// shade and bubble geometry, the step label and the Korean subject particle. They take the module as a parameter so the
// mutation run can execute them against a mutated copy.

export type Modules = typeof WebModule;

const VIEW = { width: 400, height: 300 };
const HOLE = { left: 100, top: 50, right: 140, bottom: 70 };

class FakeStorage {
	items = new Map<string, string>();
	getItem(key: string) { return this.items.get(key) ?? null; }
	setItem(key: string, value: string) { this.items.set(key, value); }
}

/** The installed controller on the fixture page, with the readers the keyboard guards need. */
function runTour(m: Modules, options: { phone?: boolean; disabledInput?: boolean } = {}) {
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
			if (n >= 5) { page.toggleInbox.click(); page.win.flush(); }
			if (n >= 6) { page.toggleAgents.click(); page.win.flush(); }
			if (n >= 7) { query("#pe-new")!.click(); page.win.flush(); }
		},
	};
}

const label = (el: FakeEl) => el.id || (el.tag === "li" ? el.textContent : el.className);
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
	{ name: "the seven steps keep the operator's order, each with its real element and the way it ends", run: (m) => {
		deepStrictEqual(m.TOUR_STEPS.map((step) => step.id), ["input", "sidebar", "newSession", "inbox", "agents", "agentCreate", "settings"]);
		deepStrictEqual(m.TOUR_STEPS.map((step) => step.target), ["#input", "#conv-list, #agent-group", "#rotate-session", "#toggle-inbox", "#toggle-agents", "#pe-new", "#toggle-settings"]);
		deepStrictEqual(m.TOUR_STEPS.map((step) => step.advance), ["input", "click", "next", "click", "click", "click", "click"]);
		deepStrictEqual(m.TOUR_STEPS.map((step) => step.drawer === true), [false, true, false, false, false, false, false]);
		deepStrictEqual(m.TOUR_STEPS.map((step) => step.opens ?? null), [null, null, null, null, null, "agents", null]);
		deepStrictEqual(m.TOUR_STEPS.map((step) => step.within ?? null), [null, null, null, null, null, "#agents-body", null]);
		strictEqual(m.TOUR_STEPS[1]!.hit, "#conv-list li, #agent-list li[data-conv]");
		strictEqual(Object.isFrozen(m.TOUR_STEPS), true);
	} },
	{ name: "the dialogs close outermost first, each by its own close control", run: (m) => {
		deepStrictEqual(m.COVERS.map((cover) => cover.id), ["settings", "manual", "agents", "inbox", "status"]);
		deepStrictEqual(m.COVERS.map((cover) => cover.close), ["#settings-close", "#manual-close", "#agents-close", "#inbox-close", "#status-back"]);
		deepStrictEqual(m.COVERS.map((cover) => cover.open), ["#settings:not([hidden])", "#manual:not([hidden])", "#agents:not([hidden])", '#toggle-inbox[aria-expanded="true"]', ".app.status-open"]);
	} },
	{ name: "advance walks the seven steps and finishes after the last; skip ends where it is; an ended tour does not move", run: (m) => {
		let state = m.startState();
		deepStrictEqual(state, { at: 0, done: false, reason: "running" });
		const seen = [state.at];
		for (let i = 0; i < 6; i++) {
			state = m.tourTransition(state, "advance");
			seen.push(state.at);
		}
		deepStrictEqual([seen, state.done, state.reason], [[0, 1, 2, 3, 4, 5, 6], false, "running"]);
		state = m.tourTransition(state, "advance");
		deepStrictEqual(state, { at: 7, done: true, reason: "finished" });
		deepStrictEqual(m.tourTransition(state, "advance"), state);
		deepStrictEqual(m.tourTransition(state, "skip"), state);
		const skipped = m.tourTransition(m.tourTransition(m.startState(), "advance"), "skip");
		deepStrictEqual(skipped, { at: 1, done: true, reason: "skipped" });
		deepStrictEqual(m.tourTransition(skipped, "advance"), skipped);
		deepStrictEqual(m.tourTransition({ at: 2, done: false, reason: "running" }, "advance", 3), { at: 3, done: true, reason: "finished" });
		deepStrictEqual(m.tourTransition({ at: 1, done: false, reason: "running" }, "advance", 3), { at: 2, done: false, reason: "running" });
	} },
	{ name: "a click or input step without a usable element falls back to 다음; a 다음 step stays 다음", run: (m) => {
		deepStrictEqual([m.advanceMode({ advance: "click" }, true), m.advanceMode({ advance: "click" }, false)], ["click", "next"]);
		deepStrictEqual([m.advanceMode({ advance: "input" }, true), m.advanceMode({ advance: "input" }, false)], ["input", "next"]);
		deepStrictEqual([m.advanceMode({ advance: "next" }, true), m.advanceMode({ advance: "next" }, false)], ["next", "next"]);
		deepStrictEqual([m.hintKey("input"), m.hintKey("click"), m.hintKey("next")], ["tour.hint.input", "tour.hint.click", "tour.hint.next"]);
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
	{ name: "the focus cycle wraps both ways and a focus outside it enters at the first or last stop", run: (m) => {
		deepStrictEqual([m.cycleIndex(3, -1, false), m.cycleIndex(3, -1, true), m.cycleIndex(3, 0, false), m.cycleIndex(3, 1, false), m.cycleIndex(3, 2, false)], [0, 2, 1, 2, 0]);
		deepStrictEqual([m.cycleIndex(3, 0, true), m.cycleIndex(3, 1, true), m.cycleIndex(3, 2, true), m.cycleIndex(1, 0, false), m.cycleIndex(1, 0, true), m.cycleIndex(2, 1, false)], [2, 0, 1, 0, 0, 0]);
	} },
	{ name: "the composer step: the textarea has the focus, the cycle is the textarea, 다음 and 건너뛰기, Enter sends nothing and stays, typing goes on", run: (m) => {
		const run = runTour(m);
		strictEqual(run.count(), "1/7");
		strictEqual(run.active(), run.input);
		deepStrictEqual(run.doc.lastFocusOptions, { preventScroll: true });
		strictEqual(run.query("#zgw-tour .tour-shield")!.hidden, true);
		deepStrictEqual(ids(run.cycle()), ["text-btn tour-next", "text-btn tour-skip", "input"]);
		deepStrictEqual(run.doc.lastFocusOptions, { preventScroll: true });
		const enter = run.key(run.input, "Enter");
		deepStrictEqual([enter.down.defaultPrevented, run.sent(), run.count()], [true, [], "1/7"]);
		const shiftEnter = run.key(run.input, "Enter", true);
		deepStrictEqual([shiftEnter.down.defaultPrevented, run.count()], [false, "1/7"]);
		typeText(run.doc, run.input, "안");
		run.win.flush();
		deepStrictEqual([run.count(), run.sent(), run.input.value], ["2/7", [], "안"]);
		const viaSkip = runTour(m);
		strictEqual(viaSkip.tab(), viaSkip.next());
		strictEqual(viaSkip.tab(), viaSkip.skip());
		viaSkip.key(viaSkip.skip(), "Enter");
		deepStrictEqual([viaSkip.tour.active(), viaSkip.storage.getItem("zgw.tour.done"), viaSkip.sent()], [false, "1", []]);
	} },
	{ name: "the sidebar step: the rows get a tab stop and make up the cycle with 건너뛰기, the first row has the focus, Enter or Space on a row does its click and goes on, and the tab stops are gone afterwards", run: (m) => {
		const run = runTour(m);
		run.toStep(2);
		strictEqual(run.count(), "2/7");
		const rows = run.rows();
		deepStrictEqual(rows.map((row) => [row.getAttribute("tabindex"), row.hasAttribute("data-tour-focus")]), [["0", true], ["0", true]]);
		strictEqual(run.query("#agent-list li.agent-empty")!.hasAttribute("tabindex"), false);
		strictEqual(run.active(), rows[0]);
		deepStrictEqual(ids(run.cycle()), ["면접관", "text-btn tour-skip", "main"]);
		strictEqual(run.active(), rows[0]);
		strictEqual(label(run.tab(true)), "text-btn tour-skip");
		strictEqual(label(run.tab(true)), "면접관");
		const enter = run.key(rows[1]!, "Enter");
		deepStrictEqual([enter.down.defaultPrevented, run.selected(), run.count()], [true, ["agent:interviewer"], "3/7"]);
		strictEqual(run.rows().some((row) => row.hasAttribute("tabindex") || row.hasAttribute("data-tour-focus")), false);
		const again = runTour(m);
		again.toStep(2);
		again.key(again.rows()[0]!, " ");
		deepStrictEqual([again.selected(), again.count()], [["main"], "3/7"]);
		const hiddenRow = runTour(m);
		hiddenRow.toStep(2);
		hiddenRow.rows()[1]!.hidden = true;
		deepStrictEqual(ids(hiddenRow.cycle()), ["text-btn tour-skip", "main"]);
	} },
	{ name: "the 새 세션 step: the real button is inert and outside the cycle, 다음 has the focus, Shift+Tab lands on 건너뛰기, the button cannot take the focus, Enter or Space aimed at it never rotates, Enter on 다음 goes on and the mark is removed", run: (m) => {
		const run = runTour(m);
		run.toStep(3);
		strictEqual(run.count(), "3/7");
		deepStrictEqual([run.rotate.hasAttribute("inert"), run.rotate.hasAttribute("data-tour-inert"), run.active()], [true, true, run.next()]);
		deepStrictEqual(ids(run.cycle()), ["text-btn tour-skip", "text-btn tour-next"]);
		strictEqual(run.tab(true), run.skip());
		strictEqual(run.tab(true), run.next());
		run.rotate.focus();
		strictEqual(run.active(), run.next());
		const enter = run.key(run.rotate, "Enter");
		const space = run.key(run.rotate, " ");
		deepStrictEqual([enter.down.defaultPrevented, enter.up.defaultPrevented, space.down.defaultPrevented, space.up.defaultPrevented, run.rotated(), run.count()], [true, true, true, true, 0, "3/7"]);
		strictEqual(run.key(run.rotate, "a").up.defaultPrevented, false);
		run.rotate.removeAttribute("inert");
		run.doc.lastFocusOptions = null;
		run.rotate.focus();
		deepStrictEqual([run.active(), run.doc.lastFocusOptions], [run.next(), { preventScroll: true }]);
		run.key(run.next(), " ");
		deepStrictEqual([run.count(), run.rotated(), run.rotate.hasAttribute("inert"), run.rotate.hasAttribute("data-tour-inert")], ["4/7", 0, false, false]);
	} },
	{ name: "the header steps: each real button is the first stop of its cycle with no added attributes, Enter on it does the click and goes on, and the settings click ends the tour with the done flag and frees the keys", run: (m) => {
		const run = runTour(m);
		run.toStep(4);
		deepStrictEqual([run.count(), run.active(), ids(run.cycle()), run.toggleInbox.hasAttribute("data-tour-focus"), run.toggleInbox.hasAttribute("tabindex")], ["4/7", run.toggleInbox, ["text-btn tour-skip", "toggle-inbox"], false, false]);
		run.key(run.toggleInbox, " ");
		deepStrictEqual([run.count(), run.toggleInbox.getAttribute("aria-expanded"), run.active()], ["5/7", "true", run.toggleAgents]);
		run.key(run.toggleAgents, "Enter");
		const add = run.query("#pe-new")!;
		deepStrictEqual([run.count(), run.agents.hidden, run.active(), ids(run.cycle())], ["6/7", false, add, ["text-btn tour-skip", "pe-new"]]);
		run.key(add, "Enter");
		deepStrictEqual([run.count(), run.editorOpened(), run.agents.hidden, run.active()], ["7/7", 1, true, run.toggleSettings]);
		run.key(run.toggleSettings, "Enter");
		deepStrictEqual([run.tour.active(), run.settings.hidden, run.storage.getItem("zgw.tour.done"), run.query("#zgw-tour")!.hidden], [false, false, "1", true]);
		strictEqual(press(run.doc, run.toggleSettings, "Tab").down.defaultPrevented, false);
		strictEqual(press(run.doc, run.input, "Enter").down.defaultPrevented, true);
		deepStrictEqual(run.sent(), ["ㄱ"]);
	} },
	{ name: "Esc skips from any step, also with nothing focused, and removes every tab stop and inert mark the tour added", run: (m) => {
		const atRows = runTour(m);
		atRows.toStep(2);
		atRows.key(atRows.rows()[0]!, "Escape");
		deepStrictEqual([atRows.tour.active(), atRows.rows().some((row) => row.hasAttribute("tabindex")), atRows.storage.getItem("zgw.tour.done")], [false, false, "1"]);
		const atShield = runTour(m);
		atShield.toStep(3);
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
		run.toStep(3);
		run.key(run.next(), "Enter");
		deepStrictEqual([run.count(), run.active()], ["5/7", run.toggleAgents]);
	} },
	{ name: "on the phone the sidebar step opens the drawer so the rows are shown and focusable, the drawer closes after the row's click, and the full-screen inbox is closed before the agents button is framed", run: (m) => {
		const run = runTour(m, { phone: true });
		run.toStep(2);
		deepStrictEqual([run.count(), run.app.classList.contains("tour-drawer"), run.rows()[0]!.isShown(), run.active()], ["2/7", true, true, run.rows()[0]]);
		run.key(run.rows()[0]!, "Enter");
		deepStrictEqual([run.count(), run.app.classList.contains("tour-drawer"), run.query(".sidebar")!.isShown()], ["3/7", false, false]);
		run.key(run.next(), "Enter");
		run.key(run.toggleInbox, "Enter");
		deepStrictEqual([run.count(), run.toggleInbox.getAttribute("aria-expanded"), run.inbox.hidden, run.active()], ["5/7", "false", true, run.toggleAgents]);
	} },
	{ name: "T23-B3 composer disabled then enabled: the step starts as 다음 with the composer inert, and once the composer is enabled the mark goes, 다음 stays, the composer is focused and typing goes on", run: (m) => {
		const run = runTour(m, { disabledInput: true });
		deepStrictEqual([run.count(), run.next().hidden, run.query("#zgw-tour .tour-shield")!.hidden, run.input.hasAttribute("inert"), run.input.hasAttribute("data-tour-inert"), run.active(), ids(run.cycle())],
			["1/7", false, false, true, true, run.next(), ["text-btn tour-skip", "text-btn tour-next"]]);
		run.input.disabled = false;
		run.win.mutate(run.input);
		run.win.flush();
		deepStrictEqual([run.next().hidden, run.input.hasAttribute("inert"), run.input.hasAttribute("data-tour-inert"), run.active(), run.doc.lastFocusOptions, ids(run.cycle())],
			[false, false, false, run.input, { preventScroll: true }, ["text-btn tour-next", "text-btn tour-skip", "input"]]);
		typeText(run.doc, run.input, "ㄱ");
		run.win.flush();
		deepStrictEqual([run.count(), run.sent()], ["2/7", []]);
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
			["1/7", false, false, true, run.next(), ["text-btn tour-skip", "text-btn tour-next"]]);
		run.key(run.next(), "Enter");
		deepStrictEqual([run.count(), run.input.hasAttribute("inert"), run.input.hasAttribute("data-tour-inert")], ["2/7", false, false]);
	} },
	{ name: "T23-B3 sidebar step: rows that arrive late turn 다음 into the row click with the lists freed, rows that vanish turn it back into 다음 with the lists inert, and a target without a size does not break the paint", run: (m) => {
		const late = runTour(m);
		for (const row of late.rows()) row.remove();
		late.toStep(2);
		const lists = () => [late.query("#conv-list")!, late.query("#agent-group")!].map((el) => el.hasAttribute("inert") && el.hasAttribute("data-tour-inert"));
		deepStrictEqual([late.count(), late.next().hidden, lists(), late.active()], ["2/7", false, [true, true], late.next()]);
		const row = late.doc.createElement("li");
		row.rect = { left: 8, top: 64, right: 504, bottom: 96 };
		row.text = "main";
		late.query("#conv-list")!.append(row);
		late.win.mutate(row);
		late.win.flush();
		deepStrictEqual([late.next().hidden, lists(), row.getAttribute("tabindex"), row.hasAttribute("data-tour-focus"), late.active()], [true, [false, false], "0", true, row]);
		late.key(row, "Enter");
		strictEqual(late.count(), "3/7");
		const gone = runTour(m);
		gone.toStep(2);
		for (const old of gone.rows()) old.remove();
		gone.win.mutate(gone.query("#conv-list")!);
		gone.win.flush();
		deepStrictEqual([gone.count(), gone.next().hidden, gone.query("#conv-list")!.hasAttribute("inert"), gone.active()], ["2/7", false, true, gone.next()]);
		const list = gone.query("#conv-list")!;
		const keep = list.rect;
		list.rect = null;
		gone.query("#agent-group")!.rect = null;
		gone.win.mutate(list);
		gone.win.flush();
		list.rect = keep;
		gone.key(gone.next(), "Enter");
		deepStrictEqual([gone.count(), list.hasAttribute("inert")], ["3/7", false]);
	} },
	{ name: "다음 on the composer step: it shows only there and on 다음 steps, goes on without sending or typing, and the step mark that draws the composer outline follows the step and goes when the tour ends", run: (m) => {
		deepStrictEqual([m.nextShown("input"), m.nextShown("next"), m.nextShown("click"), m.TOUR_STEP_ATTR], [true, true, false, "data-tour-step"]);
		const run = runTour(m);
		deepStrictEqual([run.count(), run.next().hidden, run.doc.body.getAttribute("data-tour-step")], ["1/7", false, "input"]);
		run.key(run.next(), "Enter");
		run.next().click();
		run.win.flush();
		deepStrictEqual([run.count(), run.sent(), run.next().hidden, run.doc.body.getAttribute("data-tour-step")], ["2/7", [], true, "sidebar"]);
		run.next().click();
		run.win.flush();
		strictEqual(run.count(), "2/7");
		run.key(run.rows()[0]!, "Escape");
		deepStrictEqual([run.tour.active(), run.doc.body.hasAttribute("data-tour-step")], [false, false]);
	} },
	{ name: "the step label counts from one of seven", run: (m) => {
		deepStrictEqual([m.stepLabel(0), m.stepLabel(6), m.stepLabel(1, 3)], ["1/7", "7/7", "2/3"]);
	} },
	{ name: "the agent's name takes 이 after a final consonant and 가 otherwise in Korean, and stays bare in English", run: (m) => {
		deepStrictEqual([m.subjectName("지그", "ko"), m.subjectName("지민", "ko"), m.subjectName("힣", "ko"), m.subjectName("Zig", "ko"), m.subjectName("Zig", "en"), m.subjectName("지민", "en"), m.subjectName("", "ko")],
			["지그가", "지민이", "힣이", "Zig가", "Zig", "지민", "가"]);
	} },
	{ name: "the composer sentence takes the agent's name with exactly one particle in Korean and bare in English", run: (m) => {
		const ko = tourStrings.ko["tour.step.input"]!.replace("{name}", m.subjectName("지그", "ko"));
		strictEqual(ko.includes("지그가 "), true);
		strictEqual(/가가|이가|가이/.test(ko), false);
		const en = tourStrings.en["tour.step.input"]!.replace("{name}", m.subjectName("Zig", "en"));
		deepStrictEqual([en.includes("Zig "), en.includes("Zig가")], [true, false]);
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
		run.toStep(4);
		deepStrictEqual([run.count(), run.doc.body.hasAttribute("data-tip-quiet")], ["4/7", true]);
		run.key(run.active(), "Escape");
		deepStrictEqual([run.tour.active(), run.doc.body.hasAttribute("data-tip-quiet")], [false, false]);
		const whole = runTour(m);
		whole.toStep(7);
		deepStrictEqual([whole.count(), whole.doc.body.hasAttribute("data-tip-quiet")], ["7/7", true]);
		whole.toggleSettings.click();
		whole.win.flush();
		deepStrictEqual([whole.tour.active(), whole.doc.body.hasAttribute("data-tip-quiet")], [false, false]);
		const replayed = runTour(m);
		replayed.key(replayed.active(), "Escape");
		replayed.tour.start();
		strictEqual(replayed.doc.body.hasAttribute("data-tip-quiet"), true);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/tour.js", anchor: "export const TOUR_DONE_KEY", lines: 5 },
	{ file: "web/tour.js", anchor: "export const TOUR_STEPS", lines: 9 },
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
	{ file: "web/tour.js", anchor: "const prepareHits = () => {" },
	{ file: "web/tour.js", anchor: "const releaseHits = () => {" },
	{ file: "web/tour.js", anchor: "const focusCycle = () => {" },
	{ file: "web/tour.js", anchor: "const placeOf = (el) => {" },
	{ file: "web/tour.js", anchor: "const hitMode = () =>", lines: 1 },
	{ file: "web/tour.js", anchor: "const switchMode = (wanted) => {" },
	{ file: "web/tour.js", anchor: "const paint = () => {" },
	{ file: "web/tour.js", anchor: "const show = () => {" },
	{ file: "web/tour.js", anchor: 'doc.addEventListener("keydown", (event) => {' },
	{ file: "web/tour.js", anchor: 'doc.addEventListener("keyup", (event) => {' },
	{ file: "web/tour.js", anchor: 'doc.addEventListener("focusin", (event) => {' },
	{ file: "web/tour.js", anchor: "export function subjectName(" },
	{ file: "web/tour.js", anchor: "export function holeBox(" },
	{ file: "web/tour.js", anchor: "export function shadeRects(" },
	{ file: "web/tour.js", anchor: "export function placeBubble(" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "i18n.js"));
	i18n.setLanguage("ko");
	return await import(join(root, "tour.js")) as Modules;
};
