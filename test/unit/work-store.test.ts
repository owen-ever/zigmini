import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store, WorkStoreError, type WorkReport, type WorkStartRequest } from "../../src/store.ts";

const dirs: string[] = [];
const stores = new Set<Store>();
const databases = new Set<Database>();
afterEach(() => {
	for (const store of stores) store.close();
	stores.clear();
	for (const db of databases) db.close();
	databases.clear();
	for (const dir of dirs.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
		expect(existsSync(dir)).toBe(false);
	}
});
function tempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-store-"));
	dirs.push(dir);
	return dir;
}
function open(dir = tempDir()): Store {
	const store = new Store(dir);
	stores.add(store);
	return store;
}
function close(store: Store): void {
	store.close();
	stores.delete(store);
}
function database(dir: string): Database {
	const db = new Database(join(dir, "gateway.sqlite"));
	databases.add(db);
	return db;
}
const start: WorkStartRequest = {
	ownerConv: "main", title: "Feature", goal: "Implement feature", cwd: "/work/repo", sessionPath: "/sessions/worker.jsonl",
	requestKey: "main:start", sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "build", attachments: [] },
};
const instruction = { kind: "instruct", requestKey: "main:next", sourceSessionPath: start.sourceSessionPath, payload: { instructions: "revise" } } as const;
const completed: WorkReport = { sourceKey: "report:done", kind: "completed", commandSeq: 1, summary: "Done", details: { checks: ["passed"] } };

function legacy(dir: string): Database {
	const db = database(dir);
	db.exec(`
		CREATE TABLE conversations (id TEXT PRIMARY KEY, title TEXT NOT NULL, thread_id TEXT, created_at TEXT NOT NULL, omo_cursor TEXT, session_started_at TEXT, handoff TEXT);
		CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, conv TEXT NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL, ts TEXT NOT NULL);
		CREATE INDEX events_conv ON events(conv, seq);
		CREATE TABLE devices (id TEXT PRIMARY KEY, name TEXT NOT NULL, secret_hash TEXT NOT NULL, code TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, last_seen TEXT);
		CREATE TABLE memo (id INTEGER PRIMARY KEY CHECK(id = 1), text TEXT NOT NULL, width INTEGER, height INTEGER, updated_at TEXT NOT NULL);
		CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
		CREATE TABLE pairing_guard (id INTEGER PRIMARY KEY CHECK(id = 1), failures INTEGER NOT NULL);
		CREATE TABLE reminders (id TEXT PRIMARY KEY, fire_at INTEGER NOT NULL, data TEXT NOT NULL, fired_at INTEGER, acked_at INTEGER);
		CREATE INDEX reminders_fire ON reminders(fired_at, fire_at);
		INSERT INTO conversations VALUES ('main','Existing','old-session','2026-01-01','old-cursor','2026-01-01','handoff');
		INSERT INTO events VALUES (7,'main','message.final','{"text":"old"}','2026-01-01');
		INSERT INTO memo VALUES (1,'keep memo',320,180,'2026-01-01');
		INSERT INTO settings VALUES ('model','keep-model');
	`);
	return db;
}

test("old schema upgrades twice without losing history, memo, settings or work records", () => {
	// Given an actual pre-work database, not a database made by the new constructor.
	const dir = tempDir();
	legacy(dir);
	const store = open(dir);
	const { work, command } = store.createWork(start);
	const update = store.recordWorkUpdate(work.id, completed, "entry:done");
	store.markWorkUpdateNotified(update.id, "/sessions/new-main.jsonl");
	const events = store.publishWorkUpdates("main", [update.id], "Feature ready");
	close(store);
	// When migration runs again on reopen.
	const reopened = open(dir);
	// Then both schemas and the atomic result survive.
	expect(reopened.getConversation("main")?.threadId).toBe("old-session");
	expect(reopened.getCursor("main")).toBe("old-cursor");
	expect(reopened.getMemo().text).toBe("keep memo");
	expect(reopened.getSetting("model")).toBe("keep-model");
	expect(reopened.recentEvents("main").map((e) => e.data)).toEqual([
		{ text: "old" }, { text: "Feature ready", work_update_ids: [update.id] },
	]);
	expect(reopened.getWork(work.id)).toMatchObject({ status: "completed", latestCommandSeq: 1, omoCursor: "entry:done", sessionPath: start.sessionPath });
	expect(reopened.getWorkCommand(command.id)?.delivery).toBe("accepted");
	expect(reopened.getWorkUpdate(update.id)).toMatchObject({ reportedEventSeq: events[0]?.seq, notifiedSessionPath: "/sessions/new-main.jsonl" });
	expect(reopened.unreportedWorkUpdates("main")).toEqual([]);
});

