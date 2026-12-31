import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as Look from "../../web/look.js";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { chat, Doc, type El, load as loadChat, type Modules as ChatModules } from "./day-lines-web.guards.ts";
import { appFunction, appFunctions } from "./settings-i18n-web.guards.ts";

// Work 59b72d0d: the user hides the lines of the steps, chat by chat (Settings, Display and language, Chat details). The REAL functions of web/app.js draw the main
// chat of day-lines-web.guards.ts, and its REAL section of the switches runs over stand-ins for the page. What the view of a work does with
// the choice is in workchat-web.guards.ts, and how a list keeps its place in follow-web.guards.ts.

export interface Modules extends ChatModules { readonly look: typeof Look }

export const load = async (src: string, root: string): Promise<Modules> => ({ ...await loadChat(src, root), look: await import(join(root, "web/look.js")) });

const DEC = (day: number, hour: number) => new Date(2026, 11, day, hour);
const event = (type: string, seq: number, at: Date, data: Record<string, unknown>) => ({ type, conv: "main", seq, ts: at.toISOString(), data });
const answer = (seq: number, at: Date, text: string) => event("message.final", seq, at, { itemId: `m${seq}`, text });
const step = (seq: number, at: Date, summary: string) => event("progress.update", seq, at, { itemId: `s${seq}`, kind: "bash", status: "completed", summary });

