import { deepStrictEqual, strictEqual } from "node:assert/strict";
import type { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as RemindersModule from "../../src/schedule/reminders.ts";
import type * as StoreModule from "../../src/store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for improvement 686: the immediate phone notices left after the Notion calendar was removed
// (src/schedule/reminders.ts and the reminder methods of src/store.ts). They take the modules as parameters so the
// mutation run can execute them against a mutated copy of src/. node:assert keeps a killed mutant from failing the test.

export interface Modules { readonly reminders: typeof RemindersModule; readonly store: typeof StoreModule }

type Payload = RemindersModule.ReminderPayload;

const HOUR = 60 * 60 * 1000;
/** 04:00 on 2026-09-28 in Seoul. */
const T = Date.parse("2026-09-27T19:00:00Z");

/** A fresh Store in its own temp folder and a PhoneReminders on it that records what it pushes. */
async function withNotices(m: Modules, timeZone: string, run: (box: { notices: RemindersModule.PhoneReminders; pushed: Payload[]; db: Database }) => void): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-phone-reminders-"));
	const store = new m.store.Store(dir);
	try {
		const pushed: Payload[] = [];
		run({ notices: new m.reminders.PhoneReminders(store, (r) => pushed.push(r), timeZone), pushed, db: Reflect.get(store, "db") as Database });
	} finally {
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

const notice = (id: string, title: string, start: string, note: string): Payload => ({ id, title, start, end: null, allDay: false, minutesBefore: 0, note });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-notice-at-0400-local-is-pushed-at-once-and-once-with-the-exact-payload", run: async (m) => {
		for (const [timeZone, at, start] of [
			["Asia/Seoul", T, "2026-09-28T04:00:00+09:00"],
			["America/New_York", Date.parse("2026-09-28T08:00:00Z"), "2026-09-28T04:00:00-04:00"],
			["Asia/Kolkata", Date.parse("2026-09-27T22:30:00Z"), "2026-09-28T04:00:00+05:30"],
		] as const) {
			await withNotices(m, timeZone, ({ notices, pushed }) => {
				const expected = notice(`notice:${new Date(at).toISOString()}`, "omo 5.0.2 check failed", start, "needs a look");
				deepStrictEqual(notices.notify("omo 5.0.2 check failed", "needs a look", at), { sent: expected });
				deepStrictEqual(pushed, [expected]);
				deepStrictEqual(notices.pending(at + HOUR), [expected]);
				deepStrictEqual(pushed, [expected]);
			});
		}
	} },
	{ name: "a-notice-is-re-offered-until-acknowledged-and-not-after", run: (m) => withNotices(m, "Asia/Seoul", ({ notices }) => {
		const { sent } = notices.notify("title", "note", T, "k");
		deepStrictEqual(notices.pending(T).map((r) => r.id), ["notice:k"]);
		deepStrictEqual(notices.pending(T + HOUR).map((r) => r.id), ["notice:k"]);
		strictEqual(notices.ack(sent.id, T + HOUR), true);
		deepStrictEqual(notices.pending(T + HOUR + 1), []);
	}) },
	{ name: "ack-answers-true-once-then-false-and-false-for-an-unknown-id", run: (m) => withNotices(m, "Asia/Seoul", ({ notices }) => {
		notices.notify("title", "note", T, "k");
		strictEqual(notices.ack("notice:unknown", T), false);
		strictEqual(notices.ack("notice:k", T), true);
		strictEqual(notices.ack("notice:k", T + 1), false);
	}) },
	{ name: "the-re-offer-window-ends-exactly-12-hours-after-the-send", run: (m) => withNotices(m, "Asia/Seoul", ({ notices }) => {
		notices.notify("title", "note", T, "k");
		deepStrictEqual(notices.pending(T + 12 * HOUR).map((r) => r.id), ["notice:k"]);
		deepStrictEqual(notices.pending(T + 12 * HOUR + 1), []);
	}) },
	{ name: "two-notices-in-the-same-millisecond-with-different-keys-keep-different-ids", run: (m) => withNotices(m, "Asia/Seoul", ({ notices, pushed }) => {
		notices.notify("A", "", T, "scheduled-run:a");
		notices.notify("B", "", T, "scheduled-run:b");
		deepStrictEqual(pushed.map((r) => r.id), ["notice:scheduled-run:a", "notice:scheduled-run:b"]);
		deepStrictEqual(notices.pending(T).map((r) => [r.id, r.title]).sort(), [["notice:scheduled-run:a", "A"], ["notice:scheduled-run:b", "B"]]);
	}) },
	{ name: "pending-notices-come-in-send-order", run: (m) => withNotices(m, "Asia/Seoul", ({ notices }) => {
		notices.notify("first", "", T, "z");
		notices.notify("second", "", T + 1000, "a");
		deepStrictEqual(notices.pending(T + 2000).map((r) => r.id), ["notice:z", "notice:a"]);
	}) },
	{ name: "the-same-key-sent-again-is-offered-again-after-an-ack", run: (m) => withNotices(m, "Asia/Seoul", ({ notices, pushed }) => {
		notices.notify("title", "note", T, "k");
		strictEqual(notices.ack("notice:k", T + 1), true);
		deepStrictEqual(notices.pending(T + 2), []);
		const { sent } = notices.notify("second title", "note", T + HOUR, "k");
		deepStrictEqual(pushed.map((r) => [r.id, r.title]), [["notice:k", "title"], ["notice:k", "second title"]]);
		deepStrictEqual(notices.pending(T + HOUR + 1), [sent]);
		strictEqual(notices.ack("notice:k", T + HOUR + 2), true);
	}) },
	{ name: "a-planned-row-left-by-an-old-gateway-is-never-pushed-never-pending-and-stays", run: (m) => withNotices(m, "Asia/Seoul", ({ notices, pushed, db }) => {
		const old = (id: string, fireAt: number) => db.query("INSERT INTO reminders (id, fire_at, data) VALUES (?, ?, ?)")
			.run(id, fireAt, JSON.stringify(notice(id, "dentist", new Date(fireAt).toISOString(), "")));
		old("page-1@past", T - HOUR);
		old("page-2@future", T + HOUR);
		notices.notify("title", "note", T, "k");
		deepStrictEqual(pushed.map((r) => r.id), ["notice:k"]);
		for (const now of [T, T + 2 * HOUR]) deepStrictEqual(notices.pending(now).map((r) => r.id), ["notice:k"]);
		strictEqual(notices.ack("page-1@past", T), false);
		strictEqual(notices.ack("page-2@future", T + 2 * HOUR), false);
		deepStrictEqual(db.query("SELECT id, fired_at AS firedAt, acked_at AS ackedAt FROM reminders WHERE id LIKE 'page-%' ORDER BY id").all(), [
			{ id: "page-1@past", firedAt: null, ackedAt: null }, { id: "page-2@future", firedAt: null, ackedAt: null }]);
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/schedule/reminders.ts", anchor: "const RESEND_WINDOW_MS", lines: 1 },
	{ file: "src/schedule/reminders.ts", anchor: "function offsetMinutes(" },
	{ file: "src/schedule/reminders.ts", anchor: "function localStart(" },
	{ file: "src/schedule/reminders.ts", anchor: "\tnotify(" },
	{ file: "src/schedule/reminders.ts", anchor: "\tpending(" },
	{ file: "src/schedule/reminders.ts", anchor: "\tack(" },
	{ file: "src/store.ts", anchor: "\trecordSentReminder(" },
	{ file: "src/store.ts", anchor: "\tackReminder(" },
	{ file: "src/store.ts", anchor: "\tunackedReminders(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	reminders: await import(join(src, "schedule", "reminders.ts")) as Modules["reminders"],
	store: await import(join(src, "store.ts")) as Modules["store"],
});
