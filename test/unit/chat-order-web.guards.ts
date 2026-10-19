import { deepStrictEqual, strictEqual } from "node:assert/strict";
import type * as ChatOrder from "../../web/chatorder.js";
import type { Guard } from "../fixtures/mutation.ts";
import { join } from "node:path";

// Mutation guard tests for bug 82 (chat rows in gateway seq order after a reconnect race).
// They take the module as a parameter so the mutation run can execute them against a mutated copy of web/chatorder.js.

export type Modules = typeof ChatOrder;

/** A DOM-like element: a row of the message list, with the same sibling and dataset behaviour placeRow reads. */
export class FakeRow {
	dataset: Record<string, string | undefined> = {};
	parentNode: FakeList | null = null;
	constructor(readonly name: string) {}
	get previousElementSibling(): FakeRow | null {
		const rows = this.parentNode?.rows ?? [];
		const at = rows.indexOf(this);
		return at > 0 ? rows[at - 1]! : null;
	}
}

/** A DOM-like message list; like the DOM, removing a node that is not a child throws. */
export class FakeList {
	rows: FakeRow[] = [];
	get lastElementChild(): FakeRow | null {
		return this.rows.at(-1) ?? null;
	}
	get names(): string[] {
		return this.rows.map((row) => row.name);
	}
	removeChild(row: FakeRow): FakeRow {
		const at = this.rows.indexOf(row);
		if (at < 0) throw new Error("NotFoundError: not a child");
		this.rows.splice(at, 1);
		row.parentNode = null;
		return row;
	}
	appendChild(row: FakeRow): FakeRow {
		if (row.parentNode) row.parentNode.removeChild(row);
		this.rows.push(row);
		row.parentNode = this;
		return row;
	}
	insertBefore(row: FakeRow, before: FakeRow | null): FakeRow {
		if (before === null) return this.appendChild(row);
		if (row.parentNode) row.parentNode.removeChild(row);
		this.rows.splice(this.rows.indexOf(before), 0, row);
		row.parentNode = this;
		return row;
	}
}

export function place(m: Modules, list: FakeList, name: string, order: number | null): FakeRow {
	const row = new FakeRow(name);
	m.placeRow(list, row, order);
	return row;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "missed-user-message-goes-above-an-early-streaming-answer", run: (m) => {
		const list = new FakeList();
		place(m, list, "user12", 12);
		place(m, list, "final23", 23);
		const answer = place(m, list, "answer", null); // message.delta came before the history-after page.
		place(m, list, "user29", 29);
		place(m, list, "precomment39", 39);
		deepStrictEqual(list.names, ["user12", "final23", "user29", "precomment39", "answer"]);
		m.placeRow(list, answer, 43); // message.final 43 fills the streaming row.
		deepStrictEqual(list.names, ["user12", "final23", "user29", "precomment39", "answer"]);
		strictEqual(answer.dataset.live, undefined);
		strictEqual(answer.dataset.order, "43");
		place(m, list, "user50", 50);
		deepStrictEqual(list.names, ["user12", "final23", "user29", "precomment39", "answer", "user50"]);
	} },
	{ name: "final-moves-the-streaming-row-to-its-seq", run: (m) => {
		const list = new FakeList();
		place(m, list, "user10", 10);
		const answer = place(m, list, "answer", null);
		place(m, list, "user20", 20); // A newer stored message while the answer streamed.
		m.placeRow(list, answer, 15);
		deepStrictEqual(list.names, ["user10", "answer", "user20"]);
		strictEqual(list.rows.length, 3);
	} },
	{ name: "ties-and-anchored-rows-keep-arrival-order", run: (m) => {
		const list = new FakeList();
		place(m, list, "a10", 10);
		place(m, list, "notice@10", 10); // A seq-less notice sits after the newest seq known (10).
		place(m, list, "b5", 5);
		place(m, list, "error@10", 10);
		place(m, list, "c11", 11);
		deepStrictEqual(list.names, ["b5", "a10", "notice@10", "error@10", "c11"]);
	} },
	{ name: "streaming-rows-stay-last-in-arrival-order", run: (m) => {
		const list = new FakeList();
		const first = place(m, list, "live1", null);
		place(m, list, "live2", null);
		place(m, list, "s100", 100);
		place(m, list, "s1", 1);
		deepStrictEqual(list.names, ["s1", "s100", "live1", "live2"]);
		strictEqual(first.dataset.live, "");
		strictEqual(first.dataset.order, undefined);
	} },
	{ name: "row-order-and-unseen-events", run: (m) => {
		strictEqual(m.rowOrder({ dataset: { order: "7" } }), 7);
		strictEqual(m.rowOrder({ dataset: { live: "" } }), null);
		strictEqual(m.rowOrder({ dataset: {} }), null);
		strictEqual(m.rowOrder({}), null);
		const events = [{ seq: 29, n: "user" }, { seq: 43, n: "final" }, { n: "seqless" }, { seq: 44, n: "turn" }];
		deepStrictEqual(m.unseenEvents(events, new Set([43])).map((e) => e.n), ["user", "turn"]);
		deepStrictEqual(m.unseenEvents(events, new Set()).map((e) => e.n), ["user", "final", "turn"]);
	} },
];

export const MUTATION_REGIONS = [
	{ file: "web/chatorder.js", anchor: "export function rowOrder" },
	{ file: "web/chatorder.js", anchor: "export function placeRow" },
	{ file: "web/chatorder.js", anchor: "export function unseenEvents" },
] as const;

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "chatorder.js")) as Modules;
