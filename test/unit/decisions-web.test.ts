import { expect, test } from "bun:test";
import type { DecisionCountersInfo, DecisionInfo } from "../../src/protocol.ts";
import {
	actionMatchesDecision, applyDecision, applyPage, applyUpdate, badgeCount, beginSubmit, buildRequest, composeResponse, createInbox,
	decisionForAction, dropSocketSubmissions, endSocketActionSubmit, endSocketSubmit, endSubmit, interpretAnswerResponse, isSubmitting, noteConflict,
	originalActionId, originalChoices, presentation, questionTitle, reference, sortedDecisions, speechTextForTurn, submitKey,
} from "../../web/decisions.js";

const COUNTERS: DecisionCountersInfo = { pending: 2, submitted: 1, needsReview: 1, unresolved: 4, required: 4 };

function decision(patch: Partial<DecisionInfo> = {}): DecisionInfo {
	return {
		id: "d1", revision: 1, ownerConv: "main", scope: "conv:main", workId: null,
		sourceSessionPath: "/sessions/main.jsonl", sourceRequestId: "req-1", sourceCommandSeq: null,
		legacyActionId: "conv:main::req-1", method: "select", permission: false, required: true,
		payload: { title: "Choose", options: ["A", "B"] }, bindingState: "live", deadlineAt: null,
		status: "pending", submissionId: null, submissionRevision: null, submissionMode: null, answer: null,
		commandId: null, answerRoute: null, supersededBy: null, reason: null,
		createdAt: "2026-09-30T10:00:00.000Z", updatedAt: "2026-09-30T10:00:00.000Z", work: null,
		allowedActions: ["answer"], ...patch,
	};
}

test("same-revision events refresh global counters while decision bodies still require a higher revision", () => {
	const inbox = createInbox();
	expect(applyUpdate(inbox, { decision: decision(), counters: COUNTERS })).toEqual({ changed: true, removed: false });
	expect(inbox.counters).toEqual(COUNTERS);
	const fresh = { ...COUNTERS, pending: 1, needsReview: 0, unresolved: 2 };
	expect(applyUpdate(inbox, { decision: decision({ revision: 1, status: "needs_review" }), counters: fresh })).toEqual({ changed: false, removed: false });
	expect(inbox.items.get("d1")?.status).toBe("pending");
	expect(inbox.counters).toEqual(fresh);
	expect(applyDecision(inbox, decision({ revision: 3, status: "delivered" }))).toEqual({ changed: true, removed: true });
	expect(inbox.items.has("d1")).toBe(false);
	expect(applyDecision(inbox, decision({ revision: 2, status: "submitted" }))).toEqual({ changed: false, removed: false });
	expect(inbox.items.has("d1")).toBe(false);
});

test("a newer terminal event outside page one keeps its counters when an older reset response arrives", () => {
	const inbox = createInbox();
	const requestCounterEpoch = inbox.counterEpoch;
	const terminalCounters = { ...COUNTERS, pending: 1, submitted: 0, needsReview: 0, unresolved: 1, required: 1 };
	applyUpdate(inbox, {
		decision: decision({ id: "page2", revision: 2, status: "delivered", allowedActions: [] }),
		counters: terminalCounters,
	});
	applyPage(inbox, {
		decisions: [decision({ id: "page1" })],
		counters: { ...COUNTERS, pending: 9, unresolved: 9, required: 9 },
		nextCursor: "older",
	}, { reset: true, counterEpoch: requestCounterEpoch });
	expect(inbox.revisions.get("page2")).toBe(2);
	expect(inbox.items.has("page2")).toBe(false);
	expect(inbox.counters).toEqual(terminalCounters);
});

test("a stale reset page cannot resurrect a decision resolved while that page was loading", () => {
	const inbox = createInbox();
	applyDecision(inbox, decision({ id: "page1" }));
	const requestCounterEpoch = inbox.counterEpoch;
	applyUpdate(inbox, {
		decision: decision({ id: "page1", revision: 2, status: "delivered", allowedActions: [] }),
		counters: { ...COUNTERS, pending: 1, unresolved: 1, required: 1 },
	});
	applyPage(inbox, {
		decisions: [decision({ id: "page1", revision: 1 })],
		counters: COUNTERS,
		nextCursor: null,
	}, { reset: true, counterEpoch: requestCounterEpoch });
	expect(inbox.revisions.get("page1")).toBe(2);
	expect(inbox.items.has("page1")).toBe(false);
});

