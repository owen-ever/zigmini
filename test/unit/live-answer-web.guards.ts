import { deepStrictEqual, strictEqual } from "node:assert/strict";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { chat, type El, EXTRA_OPERATORS, load, type Modules } from "./day-lines-web.guards.ts";

// Bug 880: a screen that opens, comes back or changes the conversation while an answer is being written shows that answer from its
// beginning. The REAL functions of web/app.js take the frames of the gateway and draw them in the main chat of day-lines-web.guards.ts.

export { EXTRA_OPERATORS, load };
export type { Modules };

const FUNCTIONS = ["clearMessages", "selectConversation", "sendHistory", "trackSeq", "applyHistory", "applyHistoryPage", "onServerEvent", "scrollToBottom"];

type Frame = { type: string; conv: string; ts: string; seq?: number; data: Record<string, unknown> };
interface Page { onServerEvent(frame: Frame): void; selectConversation(id: string, resume?: boolean): void }

const DEC = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);
const NOW = DEC(29, 0, 2);
const YESTERDAY = "[chat.yesterday · December 28]", TODAY = "[chat.today · December 29]";
const event = (type: string, seq: number, data: Record<string, unknown>, at = NOW): Frame => ({ type, conv: "main", seq, ts: at.toISOString(), data });
const asked = event("message.user", 10, { text: "question" });
const started = event("turn.started", 11, {});

