import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../../src/store.ts";
import { closeSix, reason, targets } from "../../.omo/evidence/orchestration-integration/close-six-inbox.ts";

interface DecisionRow {
	readonly revision: number;
	readonly status: string;
	readonly reason: string;
	readonly updated_at: string;
	readonly [column: string]: string | number | null;
}

const cleanup: (() => void)[] = [];
afterEach(() => { for (const fn of cleanup.splice(0)) fn(); });

function fixture() {
	const dir = mkdtempSync(join(tmpdir(), "zgw-close-six-"));
	const store = new Store(dir);
	store.close();
	const db = new Database(join(dir, "gateway.sqlite"));
	cleanup.push(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
	db.query("INSERT INTO events (seq, conv, type, data, ts) VALUES (16368, 'main', 'message.user', '{}', 'before')").run();
	for (const target of targets) {
		db.query(`INSERT INTO decisions (id, revision, owner_conv, scope, source_request_id, method,
			permission, required, payload, binding_state, status, reason, created_at, updated_at, answer)
			VALUES (?, ?, 'main', 'conv:main', ?, 'question', 0, 1, ?, 'unknown', 'needs_review',
				'owner_unknown', 'before', 'before', ?)`)
			.run(target.id, target.revision, `legacy:${target.id}`, JSON.stringify({ title: target.title }),
				JSON.stringify({ prior: "historical answer must stay unchanged" }));
	}
	return db;
}

test("authorized closures preserve historical answers and append cancellation evidence without delivery", () => {
	const db = fixture();
	const before = db.query<DecisionRow, []>("SELECT * FROM decisions ORDER BY id").all();
	const eventsBefore = db.query("SELECT * FROM events ORDER BY seq").all();
	const receipts = closeSix(db);
	const after = db.query<DecisionRow, []>("SELECT * FROM decisions ORDER BY id").all();
	expect(receipts).toHaveLength(6);
	expect(after.map((row) => ({ ...row, status: "needs_review", reason: "owner_unknown",
		revision: row.revision - 1, updated_at: "before" }))).toEqual(before);
	expect(after.every((row) => row.status === "closed" && row.reason === reason)).toBe(true);
	expect(after.map((row) => row.revision)).toEqual(before.map((row) => row.revision + 1));
	expect(db.query("SELECT * FROM events WHERE seq <= 16368 ORDER BY seq").all()).toEqual(eventsBefore);
	const events = db.query<{ data: string }, []>("SELECT data FROM events WHERE seq > 16368 ORDER BY seq").all();
	expect(events).toHaveLength(6);
	for (const event of events) {
		expect(JSON.parse(event.data)).toMatchObject({
			receiptConfirmed: false, by: "cancelled", authority: { userSeq: 16368, commandSeq: 1 },
			answer: { kind: "cancel", reason },
		});
	}
});

test.each(["revision", "title", "permission", "authority"])("mismatched %s aborts all six closures", (mismatch) => {
	const db = fixture();
	const last = targets[5];
	switch (mismatch) {
		case "revision": db.query("UPDATE decisions SET revision = revision + 1 WHERE id = ?").run(last.id); break;
		case "title": db.query("UPDATE decisions SET payload = '{}' WHERE id = ?").run(last.id); break;
		case "permission": db.query("UPDATE decisions SET permission = 1 WHERE id = ?").run(last.id); break;
		case "authority": db.query("UPDATE events SET type = 'message.assistant' WHERE seq = 16368").run(); break;
	}
	const before = db.query("SELECT * FROM decisions ORDER BY id").all();
	expect(() => closeSix(db)).toThrow();
	expect(db.query("SELECT * FROM decisions ORDER BY id").all()).toEqual(before);
	expect(db.query<{ n: number }, []>("SELECT count(*) AS n FROM events").get()?.n).toBe(1);
});

test("a repeated closure attempt creates no additional evidence", () => {
	const db = fixture();
	closeSix(db);
	expect(() => closeSix(db)).toThrow();
	expect(db.query<{ n: number }, []>("SELECT count(*) AS n FROM events").get()?.n).toBe(7);
});
