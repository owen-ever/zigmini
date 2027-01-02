import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as ChatOrder from "../../web/chatorder.js";
import type * as Rows from "../../web/rows.js";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, FakeEl } from "../fixtures/tour-dom.ts";
import { appFunction } from "./settings-i18n-web.guards.ts";

// Improvement 901 (work b77fbcf2): the line with the date between the messages of two days in the main chat. The REAL functions of
// web/app.js draw the events, the older page and the waiting texts; the document, the clock and the parts no case looks at are
// stand-ins. The rules of the line itself are in rows-web.guards.ts.

export interface Modules {
	/** The text of web/app.js. */
	readonly app: string;
	readonly rows: typeof Rows;
	readonly chatorder: typeof ChatOrder;
}

export const load = async (_src: string, root: string): Promise<Modules> => ({
	app: readFileSync(join(root, "web/app.js"), "utf8"),
	rows: await import(join(root, "web/rows.js")),
	chatorder: await import(join(root, "web/chatorder.js")),
});

const LINE_PX = 40, ROW_PX = 100;

/** An element with a height: a line is lower than a row, and a box is as high as what it holds. */
export class El extends FakeEl {
	scrollTop = 0;
	clientHeight = 400;
	constructor(...made: ConstructorParameters<typeof FakeEl>) {
		super(...made);
		Object.defineProperty(this.style, "setProperty", { value: () => {} });
	}
	get height(): number {
		// As style.css has it for a chat whose steps are hidden.
		if (this.classList.contains("progress") && this.parent?.classList.contains("no-steps")) return 0;
		return this.classList.contains("day-line") ? LINE_PX : this.classList.contains("outbox") ? this.scrollHeight : ROW_PX;
	}
	get scrollHeight(): number { return (this.children as El[]).reduce((sum, child) => sum + child.height, 0); }
	get offsetTop(): number {
		const siblings = this.parent!.children as El[];
		return siblings.slice(0, siblings.indexOf(this)).reduce((sum, child) => sum + child.height, 0);
	}
	get childNodes(): El[] { return this.children as El[]; }
	/** The page only ever empties its list with it. */
	set innerHTML(_: "") { this.replaceChildren(); }
	appendChild(node: El): void { this.append(node); }
	prepend(...nodes: El[]): void { for (const node of nodes.reverse()) this.insertBefore(node, this.children[0] ?? null); }
	/** The selectors that start at this element and go from child to child. */
	override querySelectorAll(selector: string): FakeEl[] {
		if (!selector.startsWith(":scope")) return super.querySelectorAll(selector);
		const paths = selector.split(", ").map((path) => path.split(" > ").slice(1).reverse());
		return this.descendants().filter((node) => paths.some((path) => {
			let at: FakeEl | null = node;
			for (const step of path) {
				if (!at?.matches(step)) return false;
				at = at.parent;
			}
			return at === this;
		}));
	}
}
export class Doc extends FakeDocument {
	override createElement(tag: string): El { return new El(this, tag); }
}

const FUNCTIONS = ["make", "botRow", "messageRow", "out", "arrangeRows", "answeredMark", "systemLine", "textBlock", "ownText", "ensureLiveItem", "markHasText", "thinkingBlock",
	"renderProgress", "renderApproval", "renderEvent", "prependOlder", "myRows", "outboxAction", "outboxRow", "renderOutbox", "toggleDevPanel"];

/** Stands for every page part a case does not look at: any read or call of it is allowed and does nothing. */
const inert: unknown = new Proxy(function () {}, { get: (_, key) => key === Symbol.toPrimitive ? () => 0 : inert, set: () => true, apply: () => undefined });

type Event = { type: string; conv: string; ts: string; seq?: number; data: Record<string, unknown> };
type Waiting = { id: string; data: { text: string }; at: number; state: "sending" | "failed" };

