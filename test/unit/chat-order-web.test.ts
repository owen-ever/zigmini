import { expect, test } from "bun:test";
import * as chatOrder from "../../web/chatorder.js";
import { FakeList, FakeRow, GUARDS } from "./chat-order-web.guards.ts";

for (const guard of GUARDS) test(`bug 82 guard: ${guard.name}`, () => guard.run(chatOrder));

type Event = { seq?: number; type: string; name: string };

/** The reconnect path of web/app.js: live frames drop seen seqs, the history-after page keeps only unseen events. */
function client(rendered: number[]) {
	const list = new FakeList();
	const seen = new Set<number>(rendered);
	const live = new Map<string, FakeRow>();
	let newest = Math.max(0, ...rendered);
	for (const seq of rendered) chatOrder.placeRow(list, new FakeRow(`s${seq}`), seq);
	const render = (e: Event) => {
		if (typeof e.seq === "number") {
			seen.add(e.seq);
			newest = Math.max(newest, e.seq);
		}
		if (e.type === "message.delta") {
			if (!live.has(e.name)) {
				const row = new FakeRow(e.name);
				live.set(e.name, row);
				chatOrder.placeRow(list, row, null);
			}
			return;
		}
		const row = live.get(e.name);
		if (e.type === "message.final" && row) {
			live.delete(e.name);
			chatOrder.placeRow(list, row, e.seq ?? newest);
			return;
		}
		chatOrder.placeRow(list, new FakeRow(e.name), e.seq ?? newest);
	};
	return {
		list,
		liveFrame(e: Event) {
			if (typeof e.seq === "number" && seen.has(e.seq)) return;
			render(e);
		},
		historyAfter(events: Event[]) {
			for (const e of chatOrder.unseenEvents(events, seen)) render(e);
		},
	};
}

test("bug 82: delta before the history-after page, then final, then a replayed page: seq order, one row each", () => {
	const c = client([47612, 47623]);
	c.liveFrame({ type: "message.delta", name: "answer" });
	const missed = [
		{ seq: 47629, type: "message.user", name: "user" },
		{ seq: 47635, type: "turn.started", name: "started" },
		{ seq: 47639, type: "message.precomment", name: "precomment" },
	];
	c.historyAfter(missed);
	expect(c.list.names).toEqual(["s47612", "s47623", "user", "started", "precomment", "answer"]);
	c.liveFrame({ seq: 47643, type: "message.final", name: "answer" });
	c.historyAfter([...missed, { seq: 47643, type: "message.final", name: "answer-copy" }]);
	c.liveFrame({ seq: 47639, type: "message.precomment", name: "precomment-copy" });
	expect(c.list.names).toEqual(["s47612", "s47623", "user", "started", "precomment", "answer"]);
	expect(c.list.rows.map((row) => row.dataset.order)).toEqual(["47612", "47623", "47629", "47635", "47639", "47643"]);
});

test("bug 82: a live stored frame that overtakes the history-after page does not hide the older missed user message", () => {
	const c = client([10]);
	c.liveFrame({ type: "message.delta", name: "answer" });
	c.liveFrame({ seq: 14, type: "progress.update", name: "progress" });
	c.historyAfter([
		{ seq: 11, type: "message.user", name: "user" },
		{ seq: 14, type: "progress.update", name: "progress-copy" },
	]);
	c.liveFrame({ seq: 15, type: "message.final", name: "answer" });
	expect(c.list.names).toEqual(["s10", "user", "progress", "answer"]);
});