test("a reset page replaces the loaded set but keeps a locally newer revision; later pages merge", () => {
	const inbox = createInbox();
	applyPage(inbox, {
		decisions: [decision({ id: "old", createdAt: "2026-09-29T00:00:00.000Z" })],
		counters: COUNTERS, nextCursor: null,
	});
	applyDecision(inbox, decision({ id: "d1", revision: 5, status: "needs_review", allowedActions: ["recheck"] }));
	applyPage(inbox, {
		decisions: [decision({ id: "d1", revision: 4 }), decision({ id: "d2", createdAt: "2026-09-30T11:00:00.000Z" })],
		counters: { ...COUNTERS, pending: 1 }, nextCursor: "c1",
	}, { reset: true });
	expect(sortedDecisions(inbox).map((d: DecisionInfo) => d.id)).toEqual(["d2", "d1"]);
	expect(inbox.items.get("d1")?.revision).toBe(5);
	expect(inbox.items.has("old")).toBe(false);
	expect(inbox.nextCursor).toBe("c1");
	expect(inbox.counters?.pending).toBe(1);
	applyPage(inbox, { decisions: [decision({ id: "d0", createdAt: "2026-09-28T00:00:00.000Z" })], counters: COUNTERS, nextCursor: null });
	expect(sortedDecisions(inbox).map((d: DecisionInfo) => d.id)).toEqual(["d2", "d1", "d0"]);
	expect(inbox.nextCursor).toBeNull();
	expect(inbox.loaded).toBe(true);
});

test("the badge counts pending plus needs_review from server counters, not from loaded items", () => {
	expect(badgeCount(null)).toBe(0);
	expect(badgeCount(COUNTERS)).toBe(3);
	const inbox = createInbox();
	applyPage(inbox, { decisions: [], counters: { ...COUNTERS, pending: 40, needsReview: 2 }, nextCursor: "more" });
	expect(badgeCount(inbox.counters)).toBe(42);
	expect(inbox.items.size).toBe(0);
});

test("presentation follows allowedActions: live answers, expired ordinary resumes, expired permission only requests anew", () => {
	expect(presentation(decision())).toMatchObject({ kind: "live", mode: "answer", form: true, recheck: false });
	expect(presentation(decision({ bindingState: "expired", allowedActions: ["resume", "recheck"] })))
		.toMatchObject({ kind: "resume", mode: "resume", form: true, recheck: true });
	expect(presentation(decision({ permission: true, bindingState: "expired", allowedActions: ["request_permission", "recheck"] })))
		.toMatchObject({ kind: "permission", mode: "request_permission", form: false, recheck: true });
	expect(presentation(decision({ bindingState: "unknown", status: "needs_review", allowedActions: ["recheck"] })))
		.toMatchObject({ kind: "recheck", mode: "recheck", form: false, recheck: false });
	expect(presentation(decision({ status: "submitted", allowedActions: [] }))).toMatchObject({ kind: "submitted", mode: null, form: false });
	expect(presentation(decision({
		workId: "w1", scope: "work:w1", allowedActions: [],
		work: { id: "w1", title: "job", status: "completed", statusReason: null },
	}))).toMatchObject({ kind: "terminal", mode: null, form: false, terminal: true });
});