/** The main chat at a time of the device's clock, which only the case moves. `more`: further functions of the page that the case runs, and what they use. */
export function chat(m: Modules, now: Date, more: { readonly functions: readonly string[]; readonly context: Record<string, unknown> } = { functions: [], context: {} }) {
	const doc = new Doc(), clock = { now: now.getTime() }, waiting: Waiting[] = [];
	class Clock extends Date {
		constructor(...given: [] | [string | number | Date]) { super(given.length === 0 ? clock.now : given[0]); }
		static override now(): number { return clock.now; }
	}
	const messages = doc.createElement("section"), frame = doc.createElement("div"), asked = { older: 0, more: 0, down: 0 };
	frame.className = "app dev-hidden";
	messages.append(Object.assign(doc.createElement("div"), { className: "outbox" }));
	const scroll = { pinned: false, place(top: number) { messages.scrollTop = top; }, shift() {}, toEnd() { messages.scrollTop = messages.scrollHeight; } };
	const noTimer = (): never => { throw new Error("the chat asked for a timer"); };
	const context: Record<string, unknown> = {
		...m.rows, ...m.chatorder, Date: Clock, document: doc, $: () => inert, els: { messages, app: frame, title: {}, thread: {} }, setTimeout: noTimer, setInterval: noTimer,
		state: { liveItems: new Map(), current: "main" }, hist: { newest: 0, oldest: 100, seen: new Set(), hasMore: false, loading: true },
		resolvedSeen: new Map(), progressEls: new Map(), cardRequests: new Map(), inbox: {},
		outbox: { entries: () => waiting }, outboxView: { box: messages.children[0], rows: new Map() }, OUTBOX_TAGS: {},
		scroll, loadOlder: () => { asked.older++; }, fillViewport: () => { asked.more++; }, scrollToBottom: () => { asked.down++; },
		uiLocale: () => "en-US", t: (key: string) => key, timeLabel: (ts: string) => new Date(ts).toTimeString().slice(0, 5), speaker: () => ({ name: "Zig" }), sentReferences: () => [],
		visibleOwnerText: (data: { text: string }) => data.text,
		referenceSource: (e: Event) => ({ seq: e.seq }), markReferenceable: (row: El, source: { seq: number }) => { row.dataset.refSeq = String(source.seq); },
		renderMessage: (el: El, text: string) => { el.textContent = text; el.dataset.raw = text; },
		...more.context,
	};
	const scope = new Proxy(context, {
		has: (own, key) => typeof key === "string" && (key in own || !(key in globalThis)),
		get: (own, key) => key === Symbol.unscopables ? undefined : key in own ? own[key as string] : inert,
	});
	const app = new Function("scope", `with (scope) { {
		let sink = null, sinkSkip = null, renderSeq = null, renderAt = null, liveOut = false;
		${[...FUNCTIONS, ...more.functions].map((name) => appFunction(m.app, name)).join("\n")}
		return { renderEvent, prependOlder, renderOutbox, systemLine, arrangeRows, myRows, toggleDevPanel, ${more.functions.join(", ")} };
	} }`)(scope) as { renderEvent(e: Event, fromHistory?: boolean): void; prependOlder(page: { hasMore: boolean; events: Event[] }): void; renderOutbox(): void; systemLine(text: string): void; arrangeRows(): void; myRows(): El[]; toggleDevPanel(): void };
	const shown = (el: El): string => el.classList.contains("day-line") ? `[${el.textContent}]` : el.classList.contains("msg") ? el.querySelectorAll(".msg-text, .approval").map((part) => part.textContent).join("") : el.textContent;
	return {
		clock, messages, app, waiting, scroll,
		/** The page around the list: "dev-hidden" while the event panel is closed. */
		frame,
		/** How often the page asked for older rows at once, asked whether the list is too short, and called the user down to something new. */
		asked,
		/** One event; then the page's observer of the list draws the waiting texts, as after every change of the list. */
		event(e: Event): void {
			app.renderEvent(e);
			app.renderOutbox();
		},
		/** The list from top to bottom, the waiting texts last: a line as its text in brackets, any other row as its own text. */
		read: (): string[] => (messages.children as El[]).flatMap((el) => el.classList.contains("outbox") ? el.children as El[] : [el]).map(shown),
		lines: (): FakeEl[] => messages.querySelectorAll(".day-line"),
		row: (text: string): El => messages.descendants().find((el) => (el.classList.contains("msg") || el.classList.contains("system")) && shown(el as El) === text) as El,
	};
}

const DEC = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);
const event = (type: string, seq: number, at: Date, data: Record<string, unknown>): Event => ({ type, conv: "main", seq, ts: at.toISOString(), data });
const mine = (seq: number, at: Date, text: string) => event("message.user", seq, at, { text });
const answer = (seq: number, at: Date, text: string) => event("message.final", seq, at, { itemId: `item-${seq}`, text });
const TODAY = "[chat.today · December 29]", YESTERDAY = "[chat.yesterday · December 28]";