test("interrupted migration rolls back all three tables and can be retried twice", () => {
	const dir = tempDir();
	const db = legacy(dir);
	// This late DDL conflict fails after all CREATE TABLE statements have executed.
	db.exec("CREATE TABLE work_updates_unreported (sentinel TEXT)");
	for (let attempt = 0; attempt < 2; attempt++) {
		expect(() => new Store(dir)).toThrow();
		expect(db.query("SELECT name FROM sqlite_master WHERE name IN ('work_items','work_commands','work_updates')").all()).toEqual([]);
		expect(db.query<{ data: string }, []>("SELECT data FROM events WHERE seq = 7").get()?.data).toBe('{"text":"old"}');
	}
	db.exec("DROP TABLE work_updates_unreported");
	const store = open(dir);
	expect(store.createWork(start).command.seq).toBe(1);
	close(store);
	expect(open(dir).listWorks("main")).toHaveLength(1);
});

test("start and instruct retries dedupe JSON objects independent of property order", () => {
	const dir = tempDir();
	const store = open(dir);
	const first = store.createWork(start);
	const next = store.addWorkCommand(first.work.id, instruction);
	close(store);
	const reopened = open(dir);
	expect(reopened.createWork({ ...start, payload: { attachments: [], instructions: "build" } }).command.id).toBe(first.command.id);
	expect(reopened.addWorkCommand(first.work.id, instruction).id).toBe(next.id);
	expect(reopened["listWorkCommands"](first.work.id).map((c) => c.seq)).toEqual([1, 2]);
	expect(reopened.listWorks("main")).toHaveLength(1);
});

test("request-key reuse rejects changed content, source, kind and target without consuming a seq", () => {
	const store = open();
	const first = store.createWork(start);
	const other = store.createWork({ ...start, requestKey: "other:start", sessionPath: "/sessions/other.jsonl" });
	store.addWorkCommand(first.work.id, instruction);
	for (const patch of [{ payload: { instructions: "different" } }, { goal: "different" }, { sourceSessionPath: "different" }, { ownerConv: "other" }, { sessionPath: "different" }]) {
		expect(() => store.createWork({ ...start, ...patch })).toThrow("request_key_conflict");
	}
	expect(() => store.addWorkCommand(first.work.id, { ...instruction, payload: "different" })).toThrow("request_key_conflict");
	expect(() => store.addWorkCommand(first.work.id, { ...instruction, kind: "cancel" })).toThrow("request_key_conflict");
	expect(() => store.addWorkCommand(other.work.id, instruction)).toThrow("request_key_conflict");
	expect(() => store.addWorkCommand(first.work.id, { ...instruction, requestKey: start.requestKey })).toThrow("request_key_conflict");
	expect(store.addWorkCommand(first.work.id, { ...instruction, requestKey: "next:valid" }).seq).toBe(3);
});

test("two Store connections allocate monotone per-work sequences", () => {
	const dir = tempDir();
	const a = open(dir);
	const b = open(dir);
	const { work } = a.createWork(start);
	expect(a.addWorkCommand(work.id, instruction).seq).toBe(2);
	expect(b.addWorkCommand(work.id, { ...instruction, requestKey: "third" }).seq).toBe(3);
	expect(a["listWorkCommands"](work.id).map((c) => c.seq)).toEqual([1, 2, 3]);
});

test("first-command failure rolls back the work; command-counter failure rolls back a later command", () => {
	const dir = tempDir();
	const store = open(dir);
	const db = database(dir);
	db.exec("CREATE TRIGGER fail_command BEFORE INSERT ON work_commands BEGIN SELECT RAISE(ABORT,'command fault'); END");
	expect(() => store.createWork(start)).toThrow("command fault");
	expect(store.listWorks("main")).toEqual([]);
	db.exec("DROP TRIGGER fail_command");
	const { work } = store.createWork(start);
	db.exec("CREATE TRIGGER fail_seq BEFORE UPDATE OF latest_command_seq ON work_items BEGIN SELECT RAISE(ABORT,'seq fault'); END");
	expect(() => store.addWorkCommand(work.id, instruction)).toThrow("seq fault");
	expect(store["listWorkCommands"](work.id).map((c) => c.seq)).toEqual([1]);
	expect(store.getWork(work.id)?.latestCommandSeq).toBe(1);
	db.exec("DROP TRIGGER fail_seq");
	expect(store.addWorkCommand(work.id, instruction).seq).toBe(2);
});