test("responses are typed per method and grouped questions need every required answer", () => {
	expect(composeResponse(decision(), { value: "B" })).toEqual({ ok: true, response: { value: "B" } });
	expect(composeResponse(decision(), { value: "Z" })).toMatchObject({ ok: false, reason: "incomplete" });
	expect(composeResponse(decision({ method: "confirm", payload: { title: "Sure?" } }), { confirmed: false })).toEqual({ ok: true, response: { confirmed: false } });
	expect(composeResponse(decision({ method: "input", payload: { title: "Name" } }), { value: "x" })).toEqual({ ok: true, response: { value: "x" } });
	const group = decision({
		method: "question",
		payload: {
			title: "Q", questions: [
				{ id: "q1", question: "First", multiSelect: false, options: [{ label: "A" }, { label: "B" }] },
				{ id: "q2", question: "Second", multiSelect: true, options: [{ label: "C" }, { label: "D" }] },
				{ id: "q3", question: "Optional", required: false, options: [{ label: "E" }] },
			],
		},
	});
	expect(composeResponse(group, { answers: { q1: { selected: ["A"] } }, comment: "later" })).toMatchObject({ ok: false, reason: "incomplete", questionId: "q2" });
	expect(composeResponse(group, { comment: "only" })).toMatchObject({ ok: false, reason: "incomplete" });
	expect(composeResponse(group, { answers: { q1: { selected: ["A", "B"] }, q2: { selected: ["C"] } } })).toMatchObject({ ok: false, questionId: "q1" });
	expect(composeResponse(group, { answers: { q1: { selected: ["A"] }, q2: { selected: ["C", "D", "C"], text: " note " } }, comment: " ok " }))
		.toEqual({ ok: true, response: { answers: { q1: { selected: ["A"] }, q2: { selected: ["C", "D"], text: "note" } }, comment: "ok" } });
	expect(composeResponse(group, { answers: { q1: { selected: [] , text: "typed" }, q2: { selected: ["D"] }, q3: { selected: ["E"] } } }))
		.toEqual({ ok: true, response: { answers: { q1: { selected: [], text: "typed" }, q2: { selected: ["D"] }, q3: { selected: ["E"] } } } });
	expect(composeResponse(decision({ method: "unknown" }), {})).toMatchObject({ ok: false, reason: "unsupported" });
});

test("an item that takes no answer still carries its saved questions, options and descriptions for the inbox to show", () => {
	const scope = { id: "scope", header: "범위", question: "어디까지 진행할까요?", options: [{ label: "MVP", description: "핵심 기능만" }, { label: "전체" }], multiSelect: false };
	const lang = { id: "lang", question: "어느 언어까지 번역할까요?", options: [{ label: "영어" }, { label: "일본어" }], multiSelect: true, required: false };
	const stale = decision({
		method: "question", status: "needs_review", bindingState: "unknown", allowedActions: ["recheck"],
		payload: { title: "범위 · 어느 언어까지 번역할까요?", detail: "", options: [], questions: [scope, lang] },
	});
	expect(presentation(stale).form).toBe(false);
	expect(originalChoices(stale)).toEqual([
		{ title: questionTitle(scope), options: [{ label: "MVP", description: "핵심 기능만" }, { label: "전체", description: "" }] },
		{ title: questionTitle(lang), options: [{ label: "영어", description: "" }, { label: "일본어", description: "" }] },
	]);
	// the line names the header and the question; the multi-select and optional hints extend it
	expect(questionTitle(scope).startsWith("[범위] 어디까지 진행할까요?")).toBe(true);
	expect(questionTitle(lang).startsWith("어느 언어까지 번역할까요?")).toBe(true);
	expect(questionTitle(lang).length).toBeGreaterThan(questionTitle({ ...lang, multiSelect: false, required: true }).length);
	// an expired permission keeps its original options (never offered as buttons again), a confirm its two answers
	const permission = decision({ permission: true, bindingState: "expired", allowedActions: ["request_permission", "recheck"], payload: { title: "권한 요청: bash", options: ["Allow once", "Deny"] } });
	expect(presentation(permission).form).toBe(false);
	expect(originalChoices(permission)).toEqual([{ title: "", options: [{ label: "Allow once", description: "" }, { label: "Deny", description: "" }] }]);
	expect(originalChoices(decision({ method: "confirm", payload: { title: "초기화할까요?" } }))[0]?.options).toHaveLength(2);
	// free text has no choices; a question card without questions shows nothing rather than an empty block
	expect(originalChoices(decision({ method: "input", payload: { title: "이름?" } }))).toEqual([]);
	expect(originalChoices(decision({ method: "question", payload: { title: "x" } }))).toEqual([]);
	expect(originalChoices(decision({ payload: null }))).toEqual([]);
});

