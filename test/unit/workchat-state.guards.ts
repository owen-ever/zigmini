import { deepStrictEqual, equal } from "node:assert/strict";
import { join } from "node:path";
import type * as WorkChatState from "../../web/workchat-state.js";
import type { WorkChatRow, WorkChatWork } from "../../web/workchat-state.js";
import type { Guard } from "../fixtures/mutation.ts";

// The state of the open work conversation (web/workchat-state.js), fed with the frames and answers of the wire contract. The ids and
// the clock are the only stand-ins.
export type Modules = typeof WorkChatState;
export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "web/workchat-state.js"));

const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString();
const user = (seq: number, second: number, text = `text ${seq}`): WorkChatRow => ({ id: `command-${seq}`, at: at(second), type: "user", seq, text, delivery: "waiting" });
/** The gateway's row of a text this page sent. */
const mine = (messageId: string, seq: number, second: number): WorkChatRow => ({ id: `command-${seq}`, at: at(second), type: "user", seq, text: `text ${seq}`, delivery: "waiting", messageId });
const answer = (itemId: string, second: number, text: string): WorkChatRow => ({ id: `entry-${itemId}`, at: at(second), type: "answer", itemId, text });
const tool = (second: number, status: "inProgress" | "completed"): WorkChatRow => ({ id: "call-1", at: at(second), type: "tool", itemId: "call-1", name: "read", summary: "a file", status });
const work = (change: Partial<WorkChatWork> = {}): WorkChatWork => ({
	id: "a", title: "Fixture", state: "running", stateNote: null, ended: false, answering: false, canWrite: true, refusal: null, clearable: false,
	model: null, updatedAt: at(0), ...change,
});