test("pre-send refusal preserves pending with its cause for an explicit retry", () => {
	const store = open();
	const { work, command } = store.createWork(start);
	store.setWorkCommandDelivery(command.id, "pending", { error: "host_memory_pressure" });
	expect(store.getWorkCommand(command.id)).toMatchObject({ delivery: "pending", error: "host_memory_pressure", acceptedAt: null });
	expect(store.addWorkCommand(work.id, { ...instruction, requestKey: "later" }).seq).toBe(2);
});

for (const [kind, status] of [["progress", "running"], ["waiting", "waiting"], ["question", "waiting_input"]] as const) {
	test(`current ${kind} report records ${status} without inferring terminal completion`, () => {
		const store = open();
		const { work } = store.createWork(start);
		// A question waits only through an open inbox decision (bug 24).
		if (kind === "question") store.createDecision({ ownerConv: "main", scope: `work:${work.id}`, workId: work.id, sourceSessionPath: work.sessionPath,
			sourceRequestId: "q", method: "select", payload: { title: "Which?", options: ["A"] }, bindingState: "live" });
		store.recordWorkUpdate(work.id, { ...completed, kind });
		expect(store.getWork(work.id)?.status).toBe(status);
	});
}

test("report source keys are scoped per work rather than globally", () => {
	const store = open();
	const a = store.createWork(start);
	const b = store.createWork({ ...start, requestKey: "other", sessionPath: "other-session" });
	const first = store.recordWorkUpdate(a.work.id, completed);
	const second = store.recordWorkUpdate(b.work.id, completed);
	expect(first.id).not.toBe(second.id);
	expect(store.getWork(a.work.id)?.status).toBe("completed");
	expect(store.getWork(b.work.id)?.status).toBe("completed");
});

test("lost ACK stays unknown, cannot retry as pending, and late ACK only changes its own command", () => {
	const store = open();
	const { work, command } = store.createWork(start);
	store.setWorkCommandDelivery(command.id, "sending");
	store.setWorkCommandDelivery(command.id, "unknown", { error: "ack_timeout" });
	const next = store.addWorkCommand(work.id, instruction);
	expect(() => store.setWorkCommandDelivery(command.id, "pending")).toThrow("invalid_delivery_transition");
	const accepted = store.setWorkCommandDelivery(command.id, "accepted", { disposition: "steer" });
	expect(store.setWorkCommandDelivery(command.id, "unknown")).toEqual(accepted);
	expect(store.setWorkCommandDelivery(command.id, "accepted")).toEqual(accepted);
	expect(accepted.error).toBeNull();
	expect(accepted.acceptedAt).toBeString();
	expect(store.getWorkCommand(next.id)?.delivery).toBe("pending");
	expect(store.getWork(work.id)?.status).toBe("submitted");
});

test("report receipt reconciles unknown ACK and replay advances cursor without duplicating the report", () => {
	const store = open();
	const { work, command } = store.createWork(start);
	store.setWorkCommandDelivery(command.id, "sending");
	store.setWorkCommandDelivery(command.id, "unknown");
	const report = store.recordWorkUpdate(work.id, completed);
	const duplicate = store.recordWorkUpdate(work.id, completed, "history-entry");
	expect(duplicate.id).toBe(report.id);
	expect(store["listWorkUpdates"](work.id)).toHaveLength(1);
	expect(store.getWork(work.id)).toMatchObject({ status: "completed", omoCursor: "history-entry" });
	expect(store.getWorkCommand(command.id)).toMatchObject({ delivery: "accepted", disposition: "work_report" });
});

test("report-key reuse with different data rejects without advancing cursor or changing state", () => {
	const store = open();
	const { work } = store.createWork(start);
	store.recordWorkUpdate(work.id, completed, "entry:1");
	expect(() => store.recordWorkUpdate(work.id, { ...completed, kind: "failed" }, "entry:2")).toThrow("report_conflict");
	expect(() => store.recordWorkUpdate(work.id, { ...completed, details: { changed: true } }, "entry:2")).toThrow("report_conflict");
	expect(store.getWork(work.id)).toMatchObject({ status: "completed", omoCursor: "entry:1" });
});

