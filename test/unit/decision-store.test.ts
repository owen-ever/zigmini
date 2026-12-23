import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store, DecisionStoreError, WorkStoreError, type Decision, type DecisionRequest, type DecisionSubmission, type WorkItem, type WorkReport } from "../../src/store.ts";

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

test("waiting decision titles: pending and needs_review of main and works, oldest first; submitted, delivered and closed are not waiting", () => {
	const store = open();
	expect(store.waitingDecisionTitles()).toEqual([]);
	const pending = store.createDecision({ ...request, legacyActionId: null, payload: { title: "배포할까요?" } });
	const work = store.createDecision({ ...request, ownerConv: "other", scope: "conv:other", sourceRequestId: "w", legacyActionId: null, method: "question", required: false, payload: { title: "" } });
	const review = store.createDecision({ ...request, sourceRequestId: "r", legacyActionId: null, permission: true, payload: { title: "권한 요청: bash" } });
	store.transitionDecision(review.id, review.revision, { status: "needs_review", reason: "owner_disconnected" });
	const sent = store.createDecision({ ...request, sourceRequestId: "s", legacyActionId: null, payload: { title: "보낸 답", options: ["A", "B"] } });
	store.submitDecision(sent.id, submission(sent));
	const closed = store.createDecision({ ...request, sourceRequestId: "c", legacyActionId: null, payload: { title: "닫힌 질문" } });
	store.transitionDecision(closed.id, closed.revision, { status: "closed", reason: "user_dismissed" });
	expect(store.waitingDecisionTitles()).toEqual(["배포할까요?", "Untitled question", "권한 요청: bash"]);
	store.transitionDecision(pending.id, pending.revision, { status: "closed", reason: "answered" });
	store.transitionDecision(work.id, work.revision, { status: "closed", reason: "answered" });
	expect(store.waitingDecisionTitles()).toEqual(["권한 요청: bash"]);
});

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