function world(m: Modules) {
	let ids = 0;
	const chat = m.createWorkChat<{ name: string }>({ id: () => `id-${++ids}`, now: () => Date.UTC(2026, 0, 1, 0, 1) });
	const frame = (type: string, data: unknown, id = "a", ts = at(58)) => chat.accept({ type: `work.chat.${type}`, conv: `work:${id}`, data, ts });
	return {
		chat, frame,
		page: (rows: WorkChatRow[], more: { before?: string | null; live?: { itemId: string; text: string } | null; work?: WorkChatWork } = {}, id = "a") =>
			frame("page", { workId: id, rows, before: null, live: null, work: work({ id }), ...more }, id),
		row: (row: WorkChatRow) => frame("row", { row }),
		delta: (itemId: string, delta: string, ts?: string) => frame("delta", { itemId, delta }, "a", ts),
		work: (change: Partial<WorkChatWork>) => frame("work", { work: work(change) }),
		/** Writes and sends a text in the open work. */
		say(text: string) { chat.setDraft({ text }); return chat.send()!; },
		ids: () => chat.view().rows.map((row) => row.id),
		live: () => chat.view().live?.text ?? null,
		/** The rows as [id, delivery, failure]. */
		local: () => chat.view().rows.filter((row) => "local" in row).map((row) => [row.id, row.delivery, row.failure]),
	};
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "opening another work drops everything of the one before it, and close names the open work",
		run(m) {
			const w = world(m);
			deepStrictEqual(w.chat.open("a"), { type: "work.chat.open", data: { workId: "a" } });
			w.page([user(1, 1)], { before: "cursor", live: { itemId: "x", text: "half" }, work: work({ answering: true }) });
			w.chat.older();
			w.chat.stop("answer");
			deepStrictEqual(w.chat.open("b"), { type: "work.chat.open", data: { workId: "b" } });
			deepStrictEqual(w.chat.view(), {
				work: null, rows: [], live: null, answering: false, more: false, loadingOlder: false, stopping: null,
				offers: { write: false, whyNot: "loading", stopAnswer: false, stopWork: false, reopen: false, clearSlot: false },
			});
			deepStrictEqual(w.chat.close(), { type: "work.chat.close", data: { workId: "b" } });
		},
	},
	{
		name: "after a reconnect the old rows stay until the new page replaces them, and the draft outlives it",
		run(m) {
			const w = world(m);
			w.chat.open("a");
			w.page([user(1, 1), user(2, 2)], { live: { itemId: "x", text: "half" } });
			w.chat.setDraft({ text: "not sent yet" });
			deepStrictEqual(w.chat.open("a"), { type: "work.chat.open", data: { workId: "a" } });
			deepStrictEqual([w.ids(), w.live()], [["command-1", "command-2"], "half"]);
			w.page([user(2, 2), user(3, 3)]);
			deepStrictEqual([w.ids(), w.live(), w.chat.draft().text], [["command-2", "command-3"], null, "not sent yet"]);
		},
	},
	{
		name: "a frame of another work and one after close change nothing",
		run(m) {
			const w = world(m);
			w.chat.open("a");
			w.page([user(1, 1)]);
			const shown = w.chat.view();
			equal(w.page([user(9, 9)], {}, "b"), false);
			deepStrictEqual(w.chat.view(), shown);
			w.chat.close();
			const closed = w.chat.view();
			deepStrictEqual([w.row(user(2, 2)), w.delta("x", "late"), w.work({}), w.page([user(1, 1)])], [false, false, false, false]);
			deepStrictEqual([w.chat.view(), closed.rows, closed.work], [closed, [], null]);
		},
	},
	{
		name: "a row with a known id is replaced where it is, and a new one goes to its place by time, behind one of the same time",
		run(m) {
			const w = world(m);
			w.chat.open("a");
			w.page([user(1, 1), tool(3, "inProgress"), user(3, 5)]);
			w.row(tool(9, "completed"));
			deepStrictEqual([w.ids(), w.chat.view().rows[1]], [["command-1", "call-1", "command-3"], tool(9, "completed")]);
			w.row(user(4, 6));
			w.row(user(2, 5));
			w.row(user(5, 0));
			deepStrictEqual(w.ids(), ["command-5", "command-1", "call-1", "command-3", "command-2", "command-4"]);
		},
	},
	{
		name: "deltas grow the live answer, and its finished row ends it: a delta after that row does not bring it back",
		run(m) {
			const w = world(m);
			w.chat.open("a");
			w.page([]);
			w.delta("x", "Hel");
			w.delta("x", "lo");
			deepStrictEqual([w.ids(), w.chat.view().live], [[], { itemId: "x", text: "Hello", at: at(58) }]);
			w.row(user(1, 1));
			equal(w.live(), "Hello", "another row does not end it");
			w.row(answer("x", 2, "Hello."));
			deepStrictEqual([w.ids(), w.live()], [["command-1", "entry-x"], null]);
			equal(w.delta("x", "."), false);
			equal(w.live(), null);
			w.delta("y", "Next");
			equal(w.live(), "Next");
		},
	},
	{
		name: "an answer keeps the time it began with when it is done, behind what the user wrote meanwhile, until another work is opened",
		run(m) {
			const w = world(m), times = () => w.chat.view().rows.map((row) => [row.id, row.at]);
			w.chat.open("a");
			w.page([]);
			w.delta("x", "Hel", at(20));
			w.delta("x", "lo", at(40));
			equal(w.chat.view().live?.at, at(20));
			w.row(user(1, 30));
			w.row(answer("x", 50, "Hello."));
			const done = [["command-1", at(30)], ["entry-x", at(20)]];
			deepStrictEqual(times(), done);
			w.row(answer("x", 50, "Hello."));
			deepStrictEqual(times(), done);
			w.row(answer("w", 55, "Not seen being written."));
			deepStrictEqual(times(), [...done, ["entry-w", at(55)]]);
			w.page([user(1, 30), answer("x", 50, "Hello.")]);
			deepStrictEqual(times(), done);
			w.page([], { live: { itemId: "x", text: "Hello" } });
			equal(w.chat.view().live?.at, at(20), "a page says the text, not when it began");
			w.chat.open("b");
			w.chat.open("a");
			w.page([answer("x", 50, "Hello.")]);
			deepStrictEqual(times(), [["entry-x", at(50)]]);
		},
	},
	{
		name: "a page sets the live text, the next delta goes on from it, and a page that also holds the finished row shows it once",
		run(m) {
			const w = world(m);
			w.chat.open("a");
			w.delta("x", "lo");
			w.page([], { live: { itemId: "x", text: "Hello" } });
			w.delta("x", " you");
			equal(w.live(), "Hello you");
			w.chat.open("a");
			w.page([answer("x", 1, "Hello you.")], { live: { itemId: "x", text: "Hello you" } });
			deepStrictEqual([w.ids(), w.live()], [["entry-x"], null]);
		},
	},
	{
		name: "a row, then the page that already holds it, shows it once, and a row that overtook an older page is not lost",
		run(m) {
			const w = world(m);
			w.chat.open("a");
			w.row(tool(2, "completed"));
			w.page([user(1, 1), tool(2, "completed")]);
			deepStrictEqual(w.ids(), ["command-1", "call-1"]);
			w.chat.open("a");
			w.row(tool(2, "completed"));
			w.row(answer("x", 3, "Done."));
			w.page([user(1, 1), tool(2, "inProgress")], { live: { itemId: "x", text: "Don" } });
			deepStrictEqual([w.ids(), w.chat.view().rows[1], w.live()], [["command-1", "call-1", "entry-x"], tool(2, "completed"), null]);
			w.page([user(1, 1)]);
			deepStrictEqual(w.ids(), ["command-1"], "a page takes over only the rows that came before the first one");
		},
	},
	{
		name: "older rows are asked for one request at a time and go before the others without doubles, until there are none",
		run(m) {
			const w = world(m);
			w.chat.open("a");
			equal(w.chat.older(), null, "nothing is known yet");
			w.page([user(3, 3), user(4, 4)], { before: "c3" });
			equal(w.chat.view().more, true);
			const first = w.chat.older()!;
			deepStrictEqual([first, w.chat.older(), w.chat.view().loadingOlder], [{ workId: "a", before: "c3" }, null, true]);
			w.chat.olderAnswered(first, null);
			deepStrictEqual([w.chat.view().loadingOlder, w.chat.view().more, w.ids().length], [false, true, 2], "a failed request can be made again");
			w.chat.olderAnswered(w.chat.older()!, { rows: [user(1, 1), user(2, 2), user(3, 3, "old copy")], before: "c1" });
			deepStrictEqual([w.ids(), w.chat.view().rows[2]], [["command-1", "command-2", "command-3", "command-4"], user(3, 3)]);
			const last = w.chat.older()!;
			equal(last.before, "c1");
			w.chat.olderAnswered(last, { rows: [], before: null });
			deepStrictEqual([w.chat.view().more, w.chat.older()], [false, null]);
		},
	},
	{
		name: "older rows that a new page or another work overtook are dropped",
		run(m) {
			const w = world(m);
			w.chat.open("a");
			w.page([user(3, 3)], { before: "c3" });
			const stale = w.chat.older()!;
			w.chat.open("a");
			w.page([user(8, 8)], { before: "c8" });
			w.chat.olderAnswered(stale, { rows: [user(2, 2)], before: null });
			deepStrictEqual([w.ids(), w.chat.view().more], [["command-8"], true]);
			const other = w.chat.older()!;
			w.chat.open("b");
			w.chat.olderAnswered(other, { rows: [user(7, 7)], before: null });
			deepStrictEqual(w.ids(), []);
		},
	},
	{
		name: "a sent message shows at once behind the others, says what became of it, and the server's row takes its place",
		run(m) {
			const w = world(m);
			w.chat.open("a");
			w.page([user(1, 1)]);
			const pictures = [{ name: "picture" }];
			w.chat.setDraft({ text: "go on", images: pictures });
			deepStrictEqual(w.chat.send(), { id: "id-1", workId: "a", text: "go on", images: pictures, reopen: false });
			deepStrictEqual(w.chat.view().rows[1], { id: "id-1", at: at(60), type: "user", local: true, text: "go on", images: pictures, delivery: "sending", failure: null });
			deepStrictEqual(w.chat.draft(), { text: "", images: [], reopen: false });
			w.chat.answered("id-1", 200, { delivery: "waiting" });
			deepStrictEqual(w.local(), [["id-1", "waiting", null]]);
			w.row(mine("id-1", 2, 2));
			deepStrictEqual(w.ids(), ["command-1", "command-2"]);
		},
	},
	{
		name: "the server's row takes the place of its own text only, also when it overtakes the answer, whatever the answer then says",
		run(m) {
			for (const status of [200, 422, null]) {
				const w = world(m);
				w.chat.open("a");
				w.page([user(1, 1)]);
				w.say("first");
				w.say("second");
				w.row(user(2, 2));
				deepStrictEqual(w.ids(), ["command-1", "command-2", "id-1", "id-2"], "a text of another screen");
				w.row(mine("id-1", 3, 3));
				deepStrictEqual(w.ids(), ["command-1", "command-2", "command-3", "id-2"]);
				w.chat.answered("id-1", status, { delivery: "waiting" });
				deepStrictEqual([w.ids(), w.local()], [["command-1", "command-2", "command-3", "id-2"], [["id-2", "sending", null]]]);
			}
		},
	},
	{
		name: "a page that holds a text of this page shows it once, on a reconnect and after a visit to another work",
		run(m) {
			const w = world(m);
			w.chat.open("a");
			w.page([]);
			w.say("hello");
			w.chat.answered("id-1", 200, { delivery: "waiting" });
			w.chat.open("a");
			deepStrictEqual(w.ids(), ["id-1"]);
			w.page([mine("id-1", 1, 1)]);
			deepStrictEqual(w.ids(), ["command-1"]);
			w.say("again");
			w.chat.open("b");
			w.chat.open("a");
			w.page([mine("id-1", 1, 1), mine("id-2", 2, 2)]);
			deepStrictEqual(w.ids(), ["command-1", "command-2"]);
		},
	},
	{
		name: "every refusal has its own state and keeps the text and the pictures; a retry has the same id and can be taken",
		run(m) {
			const w = world(m);
			w.chat.open("a");
			w.page([]);
			const pictures = [{ name: "picture" }];
			w.chat.setDraft({ text: "keep me", images: pictures });
			const sent = w.chat.send();
			for (const [status, body, failure] of [
				[409, { error: "folder_missing" }, "folder_missing"], [422, {}, "held"], [null, undefined, "network"], [500, undefined, "error"],
			] as const) {
				w.chat.answered("id-1", status, body);
				const [row] = w.chat.view().rows;
				deepStrictEqual([w.local(), row?.type === "user" && [row.text, row.images]], [[["id-1", "failed", failure]], ["keep me", pictures]]);
				deepStrictEqual([w.chat.retry("id-1"), w.local()], [sent, [["id-1", "sending", null]]]);
			}
			w.chat.answered("id-1", 200, { delivery: "sent" });
			deepStrictEqual(w.local(), [["id-1", "sent", null]]);
		},
	},
	{
		name: "a text that failed on this page leaves the list once the gateway has it: after a lost answer, a retry, or the card of the security check",
		run(m) {
			for (const [status, again] of [[null, false], [null, true], [422, false]] as const) {
				const w = world(m);
				w.chat.open("a");
				w.page([]);
				w.say("hello");
				w.chat.answered("id-1", status);
				if (again) w.chat.retry("id-1");
				w.row(mine("id-1", 1, 1));
				if (again) w.chat.answered("id-1", 200, { delivery: "sent" });
				deepStrictEqual(w.ids(), ["command-1"]);
			}
		},
	},
	{
		name: "a message belongs to its work: its answer counts while another work is open, and a failed one waits there until it is discarded",
		run(m) {
			const w = world(m);
			w.chat.open("a");
			w.page([]);
			w.say("taken");
			w.say("lost");
			w.chat.open("b");
			w.page([user(1, 1)], {}, "b");
			w.say("for b");
			w.chat.answered("id-1", 200, { delivery: "waiting" });
			w.chat.answered("id-2", null);
			deepStrictEqual(w.ids(), ["command-1", "id-3"]);
			w.chat.open("a");
			deepStrictEqual(w.ids(), ["id-1", "id-2"]);
			w.page([mine("id-1", 2, 2)]);
			deepStrictEqual(w.ids(), ["command-2", "id-2"]);
			w.chat.discard("id-2");
			deepStrictEqual(w.ids(), ["command-2"]);
		},
	},
	{
		name: "only a work that can be written to takes a message, an empty one is not sent, and the reason is a value",
		run(m) {
			const w = world(m);
			w.chat.open("a");
			w.chat.setDraft({ text: "wait" });
			deepStrictEqual([w.chat.send(), w.chat.view().offers.whyNot], [null, "loading"]);
			w.page([], { work: work({ ended: true, canWrite: false, refusal: "folder_missing" }) });
			const { write, whyNot, reopen } = w.chat.view().offers;
			deepStrictEqual([w.chat.send(), write, whyNot, reopen, w.chat.draft().text], [null, false, "folder_missing", false, "wait"]);
			w.work({});
			deepStrictEqual([w.chat.view().offers.write, w.chat.view().offers.whyNot], [true, null]);
			w.chat.setDraft({ text: " \n" });
			equal(w.chat.send(), null);
			w.chat.setDraft({ images: [{ name: "picture" }] });
			equal(w.chat.send()?.id, "id-1", "a picture needs no text");
		},
	},
	{
		name: "an ended work can be written to and reopened, and a work that is open again is not reopened by an old draft",
		run(m) {
			const w = world(m);
			w.chat.open("a");
			w.page([], { work: work({ ended: true, clearable: true }) });
			deepStrictEqual(w.chat.view().offers, { write: true, whyNot: null, stopAnswer: false, stopWork: false, reopen: true, clearSlot: true });
			equal(w.say("a question").reopen, false);
			w.chat.setDraft({ reopen: true });
			equal(w.say("more work").reopen, true);
			w.chat.setDraft({ reopen: true });
			w.work({});
			deepStrictEqual(w.chat.view().offers, { write: true, whyNot: null, stopAnswer: false, stopWork: true, reopen: false, clearSlot: false });
			equal(w.say("more work").reopen, false);
		},
	},
	{
		name: "a work that waits for the user's answer to its question writes nothing, until text of an answer comes",
		run(m) {
			const w = world(m);
			const writes = () => [w.chat.view().answering, w.chat.view().offers.stopAnswer];
			w.chat.open("a");
			deepStrictEqual(writes(), [false, false], "nothing is known yet");
			// The engine's turn stays open while its question waits.
			w.page([], { work: work({ state: "waiting_input", answering: true }) });
			deepStrictEqual([writes(), w.chat.stop("answer")], [[false, false], null]);
			w.delta("i1", "One ");
			deepStrictEqual(writes(), [true, true]);
			w.work({ state: "running", answering: true });
			deepStrictEqual(writes(), [true, true]);
			w.work({ state: "running", answering: false });
			deepStrictEqual(writes(), [false, false]);
		},
	},
	{
		name: "a stop on its way is not offered twice: a refused one comes back, a taken one only after the work said it is over",
		run(m) {
			const w = world(m);
			const stops = () => { const { stopAnswer, stopWork } = w.chat.view().offers; return [stopAnswer, stopWork, w.chat.view().stopping]; };
			w.chat.open("a");
			w.page([], { work: work({ answering: true }) });
			deepStrictEqual(w.chat.stop("answer"), { id: "id-1", what: "answer" });
			deepStrictEqual([stops(), w.chat.stop("answer")], [[false, true, "answer"], null]);
			w.chat.stopAnswered("id-1", 409);
			deepStrictEqual(stops(), [true, true, null]);
			w.chat.stop("answer");
			w.chat.stopAnswered("id-2", 200);
			w.work({ answering: true });
			deepStrictEqual(stops(), [false, true, "answer"]);
			w.work({});
			w.work({ answering: true });
			deepStrictEqual(stops(), [true, true, null], "the next answer can be stopped");
			w.chat.stop("answer");
			deepStrictEqual(w.chat.stop("work"), { id: "id-4", what: "work" });
			w.chat.stopAnswered("id-3", null);
			deepStrictEqual([stops(), w.chat.stop("work")], [[false, false, "work"], null], "the answer of the smaller stop does not end the bigger one");
			w.work({});
			deepStrictEqual(stops(), [false, false, "work"]);
			w.work({ ended: true });
			deepStrictEqual(stops(), [false, false, null]);
		},
	},
	{
		name: "after a reconnect a stop without an answer is still on its way, and a taken one that changed nothing is offered again",
		run(m) {
			const w = world(m);
			const answering = { work: work({ answering: true }) };
			w.chat.open("a");
			w.page([], answering);
			w.chat.stop("answer");
			w.chat.open("a");
			w.page([], answering);
			equal(w.chat.view().offers.stopAnswer, false);
			w.chat.stopAnswered("id-1", 200);
			w.chat.open("a");
			w.page([], answering);
			equal(w.chat.view().offers.stopAnswer, true);
		},
	},
	{
		name: "each work has one draft with its text, pictures and reopen choice, kept when the user moves between works",
		run(m) {
			const w = world(m);
			const pictures = [{ name: "picture" }];
			w.chat.open("a");
			w.chat.setDraft({ text: "for a", images: pictures });
			w.chat.setDraft({ reopen: true });
			w.chat.open("b");
			deepStrictEqual(w.chat.draft(), { text: "", images: [], reopen: false });
			w.chat.setDraft({ text: "for b" });
			w.chat.close();
			w.chat.open("a");
			deepStrictEqual(w.chat.draft(), { text: "for a", images: pictures, reopen: true });
			w.chat.open("b");
			equal(w.chat.draft().text, "for b");
		},
	},
];