test("reports must name an existing command of their own work", () => {
	const store = open();
	const { work } = store.createWork(start);
	for (const commandSeq of [null, 0, 2, -1, 1.5]) {
		expect(() => store.recordWorkUpdate(work.id, { ...completed, commandSeq })).toThrow("invalid_report_command");
	}
	expect(store["listWorkUpdates"](work.id)).toEqual([]);
	expect(store["listWorkCommands"](work.id)[0]?.delivery).toBe("pending");
});

test("ordinary observations neither accept a command nor infer completion", () => {
	const store = open();
	const { work, command } = store.createWork(start);
	store.recordWorkUpdate(work.id, { ...completed, kind: "observation", summary: "agent_settled" }, "observed-entry");
	store.recordWorkUpdate(work.id, { ...completed, sourceKey: "idle", commandSeq: null, kind: "observation" });
	expect(store.getWorkCommand(command.id)?.delivery).toBe("pending");
	expect(store.getWork(work.id)).toMatchObject({ status: "submitted", omoCursor: "observed-entry" });
});

test("runtime observations persist running and unknown with the previous state without accepting a command", () => {
	const dir = tempDir();
	const store = open(dir);
	const { work, command } = store.createWork(start);
	expect(store.observeWork(work.id, "running", "agent_start").status).toBe("running");
	const unknown = store.observeWork(work.id, "unknown", "omo_disconnected");
	expect(store.observeWork(work.id, "unknown", "repeated_disconnect")).toEqual(unknown);
	expect(store.getWorkCommand(command.id)?.delivery).toBe("pending");
	expect(store["listWorkUpdates"](work.id)).toHaveLength(2);
	expect(store["listWorkUpdates"](work.id).at(-1)?.details).toEqual({
		status: "unknown", previousStatus: "running", previousReason: "agent_start",
	});
	close(store);
	const reopened = open(dir);
	expect(reopened.getWork(work.id)).toMatchObject({ status: "unknown", statusReason: "omo_disconnected" });
	expect(reopened["listWorkUpdates"](work.id).at(-1)?.details).toMatchObject({ previousStatus: "running" });
	expect(reopened.observeWork(work.id, "running", "streaming_state").status).toBe("running");
});

for (const kind of ["completed", "failed", "cancelled"] as const) {
	test(`late runtime observations preserve a known ${kind} result`, () => {
		const store = open();
		const { work } = store.createWork(start);
		store.recordWorkUpdate(work.id, { ...completed, kind });
		const terminal = store.getWork(work.id);
		if (terminal === null) throw new Error("missing_work_after_report");
		expect(store.observeWork(work.id, "running", "agent_start")).toEqual(terminal);
		expect(store.observeWork(work.id, "unknown", "omo_disconnected")).toEqual(terminal);
		expect(store["listWorkUpdates"](work.id)).toHaveLength(1);
		store.addWorkCommand(work.id, instruction);
		expect(store.observeWork(work.id, "running", "agent_start").status).toBe("running");
	});
}

test("an observation and its state transition roll back together on a database fault", () => {
	const dir = tempDir();
	const store = open(dir);
	const { work } = store.createWork(start);
	const db = database(dir);
	db.exec("CREATE TRIGGER observation_fault BEFORE UPDATE OF status ON work_items WHEN NEW.status = 'running' BEGIN SELECT RAISE(ABORT,'observation fault'); END");
	expect(() => store.observeWork(work.id, "running", "agent_start")).toThrow("observation fault");
	expect(store.getWork(work.id)?.status).toBe("submitted");
	expect(store["listWorkUpdates"](work.id)).toEqual([]);
	db.exec("DROP TRIGGER observation_fault");
	expect(store.observeWork(work.id, "running", "agent_start").status).toBe("running");
});

