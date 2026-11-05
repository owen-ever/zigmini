import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import tourStrings from "../../web/i18n/tour.js";
import type * as WebModule from "../../web/tour.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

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
	{ file: "web/tour.js", anchor: "export function hintKey(" },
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