/** A page on main that asked for its first history. */
function screen(m: Modules) {
	const sent: Record<string, unknown>[] = [];
	const c = chat(m, NOW, { functions: FUNCTIONS, context: {
		state: { liveItems: new Map(), current: "main", running: new Set(), conversations: [{ id: "main", title: "main" }, { id: "coach", title: "Coach" }] },
		HISTORY_PAGE: 100, historyRequests: [], applyWaits: new Set(), agentState: { locked: false }, shownConversation: (_: unknown, id: string) => id,
		send: (frame: Record<string, unknown>) => { sent.push(frame); return true; },
	} });
	const page = c.app as unknown as Page;
	const rows = () => (c.messages.children as El[]).filter((el) => el.matches(".msg"));
	page.selectConversation("main");
	return {
		...c, sent, page,
		delta: (delta: string, conv = "main") => page.onServerEvent({ type: "message.delta", conv, ts: NOW.toISOString(), data: { itemId: "m1", delta } }),
		history: (data: Record<string, unknown>, conv = "main") => page.onServerEvent({ type: "history", conv, ts: NOW.toISOString(), data: { conv, mode: "latest", events: [], hasMore: false, ...data } }),
		/** The text of the last row, what the next piece goes on from, and whether the row is shown as being written. */
		last: () => { const text = rows().at(-1)!.querySelector(".msg-text")!; return [text.textContent, text.dataset.raw, text.classList.contains("streaming")]; },
		atEnd: () => c.messages.scrollTop === c.messages.scrollHeight,
	};
}
const live = (text: string) => ({ live: { itemId: "m1", text } });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "L01 a new screen has the answer from its beginning under its day, stands at its end, and goes on with the next piece until the whole answer takes its place", run(m) {
		const s = screen(m);
		s.history({ events: [event("message.user", 10, { text: "question" }, DEC(28, 23, 59)), started], ...live("first ") });
		deepStrictEqual([s.read(), s.last(), s.atEnd()], [[YESTERDAY, "question", TODAY, "first "], ["first ", "first ", true], true]);
		s.delta("second");
		deepStrictEqual([s.read(), s.last()], [[YESTERDAY, "question", TODAY, "first second"], ["first second", "first second", true]]);
		s.page.onServerEvent(event("message.final", 12, { itemId: "m1", text: "first second." }));
		deepStrictEqual([s.read(), s.last()], [[YESTERDAY, "question", TODAY, "first second."], ["first second.", "first second.", false]]);
	} },
	{ name: "L02 pieces that come before the page are not there twice, and the answer stands below the thinking that the page brings", run(m) {
		const s = screen(m);
		s.delta("second ");
		s.history({ events: [event("message.user", 8, { text: "question" }, DEC(28, 23, 58)), event("thinking.final", 9, { itemId: "m0", text: "hm" }, DEC(28, 23, 59))], ...live("first second ") });
		// The row of the thinking has no text of its own.
		deepStrictEqual([s.read(), s.last(), s.atEnd()], [[YESTERDAY, "question", "", TODAY, "first second "], ["first second ", "first second ", true], true]);
		s.delta("third");
		deepStrictEqual(s.last(), ["first second third", "first second third", true]);
	} },
	{ name: "L03 a screen that comes back with an old part of the answer gets what it missed, behind the rows that it missed", run(m) {
		const s = screen(m);
		s.history({ events: [asked, started] });
		s.delta("first ");
		s.page.selectConversation("main", true);
		deepStrictEqual(s.sent.at(-1), { type: "history.get", conv: "main", after: 11 });
		s.delta("third ");
		s.history({ mode: "after", hasMore: null, events: [event("message.user", 12, { text: "and this" })], ...live("first second third ") });
		s.delta("fourth");
		deepStrictEqual([s.read(), s.last(), s.atEnd()], [[TODAY, "question", "and this", "first second third fourth"], ["first second third fourth", "first second third fourth", true], true]);
	} },
	{ name: "L04 a screen that missed too much starts its list again, with the answer in it once", run(m) {
		const s = screen(m);
		s.history({ events: [asked, started] });
		s.delta("first ");
		s.page.selectConversation("main", true);
		s.history({ reset: true, hasMore: true, events: [event("message.user", 2000, { text: "later" })], ...live("first second ") });
		deepStrictEqual([s.read(), s.last(), s.atEnd()], [[TODAY, "later", "first second "], ["first second ", "first second ", true], true]);
	} },
	{ name: "L05 the answer is there again after a look at another conversation, which shows none of it", run(m) {
		const s = screen(m);
		s.history({ events: [asked, started] });
		s.delta("first ");
		s.page.selectConversation("coach");
		s.delta("second ");
		s.history({ events: [] }, "coach");
		deepStrictEqual(s.read(), []);
		s.page.selectConversation("main");
		s.history({ events: [asked, started], ...live("first second ") });
		s.delta("third");
		deepStrictEqual([s.read(), s.last()], [[TODAY, "question", "first second third"], ["first second third", "first second third", true]]);
	} },
	{ name: "L06 a gateway that does not send the field is served as before", run(m) {
		const s = screen(m);
		s.history({ events: [asked, started] });
		deepStrictEqual(s.read(), [TODAY, "question"]);
		s.delta("second");
		strictEqual(s.last()[0], "second");
		s.page.onServerEvent(event("message.final", 12, { itemId: "m1", text: "first second" }));
		deepStrictEqual(s.read(), [TODAY, "question", "first second"]);
	} },
	{ name: "L07 a piece that comes before the page is not there twice when an earlier turn ends in the page", run(m) {
		const s = screen(m), before = DEC(28, 23, 59);
		s.delta("second ");
		s.history({ events: [event("message.user", 5, { text: "question" }, before), event("message.final", 6, { itemId: "m0", text: "earlier" }, before),
			event("turn.completed", 7, {}, before), event("message.user", 8, { text: "again" }, before)], ...live("first second ") });
		deepStrictEqual([s.read(), s.last(), s.atEnd()], [[YESTERDAY, "question", "earlier", "again", TODAY, "first second "], ["first second ", "first second ", true], true]);
		s.delta("third");
		deepStrictEqual([s.read().length, s.last()], [6, ["first second third", "first second third", true]]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: "\tif (page.live) {" },
	{ file: "web/app.js", anchor: "applyHistoryPage(e.data, e.ts);", lines: 1 },
];
