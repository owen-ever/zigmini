import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as FollowModule from "../../web/follow.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bugs 894 (work 52664c6d) and 895 (work 5417268e): the chat follows its end unless a button or the user took it away from there
// (web/follow.js).

/** `app`: the text of web/app.js. */
export type Modules = typeof FollowModule & { readonly app: string };

/** A list of 1000 with 400 in view, so its end is at 600. A smooth move takes no step by itself: the test takes them. */
class List {
	private top = 600;
	scrollHeight = 1000;
	clientHeight = 400;
	clientWidth = 300;
	readonly asked: unknown[] = [];
	readonly hands = new Map<string, unknown>();
	private readonly listeners = new Map<string, ((event: { timeStamp: number }) => void)[]>();
	get scrollTop() { return this.top; }
	/** As in a browser, the list stops at its two ends. */
	set scrollTop(to: number) { this.top = Math.min(Math.max(to, 0), this.scrollHeight - this.clientHeight); }
	addEventListener(type: string, fn: (event: { timeStamp: number }) => void, options?: unknown) {
		this.listeners.set(type, [...this.listeners.get(type) ?? [], fn]);
		if (options) this.hands.set(type, options);
	}
	fire(type: string, timeStamp = 0) { for (const fn of this.listeners.get(type) ?? []) fn({ timeStamp }); }
	scrollTo(to: unknown) { this.asked.push(to); }
	getBoundingClientRect() { return { top: 100 }; }
	step(to: number, at = 0) { this.scrollTop = to; this.fire("scroll", at); }
	/** What the page does when a piece of an answer comes. */
	grow(by: number, pinned: boolean) { this.scrollHeight += by; if (pinned) this.step(this.scrollHeight - this.clientHeight); }
}

const start = (m: Modules) => { const list = new List(); return { list, follow: m.createFollow(list as unknown as HTMLElement, 40) }; };
const smooth = (top: number) => ({ top, behavior: "smooth" });

/** A list over rows of these heights. `keep` gives some of them another one, as the page does when it hides rows (0) or shows them again. */
function stack(m: Modules, ...heights: number[]) {
	const { list, follow } = start(m);
	const sum = (rows: readonly number[]) => rows.reduce((all, height) => all + height, 0);
	const rows = heights.map((_, at) => ({ getBoundingClientRect() {
		const top = 100 - list.scrollTop + sum(heights.slice(0, at));
		return { top, bottom: top + heights[at]!, height: heights[at]! };
	} })) as unknown as Element[];
	list.scrollHeight = sum(heights);
	return { list, follow, keep: (to: Readonly<Record<number, number>>) => follow.keep(rows, () => {
		for (const [at, height] of Object.entries(to)) heights[Number(at)] = height;
		list.scrollHeight = sum(heights);
	}) };
}

/** The source from the first `start` up to the next `end` after it; both must exist. */
function between(source: string, start: string, end: string): string {
	const from = source.indexOf(start), to = source.indexOf(end, from + start.length);
	if (from < 0 || to < 0) throw new Error(`not in web/app.js: ${start} ... ${end}`);
	return source.slice(from, to);
}

interface Button { readonly disabled: boolean; readonly title: string; readonly unread: boolean; onclick(): void; ondblclick(): void }

