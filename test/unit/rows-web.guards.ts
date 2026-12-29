import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as RowsModule from "../../web/rows.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Work 52664c6d: how the rows of the transcript belong together (web/rows.js): the day above the first message of each day, and
// one heading for the rows of one reply.

export type Modules = typeof RowsModule;

type Kind = "mine" | "bot" | "thinking" | "progress" | "system";
/** A row of the transcript: its class names, its data and the marks in its heading. */
class Row {
	readonly dataset: Record<string, string | undefined> = {};
	readonly names: Set<string>;
	/** What the heading carries, and how often a mark was put there. */
	marks: string[] = [];
	added = 0;
	constructor(readonly kind: Kind, at?: string, answered = false) {
		this.names = new Set({ mine: ["msg", "mine"], bot: ["msg"], thinking: ["msg", "thinking-only"], progress: ["progress"], system: ["system"] }[kind]);
		if (at) this.dataset.at = at;
		if (answered) this.dataset.answered = "";
	}
	readonly classList = {
		contains: (name: string) => this.names.has(name),
		toggle: (name: string, on: boolean) => { if (on) this.names.add(name); else this.names.delete(name); },
	};
	matches(selector: string) {
		strictEqual(selector, ".msg:not(.mine)");
		return this.names.has("msg") && !this.names.has("mine");
	}
	querySelector(selector: string): unknown {
		if (selector === ".msg-head") return this.names.has("msg") ? this.head : null;
		return this.head.querySelector(selector);
	}
	readonly head = {
		querySelector: (selector: string) => {
			strictEqual(selector, ".msg-state");
			return this.marks.length > 0 ? { remove: () => { this.marks.pop(); } } : null;
		},
		append: (mark: string) => { this.marks.push(mark); this.added += 1; },
	};
}

const said = (key: string) => key;
const group = (m: Modules, rows: readonly Row[]) => m.groupReplies(rows as unknown as Iterable<Element>, () => "answered" as unknown as HTMLElement);
const follows = (rows: readonly Row[]) => rows.map((row) => row.names.has("follow"));
const answered = (rows: readonly Row[]) => rows.map((row) => row.marks.length);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "R01 today and yesterday are named, another day has its weekday, and a day of another year has its year", run(m) {
		const now = new Date(2026, 11, 29, 0, 30);
		const label = (at: Date) => m.dayLabel(at, now, "en-US", said);
		deepStrictEqual([label(new Date(2026, 11, 29, 0, 1)), label(new Date(2026, 11, 28, 23, 59)), label(new Date(2026, 11, 27, 12)), label(new Date(2025, 11, 29, 12))],
			["chat.today · December 29", "chat.yesterday · December 28", "Sunday, December 27", "Monday, December 29, 2025"]);
		// Yesterday of the first day of a month is a day of the month before.
		strictEqual(m.dayLabel(new Date(2026, 10, 30, 12), new Date(2026, 11, 1, 12), "en-US", said), "chat.yesterday · November 30");
	} },
	{ name: "R02 only the first row of a day carries the day, and a row that stops being the first gives it up", run(m) {
		const now = new Date(2026, 11, 29, 12);
		const at = (day: number, hour: number) => new Row("bot", new Date(2026, 11, day, hour).toISOString());
		const rows = [at(28, 9), at(28, 10), at(29, 8), at(29, 9)];
		const mark = (list: readonly Row[]) => m.markDays(list as unknown as Iterable<HTMLElement>, now, "en-US", said);
		mark(rows);
		deepStrictEqual(rows.map((row) => row.dataset.day), ["chat.yesterday · December 28", undefined, "chat.today · December 29", undefined]);
		const older = at(28, 7);
		mark([older, ...rows]);
		deepStrictEqual([older, ...rows].map((row) => row.dataset.day), ["chat.yesterday · December 28", undefined, undefined, "chat.today · December 29", undefined]);
		strictEqual("day" in rows[0]!.dataset, false);
	} },
	{ name: "R03 the rows of one reply follow its first; the user's message, a line of the page and a new day each begin another", run(m) {
		const later = new Row("bot");
		later.dataset.day = "chat.today";
		const rows = [new Row("bot"), new Row("progress"), new Row("bot"), new Row("mine"), new Row("bot"), new Row("bot"), new Row("system"), new Row("bot"), later, new Row("bot")];
		group(m, rows);
		deepStrictEqual(follows(rows), [false, true, true, false, false, true, false, false, false, true]);
	} },
	{ name: "R04 a step before the first words hangs under no heading, and a row that shows only the thinking neither leads nor ends a reply", run(m) {
		const rows = [new Row("mine"), new Row("progress"), new Row("thinking"), new Row("bot"), new Row("thinking"), new Row("bot")];
		group(m, rows);
		deepStrictEqual(follows(rows), [false, false, false, false, false, true]);
	} },
	{ name: "R05 the first row's heading says once that the reply is answered, and the mark moves when rows come before it", run(m) {
		const rows = [new Row("bot"), new Row("progress"), new Row("bot", undefined, true), new Row("mine"), new Row("bot")];
		group(m, rows);
		group(m, rows);
		deepStrictEqual([answered(rows), rows[0]!.added], [[1, 0, 0, 0, 0], 1]);
		// An older page of the history brings the true first row of the same reply.
		const older = new Row("bot");
		group(m, [older, ...rows]);
		deepStrictEqual([answered([older, ...rows]), follows([older, ...rows])], [[1, 0, 0, 0, 0, 0], [false, true, true, true, false, false]]);
		// Without its answer the reply loses the mark.
		delete rows[2]!.dataset.answered;
		group(m, [older, ...rows]);
		deepStrictEqual(answered([older, ...rows]), [0, 0, 0, 0, 0, 0]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/rows.js", anchor: "function dayOf(" },
	{ file: "web/rows.js", anchor: "export function dayLabel(" },
	{ file: "web/rows.js", anchor: "export function markDays(" },
	{ file: "web/rows.js", anchor: "export function groupReplies(" },
];

export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "web/rows.js")) as Modules;
