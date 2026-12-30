import { deepStrictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as LogoStateModule from "../../web/logo-state.js";
import type { LogoNews, LogoState } from "../../web/logo-state.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Work 129dc19a: which state the logo shows (web/logo-state.js). They take the module as a parameter so the mutation run can
// execute them against a mutated copy.

export type Modules = typeof LogoStateModule;

const QUIET = { page: "chat", turn: false, heard: false, doing: null, asks: 0, answered: false, running: 0, ended: 0, quiet: 0 } as const;

/** The logo on a page with a clock of its own: the states it was given, with the ms at which each came. */
function page(m: Modules) {
	const shown: [number, LogoState][] = [];
	let at = 0, waiting: { run: () => void; due: number } | null = null, asked = 0;
	const tell = m.followLogoState({
		show: (state) => { shown.push([at, state]); },
		now: () => at,
		later: (run, ms) => { asked += 1; waiting = { run, due: at + ms }; return asked; },
		drop: () => { waiting = null; },
	});
	return {
		shown,
		tell: (news: Partial<LogoNews>) => { tell(news); },
		/** Lets time pass, with the timer of the page when it is due. */
		pass(ms: number) {
			const end = at + ms;
			while (waiting && waiting.due <= end) {
				const { run, due } = waiting;
				waiting = null;
				at = due;
				run();
			}
			at = end;
		},
		get last() { return shown.at(-1)![1]; },
		get timers() { return waiting === null ? 0 : 1; },
	};
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "S01 the chat: quiet waits, five quiet minutes rest, words are heard, a tool is work, an answer is talk", run(m) {
		const chat = (over: object) => m.logoState({ ...QUIET, ...over });
		deepStrictEqual([chat({}), chat({ quiet: 5 * 60_000 - 1 }), chat({ quiet: 5 * 60_000 })], ["wait", "wait", "rest"]);
		deepStrictEqual([chat({ heard: true }), chat({ heard: true, turn: true }), chat({ turn: true, heard: true, doing: "work" }), chat({ turn: true, heard: true, doing: "talk" })], ["listen", "listen", "work", "talk"]);
		// Nobody spoke for this turn, or the page opened in the middle of it.
		deepStrictEqual([chat({ turn: true }), chat({ turn: true, quiet: 9e9 })], ["work", "work"]);
	} },
	{ name: "S02 the inbox: a question asks, an answer and a turn are work, and with neither it is as in the chat", run(m) {
		const inbox = (over: object) => m.logoState({ ...QUIET, page: "inbox", ...over });
		deepStrictEqual([inbox({ asks: 1 }), inbox({ asks: 1, turn: true, doing: "talk" }), inbox({ answered: true }), inbox({ asks: 1, answered: true }), inbox({ turn: true, doing: "talk" })], ["call", "call", "work", "work", "work"]);
		deepStrictEqual([inbox({}), inbox({ quiet: 5 * 60_000 }), inbox({ heard: true }), inbox({ running: 2, ended: 1 })], ["wait", "rest", "listen", "wait"]);
	} },
	{ name: "S03 the work status: a running work has the minis, finished ones alone are done, and without any it is as in the chat", run(m) {
		const work = (over: object) => m.logoState({ ...QUIET, page: "work", ...over });
		deepStrictEqual([work({ running: 1 }), work({ running: 1, ended: 3, asks: 1 }), work({ ended: 1, turn: true, doing: "talk" })], ["hand", "hand", "done"]);
		deepStrictEqual([work({}), work({ asks: 2 }), work({ turn: true, doing: "talk" }), work({ quiet: 5 * 60_000 })], ["wait", "wait", "talk", "rest"]);
	} },
	{ name: "S04 the settings and the chat tell nothing of the questions and the works", run(m) {
		for (const page of ["chat", "settings"] as const) deepStrictEqual([
			m.logoState({ ...QUIET, page, asks: 3, running: 2, ended: 1, answered: true }), m.logoState({ ...QUIET, page, turn: true, doing: "talk" }), m.logoState({ ...QUIET, page, quiet: 5 * 60_000 }),
		], ["wait", "talk", "rest"]);
	} },
	{ name: "S05 a whole turn: heard, work, talk, quiet, and rest five minutes after its end", run(m) {
		const p = page(m);
		p.pass(60_000);
		p.tell({ heard: true });
		p.pass(1000);
		p.tell({ turn: true });
		p.pass(1000);
		p.tell({ doing: "work" });
		p.pass(1000);
		p.tell({ doing: "talk" });
		p.pass(400_000);
		p.tell({ turn: false });
		p.pass(5 * 60_000 - 1);
		deepStrictEqual(p.shown, [[0, "wait"], [60_000, "listen"], [62_000, "work"], [63_000, "talk"], [463_000, "wait"]]);
		p.pass(1);
		deepStrictEqual([p.shown.at(-1), p.timers], [[763_000, "rest"], 0]);
		p.pass(5000);
		p.tell({ heard: true });
		deepStrictEqual(p.shown.at(-1), [768_000, "listen"]);
	} },
	{ name: "S06 a state stays 0.8 seconds and only the last of the quick changes follows it; a question does not wait for that", run(m) {
		const p = page(m);
		p.pass(5000);
		p.tell({ heard: true, turn: true });
		p.pass(100);
		p.tell({ doing: "work" });
		p.pass(100);
		p.tell({ doing: "talk" });
		p.pass(599);
		deepStrictEqual(p.shown, [[0, "wait"], [5000, "listen"]]);
		p.pass(1);
		deepStrictEqual(p.shown.at(-1), [5800, "talk"]);
		p.pass(100);
		p.tell({ page: "inbox", asks: 1 });
		deepStrictEqual(p.shown.at(-1), [5900, "call"]);
		// What changed and came back within the time was never there.
		p.tell({ asks: 0 });
		p.pass(500);
		p.tell({ asks: 1 });
		p.pass(5000);
		deepStrictEqual(p.shown.at(-1), [5900, "call"]);
	} },
	{ name: "S07 words and answers that go to a work begin no turn: the logo is quiet again after ten seconds and does not hang", run(m) {
		const p = page(m);
		p.pass(5000);
		p.tell({ heard: true });
		p.pass(9_999);
		deepStrictEqual(p.last, "listen");
		p.pass(1);
		deepStrictEqual(p.shown.at(-1), [15_000, "wait"]);
		p.tell({ page: "inbox", answered: true });
		p.pass(9_999);
		deepStrictEqual(p.last, "work");
		p.pass(1);
		deepStrictEqual(p.last, "wait");
		// The answer went to Zig: what follows is work until the turn ends, however long it takes.
		p.tell({ answered: true });
		p.pass(3000);
		p.tell({ turn: true });
		p.pass(60_000);
		deepStrictEqual(p.last, "work");
		p.tell({ turn: false });
		deepStrictEqual(p.last, "wait");
		// Five minutes count from the words, not from the moment the logo gave up on them.
		p.tell({ page: "chat", heard: true });
		const said = p.shown.at(-1)![0];
		p.pass(6 * 60_000);
		deepStrictEqual([p.last, p.shown.at(-1)![0] - said], ["rest", 5 * 60_000]);
	} },
	{ name: "S08 a report that no turn runs, told while none did, takes back nothing the user just said", run(m) {
		const p = page(m);
		p.pass(5000);
		p.tell({ heard: true });
		p.pass(1000);
		p.tell({ turn: false });
		p.pass(1000);
		deepStrictEqual(p.shown, [[0, "wait"], [5000, "listen"]]);
		// New words during a turn are heard anew.
		p.tell({ turn: true, doing: "talk" });
		p.pass(1000);
		p.tell({ heard: true });
		deepStrictEqual(p.last, "listen");
	} },
	{ name: "S09 the board tells the works that run, also between turns while their sub-tasks run, and the completed ones; a waiting, failed or cancelled work is neither", run(m) {
		const slot = (state: string, waitingFor: string | null = null) => ({ state, waitingFor });
		deepStrictEqual(m.boardNews([null, null]), { running: 0, ended: 0 });
		deepStrictEqual(m.boardNews([slot("running"), null, slot("waiting", "children"), slot("completed")]), { running: 2, ended: 1 });
		deepStrictEqual(m.boardNews([slot("waiting"), slot("waiting", "instruction"), slot("waiting_input"), slot("failed"), slot("cancelled"), slot("unresponsive"), slot("unknown"), slot("broken")]), { running: 0, ended: 0 });
	} },
	{ name: "S10 a turn of a few seconds, after words or after an answer in the inbox, ends in the quiet as a long one does, and words to a work in the middle of the quiet begin its five minutes anew", run(m) {
		const p = page(m);
		p.tell({ heard: true });
		p.pass(1000);
		p.tell({ turn: true });
		p.pass(1000);
		p.tell({ doing: "talk" });
		p.pass(1000);
		p.tell({ turn: false });
		p.pass(2000);
		deepStrictEqual(p.shown.slice(-2), [[2000, "talk"], [3000, "wait"]]);
		p.pass(4 * 60_000);
		p.tell({ heard: true });
		p.pass(5 * 60_000 - 1);
		deepStrictEqual(p.last, "wait");
		p.pass(1);
		deepStrictEqual(p.last, "rest");
		p.tell({ page: "inbox", answered: true });
		p.pass(1000);
		p.tell({ turn: true });
		p.pass(1000);
		deepStrictEqual(p.last, "work");
		p.tell({ turn: false });
		deepStrictEqual(p.last, "wait");
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/logo-state.js", anchor: "export function logoState(" },
	{ file: "web/logo-state.js", anchor: "export function boardNews(" },
	{ file: "web/logo-state.js", anchor: "export function followLogoState(" },
];

export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "web/logo-state.js")) as Modules;