/** The page's own scroll lines and button handlers over a list with the user's rows at 108 and 508. `older` counts how often it asked for older rows. `dayAt`: where the line of a day stands above the second one. */
function buttons(m: Modules, dayAt?: number) {
	let older = 0;
	const { app } = m;
	const list = Object.assign(new List(), { querySelectorAll: () => [{ offsetTop: 108 }, { offsetTop: 508, line: dayAt === undefined ? null : { offsetTop: dayAt } }] });
	const control = () => { const node = { disabled: false, title: "", unread: false, classList: { toggle(_: string, on: boolean) { node.unread = on; } } }; return node; };
	const nodes: Record<string, unknown> = { "nav-prev": control(), "nav-next": control() };
	let resized = () => {};
	const page = new Function("createFollow", "els", "$", "t", "loadOlder", "lineAbove", "ResizeObserver", `${between(app, "const SCROLL_EDGE_PX", "// Bug 717: the texts")}
${between(app, "function rowTop(", "/** `icon`:")}
return { nav, piece: () => scrollToBottom(), own: () => scrollToBottom(true) };`)(
		m.createFollow, { messages: list }, (id: string) => nodes[id], (key: string) => key, () => { older++; }, (row: { line?: unknown }) => row.line ?? null, class { constructor(run: () => void) { resized = run; } observe() {} },
	) as { nav: { prev: Button; next: Button }; piece(): void; own(): void };
	/** A piece of an answer: the list is longer, then the page asks whether to follow. */
	return {
		list, nav: page.nav, older: () => older,
		piece() { list.scrollHeight += 100; page.piece(); },
		/** The user's own text is drawn. */
		own() { list.scrollHeight += 100; page.own(); },
		/** The room under the last row gets higher, as for the button to the bookmark: the page hears of it, and the list itself is as high as before. */
		room(more: number) {
			list.scrollHeight += more;
			resized();
		},
		/** The list gets another height: it stops at its new end, the page hears of the height, and then of the step. */
		resize(height: number) {
			const at = list.scrollTop;
			list.clientHeight = height;
			list.scrollTop = at;
			resized();
			list.fire("scroll");
		},
	};
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "F01 a list starts pinned with nothing unread, lets go with a step up inside the slack, and is pinned again by a step down into the slack", run(m) {
		const { list, follow } = start(m);
		deepStrictEqual([follow.pinned, follow.unread], [true, false]);
		deepStrictEqual([599, 0, 559, 560, 558, 600].map((top) => { list.step(top); return follow.pinned; }), [false, false, false, true, false, true]);
	} },
	{ name: "F02 a move up from the end is not pinned from its first step on, and its end does not pin it again, however near the end it is", run(m) {
		const { list, follow } = start(m);
		follow.moveTo(580);
		deepStrictEqual([list.asked, follow.pinned], [[smooth(580)], false]);
		list.step(595);
		strictEqual(follow.pinned, false);
		list.grow(50, follow.pinned);
		strictEqual(list.scrollTop, 595);
		list.step(580);
		strictEqual(follow.pinned, false);
		// After the move the user's own scrolling decides again.
		list.step(640);
		strictEqual(follow.pinned, true);
	} },
	{ name: "F26 a move up by a single pixel lets go as well", run(m) {
		const { list, follow } = start(m);
		follow.moveTo(599);
		deepStrictEqual([list.asked, follow.pinned], [[smooth(599)], false]);
	} },
	{ name: "F03 the last steps at the goal are still the move's; the first step that leaves it again is somebody else's and decides", run(m) {
		const { list, follow } = start(m);
		follow.moveTo(580);
		for (const top of [590, 580.9, 580.4, 580]) {
			list.step(top);
			strictEqual(follow.pinned, false);
		}
		list.step(590);
		strictEqual(follow.pinned, true);
	} },
	{ name: "F04 a move down to the end is pinned from the press: a piece on the way takes the list to the new end, and the next one too", run(m) {
		const { list, follow } = start(m);
		list.step(0);
		follow.moveTo(1000);
		deepStrictEqual([list.asked, follow.pinned], [[smooth(600)], true]);
		list.step(100);
		strictEqual(follow.pinned, true);
		list.grow(300, follow.pinned);
		strictEqual(list.scrollTop, 900);
		// The move is over: scrolling away is the user's.
		list.step(700);
		strictEqual(follow.pinned, false);
	} },
	{ name: "F05 a move down to a row is pinned only when the row stands within the slack of the end", run(m) {
		for (const [top, pinned] of [[560, true], [559, false]] as const) {
			const { list, follow } = start(m);
			list.step(0);
			follow.moveTo(top);
			strictEqual(follow.pinned, pinned);
			list.step(top);
			strictEqual(follow.pinned, pinned);
		}
	} },
	{ name: "F06 the user's hand on the list ends the move, and where it stands decides; without a move a hand changes nothing", run(m) {
		for (const hand of ["wheel", "touchstart", "pointerdown", "keydown"]) {
			const { list, follow } = start(m);
			deepStrictEqual(list.hands.get(hand), { passive: true });
			follow.moveTo(0);
			list.step(300);
			list.fire(hand);
			strictEqual(follow.pinned, false);
			list.step(600);
			strictEqual(follow.pinned, true);
			list.step(0);
			follow.moveTo(600);
			list.step(100);
			list.fire(hand);
			strictEqual(follow.pinned, false);
			list.step(600);
			follow.pinned = false;
			list.fire(hand);
			strictEqual(follow.pinned, false);
		}
	} },
	{ name: "F07 a pin the page sets itself ends the move", run(m) {
		const { list, follow } = start(m);
		follow.moveTo(0);
		follow.pinned = true;
		strictEqual(follow.pinned, true);
		list.step(300);
		strictEqual(follow.pinned, false);
	} },
	{ name: "F08 older rows above take the move along to the same row; a list that has arrived stays, and without a move nothing moves", run(m) {
		const { list, follow } = start(m);
		follow.shift(500);
		deepStrictEqual(list.asked, []);
		follow.moveTo(580);
		list.step(590);
		list.scrollHeight += 500;
		list.scrollTop += 500;
		follow.shift(500);
		deepStrictEqual(list.asked, [smooth(580), smooth(1080)]);
		list.step(1080);
		list.scrollHeight += 500;
		list.scrollTop += 500;
		follow.shift(500);
		list.step(1580);
		deepStrictEqual([list.asked.length, follow.pinned], [2, false]);
	} },
	{ name: "F09 a move stays inside the list, and one that would not move decides at once", run(m) {
		const { list, follow } = start(m);
		follow.moveTo(-8);
		follow.moveTo(5000);
		deepStrictEqual([list.asked, follow.pinned], [[smooth(0)], true]);
		list.step(599);
		follow.pinned = false;
		follow.moveTo(600);
		deepStrictEqual([list.asked.length, follow.pinned], [2, true]);
		list.step(0);
		follow.pinned = true;
		follow.moveTo(0.5);
		deepStrictEqual([list.asked.length, follow.pinned], [2, false]);
	} },
	{ name: "F10 the list has arrived within a pixel of the goal, not before: up and down", run(m) {
		for (const [from, goal, near, there, away] of [[600, 200, 201, 200.9, 600], [0, 580, 579, 579.1, 0]] as const) {
			for (const [at, arrived] of [[near, false], [there, true]] as const) {
				const { list, follow } = start(m);
				list.step(from);
				follow.moveTo(goal);
				const decided = follow.pinned;
				list.step(at);
				list.step(away);
				strictEqual(follow.pinned, arrived ? !decided : decided);
			}
		}
	} },
	{ name: "F11 a hand on a list that has arrived leaves the decision of the move, and the next step is the user's", run(m) {
		const { list, follow } = start(m);
		follow.moveTo(580);
		list.step(580);
		list.fire("pointerdown");
		strictEqual(follow.pinned, false);
		list.step(581);
		strictEqual(follow.pinned, true);
	} },
	{ name: "F12 a slow scroll up leaves the end while pieces come, from the first step on", run(m) {
		const { list, follow } = start(m);
		for (let i = 1; i <= 4; i++) {
			list.step(list.scrollTop - 3);
			list.scrollHeight += 24;
			if (follow.pinned) follow.toEnd();
		}
		deepStrictEqual([list.scrollTop, follow.pinned], [588, false]);
	} },
	{ name: "F13 a piece the page put the list to its end for does not hide the step up that comes with it", run(m) {
		const { list, follow } = start(m);
		list.scrollHeight += 50;
		follow.toEnd();
		strictEqual(list.scrollTop, 650);
		// Higher than the last step, and yet a step up from where the page put it.
		list.step(647);
		strictEqual(follow.pinned, false);
	} },
	{ name: "F14 steps of less than a pixel are the browser's rounding, and as a slow scroll they add up", run(m) {
		const { list, follow } = start(m);
		list.step(599.1);
		strictEqual(follow.pinned, true);
		list.step(599);
		strictEqual(follow.pinned, false);
		list.step(560.5);
		list.step(561.4);
		strictEqual(follow.pinned, false);
		list.step(561.5);
		strictEqual(follow.pinned, true);
	} },
	{ name: "F15 what moves a list that nobody scrolls leaves it as it was: shorter text, another height, rows that come in above", run(m) {
		// Shorter by 100 and then longer by 30, before the page hears of either; the list stands 30 above its end.
		const shorter = start(m);
		shorter.list.scrollHeight = 930;
		shorter.list.step(500);
		strictEqual(shorter.follow.pinned, true);
		// The text is longer and the window higher: the browser keeps the text in place, 30 above the end.
		for (const height of [500, 390]) {
			const window = start(m);
			window.list.scrollHeight = 1010;
			window.list.clientHeight = height;
			window.list.step(1010 - height - 30);
			strictEqual(window.follow.pinned, true);
		}
		// Let go 20 above the end. Rows above push it down by as much as they are high, which is no step towards the end.
		const older = start(m);
		older.list.step(580);
		older.list.scrollHeight += 200;
		older.list.step(780);
		strictEqual(older.follow.pinned, false);
		// Let go 100 above the end. Shorter text brings the end near, and a step of less than a pixel is none.
		const near = start(m);
		near.list.step(500);
		near.list.scrollHeight = 930;
		near.list.step(500.5);
		strictEqual(near.follow.pinned, false);
		// Text that only grows, or stays as long, hides no step up.
		const grown = start(m);
		grown.list.scrollHeight += 200;
		grown.list.step(597);
		strictEqual(grown.follow.pinned, false);
	} },
	{ name: "F16 a list at its very end follows, whatever took it there", run(m) {
		const { list, follow } = start(m);
		list.step(300);
		list.scrollHeight = 650;
		list.step(250);
		strictEqual(follow.pinned, true);
	} },
	{ name: "F17 the page puts the list to a place or to its end, and whether it follows stays as it was", run(m) {
		const { list, follow } = start(m);
		follow.place(200);
		deepStrictEqual([list.scrollTop, follow.pinned], [200, true]);
		list.fire("scroll");
		strictEqual(follow.pinned, true);
		follow.pinned = false;
		follow.toEnd();
		deepStrictEqual([list.scrollTop, follow.pinned], [600, false]);
		// The next step is measured from there.
		follow.pinned = true;
		follow.place(300);
		list.step(299);
		strictEqual(follow.pinned, false);
	} },
	{ name: "F18 a move up that the user's hand stops inside the slack stays let go, and a move down stopped there follows", run(m) {
		for (const [from, goal, at, pinned] of [[600, 0, 595, false], [0, 600, 560, true], [0, 600, 559, false]] as const) {
			const { list, follow } = start(m);
			list.step(from);
			follow.moveTo(goal);
			list.step(at);
			list.fire("wheel");
			strictEqual(follow.pinned, pinned);
		}
	} },
	{ name: "F24 on a busy page the user scrolls to the end that is on the screen while more has come: that is the end, for one scroll and not for an old one", run(m) {
		// The end was at 600 when the list took its step before. Since then 100 came.
		for (const [to, later, pinned] of [[600, 399, true], [601.9, 399, true], [598.1, 399, true], [602, 399, false], [598, 399, false], [600, 400, false]] as const) {
			const { list, follow } = start(m);
			list.step(500, 1000);
			list.scrollHeight += 100;
			list.step(to, 1000 + later);
			strictEqual(follow.pinned, pinned, `${to} after ${later} ms`);
		}
		// Where the page put the list is no step of a scroll.
		const { list, follow } = start(m);
		follow.pinned = false;
		follow.place(500);
		list.scrollHeight += 100;
		list.step(600, 10);
		strictEqual(follow.pinned, false);
	} },
	{ name: "F19 the button to the message before leaves the end of a chat whose answer still comes, and the pieces do not pull it back", run(m) {
		const { list, nav, piece } = buttons(m);
		nav.prev.onclick();
		deepStrictEqual(list.asked, [{ top: 500, behavior: "smooth" }]);
		for (const top of [598, 580, 540]) {
			list.step(top);
			piece();
			strictEqual(list.scrollTop, top);
		}
		list.step(500);
		piece();
		strictEqual(list.scrollTop, 500);
	} },
	{ name: "F20 the button down goes to the next message, and from the last one, or with a double click, to the end, where the chat follows again", run(m) {
		for (const press of ["onclick", "ondblclick"] as const) {
			const { list, nav, piece } = buttons(m);
			list.step(press === "onclick" ? 500 : 0);
			nav.next[press]();
			deepStrictEqual(list.asked, [{ top: 600, behavior: "smooth" }]);
			list.step(550);
			piece();
			strictEqual(list.scrollTop, 700);
			piece();
			strictEqual(list.scrollTop, 800);
		}
		const { list, nav } = buttons(m);
		list.step(0);
		nav.next.onclick();
		deepStrictEqual(list.asked, [{ top: 100, behavior: "smooth" }]);
	} },
	{ name: "F21 bug 895: the chat lets go with the first step the user scrolls up, however slowly, and follows again once the user is back near its end", run(m) {
		const { list, nav, piece } = buttons(m);
		for (let up = 1; up <= 5; up++) {
			list.step(600 - 3 * up);
			piece();
			strictEqual(list.scrollTop, 600 - 3 * up);
		}
		// Five pieces of 100 came: the end is at 1100, and the button says that something new is there.
		deepStrictEqual([nav.next.disabled, nav.next.unread, nav.next.title], [false, true, "chat.nav.unread"]);
		list.step(1059);
		piece();
		strictEqual(list.scrollTop, 1059);
		list.step(1160);
		deepStrictEqual([nav.next.unread, nav.next.title], [false, "chat.nav.next"]);
		piece();
		strictEqual(list.scrollTop, 1300);
	} },
	{ name: "F25 a text the user sends takes the chat to its end from wherever it is read, and what comes next is followed", run(m) {
		const { list, own, piece } = buttons(m);
		list.step(100);
		own();
		strictEqual(list.scrollTop, 700);
		piece();
		strictEqual(list.scrollTop, 800);
	} },
	{ name: "F23 a button is off where it leads nowhere, and older rows are asked for near the start of the list alone", run(m) {
		const { list, nav, older } = buttons(m);
		const seen = [0, 4, 5, 399, 400, 595, 596, 600].map((top) => { const before = older(); list.step(top); return [nav.prev.disabled, nav.next.disabled, older() - before]; });
		deepStrictEqual(seen, [[true, false, 1], [true, false, 1], [false, false, 1], [false, false, 1], [false, false, 0], [false, false, 0], [false, true, 0], [false, true, 0]]);
		// The user's rows are at 100 and 500: a button goes past the one the list stands at.
		const goals = ([[100, "next"], [504, "prev"], [505, "prev"], [96, "next"], [95, "next"], [95, "prev"]] as const).map(([top, way]) => { list.step(top); nav[way].onclick(); return (list.asked.at(-1) as { top: number }).top; });
		deepStrictEqual(goals, [500, 100, 500, 500, 100, 0]);
	} },
	{ name: "F26 improvement 901: a button stops at the line of the day above a message, so the date is in view, and goes on from there", run(m) {
		const { list, nav } = buttons(m, 468);
		const goals = ([[100, "next"], [600, "prev"], [460, "prev"], [460, "next"]] as const).map(([top, way]) => { list.step(top); nav[way].onclick(); return (list.asked.at(-1) as { top: number }).top; });
		deepStrictEqual(goals, [460, 460, 100, 600]);
	} },
	{ name: "F27 rows that are hidden, and the heading that one gets for it, leave the lower edge of the first row that is still there where it was", run(m) {
		const { list, follow, keep } = stack(m, 200, 50, 50, 300, 50, 600);
		// The list begins 30 into the first of the two rows that go.
		list.step(230);
		keep({ 1: 0, 2: 0, 3: 324, 4: 0 });
		deepStrictEqual([list.scrollTop, follow.pinned], [230 - 100 + 24, false]);
		// 46 of the row above can be read now, so that one holds the list when they come back below it.
		keep({ 1: 50, 2: 50, 3: 300, 4: 50 });
		strictEqual(list.scrollTop, 154);
	} },
	{ name: "F28 less than a line of a row at the upper edge is not what is read, and a line is", run(m) {
		for (const [left, holds] of [[30, false], [31, true]] as const) {
			const { list, keep } = stack(m, 200, 0, 1000);
			list.step(200 - left);
			keep({ 1: 80 });
			strictEqual(list.scrollTop, 200 - left + (holds ? 0 : 80), String(left));
		}
	} },
	{ name: "F29 a list that follows is at its end when rows went or came, and one with nothing left to read below stays a list the user scrolls", run(m) {
		const { list, follow, keep } = stack(m, 500, 100, 900);
		follow.toEnd();
		keep({ 1: 0 });
		deepStrictEqual([list.scrollTop, follow.pinned], [1000, true]);
		keep({ 1: 100 });
		deepStrictEqual([list.scrollTop, follow.pinned], [1100, true]);
		// A move that a button started is over: the next step down into the slack is the user's.
		follow.moveTo(0);
		keep({ 1: 0 });
		list.step(900);
		list.step(970);
		strictEqual(follow.pinned, true);
		list.step(700);
		keep({ 2: 0 });
		strictEqual(follow.pinned, false);
	} },
	{ name: "F30 a row that is only a pixel high is still there and holds the list, whatever happens to the rows below it", run(m) {
		const { list, keep } = stack(m, 200, 50, 1, 1000);
		list.step(200);
		keep({ 1: 0, 3: 980 });
		strictEqual(list.scrollTop, 150);
	} },
	{ name: "F31 a row that nobody could see before holds nothing when it comes, and the next one that was there does", run(m) {
		const { list, keep } = stack(m, 200, 50, 0, 1000);
		list.step(190);
		keep({ 1: 0, 2: 80, 3: 980 });
		strictEqual(list.scrollTop, 200);
	} },
	{ name: "F32 improvement 996: the page takes the user to a place and what comes leaves the list there, even where that place is its end", run(m) {
		for (const [top, at] of [[300, 300], [600, 600], [900, 600]] as const) {
			const { list, follow } = start(m);
			follow.jumpTo(top);
			deepStrictEqual([list.scrollTop, follow.pinned, list.asked], [at, false, []]);
			// The browser tells of the page's own step, and of the row that came.
			list.step(at);
			list.grow(100, follow.pinned);
			list.step(at);
			deepStrictEqual([list.scrollTop, follow.pinned], [at, false]);
		}
	} },
	{ name: "F33 improvement 996: from there the user's hand decides again, and older rows above take the place along", run(m) {
		const { list, follow } = start(m);
		follow.jumpTo(600);
		list.scrollHeight += 100;
		follow.place(700);
		follow.shift(100);
		list.step(700);
		strictEqual(follow.pinned, false);
		list.fire("wheel");
		list.step(650);
		strictEqual(follow.pinned, false);
		list.step(700);
		strictEqual(follow.pinned, true);
	} },
	{ name: "F34 improvement 996: more room under the last row moves nothing that is read, and the chat goes on following", run(m) {
		const { list, nav, piece, resize, room } = buttons(m);
		room(40);
		deepStrictEqual([list.scrollTop, nav.next.disabled], [600, false]);
		piece();
		deepStrictEqual([list.scrollTop, nav.next.disabled], [740, true]);
		resize(300);
		room(40);
		deepStrictEqual([list.scrollTop, nav.next.disabled], [840, false]);
		list.clientWidth = 200;
		room(0);
		strictEqual(list.scrollTop, 880);
	} },
	{ name: "F22 bug 895: a window or a field that changes its height is not the user's hand, and the chat goes on following", run(m) {
		const { list, piece, resize } = buttons(m);
		for (const height of [500, 300, 400]) {
			resize(height);
			piece();
			strictEqual(list.scrollTop, list.scrollHeight - height);
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/follow.js", anchor: "const ONE_SCROLL_MS = ", lines: 1 },
	{ file: "web/follow.js", anchor: "const LINE_PX = ", lines: 1 },
	{ file: "web/follow.js", anchor: "export function createFollow(" },
	{ file: "web/app.js", anchor: "function updateScrollNav() {" },
	{ file: "web/app.js", anchor: "function scrollToBottom(" },
	{ file: "web/app.js", anchor: 'els.messages.addEventListener("scroll", () => {', lines: 8 },
	{ file: "web/app.js", anchor: "const listView = ", lines: 8 },
	{ file: "web/app.js", anchor: "function rowTop(row) {", lines: 16 },
];

export const load = async (_src: string, root: string): Promise<Modules> => ({ ...await import(join(root, "web/follow.js")), app: readFileSync(join(root, "web/app.js"), "utf8") });
