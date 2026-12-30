import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as RowsModule from "../../web/rows.js";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, FakeEl } from "../fixtures/tour-dom.ts";

// Work 52664c6d and improvement 901 (work b77fbcf2): how the rows of the transcript belong together (web/rows.js): the line with
// the date above the first row of each day, and one heading for the rows of one reply.

export type Modules = typeof RowsModule;

/** An element that counts how often something was put into it: a row that is in its place must not be moved. */
class El extends FakeEl {
	moves = 0;
	override insertBefore(node: FakeEl, before: FakeEl | null): void {
		this.moves++;
		super.insertBefore(node, before);
	}
}
class Doc extends FakeDocument {
	override createElement(tag: string): El { return new El(this, tag); }
}

type Kind = "mine" | "bot" | "thinking" | "progress" | "system";
const CLASSES: Record<Kind, string> = { mine: "msg mine", bot: "msg", thinking: "msg thinking-only", progress: "progress", system: "system" };
const doc = new Doc();
const two = (value: number) => String(value).padStart(2, "0");
/** The time of a row as the page writes it. */
const clock = (at?: string | Date) => at instanceof Date ? `${two(at.getHours())}:${two(at.getMinutes())}` : at ?? "";
/** A row of the transcript; only a message has a heading. */
function row(kind: Kind, at?: string | Date, answered = false): El {
	const el = doc.createElement("div");
	el.className = CLASSES[kind];
	if (at) el.dataset.at = typeof at === "string" ? at : at.toISOString();
	if (answered) el.dataset.answered = "";
	if (el.classList.contains("msg")) {
		const head = doc.createElement("div");
		head.className = "msg-head";
		const time = doc.createElement("span");
		time.className = "msg-time";
		time.textContent = clock(at);
		head.append(time);
		el.append(head);
	}
	return el;
}
/** An answer that can be referred to, or a card: a message of its own. */
function whole(mark: "refSeq" | "asks" = "refSeq"): El {
	const el = row("bot");
	el.dataset[mark] = "";
	return el;
}
function listOf(...rows: El[]): El {
	const list = doc.createElement("section");
	list.append(...rows);
	return list;
}

const said = (key: string) => key;
const days = (m: Modules, list: El, now: Date, rows: readonly FakeEl[] = list.querySelectorAll("[data-at]"), locale = "en-US") =>
	m.drawDays(list as unknown as Element, rows as unknown as Iterable<HTMLElement>, now, locale, said);
/** The list from top to bottom: a line as its text, a row as its number among `rows`. */
const read = (list: El, rows: readonly El[]) => list.children.map((el) => el.classList.contains("day-line") ? el.textContent : rows.indexOf(el as El));
const follows = (rows: readonly El[]) => rows.map((el) => el.classList.contains("follow"));
const apart = (rows: readonly El[]) => rows.map((el) => el.classList.contains("apart"));
const marks = (rows: readonly El[]) => rows.map((el) => el.querySelectorAll(".msg-state").length);
/** Groups the rows and tells how many marks were made. */
function group(m: Modules, rows: readonly El[], shown?: Parameters<Modules["groupReplies"]>[2]): number {
	let made = 0;
	m.groupReplies(rows as unknown as Iterable<Element>, () => {
		made++;
		return Object.assign(doc.createElement("span"), { className: "msg-state" }) as unknown as HTMLElement;
	}, shown);
	return made;
}
const headings = (rows: readonly El[]) => rows.flatMap((el, at) => el.classList.contains("msg") && !el.classList.contains("mine") && !el.classList.contains("thinking-only") && !el.classList.contains("follow")
	? [`${at}@${el.querySelector(".msg-time")!.textContent.slice(3)}`] : []).join(" ");
