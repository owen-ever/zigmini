import { deepStrictEqual, notStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CACHE_WARM_INPUT } from "../../src/cache-warm.ts";
import type { ReplyNotification } from "../../src/protocol.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 713: the default mode wrote an empty row for every session entry. Only an answer that could come later as a
// new notification gets a row now, and the rows that piled up go in batches. The guards run the batches by hand, so none waits for time.

export interface Modules {
	readonly history: typeof import("../../src/notification-history.ts");
	readonly notifications: typeof import("../../src/reply-notifications.ts");
	readonly store: typeof import("../../src/store.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/reply-notifications.ts", anchor: "const text = replyText(entry);", lines: 7 },
	{ file: "src/reply-notifications.ts", anchor: "\tasync activate(" },
	{ file: "src/reply-notifications.ts", anchor: "\tclean(): void {" },
	{ file: "src/reply-notifications.ts", anchor: "\tstopCleaning(): void {" },
	{ file: "src/reply-notifications.ts", anchor: 'if (mode === "all-replies" && this.notifications.settings().mode !== mode)', lines: 5 },
	{ file: "src/store.ts", anchor: "\tdeleteReplyMarks(" },
	{ file: "src/store.ts", anchor: 'if (this.getSetting("notifications.mode") === "all-replies" && text.trim())', lines: 1 },
];

const source = { sessionPath: "/sessions/main.jsonl", conv: "main", title: "Main" };
const answer = (id: string) => ({ id, type: "message", message: { role: "assistant", stopReason: "stop", content: id } });
const user = (id: string) => ({ id, type: "message", message: { role: "user", content: id } });
const toolResult = (id: string) => ({ id, type: "message", message: { role: "toolResult", content: id } });
const keepAlive = (id: string) => ({ id, type: "custom_message", customType: CACHE_WARM_INPUT });
type Entry = ReturnType<typeof answer> | ReturnType<typeof user> | ReturnType<typeof keepAlive>;

/** One gateway life on the data folder `dir`. `ticks` holds the cleanup batches that are due. */
function start(m: Modules, dir: string) {
	const store = new m.store.Store(join(dir, "data"));
	const sent: string[] = [];
	const ticks: (() => void)[] = [];
	const replies = new m.notifications.ReplyNotifications<object>(store, (_connection, { text }) => { sent.push(text); }, (run) => {
		ticks.push(run);
		return () => { ticks.splice(ticks.indexOf(run), 1); };
	});
	replies.connectDevice({}, "phone");
	const db = store["db"];
	const baseline = { run: async () => {} };
	const told: string[] = [];
	const api = new m.notifications.NotificationSettingsApi(replies, () => baseline.run(), ({ mode }) => { told.push(mode); });
	return {
		store, sent, ticks, replies, db, baseline,
		/** The modes that the screens were told. */
		told,
		observe: (entries: readonly Entry[], from = source) => replies.observe(from, entries, replies.revision()),
		mode: (mode: "inbox-only" | "all-replies") => api.handle(new Request("http://fixture/", { method: "PUT", body: JSON.stringify({ mode }) })),
		rows: () => db.query<{ entry: string; real: number }, []>("SELECT entry_id AS entry, data IS NOT NULL AS real FROM reply_notifications ORDER BY rowid").all()
			.map(({ entry, real }) => real ? `${entry} real` : entry),
		pile(from: number, to: number) {
			db.transaction(() => { for (let n = from; n < to; n++) store.recordReplyNotification("/sessions/old.jsonl", `old-${n}`, null); })();
		},
		/** Runs the batches that are due, and the ones they ask for, until none is left. */
		drain() {
			let batches = 0;
			for (; ticks.length > 0; batches++) {
				ok(batches < 100, "the cleanup ends");
				ticks.shift()!();
			}
			return batches;
		},
	};
}

