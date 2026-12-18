import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as ForceSession from "../../web/force-session.js";
import type { ForceCard, ForceCardLine, ForceCardSection, ForcePreview } from "../../web/force-session.js";
import type * as WebI18n from "../../web/i18n.js";
import type { Dictionary, UiLanguage } from "../../web/i18n.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for work 6f7ef2d9 (web/force-session.js: the card the New session button opens for main while its
// session is held, and the header status line of a forced session change). They take the modules as a parameter so the
// mutation run can execute them against a mutated copy.
// No sentence of the dictionary is written here: a guard names the row of web/i18n/main.js a text must be (its key) and the
// values that row must carry (a count, names, a time), and compares the text with that row filled in by this file.

export interface Modules {
	readonly web: typeof ForceSession;
	readonly i18n: typeof WebI18n;
	/** The dictionary of web/i18n/main.js, registered with `i18n`. */
	readonly strings: Dictionary;
}

type Params = Readonly<Record<string, string | number>>;
type Carry = ForcePreview["carry"];
type Cut = ForcePreview["cut"];

export const REQUESTED = "2026-12-17T01:02:03.000Z";
export const WAIT_UNTIL = "2026-12-17T01:07:03.000Z";
const OBJECTIVE = "Ship the forced session change";

/** A time formatter whose output a guard can find in a text: no clock and no time zone. */
export const stamp = (iso: string): string => `[${iso}]`;

/** A preview in which nothing holds a plain new session, waits, moves or stops: it opens no card. */
export const EMPTY: ForcePreview = {
	available: true, reason: null, scheduled: null, turnRunning: false, dialogs: 0, questions: 0, blockers: [], waitMs: 300_000,
	carry: { works: 0, decisions: 0, goal: null, todos: [], children: [] },
	cut: { cells: [], terminals: [], monitors: [], tools: [], inProcess: [], other: [] },
	unknown: [],
};
/** The same preview with one thing that holds a plain new session, so its card opens; a guard changes only the fields it is about. */
export const HELD: ForcePreview = { ...EMPTY, blockers: ["other"] };
/** What can hold a plain new session: the gateway's kinds in its order (the contract of work 6f7ef2d9, command 2). */
const KINDS = ["main_turn", "dialog", "question", "goal", "todo", "children", "eval_cells", "terminals", "tool_calls", "in_process_children", "other"] as const;

export const item = (id: string, label?: string): { readonly id: string; readonly label?: string } => (label === undefined ? { id } : { id, label });
export const tool = (id: string, name: string): { readonly id: string; readonly name: string; readonly args: string } => ({ id, name, args: "{}" });
const todo = (content: string): { readonly phase: string; readonly content: string; readonly status: string } => ({ phase: "Build", content, status: "pending" });

/** The row `key` of the dictionary in `lang` with `params` filled in; a missing or blank row fails the guard. */
function row(m: Modules, lang: UiLanguage, key: string, params: Params = {}): string {
	const template = m.strings[lang][key];
	if (typeof template !== "string" || template.trim() === "") throw new Error(`dictionary_row_missing:${lang}:${key}`);
	return template.replace(/\{(\w+)\}/g, (_match, name: string) => String(params[name]));
}

/** `text` is the row `key` with `params`, then `suffix`, and every value of `params` is really in it. */
function isRow(m: Modules, lang: UiLanguage, text: string | null | undefined, key: string, params: Params = {}, suffix = ""): void {
	strictEqual(text, `${row(m, lang, key, params)}${suffix}`, `${lang}:${key}`);
	for (const value of Object.values(params)) ok(text.includes(String(value)), `${lang}:${key} must carry ${value}`);
}

/** Runs `check` once in each UI language, with the i18n runtime of the tree under test switched to it. */
function inEachLanguage(m: Modules, check: (lang: UiLanguage) => void): void {
	for (const lang of m.i18n.UI_LANGUAGES) {
		m.i18n.setLanguage(lang, null);
		check(lang);
	}
}

function section(card: ForceCard, id: ForceCardSection["id"]): ForceCardSection {
	const found = card.sections.find((candidate) => candidate.id === id);
	if (!found) throw new Error(`section_missing:${id}`);
	return found;
}