const LETTERS = { m: "mine", n: "bot", a: "bot", c: "bot", s: "progress", t: "thinking", y: "system" } as const;
/** Rows as "a20 n21": what it is and its minute. a: an answer, c: a card, n: a notice, s: a step, t: the thinking, m: the user, y: the page; "+" is the next day. */
function script(text: string): El[] {
	return text.split(" ").map((word) => {
		const next = word.startsWith("+"), [letter, minute] = [word.at(next ? 1 : 0) as keyof typeof LETTERS, Number(word.slice(next ? 2 : 1))];
		const el = row(LETTERS[letter], DEC(next ? 30 : 29, 14, minute));
		if (letter === "a") el.dataset.refSeq = "";
		if (letter === "c") el.dataset.asks = "";
		return el;
	});
}
/** Where the headings stand (improvement 936), as "row@minute that shows". ChatRowsGuardTest of the app has the same cases. */
const HEADINGS: readonly (readonly [name: string, rows: string, headings: string])[] = [
	["the same minute", "a20 a20 n20 c20", "0@20"],
	["a new minute at an answer", "a20 a21 a21", "0@20 1@21"],
	["at a card", "a20 c21 c22", "0@20 1@21 2@22"],
	["at a notice", "a20 n21 a21", "0@20 1@21"],
	["at the answer behind a notice and its steps", "n40 s45 s50 a59", "0@40 3@59"],
	["three notices in three minutes", "n20 n21 n22", "0@20 1@21 2@22"],
	["steps alone", "a20 s21 s22", "0@20"],
	["a step between two rows of one minute", "a20 s21 a20", "0@20"],
	["an earlier minute is another one too", "a21 a20", "0@21 1@20"],
	["thinking counts for none", "a20 t21 a20 t21", "0@20"],
	["thinking before a new minute", "a20 t21 a21", "0@20 2@21"],
	["steps before the first words", "s20 s21 a21 a21", "2@21"],
	["a new day", "a20 +a20 +a20", "0@20 1@20"],
	["the user's message between", "a20 m20 a20 a21", "0@20 2@20 3@21"],
	["a line of the page between", "a20 y20 a20 a20", "0@20 2@20"],
	["older rows above", "a19 a20 n20 a21", "0@19 1@20 3@21"],
	["the same without them", "a20 n20 a21", "0@20 2@21"],
];
/** Runs a case as a device in another time zone. */
function inZone(zone: string, run: () => void): void {
	const before = process.env.TZ;
	process.env.TZ = zone;
	try {
		run();
	} finally {
		if (before === undefined) delete process.env.TZ;
		else process.env.TZ = before;
	}
}