for (const delivery of ["pending", "sending", "unknown"] as const) {
	test(`current completion is rejected over an earlier ${delivery} command inside the Store boundary`, () => {
		const dir = tempDir();
		const store = open(dir);
		const { work, command } = store.createWork(start);
		if (delivery !== "pending") store.setWorkCommandDelivery(command.id, "sending");
		if (delivery === "unknown") store.setWorkCommandDelivery(command.id, "unknown");
		const next = store.addWorkCommand(work.id, instruction);
		const report = { ...completed, sourceKey: "current-completion", commandSeq: next.seq };
		try {
			store.recordWorkUpdate(work.id, report, "completion-entry");
			throw new Error("expected completion rejection");
		} catch (error) {
			expect(error).toBeInstanceOf(WorkStoreError);
			if (!(error instanceof WorkStoreError)) throw error;
			expect(error.code).toBe("unresolved_work_commands");
			expect(error.ids).toEqual([command.id]);
		}
		expect(store.getWorkCommand(next.id)?.delivery).toBe("accepted");
		expect(store.getWorkCommand(command.id)?.delivery).toBe(delivery);
		expect(store.getWork(work.id)).toMatchObject({ status: "submitted", omoCursor: null });
		expect(store["listWorkUpdates"](work.id)).toEqual([]);
		close(store);
		const reopened = open(dir);
		expect(reopened.getWorkCommand(next.id)?.delivery).toBe("accepted");
		reopened.setWorkCommandDelivery(command.id, "accepted", { disposition: "positive_receipt" });
		reopened.recordWorkUpdate(work.id, report, "completion-entry");
		expect(reopened.getWork(work.id)).toMatchObject({ status: "completed", omoCursor: "completion-entry" });
		expect(reopened["listWorkUpdates"](work.id)).toHaveLength(1);
	});
}

for (const delivery of ["pending", "sending", "unknown"] as const) {
	test(`stale completion and progress cannot finish or regress a newer ${delivery} instruction`, () => {
		const store = open();
		const { work } = store.createWork(start);
		const next = store.addWorkCommand(work.id, instruction);
		if (delivery !== "pending") store.setWorkCommandDelivery(next.id, "sending");
		if (delivery === "unknown") store.setWorkCommandDelivery(next.id, "unknown");
		store.recordWorkUpdate(work.id, completed);
		store.recordWorkUpdate(work.id, { ...completed, sourceKey: "old-progress", kind: "progress" });
		expect(store.getWork(work.id)?.status).toBe("submitted");
		expect(store.getWorkCommand(next.id)?.delivery).toBe(delivery);
		expect(store["listWorkUpdates"](work.id)).toHaveLength(2);
	});
}

for (const delivery of ["rejected", "superseded"] as const) {
	test(`a report on a ${delivery} command is history, not current completion`, () => {
		const store = open();
		const { work, command } = store.createWork(start);
		store.setWorkCommandDelivery(command.id, delivery);
		store.recordWorkUpdate(work.id, completed);
		expect(store.getWork(work.id)?.status).toBe("submitted");
		expect(store.getWorkCommand(command.id)?.delivery).toBe(delivery);
		expect(store["listWorkUpdates"](work.id)).toHaveLength(1);
	});
}

for (const kind of ["completed", "failed", "cancelled"] as const) {
	test(`late progress and equal-seq terminal reports cannot undo ${kind}; a new instruct can`, () => {
		const store = open();
		const { work } = store.createWork(start);
		store.recordWorkUpdate(work.id, { ...completed, kind });
		for (const late of ["progress", "waiting", "question", "completed", "failed", "cancelled"] as const) {
			store.recordWorkUpdate(work.id, { ...completed, sourceKey: `late:${late}`, kind: late });
			expect(store.getWork(work.id)?.status).toBe(kind);
		}
		store.addWorkCommand(work.id, instruction);
		expect(store.getWork(work.id)?.status).toBe("submitted");
		store.recordWorkUpdate(work.id, { ...completed, commandSeq: 2, sourceKey: "new:done" });
		expect(store.getWork(work.id)?.status).toBe("completed");
	});
}

test("cancel acceptance is not cancellation; a newer cleanup report can replace terminal state", () => {
	const store = open();
	const { work } = store.createWork(start);
	store.recordWorkUpdate(work.id, completed);
	const cancel = store.addWorkCommand(work.id, { ...instruction, kind: "cancel" });
	store.setWorkCommandDelivery(cancel.id, "accepted");
	expect(store.getWork(work.id)?.status).toBe("completed");
	store.recordWorkUpdate(work.id, { ...completed, sourceKey: "cleanup", commandSeq: 2, kind: "cancelled" });
	expect(store.getWork(work.id)?.status).toBe("cancelled");
});