test("native question replacement survives reopen and requires an exact current binding", () => {
	const dir = tempDir();
	const store = open(dir);
	store.createConversation("main", "main");
	store.setThread("main", "/sessions/main.jsonl");
	const payload = { toolCallId: "same-tool", sourceEventSeq: 0,
		questions: [{ id: "install", question: "Install?", options: [{ label: "Yes" }] }] };
	const old = store.createDecision({ ...request, sourceRequestId: "old", legacyActionId: "conv:main::old",
		method: "question", payload, deadlineAt: null });
	const closed = store.setDecisionBinding(old.id, old.revision, { state: "closed", reason: "engine_wait_closed" });
	store.transitionDecision(old.id, closed.revision, { status: "needs_review", reason: "engine_wait_closed" });
	const evidence = store.appendEvent("main", "action.resolved", {
		actionId: old.legacyActionId, by: "cancelled",
		answer: { kind: "question", outcome: "cancelled", answers: {}, comment: "" },
	});
	const replacement = store.createDecision({ ...request, sourceRequestId: "new", legacyActionId: "conv:main::new",
		method: "question", payload, deadlineAt: null });
	close(store);

	const reopened = open(dir);
	for (const binding of [undefined,
		{ sourceSessionPath: "/sessions/stale.jsonl", sourceRequestId: "new" },
		{ sourceSessionPath: "/sessions/main.jsonl", sourceRequestId: "wrong" },
	]) reopened.reconcileReissuedQuestion(replacement.id, binding);
	expect(reopened.decisionCounters().required).toBe(2);
	reopened.reconcileReissuedQuestion(replacement.id, {
		sourceSessionPath: "/sessions/main.jsonl", sourceRequestId: "new",
	});
	expect(reopened.getDecision(old.id)).toMatchObject({
		status: "closed", bindingState: "closed", reason: "replaced", supersededBy: replacement.id,
		answer: null, submissionId: null, required: true, payload,
	});
	expect(reopened.getDecision(replacement.id)).toEqual(replacement);
	expect(reopened.getEvent(evidence.seq)).toEqual(evidence);
	expect(reopened.eventsAfter("main", evidence.seq, -1)).toMatchObject([{
		type: "decision.replacement", data: {
			oldId: old.id, replacementId: replacement.id, sourceSessionPath: old.sourceSessionPath,
			details: { reason: "native_question_reissued", toolCallId: "same-tool", resolutionEventSeqs: [evidence.seq] },
		},
	}]);
	close(reopened);
	const again = open(dir);
	again.reconcileReissuedQuestion(replacement.id, { sourceSessionPath: "/sessions/main.jsonl", sourceRequestId: "new" });
	expect(again.eventsAfter("main", evidence.seq, -1)).toHaveLength(1);
	expect(again.decisionCounters()).toMatchObject({ required: 1, unresolved: 1, pending: 1 });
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

function decisionWork(store: Store) {
	return store.createWork({ ownerConv: "main", title: "Decision closure", goal: "Receive required answers", cwd: "/work",
		sessionPath: `/sessions/${crypto.randomUUID()}.jsonl`, requestKey: crypto.randomUUID(),
		sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "Await a decision" } });
}
function workDecision(store: Store, work: WorkItem, patch: Partial<DecisionRequest> = {}): Decision {
	return store.createDecision({ ...request, workId: work.id, scope: `work:${work.id}`, sourceSessionPath: work.sessionPath,
		sourceRequestId: crypto.randomUUID(), sourceCommandSeq: work.latestCommandSeq, legacyActionId: null, ...patch });
}
function workCompletion(seq: number): WorkReport {
	return { sourceKey: crypto.randomUUID(), kind: "completed", commandSeq: seq, summary: "Done", details: {} };
}
function requiredBlocked(store: Store, work: WorkItem, report: WorkReport, ids: string[]): void {
	try {
		store.recordWorkUpdate(work.id, report, "completion-cursor");
		throw new Error("expected required decision rejection");
	} catch (error) {
		expect(error).toBeInstanceOf(WorkStoreError);
		if (!(error instanceof WorkStoreError)) throw error;
		expect(error.code).toBe("required_decisions_pending");
		expect(error.ids).toEqual([...ids].sort());
	}
	expect(store.getWork(work.id)).toMatchObject({ status: "waiting_input", statusReason: "required_decisions_pending", omoCursor: null });
	expect(store["listWorkUpdates"](work.id)).toEqual([]);
}

test("a required question that expired unanswered does not block completion and closes with the work, keeping its record (bug 22)", () => {
	const dir = tempDir();
	const store = open(dir);
	const { work, command } = decisionWork(store);
	const live = workDecision(store, work);
	const expired = store.setDecisionBinding(workDecision(store, work).id, 1, { state: "expired", reason: "timeout" });
	const permission = store.setDecisionBinding(workDecision(store, work, { permission: true }).id, 1, { state: "expired", reason: "timeout" });
	requiredBlocked(store, work, workCompletion(command.seq), [live.id, permission.id]);
	expect(store.getDecision(expired.id)).toEqual(expired);
	for (const d of [live, permission]) store.transitionDecision(d.id, store.getDecision(d.id)!.revision, { status: "closed", reason: "user_cancelled" });
	store.recordWorkUpdate(work.id, workCompletion(command.seq), "completion-cursor");
	expect(store.getWork(work.id)).toMatchObject({ status: "completed", omoCursor: "completion-cursor" });
	expect(store.getDecision(expired.id)).toEqual({ ...expired, status: "closed", bindingState: "closed", reason: "work_completed",
		revision: expired.revision + 1, updatedAt: expect.any(String) });
	close(store);
	expect(open(dir).getDecision(expired.id)?.payload).toEqual(expired.payload);
});

for (const state of ["submitted", "needs_review"] as const) {
	test(`required ${state} survives expiry and blocks completion atomically across reopen`, () => {
		const dir = tempDir();
		const store = open(dir);
		const { work, command } = decisionWork(store);
		let decision = workDecision(store, work);
		decision = store.submitDecision(decision.id, { ...submission(decision),
			liveBinding: { sourceSessionPath: work.sessionPath, sourceRequestId: decision.sourceRequestId } });
		if (state === "needs_review") decision = store.transitionDecision(decision.id, decision.revision, { status: "needs_review", reason: "receipt_unknown" });
		decision = store.setDecisionBinding(decision.id, decision.revision, { state: "expired", reason: "timeout" });
		const report = workCompletion(command.seq);
		requiredBlocked(store, work, report, [decision.id]);
		expect(store.getWorkCommand(command.id)?.delivery).toBe("accepted");
		expect(store.getDecision(decision.id)).toEqual(decision);
		close(store);
		const reopened = open(dir);
		requiredBlocked(reopened, work, report, [decision.id]);
		expect(reopened.getDecision(decision.id)).toEqual(decision);
	});
}

test("a delivered answer resumes a work that waits for input only when it was the work's last unresolved decision (bug 19)", () => {
	const store = open();
	const { work, command } = decisionWork(store);
	store.setWorkCommandDelivery(command.id, "accepted");
	const answered = workDecision(store, work);
	const sibling = workDecision(store, work);
	store.recordWorkUpdate(work.id, { sourceKey: crypto.randomUUID(), kind: "question", commandSeq: command.seq, summary: "Which?", details: {} });
	const deliver = (d: Decision, owner: WorkItem = work) => {
		const submitted = store.submitDecision(d.id, { ...submission(d), liveBinding: { sourceSessionPath: owner.sessionPath, sourceRequestId: d.sourceRequestId } });
		return store.transitionDecision(d.id, submitted.revision, { status: "delivered", reason: "question_receipt" });
	};
	deliver(answered);
	expect(store.getWork(work.id)?.status).toBe("waiting_input");
	deliver(sibling);
	expect(store.getWork(work.id)).toMatchObject({ status: "running", statusReason: "decision_delivered" });
	const other = decisionWork(store);
	store.setWorkCommandDelivery(other.command.id, "accepted");
	deliver(workDecision(store, other.work), other.work);
	expect(store.getWork(other.work.id)).toMatchObject({ status: "submitted", statusReason: null });
});

test("a question report with no unresolved decision of its own work is refused and changes nothing (bug 24)", () => {
	const store = open();
	const { work, command } = decisionWork(store);
	const other = decisionWork(store);
	workDecision(store, other.work);
	const question: WorkReport = { sourceKey: "question-1", kind: "question", commandSeq: command.seq, summary: "Which?", details: {} };
	const refused = (() => { try { store.recordWorkUpdate(work.id, question); } catch (error) { return error; } })();
	expect(refused).toBeInstanceOf(WorkStoreError);
	expect(refused).toMatchObject({ code: "question_without_decision", ids: [work.id] });
	expect(store.getWork(work.id)).toMatchObject({ status: "submitted", statusReason: null });
	expect(store.getWorkCommand(command.id)?.delivery).toBe("pending");
	expect(store["listWorkUpdates"](work.id)).toEqual([]);

	const asked = workDecision(store, work);
	store.recordWorkUpdate(work.id, { ...question, sourceKey: "question-2" });
	expect(store.getWork(work.id)?.status).toBe("waiting_input");
	store.transitionDecision(asked.id, asked.revision, { status: "closed", reason: "user_cancelled" });
	store.recordWorkUpdate(work.id, { ...question, sourceKey: "progress-1", kind: "progress" });
	expect(() => store.recordWorkUpdate(work.id, { ...question, sourceKey: "question-3" })).toThrow(new WorkStoreError("question_without_decision", [work.id]));
	expect(store.getWork(work.id)?.status).toBe("running");
});

function lateAnswer(store: Store, payloadPatch: Record<string, unknown> = {}) {
	const { work, command: start } = decisionWork(store);
	store.setWorkCommandDelivery(start.id, "accepted", { disposition: "prompt_ack" });
	const original = workDecision(store, work, { bindingState: "expired" });
	const submitted = store.submitDecision(original.id, { ...submission(original), mode: "resume" });
	// This fixture exercises the completion transaction, not atomic answer-command creation.
	const command = store.addWorkCommand(work.id, { kind: "instruct", requestKey: crypto.randomUUID(), sourceSessionPath: work.sessionPath,
		payload: { decision_id: submitted.id, decision_operation: "answer", decision_revision: submitted.submissionRevision,
			submission_id: submitted.submissionId, response: submitted.answer, ...payloadPatch } });
	const decision = store.transitionDecision(submitted.id, submitted.revision, { status: "needs_review", reason: "receipt_unknown", commandId: command.id });
	return { work, command, decision };
}

test("correlated ordinary answer report reconciles lost ACK before the required guard and allows completion", () => {
	const store = open();
	const { work, command, decision } = lateAnswer(store);
	store.setWorkCommandDelivery(command.id, "sending");
	store.setWorkCommandDelivery(command.id, "unknown", { error: "ack_timeout" });
	const report = workCompletion(command.seq);
	store.recordWorkUpdate(work.id, report, "answer-complete");
	expect(store.getDecision(decision.id)).toMatchObject({ status: "delivered", answerRoute: "follow_up_command", reason: "command_receipt", revision: decision.revision + 1 });
	expect(store.getWorkCommand(command.id)).toMatchObject({ delivery: "accepted", disposition: "work_report" });
	expect(store.getWork(work.id)).toMatchObject({ status: "completed", omoCursor: "answer-complete" });
	expect(store.recordWorkUpdate(work.id, report).sourceKey).toBe(report.sourceKey);
	expect(store["listWorkUpdates"](work.id)).toHaveLength(1);
	expect(store.getDecision(decision.id)?.revision).toBe(decision.revision + 1);
});

for (const mismatch of [
	{ decision_operation: "recheck" }, { decision_operation: "request_permission" }, { decision_id: "another" },
	{ submission_id: "another" }, { decision_revision: 999 }, { response: { value: "B" } },
]) {
	test(`nonmatching command receipt cannot resolve a decision: ${JSON.stringify(mismatch)}`, () => {
		const store = open();
		const { work, command, decision } = lateAnswer(store, mismatch);
		requiredBlocked(store, work, workCompletion(command.seq), [decision.id]);
		expect(store.getWorkCommand(command.id)?.delivery).toBe("accepted");
		expect(store.getDecision(decision.id)).toEqual(decision);
	});
}

test("one delivered sibling does not erase the remaining required decision", () => {
	const store = open();
	const { work, command, decision } = lateAnswer(store);
	const sibling = workDecision(store, work, { bindingState: "live" });
	requiredBlocked(store, work, workCompletion(command.seq), [sibling.id]);
	expect(store.getDecision(decision.id)?.status).toBe("delivered");
	expect(store.getDecision(sibling.id)?.status).toBe("pending");
});

test("permission re-request ACK blocks both before and after an unanswered native replacement exists", () => {
	const store = open();
	const { work, command: start } = decisionWork(store);
	store.setWorkCommandDelivery(start.id, "accepted");
	const old = workDecision(store, work, { permission: true, bindingState: "expired" });
	const command = store.addWorkCommand(work.id, { kind: "instruct", requestKey: crypto.randomUUID(), sourceSessionPath: work.sessionPath,
		payload: { decision_id: old.id, decision_operation: "request_permission" } });
	requiredBlocked(store, work, workCompletion(command.seq), [old.id]);
	const currentWork = store.getWork(work.id);
	if (!currentWork) throw new Error("work_missing");
	const replacement = workDecision(store, currentWork, { permission: true });
	requiredBlocked(store, work, workCompletion(command.seq), [old.id, replacement.id]);
	expect(store.getDecision(old.id)?.status).toBe("pending");
	expect(store.getDecision(replacement.id)?.status).toBe("pending");
});

test("cancelled user intent remains required even after a completed worker report", () => {
	const store = open();
	const { work, command } = decisionWork(store);
	const question = workDecision(store, work);
	const deferred = store.submitDecision(question.id, { ...submission(question, { cancelled: true }),
		liveBinding: { sourceSessionPath: work.sessionPath, sourceRequestId: question.sourceRequestId } });
	requiredBlocked(store, work, workCompletion(command.seq), [deferred.id]);
	expect(store.getDecision(deferred.id)).toMatchObject({ reason: "user_deferred", status: "needs_review" });
});

test("completion observes a required decision committed by another Store connection", () => {
	const dir = tempDir();
	const first = open(dir);
	const second = open(dir);
	const { work, command } = decisionWork(first);
	const required = workDecision(second, work, { bindingState: "unknown" });
	requiredBlocked(first, work, workCompletion(command.seq), [required.id]);
});

for (const terminal of ["failed", "cancelled"] as const) {
	test(`${terminal} closes only its own unresolved decisions and keeps delivered evidence`, () => {
		const store = open();
		const { work, command } = decisionWork(store);
		const other = decisionWork(store);
		const foreign = workDecision(store, other.work);
		const required = workDecision(store, work);
		const optional = workDecision(store, work, { required: false, bindingState: "unknown" });
		const answered = workDecision(store, work);
		const submitted = store.submitDecision(answered.id, { ...submission(answered), liveBinding: { sourceSessionPath: work.sessionPath, sourceRequestId: answered.sourceRequestId } });
		const delivered = store.transitionDecision(answered.id, submitted.revision, { status: "delivered", reason: "matched_receipt" });
		store.recordWorkUpdate(work.id, { ...workCompletion(command.seq), kind: terminal });
		for (const d of [required, optional]) expect(store.getDecision(d.id)).toMatchObject({ status: "closed", bindingState: "closed", reason: `work_${terminal}`, revision: d.revision + 1 });
		expect(store.getDecision(delivered.id)).toEqual(delivered);
		expect(store.getDecision(foreign.id)).toEqual(foreign);
	});
}

test("optional leftovers close on completion, while unknown observations never close required decisions", () => {
	const store = open();
	const first = decisionWork(store);
	const optional = workDecision(store, first.work, { required: false });
	store.recordWorkUpdate(first.work.id, workCompletion(first.command.seq));
	expect(store.getDecision(optional.id)).toMatchObject({ status: "closed", reason: "work_completed" });
	const second = decisionWork(store);
	const required = workDecision(store, second.work);
	store.observeWork(second.work.id, "unknown", "omo_disconnected");
	expect(store.getDecision(required.id)).toEqual(required);
});

for (const fault of [
	"BEFORE UPDATE OF status ON decisions WHEN NEW.status = 'delivered'",
	"BEFORE INSERT ON work_updates",
	"BEFORE UPDATE OF omo_cursor ON work_items",
]) {
	test(`answer receipt and completion roll back together: ${fault}`, () => {
		const dir = tempDir();
		const store = open(dir);
		const { work, command, decision } = lateAnswer(store);
		const beforeWork = store.getWork(work.id);
		const db = database(dir);
		db.exec(`CREATE TRIGGER completion_fault ${fault} BEGIN SELECT RAISE(ABORT,'completion interrupted'); END`);
		expect(() => store.recordWorkUpdate(work.id, workCompletion(command.seq), "new-cursor")).toThrow("completion interrupted");
		expect(store.getWork(work.id)).toEqual(beforeWork);
		expect(store.getDecision(decision.id)).toEqual(decision);
		expect(store.getWorkCommand(command.id)?.delivery).toBe("pending");
		expect(store["listWorkUpdates"](work.id)).toEqual([]);
	});
}

test("a waiting_input write fault also rolls back the positive command receipt", () => {
	const dir = tempDir();
	const store = open(dir);
	const { work, command } = decisionWork(store);
	const decision = workDecision(store, work);
	database(dir).exec("CREATE TRIGGER waiting_fault BEFORE UPDATE OF status ON work_items WHEN NEW.status = 'waiting_input' BEGIN SELECT RAISE(ABORT,'waiting interrupted'); END");
	expect(() => store.recordWorkUpdate(work.id, workCompletion(command.seq))).toThrow("waiting interrupted");
	expect(store.getWorkCommand(command.id)?.delivery).toBe("pending");
	expect(store.getWork(work.id)?.status).toBe("submitted");
	expect(store.getDecision(decision.id)).toEqual(decision);
});

test("a stale completion remains history rather than waiting_input for a newer instruction", () => {
	const store = open();
	const { work, command } = decisionWork(store);
	const decision = workDecision(store, work);
	store.addWorkCommand(work.id, { kind: "instruct", requestKey: crypto.randomUUID(), sourceSessionPath: work.sessionPath, payload: { instructions: "New task context" } });
	store.recordWorkUpdate(work.id, workCompletion(command.seq));
	expect(store.getWork(work.id)?.status).toBe("submitted");
	expect(store.getDecision(decision.id)).toEqual(decision);
});

test("atomic ordinary claim creates exactly one command and dedupes after reopen", () => {
	const dir = tempDir();
	const store = open(dir);
	const { work, command } = decisionWork(store);
	store.setWorkCommandDelivery(command.id, "accepted");
	const decision = workDecision(store, work, { bindingState: "expired" });
	const answer = {
		expectedRevision: decision.revision, submissionId: crypto.randomUUID(),
		mode: "resume" as const, response: { value: "A" },
	};
	const first = store.claimDecision(decision.id, answer);
	expect(first.fresh).toBe(true);
	expect(first.decision).toMatchObject({
		status: "submitted", answerRoute: "follow_up_command",
		submissionRevision: decision.revision, commandId: first.operation?.data.commandId,
	});
	expect(store["listWorkCommands"](work.id)).toHaveLength(2);
	expect(store.getWorkCommand(first.decision.commandId!)?.payload).toMatchObject({
		decision_id: decision.id, decision_operation: "answer",
		decision_revision: decision.revision, submission_id: answer.submissionId,
		response: answer.response,
	});
	close(store);
	const reopened = open(dir);
	expect(reopened.claimDecision(decision.id, answer)).toMatchObject({ fresh: false, decision: first.decision });
	expect(reopened["listWorkCommands"](work.id)).toHaveLength(2);
	expect(() => reopened.claimDecision(decision.id, { ...answer, response: { value: "B" } })).toThrow("submission_conflict");
});

for (const fault of [
	"BEFORE INSERT ON work_commands",
	"BEFORE INSERT ON events WHEN NEW.type = 'decision.operation'",
]) {
	test(`answer route, command and request key roll back together: ${fault}`, () => {
		const dir = tempDir();
		const store = open(dir);
		const { work } = decisionWork(store);
		const decision = workDecision(store, work, { bindingState: "expired" });
		const answer = {
			expectedRevision: decision.revision, submissionId: crypto.randomUUID(),
			mode: "resume" as const, response: { value: "A" },
		};
		const db = database(dir);
		db.exec(`CREATE TRIGGER claim_fault ${fault} BEGIN SELECT RAISE(ABORT,'claim interrupted'); END`);
		expect(() => store.claimDecision(decision.id, answer)).toThrow("claim interrupted");
		expect(store.getDecision(decision.id)).toEqual(decision);
		expect(store.decisionOperation(answer.submissionId)).toBeNull();
		expect(store["listWorkCommands"](work.id)).toHaveLength(1);
		db.exec("DROP TRIGGER claim_fault");
		expect(store.claimDecision(decision.id, answer).fresh).toBe(true);
		expect(store["listWorkCommands"](work.id)).toHaveLength(2);
	});
}

test("main late answer and accepted-user pending intent commit together", () => {
	const dir = tempDir();
	const store = open(dir);
	store.createConversation("main", "main");
	store.setThread("main", request.sourceSessionPath!);
	const decision = store.createDecision({ ...request, bindingState: "expired" });
	const answer = {
		expectedRevision: decision.revision, submissionId: crypto.randomUUID(),
		mode: "resume" as const, response: { value: "A" },
	};
	const db = database(dir);
	db.exec("CREATE TRIGGER main_claim_fault BEFORE INSERT ON events WHEN NEW.type = 'decision.operation' BEGIN SELECT RAISE(ABORT,'main claim interrupted'); END");
	expect(() => store.claimDecision(decision.id, answer)).toThrow("main claim interrupted");
	expect(store.pendingMainUsers("main")).toEqual([]);
	expect(store.getDecision(decision.id)).toEqual(decision);
	db.exec("DROP TRIGGER main_claim_fault");
	const claimed = store.claimDecision(decision.id, answer);
	expect(store.pendingMainUsers("main")).toHaveLength(1);
	expect(claimed.operation?.data.mainInputSeq).toBe(store.pendingMainUsers("main")[0]?.seq);
	expect(store.pendingMainUsers("main")[0]?.data).toMatchObject({
		decision_id: decision.id, decision_operation: "answer",
	});
	expect(store.claimDecision(decision.id, answer).fresh).toBe(false);
	expect(store.pendingMainUsers("main")).toHaveLength(1);
});

test("two Store connections cannot create two answer commands", () => {
	const dir = tempDir();
	const first = open(dir);
	const second = open(dir);
	const { work } = decisionWork(first);
	const decision = workDecision(first, work, { bindingState: "expired" });
	first.claimDecision(decision.id, {
		expectedRevision: decision.revision, submissionId: crypto.randomUUID(),
		mode: "resume", response: { value: "A" },
	});
	expect(() => second.claimDecision(decision.id, {
		expectedRevision: decision.revision, submissionId: crypto.randomUUID(),
		mode: "resume", response: { value: "B" },
	})).toThrow("decision_conflict");
	expect(second["listWorkCommands"](work.id)).toHaveLength(2);
});

test("an uncertain live answer can recheck without changing its answer or route", () => {
	const store = open();
	const { work } = decisionWork(store);
	const decision = workDecision(store, work);
	const live = store.claimDecision(decision.id, {
		expectedRevision: decision.revision, submissionId: crypto.randomUUID(),
		mode: "answer", response: { value: "A" },
	}, { sourceSessionPath: work.sessionPath, sourceRequestId: decision.sourceRequestId });
	const review = store.transitionDecision(decision.id, live.decision.revision, { status: "needs_review", reason: "receipt_unknown" });
	const input = { expectedRevision: review.revision, submissionId: crypto.randomUUID(), mode: "recheck" as const };
	const recheck = store.claimDecision(decision.id, input);
	expect(recheck.decision).toMatchObject({
		answer: review.answer, answerRoute: "live_response",
		submissionId: review.submissionId, submissionRevision: review.submissionRevision,
	});
	const payload = store.getWorkCommand(recheck.operation!.data.commandId!)!.payload as Record<string, unknown>;
	expect(payload.decision_operation).toBe("recheck");
	expect(payload).not.toHaveProperty("response");
	expect(payload).not.toHaveProperty("answer");
	expect(payload).not.toHaveProperty("answers");
	expect(store.claimDecision(decision.id, input).fresh).toBe(false);
	expect(store["listWorkCommands"](work.id)).toHaveLength(2);
});

test("sibling answer commands do not stale one another but general instructions do", () => {
	const store = open();
	const { work } = decisionWork(store);
	const first = workDecision(store, work, { bindingState: "expired" });
	const second = workDecision(store, work, { bindingState: "expired" });
	store.claimDecision(first.id, {
		expectedRevision: first.revision, submissionId: crypto.randomUUID(),
		mode: "resume", response: { value: "A" },
	});
	expect(store.decisionContextReason(second)).toBeNull();
	expect(store.claimDecision(second.id, {
		expectedRevision: second.revision, submissionId: crypto.randomUUID(),
		mode: "resume", response: { value: "B" },
	}).fresh).toBe(true);
	const current = store.getWork(work.id)!;
	const third = workDecision(store, current, { bindingState: "expired" });
	store.addWorkCommand(work.id, {
		kind: "instruct", requestKey: crypto.randomUUID(), sourceSessionPath: work.sessionPath,
		payload: { instructions: "Change the requirements" },
	});
	expect(() => store.claimDecision(third.id, {
		expectedRevision: third.revision, submissionId: crypto.randomUUID(),
		mode: "resume", response: { value: "A" },
	})).toThrow("decision_conflict");
	expect(store.getDecision(third.id)).toMatchObject({ status: "needs_review", reason: "context_changed" });
});

test("ordinary recheck explicitly replaces the question, accepts a new answer, and permits completion", () => {
	const store = open();
	const { work, command: start } = decisionWork(store);
	store.setWorkCommandDelivery(start.id, "accepted");
	const old = workDecision(store, work, { bindingState: "unknown" });
	const control = store.claimDecision(old.id, {
		expectedRevision: old.revision, submissionId: crypto.randomUUID(), mode: "recheck",
	});
	const recheckCommand = store.getWorkCommand(control.operation!.data.commandId!)!;
	const unrelated = workDecision(store, store.getWork(work.id)!, { required: false });
	expect(store.getDecision(old.id)?.supersededBy).toBeNull();
	const report: WorkReport = {
		sourceKey: "explicit-replacement-report", kind: "question", commandSeq: recheckCommand.seq,
		summary: "Current question", details: {
			replaces_decision_id: old.id,
			replacement: { method: "select", payload: { title: "New question", options: ["C", "D"] }, required: true },
		},
	};
	store.recordWorkUpdate(work.id, report);
	const replacementId = store.getDecision(old.id)?.supersededBy;
	expect(replacementId).toBeString();
	expect(replacementId).not.toBe(unrelated.id);
	const replacement = store.getDecision(replacementId!)!;
	expect(replacement).toMatchObject({ status: "pending", bindingState: "closed", reason: "report_only", required: true });
	const card = store.recentEvents("main").find((event) => event.type === "action.request" &&
		(event.data as { decisionId?: string }).decisionId === replacement.id);
	expect(card?.data).toMatchObject({
		conv: "main", createdAt: Date.parse(replacement.createdAt), deadlineAt: null,
		decisionId: replacement.id, actionId: replacement.legacyActionId,
	});
	expect(store.getDecision(old.id)).toMatchObject({ status: "closed", reason: "replaced" });
	expect(() => store.recordWorkUpdate(work.id, workCompletion(recheckCommand.seq))).toThrow("required_decisions_pending");
	const answer = store.claimDecision(replacement.id, {
		expectedRevision: replacement.revision, submissionId: crypto.randomUUID(),
		mode: "resume", response: { value: "C" },
	});
	const answerCommand = store.getWorkCommand(answer.operation!.data.commandId!)!;
	store.recordWorkUpdate(work.id, workCompletion(answerCommand.seq));
	expect(store.getDecision(replacement.id)?.status).toBe("delivered");
	expect(store.getWork(work.id)?.status).toBe("completed");
});

test("replacement fault rolls back new question, old closure, receipt and work report", () => {
	const dir = tempDir();
	const store = open(dir);
	const { work } = decisionWork(store);
	const old = workDecision(store, work, { bindingState: "unknown" });
	const control = store.claimDecision(old.id, {
		expectedRevision: old.revision, submissionId: crypto.randomUUID(), mode: "recheck",
	});
	const command = store.getWorkCommand(control.operation!.data.commandId!)!;
	database(dir).exec("CREATE TRIGGER replacement_fault BEFORE INSERT ON events WHEN NEW.type = 'decision.replacement' BEGIN SELECT RAISE(ABORT,'replacement interrupted'); END");
	expect(() => store.recordWorkUpdate(work.id, {
		sourceKey: "replacement-fault", kind: "question", commandSeq: command.seq,
		summary: "Replace", details: {
			replaces_decision_id: old.id,
			replacement: { method: "confirm", payload: { title: "Current?" }, required: true },
		},
	})).toThrow("replacement interrupted");
	expect(store.getDecision(old.id)).toEqual(control.decision);
	expect(store["allDecisions"]()).toHaveLength(1);
	expect(store.getWorkCommand(command.id)?.delivery).toBe("pending");
	expect(store["listWorkUpdates"](work.id)).toEqual([]);
});

test("main history requires the exact accepted envelope in the current owning session", () => {
	const store = open();
	store.createConversation("main", "main");
	store.setThread("main", request.sourceSessionPath!);
	const decision = store.createDecision({ ...request, bindingState: "expired" });
	const claim = store.claimDecision(decision.id, {
		expectedRevision: decision.revision, submissionId: crypto.randomUUID(),
		mode: "resume", response: { value: "A" },
	});
	const input = store.getEvent(claim.operation!.data.mainInputSeq!)!;
	const text = (input.data as { text: string }).text;
	store.reconcileMainDecisionHistory("main", "/wrong-session", [text]);
	expect(store.getDecision(decision.id)?.status).toBe("submitted");
	store.reconcileMainDecisionHistory("main", request.sourceSessionPath!, [text.replace('"value":"A"', '"value":"B"')]);
	expect(store.getDecision(decision.id)?.status).toBe("submitted");
	store.reconcileMainDecisionHistory("main", request.sourceSessionPath!, [`handoff\n${text}`]);
	expect(store.getDecision(decision.id)?.status).toBe("delivered");
});

test("known terminal work rejects a new late-answer command", () => {
	const store = open();
	const { work, command } = decisionWork(store);
	store.recordWorkUpdate(work.id, workCompletion(command.seq));
	const decision = workDecision(store, work, { bindingState: "expired" });
	for (const mode of ["resume", "recheck"] as const) {
		const common = { expectedRevision: decision.revision, submissionId: crypto.randomUUID() };
		expect(() => store.claimDecision(decision.id, mode === "resume"
			? { ...common, mode, response: { value: "A" } }
			: { ...common, mode })).toThrow("decision_conflict");
	}
	expect(store["listWorkCommands"](work.id)).toHaveLength(1);
	expect(store.getWork(work.id)?.status).toBe("completed");
});

test("a rechecked work dialog card whose answer the dialog consumed closes only from its own work session, then the work completes (bug 401)", () => {
	const store = open();
	const { work, command } = decisionWork(store);
	store.setWorkCommandDelivery(command.id, "accepted", { disposition: "test" });
	const rechecked = (patch: Partial<DecisionRequest>) => {
		const created = workDecision(store, work, { required: true, deadlineAt: null, payload: { title: "GIT_GUARD_BLOCKED commit", options: ["Proceed", "Stop"] }, ...patch });
		const answered = store.submitDecision(created.id, { expectedRevision: created.revision, submissionId: crypto.randomUUID(), mode: "answer",
			response: { value: "Stop" }, liveBinding: { sourceSessionPath: work.sessionPath, sourceRequestId: created.sourceRequestId } });
		const review = store.transitionDecision(answered.id, answered.revision, { status: "needs_review", reason: "receipt_unknown" });
		const claim = store.claimDecision(review.id, { expectedRevision: review.revision, submissionId: crypto.randomUUID(), mode: "recheck" });
		const control = store.getWorkCommand(claim.operation!.data.commandId!)!;
		return { id: review.id, control, submissionId: claim.operation!.data.request.submissionId };
	};
	const card = rechecked({});
	const permission = rechecked({ permission: true });
	// The recheck tells the work about the closing path only for the dialog card.
	expect(JSON.stringify((card.control.payload as { instructions: string }).instructions)).toContain("answer_consumed");
	expect(JSON.stringify((permission.control.payload as { instructions: string }).instructions)).not.toContain("answer_consumed");
	const details = { replaces_decision_id: card.id, submission_id: card.submissionId, answer_consumed: true };
	// Another source session cannot close it.
	expect(() => store.replaceDecisionFromReport({ scope: `work:${work.id}`, sourceSessionPath: "/sessions/other.jsonl",
		reportId: JSON.stringify(["/sessions/other.jsonl", "forged"]), commandId: card.control.id, details })).toThrow("decision_conflict");
	expect(store.getDecision(card.id)?.status).toBe("submitted");
	requiredBlocked(store, work, workCompletion(permission.control.seq), [card.id, permission.id].sort());
	// The owning work session closes it and its completion on the same report is accepted.
	const report: WorkReport = { sourceKey: JSON.stringify([work.sessionPath, "consumed"]), kind: "progress", commandSeq: card.control.seq,
		summary: "The dialog already received the answer", details };
	store.recordWorkUpdate(work.id, report);
	expect(store.getDecision(card.id)).toMatchObject({ status: "closed", reason: "dialog_answer_consumed", supersededBy: null });
	const events = store.recentEvents("main");
	expect(store.replaceDecisionFromReport({ scope: `work:${work.id}`, sourceSessionPath: work.sessionPath, reportId: report.sourceKey,
		commandId: card.control.id, details }).id).toBe(card.id);
	expect(store.recentEvents("main")).toEqual(events);
	// The permission still has no such path.
	expect(() => store.recordWorkUpdate(work.id, { ...report, sourceKey: JSON.stringify([work.sessionPath, "permission"]), commandSeq: permission.control.seq,
		details: { replaces_decision_id: permission.id, submission_id: permission.submissionId, answer_consumed: true } })).toThrow("invalid_decision");
	// Bug 591: the refused report shows on the card instead of leaving it waiting for a recheck result.
	expect(store.getDecision(permission.id)).toMatchObject({ status: "needs_review", reason: "replacement_rejected" });
});

test("main replacement reports bind owner, received command and exact question; valid replay is idempotent", () => {
	const store = open();
	const path = "/sessions/main.jsonl";
	store.createConversation("main", "main");
	store.setThread("main", path);
	store.createConversation("other", "other");
	store.setThread("other", "/sessions/other.jsonl");
	const old = store.createDecision({
		...request, sourceSessionPath: path, sourceRequestId: "main-old", legacyActionId: null, bindingState: "unknown",
	});
	const foreign = store.createDecision({
		...request, ownerConv: "other", scope: "conv:other", sourceSessionPath: "/sessions/other.jsonl",
		sourceRequestId: "foreign", legacyActionId: null, bindingState: "unknown",
	});
	const work = decisionWork(store);
	const workerQuestion = workDecision(store, work.work);
	const submissionId = crypto.randomUUID();
	const claim = store.claimDecision(old.id, { expectedRevision: old.revision, submissionId, mode: "recheck" });
	const message = (store.getEvent(claim.operation!.data.mainInputSeq!)!.data as { text: string }).text;
	const report = {
		report_id: JSON.stringify([path, "main-question-report"]), owner_conv: "main",
		work_id: null, command_id: submissionId, command_seq: null, kind: "question", summary: "Current question",
		details: {
			replaces_decision_id: old.id, submission_id: submissionId,
			replacement: { method: "select", required: true, payload: { title: "Current", options: ["C"] } },
		},
	};
	for (const patch of [
		{ kind: "completed" },
		{ owner_conv: "other" },
		{ work_id: work.work.id },
		{ command_seq: 1 },
		{ command_id: crypto.randomUUID() },
		{ report_id: JSON.stringify(["/sessions/other.jsonl", "wrong-source"]) },
		{ details: { ...report.details, replaces_decision_id: foreign.id } },
		{ details: { ...report.details, replaces_decision_id: workerQuestion.id } },
	]) {
		expect(() => store.recordMainDecisionReport("main", path, { ...report, ...patch }, [message]))
			.toThrow("invalid_decision");
	}
	expect(() => store.recordMainDecisionReport("main", "/sessions/retired.jsonl", report, [message]))
		.toThrow("invalid_decision");
	expect(() => store.recordMainDecisionReport("main", path, report, [message.replace(submissionId, "different")]))
		.toThrow("invalid_decision");
	expect(store.getDecision(old.id)).toEqual(claim.decision);
	expect(store.getDecision(foreign.id)).toEqual(foreign);
	expect(store.getDecision(workerQuestion.id)).toEqual(workerQuestion);
	const replacement = store.recordMainDecisionReport("main", path, report, [message]);
	expect(replacement).toMatchObject({ scope: "conv:main", status: "pending", bindingState: "closed", required: true });
	expect(store.getDecision(old.id)?.supersededBy).toBe(replacement.id);
	const before = store.recentEvents("main");
	expect(store.recordMainDecisionReport("main", path, report, [message]).id).toBe(replacement.id);
	expect(store.recentEvents("main")).toEqual(before);
});

test("main recheck links an already answered newer question by replacement_decision_id; foreign, stale and mismatched links stay rejected", () => {
	const store = open();
	const path = "/sessions/main.jsonl";
	store.createConversation("main", "main");
	store.setThread("main", path);
	store.createConversation("other", "other");
	store.setThread("other", "/sessions/other.jsonl");
	const old = store.createDecision({
		...request, sourceSessionPath: path, sourceRequestId: "main-old", legacyActionId: null, bindingState: "unknown",
	});
	const stale = store.createDecision({
		...request, sourceSessionPath: path, sourceRequestId: "main-stale", legacyActionId: null, payload: { title: "Stale", sourceEventSeq: 0 },
	});
	const submissionId = crypto.randomUUID();
	const claim = store.claimDecision(old.id, { expectedRevision: old.revision, submissionId, mode: "recheck" });
	const seq = claim.operation!.data.mainInputSeq!;
	const message = (store.getEvent(seq)!.data as { text: string }).text;
	const fresh = (sourceRequestId: string, patch: Partial<DecisionRequest> = {}) => store.createDecision({
		...request, sourceSessionPath: path, sourceRequestId, legacyActionId: null, payload: { title: "New", options: ["A", "B"], sourceEventSeq: seq }, ...patch,
	});
	const answered = fresh("main-new");
	store.submitDecision(answered.id, submission(answered));
	store.transitionDecision(answered.id, 2, { status: "delivered", reason: "matched_receipt" });
	const foreign = fresh("foreign", { ownerConv: "other", scope: "conv:other", sourceSessionPath: "/sessions/other.jsonl" });
	const permission = fresh("permission", { permission: true });
	const report = (details: Record<string, unknown>) => ({
		report_id: JSON.stringify([path, crypto.randomUUID()]), owner_conv: "main", work_id: null, command_id: submissionId,
		command_seq: null, kind: "question", summary: "Answered question",
		details: { replaces_decision_id: old.id, submission_id: submissionId, ...details },
	});
	for (const details of [
		{ replacement_decision_id: old.id },
		{ replacement_decision_id: stale.id },
		{ replacement_decision_id: foreign.id },
		{ replacement_decision_id: permission.id },
		{ replacement_decision_id: crypto.randomUUID() },
		{ replacement_decision_id: answered.id, replacement: { method: "select", payload: { title: "Both" } } },
	]) {
		expect(() => store.recordMainDecisionReport("main", path, report(details), [message])).toThrow("invalid_decision");
	}
	// Without the received recheck envelope in the session history nothing is linked.
	expect(() => store.recordMainDecisionReport("main", path, report({ replacement_decision_id: answered.id }), []))
		.toThrow("invalid_decision");
	expect(() => store.recordMainDecisionReport("main", path,
		report({ submission_id: crypto.randomUUID(), replacement_decision_id: answered.id }), [message])).toThrow("submission_conflict");
	expect(store.getDecision(old.id)).toEqual(claim.decision);
	const linked = store.recordMainDecisionReport("main", path, report({ replacement_decision_id: answered.id }), [message]);
	expect(linked.id).toBe(answered.id);
	expect(store.getDecision(answered.id)?.status).toBe("delivered");
	expect(store.getDecision(old.id)).toMatchObject({ status: "closed", reason: "replaced", supersededBy: answered.id });
});
