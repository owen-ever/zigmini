import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as FollowModule from "../../web/follow.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 894 (work 52664c6d): the chat follows its end unless a button or the user took it away from there (web/follow.js).

export type Modules = typeof FollowModule;

/** A list of 1000 with 400 in view, so its end is at 600. A smooth move takes no step by itself: the test takes them. */
export class List {
	private top = 600;
	scrollHeight = 1000;
	readonly clientHeight = 400;
	readonly asked: unknown[] = [];
	readonly hands = new Map<string, unknown>();
	private readonly listeners = new Map<string, (() => void)[]>();
	get scrollTop() { return this.top; }
	/** As in a browser, the list stops at its two ends. */
	set scrollTop(to: number) { this.top = Math.min(Math.max(to, 0), this.scrollHeight - this.clientHeight); }
	addEventListener(type: string, fn: () => void, options?: unknown) {
		this.listeners.set(type, [...this.listeners.get(type) ?? [], fn]);
		if (options) this.hands.set(type, options);
	}
	fire(type: string) { for (const fn of this.listeners.get(type) ?? []) fn(); }
	scrollTo(to: unknown) { this.asked.push(to); }
	step(to: number) { this.scrollTop = to; this.fire("scroll"); }
	/** What the page does when a piece of an answer comes. */
	grow(by: number, pinned: boolean) { this.scrollHeight += by; if (pinned) this.step(this.scrollHeight - this.clientHeight); }
}

const start = (m: Modules) => { const list = new List(); return { list, follow: m.createFollow(list as unknown as HTMLElement, 40) }; };
const smooth = (top: number) => ({ top, behavior: "smooth" });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "F01 a list is pinned while it stands within the slack of its end, and starts so with nothing unread", run(m) {
		const { list, follow } = start(m);
		deepStrictEqual([follow.pinned, follow.unread], [true, false]);
		deepStrictEqual([560, 559, 0, 600].map((top) => { list.step(top); return follow.pinned; }), [true, false, false, true]);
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
		list.step(580);
		strictEqual(follow.pinned, true);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [{ file: "web/follow.js", anchor: "export function createFollow(" }];

export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "web/follow.js"));