for (const fault of ["BEFORE INSERT ON work_updates", "BEFORE UPDATE OF omo_cursor ON work_items"] as const) {
	test(`report receipt, state and cursor all roll back on ${fault}`, () => {
		const dir = tempDir();
		const store = open(dir);
		const { work, command } = store.createWork(start);
		const db = database(dir);
		db.exec(`CREATE TRIGGER report_fault ${fault} BEGIN SELECT RAISE(ABORT,'report fault'); END`);
		expect(() => store.recordWorkUpdate(work.id, completed, "next-entry")).toThrow("report fault");
		expect(store["listWorkUpdates"](work.id)).toEqual([]);
		expect(store.getWorkCommand(command.id)?.delivery).toBe("pending");
		expect(store.getWork(work.id)).toMatchObject({ status: "submitted", omoCursor: null });
		db.exec("DROP TRIGGER report_fault");
		expect(store.recordWorkUpdate(work.id, completed, "next-entry").commandSeq).toBe(1);
		expect(store.getWork(work.id)?.status).toBe("completed");
	});
}

test("publish dedupes batches, persists event refs and rejects mixed or foreign ownership", () => {
	const store = open();
	const { work } = store.createWork(start);
	const a = store.recordWorkUpdate(work.id, { ...completed, sourceKey: "a", kind: "progress" });
	const b = store.recordWorkUpdate(work.id, { ...completed, sourceKey: "b" });
	store.markWorkUpdateNotified(a.id, "main-session");
	expect(store.unreportedWorkUpdates("main")).toHaveLength(2);
	const first = store.publishWorkUpdates("main", [a.id, a.id], "Progress");
	expect(store.publishWorkUpdates("main", [a.id], "Do not duplicate")).toEqual(first);
	try {
		store.publishWorkUpdates("main", [a.id, b.id], "Mixed");
		throw new Error("expected publish conflict");
	} catch (error) {
		expect(error).toBeInstanceOf(WorkStoreError);
		if (!(error instanceof WorkStoreError)) throw error;
		expect(error.code).toBe("publish_conflict");
		expect(error.ids).toEqual([b.id]);
	}
	expect(() => store.publishWorkUpdates("other", [b.id], "foreign")).toThrow("invalid_publish");
	expect(() => store.publishWorkUpdates("main", [], "empty")).toThrow("invalid_publish");
	expect(() => store.publishWorkUpdates("main", ["missing"], "missing")).toThrow("invalid_publish");
	const second = store.publishWorkUpdates("main", [b.id], "Complete");
	expect(store.publishWorkUpdates("main", [a.id, b.id], "Retry all")).toEqual([...first, ...second]);
	expect(store.recentEvents("main").map((e) => e.data)).toEqual([
		{ text: "Progress", work_update_ids: [a.id] }, { text: "Complete", work_update_ids: [b.id] },
	]);
	expect(store.unreportedWorkUpdates("main")).toEqual([]);
});

for (const fault of ["BEFORE INSERT ON events", "BEFORE UPDATE OF reported_event_seq ON work_updates WHEN NEW.source_key = 'b'"] as const) {
	test(`publish event and all update markers roll back on ${fault}`, () => {
		const dir = tempDir();
		const store = open(dir);
		const { work } = store.createWork(start);
		const a = store.recordWorkUpdate(work.id, { ...completed, sourceKey: "a", kind: "progress" });
		const b = store.recordWorkUpdate(work.id, { ...completed, sourceKey: "b" });
		const db = database(dir);
		db.exec(`CREATE TRIGGER publish_fault ${fault} BEGIN SELECT RAISE(ABORT,'publish fault'); END`);
		expect(() => store.publishWorkUpdates("main", [a.id, b.id], "Ready")).toThrow("publish fault");
		expect(store.recentEvents("main")).toEqual([]);
		expect(store["listWorkUpdates"](work.id).map((u) => u.reportedEventSeq)).toEqual([null, null]);
		db.exec("DROP TRIGGER publish_fault");
		const events = store.publishWorkUpdates("main", [a.id, b.id], "Ready");
		expect(events).toHaveLength(1);
		const event = events[0];
		if (!event) throw new Error("publish must return the stored event");
		expect(store["listWorkUpdates"](work.id).map((u) => u.reportedEventSeq)).toEqual([event.seq, event.seq]);
	});
}