/** The section of the switches over a page that just opened, whose main chat has this height. Pages with the same `kept` are tabs of one browser. */
function switches(m: Modules, height: number, kept = new Map<string, string>()) {
	const doc = new Doc(), messages = doc.createElement("section"), ids: Record<string, El> = {};
	messages.clientHeight = height;
	// As web/index.html has it.
	messages.className = "messages no-steps";
	for (const id of ["toggle-steps", "toggle-steps-state", "toggle-work-steps", "toggle-work-steps-state", "toggle-work-steps-row"]) ids[id] = Object.assign(doc.createElement("div"), { id });
	ids["toggle-work-steps-row"]!.hidden = true;
	const work: boolean[] = [], did: string[] = [], waits = new Set<(frame: unknown) => void>();
	const words = { language: "" };
	const heard: { resize(): void; storage(): void; language(): void } = { resize: () => {}, storage: () => {}, language: () => {} };
	const context: Record<string, unknown> = {
		$: (id: string) => ids[id], els: { messages }, localStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) },
		STEPS_KEYS: m.look.STEPS_KEYS, readSteps: m.look.readSteps, writeSteps: m.look.writeSteps, rowsOf: m.rows.rowsOf, t: (key: string) => words.language + key, applyWaits: waits,
		scroll: { keep(rows: El[], change: () => void) { did.push(`keep ${rows.length}`); change(); } },
		arrangeRows: () => void did.push(`arrange ${messages.classList.contains("no-steps") ? "without" : "with"}`), updateScrollNav: () => void did.push("buttons"), fillViewport: () => void did.push("fill"),
		workChat: { steps: (shown: boolean) => void work.push(shown) },
		ResizeObserver: class { constructor(run: () => void) { heard.resize = run; } observe(el: El) { strictEqual(el, messages); } },
		window: { addEventListener: (type: "storage", run: () => void) => { heard[type] = run; } }, onLanguageChange: (run: () => void) => { heard.language = run; },
	};
	const section = /^\/\/ ---- the lines of the steps [\s\S]*?(?=^connect\(\);$)/m.exec(m.app)![0];
	new Function(...Object.keys(context), `${appFunction(m.app, "renderStateSwitch")}\n${section}`)(...Object.values(context));
	const said = (id: string) => [ids[id]!.getAttribute("aria-checked"), ids[`${id}-state`]!.textContent];
	return { messages, kept, work, did, waits, heard, words, ids, hidden: () => messages.classList.contains("no-steps"), main: () => said("toggle-steps"), other: () => said("toggle-work-steps") };
}
const ON = ["true", "switch.on"], OFF = ["false", "switch.off"];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "S01 each switch says what this browser chose, a press turns it around for its own chat alone, both chats hide their steps before any choice, and another language writes it again", run(m) {
		const page = switches(m, 400);
		deepStrictEqual([page.main(), page.other(), page.hidden(), page.work, page.did, page.kept.size], [OFF, OFF, true, [false], [], 0]);
		page.ids["toggle-steps"]!.click();
		deepStrictEqual([page.main(), page.other(), page.hidden(), page.work.at(-1), [...page.kept.keys()]], [ON, OFF, false, false, [m.look.STEPS_KEYS.main]]);
		page.ids["toggle-work-steps"]!.click();
		page.ids["toggle-steps"]!.click();
		deepStrictEqual([page.main(), page.other(), page.hidden(), page.work.at(-1)], [OFF, ON, true, true]);
		page.words.language = "ko ";
		page.heard.language();
		deepStrictEqual([page.main(), page.other()], [["false", "ko switch.off"], ["true", "ko switch.on"]]);
	} },
	{ name: "S02 the main chat shows or hides its steps in one move that keeps the place of what is read, and then asks whether it is too short to scroll", run(m) {
		const page = switches(m, 400), doc = new Doc();
		page.messages.append(doc.createElement("div"), Object.assign(doc.createElement("div"), { className: "day-line" }), doc.createElement("div"));
		page.ids["toggle-steps"]!.click();
		deepStrictEqual(page.did, ["keep 2", "arrange with", "buttons", "fill"]);
		page.heard.resize();
		page.heard.language();
		strictEqual(page.did.length, 4, "the same choice moves nothing");
		page.ids["toggle-steps"]!.click();
		deepStrictEqual(page.did.slice(4), ["keep 2", "arrange without", "buttons", "fill"]);
	} },
	{ name: "S03 a main chat that is under the settings waits with the choice until it is back on the screen", run(m) {
		const page = switches(m, 0);
		page.ids["toggle-steps"]!.click();
		deepStrictEqual([page.main(), page.hidden(), page.did], [ON, true, []]);
		page.messages.clientHeight = 400;
		page.heard.resize();
		deepStrictEqual([page.hidden(), page.did[0]], [false, "keep 0"]);
	} },
	{ name: "S04 a choice made in another tab arrives at once, and the switch of the works is there only where the gateway offers their chats", run(m) {
		const page = switches(m, 400), row = page.ids["toggle-work-steps-row"]!;
		m.look.writeSteps({ setItem: (key: string, value: string) => void page.kept.set(key, value) }, "work", true);
		m.look.writeSteps({ setItem: (key: string, value: string) => void page.kept.set(key, value) }, "main", true);
		page.heard.storage();
		deepStrictEqual([page.main(), page.other(), page.hidden(), page.work.at(-1)], [ON, ON, false, true]);
		const hidden = [row.hidden];
		for (const frame of [{ type: "state.snapshot", data: { workChat: true } }, { type: "message.final", data: {} }, { type: "state.snapshot", data: {} }]) {
			for (const wait of page.waits) wait(frame);
			hidden.push(row.hidden);
		}
		deepStrictEqual(hidden, [true, false, false, true]);
	} },
	{ name: "S05 with the steps hidden the line of a day stands above the first row that shows, and a day with nothing to see has none", run(m) {
		const c = chat(m, DEC(29, 12));
		for (const e of [answer(10, DEC(27, 10), "first"), step(11, DEC(28, 1), "alone"), event("thinking.final", 12, DEC(28, 2), { itemId: "i", text: "hm" }), step(13, DEC(29, 1), "before"), answer(14, DEC(29, 2), "last")]) c.event(e);
		const SUNDAY = "[Sunday, December 27]", MONDAY = "[chat.yesterday · December 28]", TODAY = "[chat.today · December 29]", alone = "bash · completedalone", before = "bash · completedbefore";
		const all = [SUNDAY, "first", MONDAY, alone, "", TODAY, before, "last"];
		deepStrictEqual(c.read(), all);
		c.messages.classList.add("no-steps");
		c.app.arrangeRows();
		deepStrictEqual(c.read(), [SUNDAY, "first", alone, "", before, TODAY, "last"]);
		// The event panel shows the thinking, which is something to see.
		c.frame.classList.remove("dev-hidden");
		c.app.arrangeRows();
		deepStrictEqual(c.read(), [SUNDAY, "first", alone, MONDAY, "", before, TODAY, "last"]);
		c.messages.classList.remove("no-steps");
		c.app.arrangeRows();
		deepStrictEqual(c.read(), all);
	} },
	{ name: "S06 a page of older steps that are hidden moves nothing, so the next one is asked for at once, and a page that shows something is asked as ever", run(m) {
		const c = chat(m, DEC(29, 12));
		c.event(answer(20, DEC(29, 9), "last"));
		c.messages.classList.add("no-steps");
		c.app.prependOlder({ hasMore: true, events: [step(18, DEC(29, 8), "one"), step(19, DEC(29, 8), "two")] });
		deepStrictEqual([c.asked.older, c.asked.more], [1, 0]);
		c.app.prependOlder({ hasMore: true, events: [answer(17, DEC(29, 7), "more")] });
		deepStrictEqual([c.asked.older, c.asked.more], [1, 1]);
	} },
	{ name: "S07 a step that is hidden is nothing new to go down for, and one that shows is, like every other row", run(m) {
		const c = chat(m, DEC(29, 12)), called: number[] = [];
		const comes = (e: Parameters<typeof c.event>[0]) => { c.event(e); called.push(c.asked.down); };
		comes(step(10, DEC(29, 8), "one"));
		c.messages.classList.add("no-steps");
		comes(step(11, DEC(29, 9), "two"));
		comes(answer(12, DEC(29, 10), "three"));
		deepStrictEqual(called, [1, 1, 2]);
	} },
	{ name: "S08 the event panel arranges the rows each time it opens or closes, because it decides whether a day with only steps and thinking has something to see", run(m) {
		const doc = new Doc(), frame = doc.createElement("div"), button = doc.createElement("div"), did: string[] = [];
		frame.className = "app dev-hidden";
		const context: Record<string, unknown> = {
			els: { app: frame }, $: () => button, pages: { show: (page: string) => void did.push(page), relayout: () => void did.push("layout") },
			arrangeRows: () => void did.push(frame.classList.contains("dev-hidden") ? "closed" : "open"),
		};
		const { toggleDevPanel } = appFunctions<{ toggleDevPanel(): void }>(m.app, ["toggleDevPanel"], context);
		const said = [0, 1].map(() => { toggleDevPanel(); return button.getAttribute("aria-expanded"); });
		deepStrictEqual([did, said], [["chat", "layout", "open", "chat", "layout", "closed"], ["true", "false"]]);
	} },
	{ name: "S09 a browser of 4.0.0-beta that kept the steps on opens with them off and without the old word, and what the user turns on from then on is on each time the page opens", run(m) {
		const kept = new Map([["zgw.steps.main", "1"], ["zgw.steps.work", "1"]]), first = switches(m, 400, kept);
		deepStrictEqual([first.main(), first.other(), first.hidden(), first.work, first.did, [...kept.values()]], [OFF, OFF, true, [false], [], ["0", "0"]]);
		first.ids["toggle-steps"]!.click();
		first.ids["toggle-work-steps"]!.click();
		for (let opened = 0; opened < 2; opened++) {
			const page = switches(m, 400, kept);
			deepStrictEqual([page.main(), page.other(), page.hidden(), page.work], [ON, ON, false, [true]]);
		}
	} },
	{ name: "S10 a browser of 4.0.0-beta that kept the steps off opens with them off, and they come with a press and stay", run(m) {
		const kept = new Map([["zgw.steps.main", "0"], ["zgw.steps.work", "0"]]), first = switches(m, 400, kept);
		deepStrictEqual([first.main(), first.other(), first.hidden(), first.work, first.did, [...kept.values()]], [OFF, OFF, true, [false], [], ["0", "0"]]);
		first.ids["toggle-steps"]!.click();
		const page = switches(m, 400, kept);
		deepStrictEqual([page.main(), page.other(), page.hidden(), page.work], [ON, OFF, false, [false]]);
	} },
	{ name: "S11 of two tabs the one that opens later leaves on what the user turned on in the first, and each follows the other", run(m) {
		const kept = new Map([["zgw.steps.main", "1"], ["zgw.steps.work", "1"]]), first = switches(m, 400, kept);
		first.ids["toggle-steps"]!.click();
		const second = switches(m, 400, kept);
		first.heard.storage();
		deepStrictEqual([first, second].map((page) => [page.main(), page.other(), page.hidden()]), [[ON, OFF, false], [ON, OFF, false]]);
		second.ids["toggle-steps"]!.click();
		second.ids["toggle-work-steps"]!.click();
		first.heard.storage();
		deepStrictEqual([first, second].map((page) => [page.main(), page.other(), page.hidden(), page.work.at(-1)]), [[OFF, ON, true, true], [OFF, ON, true, true]]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: "\t// With the steps hidden a day can have nothing to see.", lines: 5 },
	{ file: "web/app.js", anchor: "\tif (!sink && !(e.type === \"progress.update\"", lines: 1 },
	{ file: "web/app.js", anchor: "\tif (m.scrollHeight === height) loadOlder();", lines: 2 },
	{ file: "web/app.js", anchor: "function toggleDevPanel() {" },
	{ file: "web/app.js", anchor: "function renderSteps() {" },
	{ file: "web/app.js", anchor: "function showSteps() {" },
	{ file: "web/app.js", anchor: "for (const key of Object.values(STEPS_KEYS))", lines: 1 },
	{ file: "web/app.js", anchor: "for (const [chat, button] of stepSwitches) button.onclick = () => {", lines: 10 },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	// A whole-line call or assignment is removed.
	{ name: "statement-drop", pattern: /^\s*(?:[\w.]+ = .*|(?:new )?[\w.]+\(.*\)(?:\.\w+\(.*\))?);$/g, replace: () => "" },
];