const DEC = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "R01 today and yesterday are named, another day has its weekday, and a day of another year has its year", run(m) {
		const now = new Date(2026, 11, 29, 0, 30);
		const label = (at: Date) => m.dayLabel(at, now, "en-US", said);
		deepStrictEqual([label(new Date(2026, 11, 29, 0, 1)), label(new Date(2026, 11, 28, 23, 59)), label(new Date(2026, 11, 27, 12)), label(new Date(2025, 11, 29, 12))],
			["chat.today · December 29", "chat.yesterday · December 28", "Sunday, December 27", "Monday, December 29, 2025"]);
		strictEqual(m.dayLabel(new Date(2026, 11, 27, 12), now, "ko-KR", said), "12월 27일 일요일");
		// Yesterday of the first day of a month is a day of the month before.
		strictEqual(m.dayLabel(new Date(2026, 10, 30, 12), new Date(2026, 11, 1, 12), "en-US", said), "chat.yesterday · November 30");
	} },
	{ name: "R02 a line stands above the first row of each day, also over the end of a year, and a screen reader reads it as a heading", run(m) {
		const rows = [row("bot", new Date(2026, 11, 31, 23, 58)), row("mine", new Date(2026, 11, 31, 23, 59)), row("mine", new Date(2027, 0, 1, 0, 0)), row("bot", new Date(2027, 0, 1, 0, 1))];
		const list = listOf(...rows);
		days(m, list, new Date(2027, 0, 2, 9));
		deepStrictEqual(read(list, rows), ["Thursday, December 31, 2026", 0, 1, "chat.yesterday · January 1", 2, 3]);
		deepStrictEqual(list.querySelectorAll(".day-line").map((line) => [line.getAttribute("role"), line.getAttribute("aria-level")]), [["heading", "3"], ["heading", "3"]]);
	} },
	{ name: "R06 older rows of the same day take its line up with them: one line for each day, and the same element", run(m) {
		const rows = [row("bot", DEC(28, 9)), row("bot", DEC(29, 8))], list = listOf(...rows);
		days(m, list, DEC(29, 12));
		const before = list.querySelectorAll(".day-line");
		const all = [row("bot", DEC(27, 9)), row("bot", DEC(28, 7)), ...rows];
		list.insertBefore(all[1]!, list.children[0]!);
		list.insertBefore(all[0]!, list.children[0]!);
		days(m, list, DEC(29, 12));
		deepStrictEqual(read(list, all), ["Sunday, December 27", 0, "chat.yesterday · December 28", 1, 2, "chat.today · December 29", 3]);
		deepStrictEqual(list.querySelectorAll(".day-line").slice(1).map((line, at) => line === before[at]), [true, true]);
	} },
	{ name: "R07 after midnight Today reads Yesterday, and what is right is neither moved nor written again", run(m) {
		const rows = [row("bot", DEC(28, 9)), row("bot", DEC(29, 23, 59))], list = listOf(...rows);
		days(m, list, DEC(29, 23, 59));
		const moves = list.moves;
		days(m, list, DEC(29, 23, 59));
		strictEqual(list.moves, moves);
		days(m, list, DEC(30, 0));
		deepStrictEqual([read(list, rows), list.moves], [["Monday, December 28", 0, "chat.yesterday · December 29", 1], moves]);
	} },
	{ name: "R08 the day is the one of the device's time zone", run(m) {
		const times = ["2026-12-28T14:59:00.000Z", "2026-12-28T15:00:00.000Z", "2026-12-29T04:59:00.000Z", "2026-12-29T05:00:00.000Z"];
		const lines = (): unknown[] => {
			const rows = times.map((at) => row("bot", at)), list = listOf(...rows);
			days(m, list, new Date("2026-12-29T06:00:00.000Z"));
			return read(list, rows);
		};
		inZone("Asia/Seoul", () => deepStrictEqual(lines(), ["chat.yesterday · December 28", 0, "chat.today · December 29", 1, 2, 3]));
		inZone("America/New_York", () => deepStrictEqual(lines(), ["chat.yesterday · December 28", 0, 1, 2, "chat.today · December 29", 3]));
	} },
	{ name: "R09 a row that stands lower than its time says brings no earlier day back, and a line without rows goes away", run(m) {
		const rows = [row("bot", DEC(28, 9)), row("bot", DEC(29, 0, 1)), row("mine", DEC(28, 23, 50)), row("bot", DEC(29, 0, 2)), row("bot", "no time")], list = listOf(...rows);
		days(m, list, DEC(29, 12));
		deepStrictEqual(read(list, rows), ["chat.yesterday · December 28", 0, "chat.today · December 29", 1, 2, 3, 4]);
		for (const gone of [rows[1]!, rows[3]!]) gone.remove();
		days(m, list, DEC(29, 12));
		deepStrictEqual(read(list, rows), ["chat.yesterday · December 28", 0, 2, 4]);
	} },
	{ name: "R10 rows come into their order around the lines, and a row in its place is not touched", run(m) {
		const rows = [row("bot", DEC(28, 9)), row("bot", DEC(28, 10)), row("bot", DEC(29, 8)), row("bot", DEC(29, 9))], box = listOf(rows[0]!, rows[1]!, rows[2]!);
		days(m, box, DEC(29, 12));
		const moves = box.moves;
		m.placeRows(box as unknown as Element, rows.slice(0, 3) as unknown as Element[]);
		strictEqual(box.moves, moves);
		m.placeRows(box as unknown as Element, rows as unknown as Element[]);
		deepStrictEqual([read(box, rows), box.moves], [["chat.yesterday · December 28", 0, 1, "chat.today · December 29", 2, 3], moves + 1]);
		deepStrictEqual(m.rowsOf(box as unknown as Element), rows);
		const other = [rows[1]!, rows[0]!, rows[3]!, rows[2]!];
		m.placeRows(box as unknown as Element, other as unknown as Element[]);
		deepStrictEqual(m.rowsOf(box as unknown as Element), other);
		deepStrictEqual([m.sameDay(DEC(28, 0).toISOString(), DEC(28, 23, 59).toISOString()), m.sameDay(DEC(28, 23, 59).toISOString(), DEC(29, 0).toISOString())], [true, false]);
	} },
	{ name: "R03 the rows of one reply follow its first; the user's message and a line of the page each begin another", run(m) {
		const rows = [row("bot"), row("progress"), row("bot"), row("mine"), row("bot"), row("bot"), row("system"), row("bot"), row("bot")];
		listOf(...rows);
		group(m, rows);
		deepStrictEqual(follows(rows), [false, true, true, false, false, true, false, false, true]);
	} },
	{ name: "R11 a new day begins a new reply, whether the lines are among the given rows or not, and also with a step or the thinking first", run(m) {
		for (const first of ["bot", "progress", "thinking"] as const) for (const withLines of [true, false]) {
			const rows = [row("bot", DEC(28, 23, 59)), row("bot", DEC(28, 23, 59)), row(first, DEC(29, 0, 1)), row("bot", DEC(29, 0, 1)), row("bot", DEC(29, 0, 1), true)], list = listOf(...rows);
			days(m, list, DEC(29, 12));
			group(m, withLines ? list.children as El[] : rows);
			// A step carries no name: the first words behind it do.
			deepStrictEqual([follows(rows), marks(rows)], [[false, true, false, first === "bot", true], [0, 0, first === "bot" ? 1 : 0, first === "bot" ? 0 : 1, 0]], `${first} ${withLines}`);
		}
	} },
	{ name: "R04 a step before the first words hangs under no heading, and a row that shows only the thinking neither leads nor ends a reply", run(m) {
		const rows = [row("mine"), row("progress"), row("thinking"), row("bot"), row("thinking"), row("bot")];
		listOf(...rows);
		group(m, rows);
		deepStrictEqual(follows(rows), [false, false, false, false, false, true]);
	} },
	{ name: "R05 the first row's heading says once that the reply is answered, and the mark moves when rows come before it", run(m) {
		const rows = [row("bot"), row("progress"), row("bot", undefined, true), row("mine"), row("bot")], list = listOf(...rows);
		deepStrictEqual([group(m, rows), group(m, rows), marks(rows)], [1, 0, [1, 0, 0, 0, 0]]);
		// An older page of the history brings the true first row of the same reply.
		const older = row("bot"), all = [older, ...rows];
		list.insertBefore(older, rows[0]!);
		group(m, all);
		deepStrictEqual([marks(all), follows(all)], [[1, 0, 0, 0, 0, 0], [false, true, true, true, false, false]]);
		// Without its answer the reply loses the mark.
		delete rows[2]!.dataset.answered;
		group(m, all);
		deepStrictEqual(marks(all), [0, 0, 0, 0, 0, 0]);
	} },
	{ name: "R12 the line breaks behind every answer that can be referred to and every card, and a notice and a step go with the message behind them", run(m) {
		const rows = [row("bot"), row("progress"), whole(), whole(), row("bot"), whole(), whole("asks"), whole()];
		listOf(...rows);
		group(m, rows);
		deepStrictEqual([follows(rows), apart(rows)], [[false, true, true, true, true, true, true, true], [false, false, false, true, true, false, true, true]]);
		// The message behind them has not come yet: they are one piece, broken off from the message before. This list hides no step.
		for (const waiting of [[row("bot"), row("progress"), row("progress")], [row("progress"), row("progress"), row("bot")]]) {
			const open = [whole(), ...waiting];
			listOf(...open);
			group(m, open);
			deepStrictEqual(apart(open), [false, true, false, false]);
		}
	} },
	{ name: "R13 whatever is hidden between two messages, the first row that shows there has the gap and no other has one", run(m) {
		const between: readonly (readonly Kind[])[] = [[], ["progress"], ["progress", "progress", "progress"], ["thinking"], ["thinking", "progress", "progress"], ["progress", "thinking", "progress"],
			["progress", "progress", "thinking"], ["progress", "bot", "progress", "progress"], ["thinking", "bot"]];
		for (const kinds of between) for (const panel of [true, false]) for (const steps of [true, false]) {
			const rows = [whole(), ...kinds.map((kind) => row(kind)), whole()];
			listOf(...rows);
			group(m, rows, { panel, steps });
			// As style.css hides them.
			const seen = rows.filter((el, at) => el.classList.contains("progress") ? steps && (panel || !rows[at + 1]!.classList.contains("progress")) : panel || !el.classList.contains("thinking-only"));
			deepStrictEqual(apart(seen), seen.map((_, at) => at === 1), `${kinds.join(" ")} panel=${panel} steps=${steps}`);
		}
	} },
	{ name: "R14 there is no gap behind an answer that is still being written, nor under a heading of its own, and one that is not needed any more goes", run(m) {
		const rows = [row("bot"), row("bot"), whole(), row("mine"), row("bot"), row("bot"), whole(), row("system"), row("progress"), row("bot"), row("bot")];
		listOf(...rows);
		for (const steps of [true, false]) {
			group(m, rows, { steps });
			deepStrictEqual(apart(rows), rows.map(() => false), `steps=${steps}`);
		}
		const days2 = [whole(), whole()], list = listOf(...days2);
		group(m, days2);
		deepStrictEqual(apart(days2), [false, true]);
		days2[0]!.dataset.at = DEC(28, 23, 59).toISOString();
		days2[1]!.dataset.at = DEC(29, 0, 1).toISOString();
		days(m, list, DEC(29, 12));
		group(m, days2);
		deepStrictEqual([follows(days2), apart(days2)], [[false, false], [false, false]]);
	} },
	{ name: "R15 inside a reply words have a heading again where the time that shows has changed, whatever is hidden", run(m) {
		for (const [name, text, expected] of HEADINGS) for (const panel of [true, false]) for (const steps of [true, false]) {
			const rows = script(text), list = listOf(...rows);
			days(m, list, DEC(30, 15));
			group(m, rows, { panel, steps });
			strictEqual(headings(rows), expected, `${name}: ${text} panel=${panel} steps=${steps}`);
		}
	} },
	{ name: "R16 the line breaks behind each finished message and not at a heading inside a piece, and the steps before a heading hang on it", run(m) {
		for (const panel of [true, false]) for (const steps of [true, false]) {
			const rows = script("a20 n21 s21 n22 a22 s22 a23");
			listOf(...rows);
			group(m, rows, { panel, steps });
			deepStrictEqual(follows(rows), [false, false, true, false, true, true, false], `panel=${panel} steps=${steps}`);
			deepStrictEqual(apart(rows), [false, true, false, false, false, true, !steps], `panel=${panel} steps=${steps}`);
		}
	} },
	{ name: "R17 a heading goes and comes back with the rows above it", run(m) {
		const [older, notice, answer] = script("a20 n20 a21") as [El, El, El], list = listOf(notice, answer);
		const seen = (...rows: El[]) => { group(m, rows); return headings(rows); };
		strictEqual(seen(notice, answer), "0@20 1@21");
		list.insertBefore(older, notice);
		strictEqual(seen(older, notice, answer), "0@20 2@21");
		older.remove();
		strictEqual(seen(notice, answer), "0@20 1@21");
	} },
	{ name: "R18 the mark that a reply is answered stands once, at its first heading, however many headings the reply has", run(m) {
		const rows = script("a20 a21 a22 m22 a23"), list = listOf(...rows);
		rows[2]!.dataset.answered = "";
		deepStrictEqual([group(m, rows), group(m, rows), marks(rows), headings(rows)], [1, 0, [1, 0, 0, 0, 0], "0@20 1@21 2@22 4@23"]);
		// The true first row of the reply is loaded above: the mark goes there.
		const all = [...script("a19"), ...rows];
		list.insertBefore(all[0]!, rows[0]!);
		deepStrictEqual([group(m, all), marks(all), headings(all)], [1, [1, 0, 0, 0, 0, 0], "0@19 1@20 2@21 3@22 5@23"]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	"function dayOf(", "export function sameDay(", "export function dayLabel(", "export function drawDays(", "function dayLine(", "export function lineAbove(",
	"export function rowsOf(", "export function placeRows(", "export function groupReplies(",
].map((anchor) => ({ file: "web/rows.js", anchor }));

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	// A whole-line call or assignment is removed.
	{ name: "statement-drop", pattern: /^\s*(?:[\w.]+ = .*|[\w.]+\(.*\)|if \([^{}]*\) [\w.]+(?:\(.*\)| = .*));$/g, replace: () => "" },
];

export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "web/rows.js")) as Modules;