async function withDir(run: (dir: string) => Promise<void>) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-notification-rows-"));
	try { await run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

const withRig = (m: Modules, run: (t: ReturnType<typeof start>, dir: string) => Promise<void> | void) => withDir(async (dir) => {
	const t = start(m, dir);
	try { await run(t, dir); } finally { t.store.close(); }
});

const PILE = 1200;
const real = (text: string): ReplyNotification => ({ id: `id-${text}`, conv: "main", title: "Main", text });
/** Empty rows with two real ones between them and one at the end. */
function pileWithReal(t: ReturnType<typeof start>) {
	t.pile(0, PILE / 2);
	t.store.recordReplyNotification(source.sessionPath, "a", real("a"));
	t.store.recordReplyNotification(source.sessionPath, "b", real("b"));
	t.pile(PILE / 2, PILE);
	t.store.recordReplyNotification(source.sessionPath, "c", real("c"));
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the default mode writes no row for any entry or published report", run: (m) => withRig(m, (t) => {
		t.store.createConversation("main", "Main");
		const { work, command } = t.store.createWork({ ownerConv: "main", title: "Work", goal: "Report", cwd: "/work", sessionPath: "/sessions/work.jsonl",
			requestKey: "work", sourceSessionPath: source.sessionPath, payload: { instructions: "Report" } });
		const publish = (key: string, text: string) => t.store.publishWorkUpdates("main", [t.store.recordWorkUpdate(work.id,
			{ sourceKey: key, kind: "progress", commandSeq: command.seq, summary: key, details: {} }).id], text);
		t.observe([user("question"), toolResult("tool"), answer("answer"), keepAlive("warm"), answer("hidden")]);
		publish("quiet", "report");
		deepStrictEqual(t.rows(), []);
		t.replies.setMode("all-replies");
		publish("blank", " ");
		deepStrictEqual(t.rows(), []);
		publish("loud", "new report");
		t.replies.deliver();
		deepStrictEqual(t.sent, ["new report"]);
	}) },
	{ name: "all-replies marks finished answers only, and the silent ones stay silent", run: (m) => withRig(m, (t) => {
		const agent = { sessionPath: "/sessions/agent.jsonl", conv: "agent", title: "Coach" };
		t.store.createConversation("agent", "Coach", "coach");
		t.store.appendEvent("agent", "agent.applied", { notify: false });
		t.replies.setMode("all-replies");
		t.observe([user("question"), toolResult("tool"), answer("loud"), keepAlive("warm"), answer("hidden"), user("next")]);
		t.observe([user("ask"), answer("agent-off")], agent);
		deepStrictEqual(t.rows(), ["loud real", "hidden", "agent-off"]);
		// A re-read that starts after the keep-alive, and an agent whose notifications are on now, show the same answers in another light.
		t.store.appendEvent("agent", "agent.applied", { notify: true });
		t.observe([answer("hidden")]);
		t.observe([answer("agent-off"), answer("agent-on")], agent);
		deepStrictEqual(t.sent, ["loud", "agent-on"]);
	}) },
	{ name: "answers from before and during an activation stay silent and the first one after it comes once", run: (m) => withRig(m, async (t, dir) => {
		const path = join(dir, "main.jsonl");
		const old = [user("question"), answer("old"), toolResult("tool"), answer("older")];
		writeFileSync(path, [{ type: "session", id: "durable" }, ...old].map((entry) => JSON.stringify(entry) + "\n").join(""));
		const from = { ...source, sessionPath: path };
		t.observe(old, from);
		const read = Promise.withResolvers<void>(), go = Promise.withResolvers<void>();
		t.baseline.run = async () => {
			await m.history.notificationHistory(path, (entry) => t.replies.observe(from, [entry], t.replies.revision()));
			read.resolve();
			await go.promise;
		};
		const switched = t.mode("all-replies");
		await read.promise;
		t.observe([user("meanwhile-question"), answer("meanwhile")], from);
		go.resolve();
		strictEqual((await switched).status, 200);
		deepStrictEqual(t.told, ["all-replies"]);
		t.observe([answer("first")], from);
		t.observe([...old, answer("meanwhile"), answer("first")], from);
		deepStrictEqual(t.sent, ["first"]);
		deepStrictEqual(t.rows(), ["old", "older", "meanwhile", "first real"]);
	}) },
	{ name: "a failed activation leaves the default mode, which writes nothing and drops the marks", run: (m) => withRig(m, async (t) => {
		t.baseline.run = async () => {
			t.observe([answer("marked")]);
			throw new Error("baseline_failed");
		};
		await rejects(t.mode("all-replies"), /baseline_failed/);
		deepStrictEqual([t.replies.settings().mode, t.told], ["inbox-only", []]);
		t.observe([answer("after")]);
		deepStrictEqual(t.rows(), ["marked"]);
		t.drain();
		deepStrictEqual(t.rows(), []);
	}) },
	{ name: "the cleanup deletes the empty rows alone, a part at a time", run: (m) => withRig(m, (t) => {
		pileWithReal(t);
		const kept = () => t.db.query("SELECT * FROM reply_notifications WHERE data IS NOT NULL ORDER BY rowid").all();
		const before = kept();
		t.replies.clean();
		t.replies.clean();
		strictEqual(t.ticks.length, 1, "one batch at a time");
		t.ticks.shift()!();
		ok(t.rows().length > 3 && t.rows().length < PILE + 3, "one batch takes a part");
		ok(t.drain() > 1);
		deepStrictEqual(t.rows(), ["a real", "b real", "c real"]);
		deepStrictEqual(kept(), before);
	}) },
	{ name: "each batch goes into the database file at once, so the copies of several never come together", run: (m) => withRig(m, (t, dir) => {
		t.pile(0, 3);
		t.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
		const file = () => Bun.hash(readFileSync(join(dir, "data", "gateway.sqlite")));
		const before = file();
		t.replies.clean();
		t.ticks.shift()!();
		notStrictEqual(file(), before);
	}) },
	{ name: "the cleanup deletes nothing while every reply notifies, and goes on when the default mode is back", run: (m) => withRig(m, async (t) => {
		t.pile(0, 3);
		t.replies.setMode("all-replies");
		t.replies.clean();
		t.drain();
		strictEqual(t.rows().length, 3);
		await t.mode("inbox-only");
		t.drain();
		deepStrictEqual(t.rows(), []);
	}) },
	{ name: "an activation that begins between two batches keeps its marks", run: (m) => withRig(m, async (t) => {
		t.pile(0, PILE);
		t.replies.clean();
		t.ticks.shift()!();
		const began = Promise.withResolvers<void>(), go = Promise.withResolvers<void>();
		t.baseline.run = async () => {
			t.observe([answer("old")]);
			began.resolve();
			await go.promise;
		};
		const switched = t.mode("all-replies");
		await began.promise;
		const left = t.rows().length;
		t.drain();
		strictEqual(t.rows().length, left);
		go.resolve();
		await switched;
		t.drain();
		strictEqual(t.rows().length, left);
		t.observe([answer("old"), answer("new")]);
		deepStrictEqual(t.sent, ["new"]);
	}) },
	{ name: "the cleanup goes on after a restart, and a finished one writes nothing at the next start", run: (m) => withDir(async (dir) => {
		const first = start(m, dir);
		pileWithReal(first);
		first.replies.clean();
		while (first.ticks.length > 0 && first.rows().length > PILE / 3) first.ticks.shift()!();
		const left = first.rows().length;
		// The backup that an update makes, and can bring back, numbers the rows anew.
		first.db.exec("VACUUM");
		first.store.close();
		const second = start(m, dir);
		strictEqual(second.rows().length, left);
		second.replies.clean();
		second.drain();
		deepStrictEqual(second.rows(), ["a real", "b real", "c real"]);
		second.store.close();
		const third = start(m, dir);
		try {
			const changes = () => third.db.query<{ n: number }, []>("SELECT total_changes() AS n").get()!.n;
			const before = changes();
			third.replies.clean();
			strictEqual(third.drain(), 1);
			strictEqual(changes(), before);
			// SQLite gives the numbers of deleted rows at the end of the table to new rows. Those have to go, too.
			third.pile(0, 2);
			third.replies.clean();
			third.drain();
			deepStrictEqual(third.rows(), ["a real", "b real", "c real"]);
		} finally { third.store.close(); }
	}) },
	{ name: "rows that reuse the numbers of a table the cleanup emptied are deleted, too", run: (m) => withRig(m, (t) => {
		for (const size of [PILE, 2]) {
			t.pile(0, size);
			t.replies.clean();
			t.drain();
			deepStrictEqual(t.rows(), []);
		}
	}) },
	{ name: "a stopped cleanup leaves the closed store alone, and a failed batch ends it without an error for the gateway", run: (m) => withRig(m, (t) => {
		t.pile(0, 3);
		t.replies.clean();
		t.replies.stopCleaning();
		strictEqual(t.ticks.length, 0);
		t.replies.clean();
		const log = console.error;
		const logged: unknown[] = [];
		console.error = (...args: unknown[]) => { logged.push(args); };
		t.db.exec("PRAGMA query_only = ON");
		try { t.drain(); } finally {
			console.error = log;
			t.db.exec("PRAGMA query_only = OFF");
		}
		strictEqual(logged.length, 1);
		strictEqual(t.rows().length, 3);
	}) },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	history: await import(join(src, "notification-history.ts")),
	notifications: await import(join(src, "reply-notifications.ts")),
	store: await import(join(src, "store.ts")),
});