test("a chat card binds only to a decision revision that displays the same question", () => {
	const action = {
		method: "select", permission: false, title: "Choose", detail: "", options: ["A", "B"], questions: [],
	};
	expect(actionMatchesDecision(action, decision())).toBe(true);
	expect(actionMatchesDecision(action, decision({
		revision: 2,
		payload: { title: "Choose again", detail: "", options: ["C", "D"] },
	}))).toBe(false);
});

test("an identical retry reuses its submission id; a changed payload, mode or revision gets a new one", () => {
	const inbox = createInbox();
	const ids = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"];
	const next = () => ids.shift()!;
	const first = buildRequest(inbox, decision(), "answer", { value: "A" }, next);
	expect(first).toEqual({ expectedRevision: 1, submissionId: "11111111-1111-4111-8111-111111111111", mode: "answer", response: { value: "A" } });
	expect(buildRequest(inbox, decision(), "answer", { value: "A" }, next).submissionId).toBe(first.submissionId);
	expect(buildRequest(inbox, decision(), "answer", { value: "B" }, next).submissionId).toBe("22222222-2222-4222-8222-222222222222");
	expect(buildRequest(inbox, decision({ revision: 2 }), "answer", { value: "B" }, next).submissionId).toBe("33333333-3333-4333-8333-333333333333");
	const control = buildRequest(inbox, decision({ permission: true, bindingState: "expired" }), "request_permission", undefined, () => "44444444-4444-4444-8444-444444444444");
	expect(control).toEqual({ expectedRevision: 1, submissionId: "44444444-4444-4444-8444-444444444444", mode: "request_permission" });
	expect("response" in control).toBe(false);
});

test("one submission per decision is shared by the chat card and the inbox; only socket submissions drop on reconnect", () => {
	const inbox = createInbox();
	applyDecision(inbox, decision());
	const card = decisionForAction(inbox, "conv:main::req-1");
	expect(card?.id).toBe("d1");
	expect(decisionForAction(inbox, "other")).toBeNull();
	expect(submitKey(card, "conv:main::req-1")).toBe("d1");
	expect(submitKey(null, "legacy-card")).toBe("action:legacy-card");
	expect(beginSubmit(inbox, "d1", "ws")).toBe(true);
	expect(beginSubmit(inbox, "d1", "http")).toBe(false);
	expect(isSubmitting(inbox, decision())).toBe(true);
	expect(endSubmit(inbox, "d1")).toBe(true);
	expect(isSubmitting(inbox, decision())).toBe(false);
	expect(beginSubmit(inbox, "action:conv:main::req-1", "ws")).toBe(true);
	expect(isSubmitting(inbox, decision())).toBe(true);
	beginSubmit(inbox, "d9", "http");
	dropSocketSubmissions(inbox);
	expect(isSubmitting(inbox, decision())).toBe(false);
	expect(inbox.inflight.has("d9")).toBe(true);
	expect(originalActionId(decision({ legacyActionId: null }))).toBe("conv:main::req-1");
});

test("an HTTP submission stays shared with its chat card after a page-one reset drops the decision", () => {
	const inbox = createInbox();
	const page2 = decision({ id: "page2", legacyActionId: "action-page2" });
	applyDecision(inbox, page2);
	expect(beginSubmit(inbox, "page2", "http")).toBe(true);
	applyPage(inbox, {
		decisions: [decision({ id: "page1", legacyActionId: "action-page1" })],
		counters: COUNTERS,
		nextCursor: "next",
	}, { reset: true });
	const unloaded = decisionForAction(inbox, "action-page2");
	const cardKey = submitKey(unloaded, "action-page2", inbox);
	expect(unloaded).toBeNull();
	expect(cardKey).toBe("page2");
	expect(beginSubmit(inbox, cardKey, "ws")).toBe(false);
	expect([...inbox.inflight]).toEqual([["page2", "http"]]);
});