/** The card of `preview`; a preview that opens no card fails the guard. */
export function cardOf(m: Modules, preview: unknown): ForceCard {
	const card = m.web.forceCard(preview, stamp);
	if (card === null) throw new Error("card_missing");
	return card;
}

const ids = (lines: readonly ForceCardLine[]): string[] => lines.map((line) => line.id);
const textOf = (lines: readonly ForceCardLine[], id: string): string | undefined => lines.find((line) => line.id === id)?.text;
const heldLines = (m: Modules, blockers: readonly unknown[]): readonly ForceCardLine[] => section(cardOf(m, { ...EMPTY, blockers }), "held").lines;
const whenLines = (m: Modules, fields: Partial<ForcePreview>): readonly ForceCardLine[] => section(cardOf(m, { ...HELD, ...fields }), "when").lines;
const carryLines = (m: Modules, carry: Partial<Carry>): readonly ForceCardLine[] => section(cardOf(m, { ...HELD, carry: { ...HELD.carry, ...carry } }), "carry").lines;
const cutSection = (m: Modules, cut: Partial<Cut>, fields: Partial<ForcePreview> = {}): ForceCardSection =>
	section(cardOf(m, { ...HELD, ...fields, cut: { ...HELD.cut, ...cut } }), "cut");

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a preview in which nothing holds a plain new session opens no card, whatever would wait, move or stop, and one kind is enough to open it", run: (m) => inEachLanguage(m, () => {
		strictEqual(m.web.forceCard(EMPTY, stamp), null);
		const busy = {
			...EMPTY, scheduled: { requestedAt: REQUESTED, waitUntil: WAIT_UNTIL }, turnRunning: true, dialogs: 2, questions: 1,
			carry: { ...EMPTY.carry, works: 2, children: [item("st_a")] }, cut: { ...EMPTY.cut, cells: [item("cell-a")] }, unknown: ["monitors"],
		};
		strictEqual(m.web.forceCard(busy, stamp), null);
		strictEqual(cardOf(m, { ...busy, blockers: ["goal"] }).available, true);
		// A list this page cannot read names nothing that holds the session.
		for (const blockers of [undefined, null, "main_turn", 3, { 0: "main_turn" }, [5, null, { kind: "goal" }, ["main_turn"]]]) {
			strictEqual(m.web.forceCard({ ...EMPTY, blockers }, stamp), null, JSON.stringify(blockers));
		}
	}) },
	{ name: "the held section gives every kind that can hold a plain new session its own row", run: (m) => inEachLanguage(m, (lang) => {
		for (const kind of KINDS) {
			const lines = heldLines(m, [kind]);
			deepStrictEqual(ids(lines), [kind]);
			isRow(m, lang, textOf(lines, kind), `force.held.${kind}`);
		}
	}) },
	{ name: "the held section lists each kind once in the gateway's order, and a kind this page does not know as other", run: (m) => inEachLanguage(m, (lang) => {
		deepStrictEqual(ids(heldLines(m, [...KINDS])), [...KINDS]);
		deepStrictEqual(ids(heldLines(m, [...KINDS].reverse())), [...KINDS]);
		deepStrictEqual(ids(heldLines(m, ["question", "main_turn", "question"])), ["main_turn", "question"]);
		const strange = heldLines(m, ["sleeping", "dialog"]);
		deepStrictEqual(ids(strange), ["dialog", "other"]);
		isRow(m, lang, textOf(strange, "other"), "force.held.other");
		// Several unknown kinds, with or without the gateway's own "other", are one line.
		deepStrictEqual(ids(heldLines(m, ["sleeping", "other", "napping", ""])), ["other"]);
	}) },
	{ name: "only an error with the code turn_running or rotation_held says that the gateway held a plain new session", run: (m) => {
		for (const code of ["turn_running", "rotation_held"]) strictEqual(m.web.rotationHeld({ message: "held", code }), true, code);
		const others = [
			{ message: "turn_running" }, { message: "refused", code: "force_agent_unsupported" }, { message: "refused", code: "invalid_force" }, { code: "" }, { code: 5 },
			{ code: ["turn_running"] }, {}, null, undefined, "turn_running", ["turn_running"],
		];
		for (const data of others) strictEqual(m.web.rotationHeld(data), false, JSON.stringify(data));
	} },
	{ name: "the when section lists a scheduled change with its request time, a running turn, and the open confirmations and questions as one count", run: (m) => inEachLanguage(m, (lang) => {
		const lines = whenLines(m, { scheduled: { requestedAt: REQUESTED, waitUntil: null }, turnRunning: true, dialogs: 2, questions: 1 });
		deepStrictEqual(ids(lines), ["scheduled", "turnRunning", "holds"]);
		isRow(m, lang, textOf(lines, "scheduled"), "force.when.scheduled", { time: stamp(REQUESTED) });
		isRow(m, lang, textOf(lines, "turnRunning"), "force.when.turnRunning");
		isRow(m, lang, textOf(lines, "holds"), "force.when.holds", { count: 3 });
	}) },
	{ name: "each reason to wait shows alone, and now shows only when there is none", run: (m) => inEachLanguage(m, (lang) => {
		const now = whenLines(m, {});
		deepStrictEqual(ids(now), ["now"]);
		isRow(m, lang, textOf(now, "now"), "force.when.now");
		deepStrictEqual(ids(whenLines(m, { scheduled: { requestedAt: REQUESTED, waitUntil: WAIT_UNTIL } })), ["scheduled"]);
		deepStrictEqual(ids(whenLines(m, { turnRunning: true })), ["turnRunning"]);
		const oneDialog = whenLines(m, { dialogs: 1 });
		deepStrictEqual(ids(oneDialog), ["holds"]);
		isRow(m, lang, textOf(oneDialog, "holds"), "force.when.holds", { count: 1 });
		isRow(m, lang, textOf(whenLines(m, { questions: 4 }), "holds"), "force.when.holds", { count: 4 });
	}) },
	{ name: "the carry section always names the recent conversation and adds works, decisions, the goal, todo items and subtasks only when there are some", run: (m) => inEachLanguage(m, (lang) => {
		const bare = carryLines(m, {});
		deepStrictEqual(ids(bare), ["recent"]);
		isRow(m, lang, textOf(bare, "recent"), "force.carry.recent");
		// One of each is already "some".
		const ones = carryLines(m, { works: 1, decisions: 1, goal: { objective: OBJECTIVE, status: "active" }, todos: [todo("a")], children: [item("st_a", "research")] });
		deepStrictEqual(ids(ones), ["recent", "works", "decisions", "goal", "todos", "children"]);
		isRow(m, lang, textOf(ones, "works"), "force.carry.works", { count: 1 });
		isRow(m, lang, textOf(ones, "decisions"), "force.carry.decisions", { count: 1 });
		isRow(m, lang, textOf(ones, "goal"), "force.carry.goal", { objective: OBJECTIVE });
		isRow(m, lang, textOf(ones, "todos"), "force.carry.todos", { count: 1 });
		isRow(m, lang, textOf(ones, "children"), "force.carry.children", { count: 1 }, ": research");
		// Every line carries its own count.
		const many = carryLines(m, {
			works: 2, decisions: 3, todos: [todo("a"), todo("b"), todo("c"), todo("d")],
			children: [item("st_a"), item("st_b", "review"), item("st_c"), item("st_d"), item("st_e")],
		});
		deepStrictEqual(ids(many), ["recent", "works", "decisions", "todos", "children"]);
		isRow(m, lang, textOf(many, "works"), "force.carry.works", { count: 2 });
		isRow(m, lang, textOf(many, "decisions"), "force.carry.decisions", { count: 3 });
		isRow(m, lang, textOf(many, "todos"), "force.carry.todos", { count: 4 });
		isRow(m, lang, textOf(many, "children"), "force.carry.children", { count: 5 }, ": st_a, review, st_c…");
	}) },
	{ name: "a count line names up to three items by label, else id, a tool call by its name, and marks more with an ellipsis", run: (m) => inEachLanguage(m, (lang) => {
		const lines = (cut: Partial<Cut>): readonly ForceCardLine[] => cutSection(m, cut).lines;
		// Four items: three are named (label, id, label; markup stays text) and the ellipsis stands for the fourth.
		isRow(m, lang, textOf(lines({ cells: [item("cell-a", "build"), item("cell-b"), item("cell-c", "lint <b>"), item("cell-d", "docs")] }), "cells"),
			"force.cut.cells", { count: 4 }, ": build, cell-b, lint <b>…");
		// Exactly three: all are named and nothing is left out.
		isRow(m, lang, textOf(lines({ terminals: [item("term-a", "dev server"), item("term-b", "watch"), item("term-c")] }), "terminals"),
			"force.cut.terminals", { count: 3 }, ": dev server, watch, term-c");
		isRow(m, lang, textOf(lines({ monitors: [item("mon-a")] }), "monitors"), "force.cut.monitors", { count: 1 }, ": mon-a");
		isRow(m, lang, textOf(lines({ tools: [tool("call-a", "bash"), tool("call-b", "webfetch")] }), "tools"), "force.cut.tools", { count: 2 }, ": bash, webfetch");
		// An item without a label and an id is counted but cannot be named; the ellipsis stands for it too.
		isRow(m, lang, textOf(lines({ other: [item("job-a", "sync"), item("")] }), "other"), "force.cut.other", { count: 2 }, ": sync…");
		isRow(m, lang, textOf(lines({ inProcess: [item(""), item("")] }), "inProcess"), "force.cut.inProcess", { count: 2 });
	}) },
	{ name: "the cut section lists every kind that has items in a fixed order, and says that nothing stops when all are empty", run: (m) => inEachLanguage(m, (lang) => {
		const none = cutSection(m, {}).lines;
		deepStrictEqual(ids(none), ["none"]);
		isRow(m, lang, textOf(none, "none"), "force.cut.none");
		const all = cutSection(m, {
			other: [item("job-a")], inProcess: [item("sub-a")], tools: [tool("call-a", "eval")], monitors: [item("mon-a")], terminals: [item("term-a")], cells: [item("cell-a")],
		}).lines;
		deepStrictEqual(ids(all), ["cells", "terminals", "monitors", "tools", "inProcess", "other"]);
		for (const [id, name] of [["cells", "cell-a"], ["terminals", "term-a"], ["monitors", "mon-a"], ["tools", "eval"], ["inProcess", "sub-a"], ["other", "job-a"]] as const) {
			isRow(m, lang, textOf(all, id), `force.cut.${id}`, { count: 1 }, `: ${name}`);
		}
	}) },
	{ name: "the wait note shows only while cells, terminals, tool calls, in-process subtasks or other work must end, and names the cap in minutes", run: (m) => inEachLanguage(m, (lang) => {
		const note = (cut: Partial<Cut>, waitMs = 300_000): string | undefined => textOf(cutSection(m, cut, { waitMs }).notes, "wait");
		strictEqual(note({}), undefined);
		// A monitor never ends by itself, so it alone asks for no wait.
		strictEqual(note({ monitors: [item("mon-a")] }), undefined);
		const waited: readonly Partial<Cut>[] = [{ cells: [item("cell-a")] }, { terminals: [item("term-a")] }, { tools: [tool("call-a", "bash")] }, { inProcess: [item("sub-a")] }, { other: [item("job-a")] }];
		for (const cut of waited) isRow(m, lang, note(cut), "force.cut.wait", { minutes: 5 });
		isRow(m, lang, note({ cells: [item("cell-a")] }, 90_000), "force.cut.wait", { minutes: 1.5 });
		isRow(m, lang, note({ cells: [item("cell-a")] }, 30_000), "force.cut.wait", { minutes: 0.5 });
		// Without a cap there is nothing true to say.
		strictEqual(note({ cells: [item("cell-a")] }, 0), undefined);
	}) },
	{ name: "the unknown note lists the state the gateway could not read after the wait note, and is absent when it read everything", run: (m) => inEachLanguage(m, (lang) => {
		strictEqual(textOf(cutSection(m, {}).notes, "unknown"), undefined);
		const one = cutSection(m, {}, { unknown: ["monitors"] }).notes;
		deepStrictEqual(ids(one), ["unknown"]);
		isRow(m, lang, textOf(one, "unknown"), "force.unknown", { items: "monitors" });
		const both = cutSection(m, { cells: [item("cell-a")] }, { unknown: ["monitors", "terminals"] }).notes;
		deepStrictEqual(ids(both), ["wait", "unknown"]);
		isRow(m, lang, textOf(both, "unknown"), "force.unknown", { items: "monitors, terminals" });
	}) },
	{ name: "an unavailable preview gives only the reason of its kind and the cancel button, whatever else it carries", run: (m) => inEachLanguage(m, (lang) => {
		for (const reason of ["agent", "engine_not_ready", "maintenance"] as const) {
			const card = cardOf(m, { ...HELD, available: false, reason, turnRunning: true, cut: { ...EMPTY.cut, cells: [item("cell-a")] }, unknown: ["monitors"] });
			// Nothing has to hold the session for this card: the reason alone opens it.
			deepStrictEqual(m.web.forceCard({ ...EMPTY, available: false, reason }, stamp), card);
			strictEqual(card.available, false);
			isRow(m, lang, card.title, "head.newSession");
			isRow(m, lang, card.unavailableReason, `force.unavailable.${reason}`);
			deepStrictEqual([card.intro, card.sections], [null, []]);
			deepStrictEqual(card.buttons.map((button) => button.id), ["cancel"]);
			isRow(m, lang, card.buttons[0]?.label, "common.cancel");
		}
	}) },
	{ name: "a held preview gives the held title, the intro, the four sections in order and the change button before cancel", run: (m) => inEachLanguage(m, (lang) => {
		// A reason only explains an unavailable preview.
		const card = cardOf(m, { ...HELD, reason: "maintenance" });
		deepStrictEqual([card.available, card.unavailableReason], [true, null]);
		isRow(m, lang, card.title, "force.title");
		isRow(m, lang, card.intro, "force.intro");
		deepStrictEqual(card.sections.map((part) => part.id), ["held", "when", "carry", "cut"]);
		for (const part of card.sections) isRow(m, lang, part.title, `force.${part.id}.title`);
		deepStrictEqual(card.buttons.map((button) => button.id), ["confirm", "cancel"]);
		isRow(m, lang, card.buttons[0]?.label, "force.confirm");
		isRow(m, lang, card.buttons[1]?.label, "common.cancel");
	}) },
	{ name: "a missing or malformed field reads as its empty default", run: (m) => inEachLanguage(m, () => {
		// Nothing readable: the card of an unavailable preview that names no reason, with only the cancel button.
		const blank = cardOf(m, { ...EMPTY, available: false });
		deepStrictEqual([blank.available, blank.intro, blank.unavailableReason, blank.sections, blank.buttons.map((button) => button.id)], [false, null, null, [], ["cancel"]]);
		for (const junk of [null, undefined, 5, "preview", [], {}, { ...HELD, available: "true" }, { ...HELD, available: false, reason: "locked" }]) {
			deepStrictEqual(m.web.forceCard(junk, stamp), blank, JSON.stringify(junk));
		}
		// An available preview keeps what it can read and drops the rest.
		const messy = {
			available: true, reason: 7, scheduled: { requestedAt: "soon", waitUntil: null }, turnRunning: "yes", dialogs: "2", questions: -1, waitMs: "300000",
			blockers: ["todo", 7, "main_turn", null, "todo", "sleeping", { kind: "goal" }],
			carry: { works: 1.5, decisions: null, goal: { objective: 5, status: "active" }, todos: "three", children: [null, "st_a", item("st_b", "research"), { label: 4 }] },
			cut: { cells: { 0: item("cell-a") }, terminals: [item("term-a", ""), { id: 9 }], tools: [tool("call-a", "bash"), 3], monitors: null },
			unknown: ["monitors", 4, "", null],
		};
		const clean: ForcePreview = {
			...EMPTY, waitMs: 0, blockers: ["main_turn", "todo", "other"],
			carry: { ...EMPTY.carry, children: [item("st_b", "research"), item("")] },
			cut: { ...EMPTY.cut, terminals: [item("term-a"), item("")], tools: [tool("call-a", "bash")] },
			unknown: ["monitors"],
		};
		const card = cardOf(m, messy);
		deepStrictEqual(card, cardOf(m, clean));
		deepStrictEqual(ids(section(card, "held").lines), ["main_turn", "todo", "other"]);
		deepStrictEqual(ids(section(card, "when").lines), ["now"]);
		deepStrictEqual(ids(section(card, "carry").lines), ["recent", "children"]);
		deepStrictEqual(ids(section(card, "cut").lines), ["terminals", "tools"]);
		deepStrictEqual(ids(section(card, "cut").notes), ["unknown"]);
	}) },
	{ name: "the status line says scheduled, says waiting with the end time, and is empty once the change is done, failed or unreadable", run: (m) => inEachLanguage(m, (lang) => {
		isRow(m, lang, m.web.forceStatus({ state: "scheduled", requestedAt: REQUESTED }, stamp), "head.forceStatus.scheduled");
		// The end time belongs to the waiting state only.
		isRow(m, lang, m.web.forceStatus({ state: "scheduled", requestedAt: REQUESTED, waitUntil: WAIT_UNTIL }, stamp), "head.forceStatus.scheduled");
		isRow(m, lang, m.web.forceStatus({ state: "waiting", requestedAt: REQUESTED, waitUntil: WAIT_UNTIL, waiting: ["cells"] }, stamp), "head.forceStatus.waiting", { time: stamp(WAIT_UNTIL) });
		// A waiting frame without a readable end time still says that a forced change is on its way.
		for (const waitUntil of [undefined, null, "", "later", 5]) {
			isRow(m, lang, m.web.forceStatus({ state: "waiting", requestedAt: REQUESTED, waitUntil }, stamp), "head.forceStatus.scheduled");
		}
		for (const frame of [{ state: "done", requestedAt: REQUESTED }, { state: "failed", requestedAt: REQUESTED, message: "stopped" }, { state: "paused" }, {}, null, undefined, "scheduled", ["scheduled"]]) {
			strictEqual(m.web.forceStatus(frame, stamp), null, JSON.stringify(frame));
		}
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/force-session.js", anchor: "const NAME_LIMIT", lines: 1 },
	{ file: "web/force-session.js", anchor: "function isRecord(" },
	{ file: "web/force-session.js", anchor: "function record(" },
	{ file: "web/force-session.js", anchor: "function text(" },
	{ file: "web/force-session.js", anchor: "function count(" },
	{ file: "web/force-session.js", anchor: "function instant(" },
	{ file: "web/force-session.js", anchor: "function names(" },
	{ file: "web/force-session.js", anchor: "function heldKinds(" },
	{ file: "web/force-session.js", anchor: "function readPreview(" },
	{ file: "web/force-session.js", anchor: "function line(" },
	{ file: "web/force-session.js", anchor: "function countLine(" },
	{ file: "web/force-session.js", anchor: "function whenLines(" },
	{ file: "web/force-session.js", anchor: "function carryLines(" },
	{ file: "web/force-session.js", anchor: "function cutSection(" },
	{ file: "web/force-session.js", anchor: "export function forceCard(" },
	{ file: "web/force-session.js", anchor: "export function forceStatus(" },
	{ file: "web/force-session.js", anchor: "export function rotationHeld(" },
];

/** Imports what the guards test from a tree (this repository, or a mutant tree the mutation run prepared) and registers its dictionary. */
export async function load(_src: string, root: string): Promise<Modules> {
	const i18n = await import(join(root, "web/i18n.js")) as typeof WebI18n;
	const strings = (await import(join(root, "web/i18n/main.js")) as { readonly default: Dictionary }).default;
	i18n.registerStrings(strings);
	return { web: await import(join(root, "web/force-session.js")) as typeof ForceSession, i18n, strings };
}
