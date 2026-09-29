import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store, DecisionStoreError, type Decision, type DecisionRequest, type DecisionSubmission } from "../../src/store.ts";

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
	const dir = mkdtempSync(join(tmpdir(), "zgw-decision-store-"));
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
	const db = new Database(join(dir, "gateway.sqlite"), { create: true });
	databases.add(db);
	return db;
}
const request: DecisionRequest = {
	ownerConv: "main", scope: "conv:main", sourceSessionPath: "/sessions/main.jsonl", sourceRequestId: "q1",
	legacyActionId: "old-card", method: "select", payload: { title: "Choose", options: ["A", "B"] }, bindingState: "live", deadlineAt: 100,
};
function submission(d: Decision, response: unknown = { value: "A" }): DecisionSubmission {
	return { expectedRevision: d.revision, submissionId: crypto.randomUUID(), mode: "answer", response,
		liveBinding: { sourceSessionPath: "/sessions/main.jsonl", sourceRequestId: d.sourceRequestId } };
}
function oldEvents(dir: string): Database {
	const db = database(dir);
	db.exec(`CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, conv TEXT NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL, ts TEXT NOT NULL);
		CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
	return db;
}
function event(db: Database, type: string, data: unknown, conv = "main"): void {
	db.query("INSERT INTO events (conv, type, data, ts) VALUES (?, ?, ?, '2026-01-01T00:00:00.000Z')").run(conv, type, JSON.stringify(data));
}

test("stable UUID, source identity, aliases and required defaults survive reopen", () => {
	const dir = tempDir();
	const store = open(dir);
	const d = store.createDecision(request);
	const permission = store.createDecision({ ...request, sourceRequestId: "permission", legacyActionId: null, permission: true, required: false });
	const optional = store.createDecision({ ...request, sourceRequestId: "optional", legacyActionId: null, required: false });
	close(store);
	const reopened = open(dir);
	expect(reopened.getDecision(d.id)).toEqual(d);
	expect(d.id).toMatch(/^[0-9a-f-]{36}$/);
	expect(reopened.getDecisionBySource(request)?.id).toBe(d.id);
	expect(reopened.getDecisionByAlias(request.scope, "old-card")?.id).toBe(d.id);
	expect(reopened.createDecision(request)).toEqual(d);
	expect(d.required).toBe(true);
	expect(permission.required).toBe(true);
	expect(optional.required).toBe(false);
});

test("NULL source paths dedupe across connections while source scope and path remain distinct", () => {
	const dir = tempDir();
	const a = open(dir);
	const b = open(dir);
	const input = { ...request, sourceSessionPath: null, legacyActionId: null, bindingState: "unknown" as const };
	const first = a.createDecision(input);
	expect(b.createDecision(input).id).toBe(first.id);
	expect(b.createDecision({ ...input, sourceSessionPath: "/another" }).id).not.toBe(first.id);
	expect(b.createDecision({ ...input, scope: "conv:other", ownerConv: "other" }).id).not.toBe(first.id);
	expect(a.decisionCounters().unresolved).toBe(3);
	const db = database(dir);
	expect(() => db.exec(`INSERT INTO decisions SELECT 'duplicate', revision, owner_conv, scope, work_id, source_session_path, source_request_id,
		source_command_seq, legacy_action_id, method, permission, required, payload, binding_state, deadline_at, status,
		submission_id, submission_revision, submission_mode, answer, command_id, answer_route, superseded_by, reason, created_at, updated_at
		FROM decisions WHERE id = '${first.id}'`)).toThrow("UNIQUE");
});

test("reused source or legacy alias rejects changes rather than overwriting the question", () => {
	const store = open();
	const d = store.createDecision(request);
	expect(() => store.createDecision({ ...request, payload: { title: "Changed", options: ["C"] } })).toThrow("source_conflict");
	expect(() => store.createDecision({ ...request, sourceRequestId: "other" })).toThrow("source_conflict");
	expect(store.getDecision(d.id)).toEqual(d);
});

test("question edits share the binding revision and stale choices cannot submit", () => {
	const store = open();
	const d = store.createDecision(request);
	const revised = store.reviseDecision(d.id, d.revision, { payload: { title: "New", options: ["C"] } });
	expect(revised.revision).toBe(2);
	expect(() => store.submitDecision(d.id, submission(d))).toThrow("decision_conflict");
	expect(() => store.submitDecision(d.id, submission(revised))).toThrow("invalid_decision_answer");
	expect(store.submitDecision(d.id, submission(revised, { value: "C" })).answer).toEqual({ value: "C" });
	expect(() => store.reviseDecision(d.id, 3, { payload: {} })).toThrow("decision_conflict");
});

test("two connections submit one winner and return latest decision on stale CAS", () => {
	const dir = tempDir();
	const a = open(dir);
	const b = open(dir);
	const d = a.createDecision(request);
	const winner = a.submitDecision(d.id, submission(d));
	try {
		b.submitDecision(d.id, submission(d, { value: "B" }));
		throw new Error("expected conflict");
	} catch (error) {
		expect(error).toBeInstanceOf(DecisionStoreError);
		if (!(error instanceof DecisionStoreError)) throw error;
		expect(error.code).toBe("decision_conflict");
		expect(error.decision).toEqual(winner);
	}
	expect(b.getDecision(d.id)?.answer).toEqual({ value: "A" });
});

test("submission dedupe survives reopen and later revisions; changed payload and reused IDs conflict", () => {
	const dir = tempDir();
	const store = open(dir);
	const d = store.createDecision(request);
	const input = submission(d);
	const submitted = store.submitDecision(d.id, input);
	const delivered = store.transitionDecision(d.id, submitted.revision, { status: "delivered", reason: "matched_receipt" });
	close(store);
	const reopened = open(dir);
	expect(reopened.submitDecision(d.id, { ...input, liveBinding: undefined })).toEqual(delivered);
	expect(() => reopened.submitDecision(d.id, { ...input, response: { value: "B" } })).toThrow("submission_conflict");
	expect(() => reopened.submitDecision(d.id, { ...input, expectedRevision: delivered.revision })).toThrow("submission_conflict");
	const other = reopened.createDecision({ ...request, sourceRequestId: "other", legacyActionId: null });
	expect(() => reopened.submitDecision(other.id, { ...input, expectedRevision: other.revision })).toThrow("submission_conflict");
});

test("timeout before submission preserves pending and requires explicit resume", () => {
	const store = open();
	const d = store.createDecision(request);
	const expired = store.setDecisionBinding(d.id, 1, { state: "expired", reason: "timeout" });
	expect(expired).toMatchObject({ status: "pending", answer: null, bindingState: "expired", required: true });
	expect(() => store.submitDecision(d.id, submission(d))).toThrow("decision_conflict");
	expect(() => store.submitDecision(d.id, submission(expired))).toThrow("invalid_decision_answer");
	expect(store.submitDecision(d.id, { ...submission(expired), mode: "resume" })).toMatchObject({ status: "submitted", answerRoute: "follow_up_command" });
});

test("timeout after live submission never changes the chosen route or loses the answer", () => {
	const store = open();
	const d = store.createDecision(request);
	const sent = store.submitDecision(d.id, submission(d));
	const expired = store.setDecisionBinding(d.id, sent.revision, { state: "expired", reason: "timeout" });
	const review = store.transitionDecision(d.id, expired.revision, { status: "needs_review", reason: "receipt_unknown" });
	expect(review).toMatchObject({ status: "needs_review", answerRoute: "live_response", answer: { value: "A" }, submissionRevision: 1 });
	expect(() => store.submitDecision(d.id, { ...submission(review), mode: "resume" })).toThrow("decision_conflict");
});

for (const binding of [undefined, { sourceSessionPath: "/wrong", sourceRequestId: "q1" }, { sourceSessionPath: "/sessions/main.jsonl", sourceRequestId: "wrong" }]) {
	test(`missing or mismatched pending observation stays review without speculative routing: ${JSON.stringify(binding)}`, () => {
		const store = open();
		const d = store.createDecision(request);
		expect(store.submitDecision(d.id, { ...submission(d), liveBinding: binding })).toMatchObject({ status: "needs_review", answerRoute: null, answer: { value: "A" } });
	});
}

test("unknown binding cannot be revived by caller observation and report-only questions can resume", () => {
	const store = open();
	const unknown = store.createDecision({ ...request, bindingState: "unknown" });
	expect(store.submitDecision(unknown.id, submission(unknown))).toMatchObject({ status: "needs_review", answerRoute: null });
	const report = store.createDecision({ ...request, sourceRequestId: "report-id", legacyActionId: null, bindingState: "closed", deadlineAt: null });
	expect(report).toMatchObject({ status: "pending", reason: "report_only" });
	expect(store.submitDecision(report.id, { ...submission(report), mode: "resume" }).answerRoute).toBe("follow_up_command");
});

test("expired permission cannot reuse an approval, while explicit live denial is persisted as a selection", () => {
	const store = open();
	const d = store.createDecision({ ...request, permission: true, required: false });
	const denied = store.submitDecision(d.id, submission(d, { value: "B" }));
	expect(denied).toMatchObject({ required: true, status: "submitted", answer: { value: "B" }, submissionRevision: 1 });
	const old = store.createDecision({ ...request, sourceRequestId: "old", legacyActionId: null, permission: true, bindingState: "expired" });
	expect(() => store.submitDecision(old.id, { ...submission(old), mode: "resume" })).toThrow("invalid_decision_answer");
});

test("cancel preserves unresolved required intent and cannot be delivered as an answer", () => {
	const store = open();
	const d = store.createDecision(request);
	const cancelled = store.submitDecision(d.id, submission(d, { cancelled: true }));
	expect(cancelled).toMatchObject({ status: "needs_review", reason: "user_deferred", required: true });
	expect(() => store.transitionDecision(d.id, cancelled.revision, { status: "delivered", reason: "cancel_receipt" })).toThrow("invalid_decision_transition");
});

test("required grouped answers reject partial, comment-only, malformed and mixed payloads", () => {
	const store = open();
	const d = store.createDecision({ ...request, method: "question", payload: { questions: [
		{ id: "one", question: "One?", options: [{ label: "A" }] }, { id: "two", question: "Two?", options: [{ label: "B" }] },
		{ id: "optional", question: "Optional?", required: false, options: [] },
	] } });
	for (const response of [null, [], { comment: "only" }, { answers: { one: { selected: ["A"] } } },
		{ answers: { one: { selected: ["wrong"] }, two: { selected: ["B"] } } },
		{ answers: { one: { selected: ["A", "A"] }, two: { selected: ["B"] } } },
		{ answers: { one: { selected: ["A"] }, two: { selected: ["B"] } }, confirmed: true }]) {
		expect(() => store.submitDecision(d.id, submission(d, response))).toThrow("invalid_decision_answer");
	}
	const response = { answers: { one: { selected: ["A"] }, two: { selected: [], text: "Other" } }, comment: "context" };
	const input = submission(d, response);
	const accepted = store.submitDecision(d.id, input);
	expect(accepted.status).toBe("submitted");
	expect(store.submitDecision(d.id, { ...input, response: { comment: "context", answers: { two: { text: "Other", selected: [] }, one: { selected: ["A"] } } } })).toEqual(accepted);
});

test("malformed Store inputs and stale state are rejected without partial mutations", () => {
	const store = open();
	expect(() => store.createDecision({ ...request, payload: [] })).toThrow("invalid_decision");
	expect(() => store.createDecision({ ...request, scope: "work:other" })).toThrow("invalid_decision");
	expect(() => store.createDecision({ ...request, sourceCommandSeq: 1.5 })).toThrow("invalid_decision");
	const d = store.createDecision(request);
	expect(() => store.submitDecision(d.id, { ...submission(d), submissionId: "not-a-uuid" })).toThrow("invalid_decision_answer");
	expect(() => store.submitDecision(d.id, { ...submission(d), expectedRevision: NaN })).toThrow("invalid_decision_answer");
	expect(() => store.submitDecision(d.id, submission(d, { value: "A", cancelled: true }))).toThrow("invalid_decision_answer");
	expect(() => store.transitionDecision(d.id, 1, { status: "delivered", reason: "no_intent" })).toThrow("invalid_decision_transition");
	expect(() => store.setDecisionBinding(d.id, 0, { state: "expired", reason: "timeout" })).toThrow("decision_conflict");
	expect(store.getDecision(d.id)).toEqual(d);
});

test("keyset pages use the UUID tie-breaker and global counters exclude terminal records", () => {
	const dir = tempDir();
	const store = open(dir);
	const ids = [];
	for (let i = 0; i < 250; i++) {
		const d = store.createDecision({ ...request, sourceRequestId: `q${i}`, legacyActionId: null, required: i % 2 === 0 });
		ids.push(d.id);
		if (i % 3 === 0) store.setDecisionBinding(d.id, d.revision, { state: "expired", reason: "timeout" });
		if (i % 3 === 1) store.submitDecision(d.id, submission(d));
		if (i % 3 === 2) store.setDecisionBinding(d.id, d.revision, { state: "unknown", reason: "disconnect" });
	}
	const closed = store.createDecision({ ...request, sourceRequestId: "closed", legacyActionId: null });
	store.transitionDecision(closed.id, 1, { status: "closed", reason: "work_cancelled" });
	const delivered = store.createDecision({ ...request, sourceRequestId: "delivered", legacyActionId: null });
	store.submitDecision(delivered.id, submission(delivered));
	store.transitionDecision(delivered.id, 2, { status: "delivered", reason: "matched_receipt" });
	database(dir).exec("UPDATE decisions SET created_at = '2026-01-01T00:00:00.000Z'");
	let cursor: string | undefined;
	const seen: string[] = [];
	do {
		const page = store.listDecisions({ limit: 50, cursor });
		expect(page.decisions).toHaveLength(50);
		expect(page.counters).toEqual({ pending: 84, submitted: 83, needsReview: 83, unresolved: 250, required: 125 });
		seen.push(...page.decisions.map((d) => d.id));
		cursor = page.nextCursor ?? undefined;
	} while (cursor);
	expect(seen).toEqual(ids.sort().reverse());
	expect(store.listDecisions({ limit: 500 }).decisions).toHaveLength(200);
	expect(store.getDecision(closed.id)?.status).toBe("closed");
	expect(store.getDecision(delivered.id)?.status).toBe("delivered");
	for (const cursor of ["garbage", Buffer.from("{}").toString("base64url")]) expect(() => store.listDecisions({ cursor })).toThrow("invalid_decision_cursor");
	for (const limit of [0, -1, 1.5, NaN]) expect(() => store.listDecisions({ limit })).toThrow("invalid_decision_cursor");
});

test("submission transaction rolls back repeatedly, including its idempotency key", () => {
	const dir = tempDir();
	const store = open(dir);
	const d = store.createDecision(request);
	const input = submission(d);
	const db = database(dir);
	db.exec("CREATE TRIGGER fail_submission AFTER UPDATE OF submission_id ON decisions BEGIN SELECT RAISE(ABORT,'submission interrupted'); END");
	for (let attempt = 0; attempt < 2; attempt++) {
		expect(() => store.submitDecision(d.id, input)).toThrow("submission interrupted");
		expect(store.getDecision(d.id)).toEqual(d);
	}
	db.exec("DROP TRIGGER fail_submission");
	expect(store.submitDecision(d.id, input).status).toBe("submitted");
});

test("old action history backfills complete, denied, timeout, partial, cancelled and missing records without replay", () => {
	const dir = tempDir();
	const db = oldEvents(dir);
	for (const id of ["complete", "denied", "timeout", "cancelled", "unresolved"]) {
		event(db, "action.request", { actionId: id, method: "confirm", title: id, permission: id === "denied", required: false });
	}
	event(db, "action.resolved", { actionId: "complete", by: "user", answer: { kind: "confirm", confirmed: true } });
	event(db, "action.resolved", { actionId: "denied", by: "user", answer: { kind: "confirm", confirmed: false } });
	event(db, "action.resolved", { actionId: "timeout", by: "timeout", answer: { kind: "cancel", reason: "timeout cause" } });
	event(db, "action.resolved", { actionId: "cancelled", by: "cancelled", answer: { kind: "cancel", reason: "disconnect cause" } });
	const questions = [{ id: "a", question: "A?", options: [{ label: "yes" }] }, { id: "b", question: "B?", options: [{ label: "no" }] }];
	for (const id of ["full-question", "partial", "comment-only", "user-cancel", "missing-text", "missing-option-label"]) event(db, "action.request", {
		actionId: id, method: "question", questions: id === "missing-text" ? [{ id: "a", options: [{ label: "yes" }] }] :
			id === "missing-option-label" ? [{ id: "a", question: "A?", options: [{ label: "yes" }, {}] }] : questions,
	});
	event(db, "action.resolved", { actionId: "full-question", by: "user", answer: { kind: "question", outcome: "answered", answers: { a: { selected: ["yes"] }, b: { selected: ["no"] } }, comment: "keep" } });
	event(db, "action.resolved", { actionId: "partial", by: "user", answer: { kind: "question", outcome: "answered", answers: { a: { selected: ["yes"] } } } });
	event(db, "action.resolved", { actionId: "missing-option-label", by: "user", answer: { kind: "question", outcome: "answered", answers: { a: { selected: ["yes"] } } } });
	event(db, "action.resolved", { actionId: "comment-only", by: "user", answer: { kind: "question", outcome: "comment-submitted", answers: {}, comment: "keep comment" } });
	event(db, "action.resolved", { actionId: "user-cancel", by: "user", answer: { kind: "cancel", reason: "later" } });
	event(db, "action.resolved", { actionId: "orphan", by: "user", answer: { kind: "value", value: "keep orphan" } });
	event(db, "action.request", { method: "input", title: "missing id" });
	const before = db.query("SELECT * FROM events").all();
	const store = open(dir);
	expect(store.getDecisionByAlias("conv:main", "complete")).toMatchObject({ status: "delivered", bindingState: "closed", answer: { kind: "confirm", confirmed: true }, answerRoute: null });
	expect(store.getDecisionByAlias("conv:main", "denied")).toMatchObject({ status: "delivered", required: true, answer: { confirmed: false } });
	expect(store.getDecisionByAlias("conv:main", "timeout")).toMatchObject({ status: "pending", bindingState: "expired", answer: { reason: "timeout cause" } });
	for (const id of ["cancelled", "unresolved", "partial", "comment-only", "user-cancel", "missing-text", "missing-option-label", "orphan"]) {
		expect(store.getDecisionByAlias("conv:main", id)).toMatchObject({ status: "needs_review", bindingState: "unknown" });
	}
	expect(store.getDecisionByAlias("conv:main", "full-question")).toMatchObject({ status: "delivered", answer: { comment: "keep" } });
	expect(store.getDecisionByAlias("conv:main", "partial")?.payload).toEqual({ actionId: "partial", method: "question", questions });
	expect(store.getDecisionByAlias("conv:main", "missing-option-label")).toMatchObject({ reason: "legacy_missing_original", answer: { answers: { a: { selected: ["yes"] } } } });
	expect(db.query("SELECT * FROM events").all()).toEqual(before);
	expect(store.listWorks("main")).toEqual([]);
	const ids = db.query<{ id: string }, []>("SELECT id FROM decisions ORDER BY id").all();
	close(store);
	open(dir);
	expect(db.query("SELECT id FROM decisions ORDER BY id").all()).toEqual(ids);
	expect(ids).toHaveLength(13);
});

test("backfill and marker rollback on repeated interruption then migrate exactly once", () => {
	const dir = tempDir();
	const db = oldEvents(dir);
	event(db, "action.request", { actionId: "first", method: "confirm", title: "First" });
	event(db, "action.request", { actionId: "second", method: "confirm", title: "Second" });
	db.exec("CREATE TRIGGER stop_backfill BEFORE INSERT ON settings WHEN NEW.key = 'decisions_backfill_v1' BEGIN SELECT RAISE(ABORT,'backfill interrupted'); END");
	for (let attempt = 0; attempt < 2; attempt++) {
		expect(() => new Store(dir)).toThrow("backfill interrupted");
		expect(db.query("SELECT name FROM sqlite_master WHERE name = 'decisions'").all()).toEqual([]);
		expect(db.query("SELECT * FROM settings").all()).toEqual([]);
		expect(db.query("SELECT * FROM events").all()).toHaveLength(2);
	}
	db.exec("DROP TRIGGER stop_backfill");
	const store = open(dir);
	expect(store.decisionCounters().needsReview).toBe(2);
	close(store);
	expect(open(dir).decisionCounters().needsReview).toBe(2);
});

test("legacy missing options or request IDs remain review, and synthetic keys cannot collide with real aliases", () => {
	const dir = tempDir();
	const db = oldEvents(dir);
	event(db, "action.request", { method: "confirm", title: "No ID" });
	event(db, "action.request", { actionId: "event:1", method: "confirm", title: "Actual alias" });
	event(db, "action.request", { actionId: "missing-options", method: "select", title: "Lost options" });
	event(db, "action.resolved", { actionId: "missing-options", by: "timeout", answer: { kind: "cancel" } });
	const store = open(dir);
	expect(store.decisionCounters()).toMatchObject({ needsReview: 3, pending: 0 });
	expect(store.getDecisionByAlias("conv:main", "event:1")?.payload).toEqual({ actionId: "event:1", method: "confirm", title: "Actual alias" });
});

test("cancel is accepted only for a live answer, never an unknown binding", () => {
	const store = open();
	const d = store.createDecision({ ...request, bindingState: "unknown" });
	expect(() => store.submitDecision(d.id, submission(d, { cancelled: true }))).toThrow("invalid_decision_answer");
	expect(store.getDecision(d.id)?.submissionId).toBeNull();
});