test("a socket error releases the original action slot when its decision loads later", () => {
	const inbox = createInbox();
	expect(beginSubmit(inbox, "action:late-action", "ws")).toBe(true);
	const loaded = decision({ id: "late-decision", legacyActionId: "late-action" });
	applyDecision(inbox, loaded);
	expect(submitKey(loaded, "late-action", inbox)).toBe("action:late-action");
	expect(beginSubmit(inbox, submitKey(loaded, "late-action", inbox), "http")).toBe(false);
	expect(endSocketActionSubmit(inbox, loaded, "late-action")).toBe(true);
	expect(inbox.inflight.size).toBe(0);
	expect(beginSubmit(inbox, loaded.id, "http")).toBe(true);
	expect(endSocketActionSubmit(inbox, loaded, "late-action")).toBe(false);
	expect(inbox.inflight.get(loaded.id)).toBe("http");
});

test("a pending decision update does not release a socket answer before its receipt state arrives", () => {
	const inbox = createInbox();
	const pending = decision();
	expect(beginSubmit(inbox, pending.id, "ws")).toBe(true);
	expect(endSocketSubmit(inbox, pending)).toBe(false);
	expect(inbox.inflight.get(pending.id)).toBe("ws");
	expect(endSocketSubmit(inbox, decision({ revision: 2, status: "submitted", allowedActions: [] }))).toBe(true);
	expect(inbox.inflight.size).toBe(0);
});

test("answer responses map to accepted, conflict with latest data, rejected, gone and unavailable", () => {
	const latest = decision({ revision: 2, status: "submitted", allowedActions: [] });
	expect(interpretAnswerResponse(200, latest)).toEqual({ kind: "accepted", decision: latest });
	expect(interpretAnswerResponse(409, { error: "decision_conflict", decision: latest })).toEqual({ kind: "conflict", decision: latest, error: "decision_conflict" });
	expect(interpretAnswerResponse(400, { error: "invalid_decision_answer", decision: null })).toEqual({ kind: "rejected", decision: null, error: "invalid_decision_answer" });
	expect(interpretAnswerResponse(404, { error: "decision_not_found" })).toEqual({ kind: "gone", error: "decision_not_found" });
	expect(interpretAnswerResponse(500, null)).toEqual({ kind: "unavailable", status: 500, error: null });
	expect(interpretAnswerResponse(200, "<html>")).toMatchObject({ kind: "unavailable", status: 200 });
});

test("a 409 keeps the lost draft for reference and requires a fresh answer against the latest revision", () => {
	const inbox = createInbox();
	const current = decision();
	applyDecision(inbox, current);
	buildRequest(inbox, current, "answer", { value: "A" }, () => "55555555-5555-4555-8555-555555555555");
	const latest = decision({ revision: 2, payload: { title: "Choose again", options: ["A", "C"] } });
	noteConflict(inbox, current, latest);
	expect(inbox.items.get("d1")?.revision).toBe(2);
	expect(reference(inbox, latest)).toEqual({ revision: 1, mode: "answer", response: { value: "A" } });
	expect(inbox.drafts.has("d1")).toBe(false);
	const retry = buildRequest(inbox, latest, "answer", { value: "A" }, () => "66666666-6666-4666-8666-666666666666");
	expect(retry.submissionId).toBe("66666666-6666-4666-8666-666666666666");
	expect(retry.expectedRevision).toBe(2);
	noteConflict(inbox, latest, decision({ revision: 3, status: "delivered" }));
	expect(inbox.items.has("d1")).toBe(false);
	expect(reference(inbox, latest)).toBeNull();
});

test("report-only turns speak the published message by seq; ordinary turns keep the last final text", () => {
	const finals = new Map([[7, "report text"], [8, "model sentence"]]);
	const textAt = (seq: number) => finals.get(seq);
	expect(speechTextForTurn({ status: "completed", report_event_seq: 7 }, "model sentence", textAt)).toBe("report text");
	expect(speechTextForTurn({ status: "completed" }, "model sentence", textAt)).toBe("model sentence");
	expect(speechTextForTurn({ status: "completed", report_event_seq: 99 }, "model sentence", textAt)).toBeNull();
	expect(speechTextForTurn({ status: "interrupted" }, undefined, textAt)).toBeNull();
});