/** What can come first on a day, as the event that brings it and how the row reads. */
const FIRST: Readonly<Record<string, readonly [Event, string]>> = {
	"the user's message": [mine(20, DEC(29, 0, 1), "hello"), "hello"],
	"an answer": [answer(20, DEC(29, 0, 1), "hello"), "hello"],
	"a notice before the work": [event("message.precomment", 20, DEC(29, 0, 1), { text: "looking" }), "looking"],
	"a line of the gateway": [event("notice", 20, DEC(29, 0, 1), { message: "updated" }), "chat.notice"],
	"a question": [event("action.request", 20, DEC(29, 0, 1), { actionId: "a", createdAt: DEC(29, 0, 1).getTime() }), ""],
	"a step": [event("progress.update", 20, DEC(29, 0, 1), { itemId: "s", kind: "bash", status: "completed", summary: "ls" }), "bash · completedls"],
	"an answer that is being written": [{ ...event("message.delta", 0, DEC(29, 0, 1), { itemId: "i", delta: "hel" }), seq: undefined }, "hel"],
	"the thinking": [{ ...event("thinking.delta", 0, DEC(29, 0, 1), { itemId: "i", delta: "hm" }), seq: undefined }, ""],
};

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "D01 whatever comes first on a day, its line stands right above it", run(m) {
		for (const [kind, [first, text]] of Object.entries(FIRST)) {
			const c = chat(m, DEC(29, 0, 1));
			c.event(answer(10, DEC(28, 23, 59), "good night"));
			c.event(first);
			c.event(answer(30, DEC(29, 0, 2), "and more"));
			const read = c.read();
			deepStrictEqual(read.slice(0, 4), [YESTERDAY, "good night", TODAY, first.seq === undefined ? "and more" : text], kind);
			deepStrictEqual([read.length, c.lines().length], [5, 2], kind);
		}
	} },
	{ name: "D02 older messages of the same day take its line up with them, and what the user reads stays where it is", run(m) {
		const c = chat(m, DEC(29, 12));
		for (const e of [mine(100, DEC(28, 20), "evening"), answer(101, DEC(28, 21), "yes"), mine(102, DEC(29, 9), "morning")]) c.event(e);
		c.messages.scrollTop = 25;
		const seen = () => ["evening", "yes", "morning"].map((text) => c.row(text).offsetTop - c.messages.scrollTop);
		const before = seen();
		c.app.prependOlder({ hasMore: false, events: [mine(97, DEC(27, 10), "older day"), mine(98, DEC(28, 8), "same day"), answer(99, DEC(28, 9), "also")] });
		deepStrictEqual(c.read(), ["[Sunday, December 27]", "older day", YESTERDAY, "same day", "also", "evening", "yes", TODAY, "morning"]);
		// The line stood above "evening", and went up by its height with the rows that came.
		deepStrictEqual([seen(), c.app.myRows().length], [before, 4]);
	} },
	{ name: "D03 the page is open over midnight: the next message brings the new day, Today turns into Yesterday, and nobody set a timer", run(m) {
		const c = chat(m, DEC(28, 23, 59));
		c.event(mine(10, DEC(28, 23, 59), "late"));
		deepStrictEqual(c.read(), ["[chat.today · December 28]", "late"]);
		c.clock.now = DEC(29, 0, 1).getTime();
		c.event(answer(11, DEC(29, 0, 1), "still here"));
		deepStrictEqual(c.read(), [YESTERDAY, "late", TODAY, "still here"]);
		// The page also asks for it alone, when the user comes back to it.
		c.clock.now = DEC(30, 8).getTime();
		c.app.arrangeRows();
		deepStrictEqual(c.read(), ["[Monday, December 28]", "late", "[chat.yesterday · December 29]", "still here"]);
	} },
	{ name: "D04 a text that waits to be sent begins a day like any other, and an old one brings no earlier day back", run(m) {
		const c = chat(m, DEC(29, 0, 5));
		c.event(answer(10, DEC(28, 23, 50), "good night"));
		c.waiting.push({ id: "a", data: { text: "one" }, at: DEC(28, 23, 59).getTime(), state: "failed" }, { id: "b", data: { text: "two" }, at: DEC(29, 0, 5).getTime(), state: "sending" });
		c.app.renderOutbox();
		deepStrictEqual(c.read(), [YESTERDAY, "good night", "one", TODAY, "two"]);
		const kept = [c.row("one"), c.row("two")];
		// The gateway stored the second one: it stands above the one that waits, and the line goes with it.
		c.waiting.pop();
		c.event(mine(11, DEC(29, 0, 5), "two"));
		c.app.renderOutbox();
		deepStrictEqual(c.read(), [YESTERDAY, "good night", TODAY, "two", "one"]);
		strictEqual(c.row("one"), kept[0]);
		// An answer that is being written stands above the text that waits, and so does the line.
		const live = chat(m, DEC(29, 0, 5));
		live.event(answer(10, DEC(28, 23, 50), "good night"));
		live.waiting.push({ id: "b", data: { text: "two" }, at: DEC(29, 0, 5).getTime(), state: "sending" });
		live.app.renderOutbox();
		live.event({ ...event("message.delta", 0, DEC(29, 0, 6), { itemId: "i", delta: "hel" }), seq: undefined });
		deepStrictEqual(live.read(), [YESTERDAY, "good night", TODAY, "hel", "two"]);
		// The waiting text alone goes, with the line that only it had.
		const other = chat(m, DEC(29, 0, 5));
		other.waiting.push({ id: "b", data: { text: "two" }, at: DEC(29, 0, 5).getTime(), state: "sending" });
		other.app.renderOutbox();
		deepStrictEqual(other.read(), [TODAY, "two"]);
		other.waiting.pop();
		other.app.renderOutbox();
		deepStrictEqual(other.read(), []);
	} },
	{ name: "D07 a text that waits is the user's own row, is drawn anew when its state changes and goes alone, and a chat at its end goes on below a new line", run(m) {
		const c = chat(m, DEC(29, 0, 5));
		const waits = (id: string, text: string): Waiting => ({ id, data: { text }, at: DEC(29, 0, 5).getTime(), state: "sending" });
		c.event(answer(10, DEC(28, 23, 50), "good night"));
		c.scroll.pinned = true;
		c.waiting.push(waits("a", "one"), waits("b", "two"), waits("c", "three"));
		c.app.renderOutbox();
		deepStrictEqual([c.read(), c.messages.scrollTop], [[YESTERDAY, "good night", TODAY, "one", "two", "three"], c.messages.scrollHeight]);
		const drawn = ["one", "two", "three"].map(c.row);
		deepStrictEqual(c.app.myRows(), drawn);
		// Whoever reads further up is left there.
		c.scroll.pinned = false;
		c.messages.scrollTop = 5;
		c.waiting.splice(1, 1);
		c.waiting[0] = { ...c.waiting[0]!, state: "failed" };
		c.app.renderOutbox();
		deepStrictEqual([c.read(), c.messages.scrollTop], [[YESTERDAY, "good night", TODAY, "one", "three"], 5]);
		deepStrictEqual([c.row("one") === drawn[0], c.row("one").classList.contains("undelivered"), c.row("three") === drawn[2]], [false, true, true]);
	} },
	{ name: "D05 a new day begins a new reply with the name and the time, and the thinking keeps its line when it turns into an answer", run(m) {
		const c = chat(m, DEC(29, 0, 3));
		c.event(event("message.precomment", 10, DEC(28, 23, 58), { text: "looking" }));
		c.event(answer(11, DEC(28, 23, 58), "first"));
		const live = (type: string, delta: string): void => c.event({ ...event(type, 0, DEC(29, 0, 1), { itemId: "i", delta }), seq: undefined });
		live("thinking.delta", "hm");
		const [, line] = c.lines();
		live("message.delta", "second");
		c.event(answer(13, DEC(29, 0, 2), "third"));
		// The answer that is still being written stands last, under the one of another minute, so it has a heading of its own (improvement 936).
		deepStrictEqual(["looking", "first", "second", "third"].map((text) => c.row(text).classList.contains("follow")), [false, true, false, false]);
		deepStrictEqual([c.read(), c.lines()[1] === line], [[YESTERDAY, "looking", "first", TODAY, "third", "second"], true]);
	} },
	{ name: "D06 a late event goes above the line of the next day, and a line that only this page wrote has no time and begins no day", run(m) {
		const c = chat(m, DEC(29, 0, 5));
		c.event(answer(10, DEC(28, 23, 50), "good night"));
		c.event(mine(12, DEC(29, 0, 1), "morning"));
		c.event(answer(11, DEC(28, 23, 59), "late"));
		deepStrictEqual(c.read(), [YESTERDAY, "good night", "late", TODAY, "morning"]);
		c.clock.now = DEC(30, 0, 1).getTime();
		c.app.systemLine("no microphone");
		ok(!("at" in c.row("no microphone").dataset) && c.row("no microphone").dataset.at === undefined);
		deepStrictEqual(c.lines().length, 2);
	} },
	{ name: "D08 the line at the left breaks as soon as the next row is there, also behind a card that comes while an answer is written, and by the rows that show now", run(m) {
		const c = chat(m, DEC(29, 12)), at = DEC(29, 11);
		const live = (type: string, delta: string): void => c.event({ ...event(type, 0, at, { itemId: "i", delta }), seq: undefined });
		const step = (seq: number): void => c.event(event("progress.update", seq, at, { itemId: `step-${seq}`, kind: "bash", status: "completed", summary: "ls" }));
		const apart = (): boolean[] => (c.messages.children as El[]).filter((el) => el.matches(".msg, .progress")).map((el) => el.classList.contains("apart"));
		c.event(event("message.precomment", 10, at, { text: "looking" }));
		c.event(answer(11, at, "first"));
		deepStrictEqual(apart(), [false, false]);
		live("thinking.delta", "hm");
		live("message.delta", "sec");
		deepStrictEqual(apart(), [false, false, true]);
		// The answer that is being written stays last. Without the event panel only the newer one of two steps shows.
		step(12);
		deepStrictEqual(apart(), [false, false, true, false]);
		step(13);
		deepStrictEqual(apart(), [false, false, true, true, false]);
		c.app.toggleDevPanel();
		deepStrictEqual(apart(), [false, false, true, false, false]);
		c.app.toggleDevPanel();
		deepStrictEqual(apart(), [false, false, true, true, false]);
		c.event(event("action.request", 14, at, { actionId: "a", createdAt: at.getTime() }));
		deepStrictEqual(apart(), [false, false, true, true, false, true]);
		c.event(event("message.final", 15, at, { itemId: "i", text: "second" }));
		deepStrictEqual(apart(), [false, false, true, true, false, true]);
		// The list hides every step.
		c.messages.classList.add("no-steps");
		c.app.arrangeRows();
		deepStrictEqual(apart(), [false, false, true, true, true, true]);
	} },
	{ name: "D10 an answer that ends in another minute than it began keeps its time, so no heading comes or goes with its end (improvement 936)", run(m) {
		const c = chat(m, DEC(29, 19)), at = (minute: number, second: number) => new Date(2026, 11, 29, 18, minute, second);
		const live = (second: number, delta: string): void => c.event({ ...event("message.delta", 0, at(40, second), { itemId: "i", delta }), seq: undefined });
		const heads = () => (c.messages.children as El[]).filter((el) => el.matches(".msg:not(.follow)")).map((el) => el.querySelector(".msg-time")!.textContent);
		for (const [minute, expected] of [[40, ["18:40"]], [39, ["18:39", "18:40"]]] as const) {
			for (const row of [...c.messages.children]) row.remove();
			c.event(event("message.precomment", minute, at(minute, 50), { text: "looking" }));
			live(58, "so ");
			live(59, "far");
			deepStrictEqual(heads(), expected);
			c.event(event("message.final", minute + 10, at(41, 20), { itemId: "i", text: "so far so good" }));
			deepStrictEqual(heads(), expected);
		}
	} },
	{ name: "D09 a day whose only rows are steps that the user hides has no line, and gets it back with them", run(m) {
		const c = chat(m, DEC(29, 12)), lines: number[] = [];
		c.event(answer(10, DEC(28, 9), "morning"));
		c.event(event("progress.update", 11, DEC(29, 8), { itemId: "s", kind: "bash", status: "completed", summary: "ls" }));
		lines.push(c.lines().length);
		for (const hide of [true, false]) {
			c.messages.classList.toggle("no-steps", hide);
			c.app.arrangeRows();
			lines.push(c.lines().length);
		}
		deepStrictEqual(lines, [2, 1, 2]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: "function out(node) {" },
	{ file: "web/app.js", anchor: "function arrangeRows() {" },
	{ file: "web/app.js", anchor: "\tbody.parentElement.dataset.asks = \"\";", lines: 3 },
	{ file: "web/app.js", anchor: "body = messageRow({ who: nickname, bot: false, ts: new Date(at).toISOString()", lines: 1 },
	{ file: "web/app.js", anchor: "for (const [id, row] of rows) {", lines: 19 },
	{ file: "web/app.js", anchor: "\trenderAt = e.ts ?? null;", lines: 1 },
	{ file: "web/app.js", anchor: "\trenderAt = null;", lines: 1 },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	// A whole-line call or assignment is removed.
	{ name: "statement-drop", pattern: /^\s*(?:[\w.]+ = .*|[\w.]+\(.*\)|if \([^{}]*\) [\w.]+(?:\(.*\)| \?\?= .*));$/g, replace: () => "" },
];
