import { afterEach, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DecisionService, parseDecisionAnswer } from "../../src/decisions.ts";
import { Store, type Decision, type StoredEvent } from "../../src/store.ts";
import type { DecisionUpdatedData } from "../../src/protocol.ts";
import { cleanupInbox } from "../fixtures/inbox-server.ts";

const cleanups: (() => void)[] = [];
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup(); });

function setup(receiptTimeoutMs = 30_000) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-decisions-service-"));
	const store = new Store(dir);
	store.createConversation("main", "main");
	store.setThread("main", "/sessions/main.jsonl");
	const sent: Decision[] = [];
	const workDispatches: string[] = [];
	const mainInputs: StoredEvent[] = [];
	const updates: DecisionUpdatedData[] = [];
	const changes = new EventEmitter();
	const state = { live: true, goneOnSend: false, refuse: false };
	const errors: unknown[] = [];
	const service = new DecisionService(store, {
		liveBinding: (decision) => state.live && decision.sourceSessionPath !== null
			? { sourceSessionPath: decision.sourceSessionPath, sourceRequestId: decision.sourceRequestId } : undefined,
		sendLive: (decision) => {
			sent.push(decision);
			if (state.goneOnSend) state.live = false;
			return state.live && !state.refuse;
		},
		dispatchWork: async (id) => { workDispatches.push(id); },
		dispatchMain: async (input) => { mainInputs.push(input); },
		reconcile: async () => {},
	}, (update) => { updates.push(update); changes.emit("update", update); }, { receiptTimeoutMs, onError: (error) => errors.push(error) });
	cleanups.push(() => { service.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); });
	const decision = (patch: Partial<Parameters<Store["createDecision"]>[0]> = {}) => store.createDecision({
		ownerConv: "main", scope: "conv:main", sourceSessionPath: "/sessions/main.jsonl",
		sourceRequestId: crypto.randomUUID(), method: "select", payload: { title: "Choose", options: ["A", "B"] },
		bindingState: "live", ...patch,
	});
	return { store, service, sent, workDispatches, mainInputs, updates, changes, state, errors, decision };
}

function answer(decision: Decision, mode: "answer" | "resume" = "answer", response: unknown = { value: "A" }) {
	return { expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode, response };
}

function updateSignal(events: EventEmitter, predicate: (data: DecisionUpdatedData) => boolean): Promise<DecisionUpdatedData> {
	return new Promise((resolve, reject) => {
		const listener = (data: DecisionUpdatedData) => {
			if (!predicate(data)) return;
			clearTimeout(timer);
			events.off("update", listener);
			resolve(data);
		};
		const timer = setTimeout(() => {
			events.off("update", listener);
			reject(new Error("decision update missing"));
		}, 2000);
		events.on("update", listener);
	});
}

test("discriminants reject control modes carrying prior answers and mixed responses", () => {
	const common = { expectedRevision: 1, submissionId: crypto.randomUUID() };
	for (const mode of ["recheck", "request_permission"]) {
		for (const field of ["response", "value", "answers", "confirmed"]) {
			expect(() => parseDecisionAnswer({ ...common, mode, [field]: {} })).toThrow("invalid_decision_answer");
		}
	}
	for (const response of [{ comment: "only" }, { value: "A", confirmed: true }, { cancelled: true, value: "A" }]) {
		expect(() => parseDecisionAnswer({ ...common, mode: "answer", response })).toThrow("invalid_decision_answer");
	}
	expect(() => parseDecisionAnswer({ ...common, mode: "resume", response: { cancelled: true } })).toThrow("invalid_decision_answer");
});

test("HTTP service claim returns latest decision, dedupes and sends only once", async () => {
	const h = setup();
	const decision = h.decision();
	const input = answer(decision);
	const request = () => new Request(`http://fixture/api/decisions/${decision.id}/answer`, {
		method: "POST", body: JSON.stringify(input),
	});
	const first = await h.service.handleHttp(request());
	const replay = await h.service.handleHttp(request());
	expect(first.status).toBe(200);
	expect(replay.status).toBe(200);
	expect(h.sent).toHaveLength(1);
	expect(await first.json()).toMatchObject({ status: "submitted", answerRoute: "live_response", submissionId: input.submissionId });
	const conflict = await h.service.handleHttp(new Request(`http://fixture/api/decisions/${decision.id}/answer`, {
		method: "POST", body: JSON.stringify(answer(decision, "answer", { value: "B" })),
	}));
	expect(conflict.status).toBe(409);
	expect(await conflict.json()).toMatchObject({ error: "decision_conflict", decision: { submissionId: input.submissionId } });
});

test("legacy action uses the same completeness check and cannot resolve a required group partially", () => {
	const h = setup();
	const decision = h.decision({
		legacyActionId: "old-card", method: "question", payload: { questions: [
			{ id: "one", question: "First", options: [{ label: "A" }] },
			{ id: "two", question: "Second", options: [{ label: "B" }] },
		] },
	});
	expect(() => h.service.answerAction({ actionId: "old-card", answers: { one: { selected: ["A"] } } }, "main"))
		.toThrow("invalid_decision_answer");
	expect(() => h.service.answerAction({ actionId: "old-card", comment: "later" }, "main"))
		.toThrow("invalid_decision_answer");
	expect(h.sent).toEqual([]);
	expect(h.store.getDecision(decision.id)?.submissionId).toBeNull();
	expect(h.service.answerAction({ actionId: "old-card", cancel: true }, "main")).toBe(true);
	expect(h.store.getDecision(decision.id)).toMatchObject({ status: "needs_review", reason: "user_deferred" });
});

test("only the matching owning question result resolves a persisted complete answer", () => {
	const h = setup();
	const decision = h.decision({
		method: "question", payload: { questions: [{ id: "one", question: "First", options: [{ label: "A" }] }] },
	});
	const answers = { one: { selected: ["A"] } };
	h.service.answer(decision.id, answer(decision, "answer", { answers }));
	const owner = { conv: "main", scope: "conv:main", sessionPath: "/sessions/main.jsonl" };
	const event = { type: "question_resolved", id: decision.sourceRequestId, outcome: "answered", answers, unanswered: [] };
	h.service.questionResolved({ ...owner, sessionPath: "/wrong" }, event);
	expect(h.store.getDecision(decision.id)?.status).toBe("submitted");
	h.service.questionResolved(owner, event);
	expect(h.store.getDecision(decision.id)?.status).toBe("delivered");
	expect(h.service.list().counters.unresolved).toBe(0);
});

test("a native comment-submitted result delivers only a matching complete grouped answer", () => {
	const owner = { conv: "main", scope: "conv:main", sessionPath: "/sessions/main.jsonl" };
	const answers = { one: { selected: ["A"] }, two: { selected: ["B"] } };
	for (const eventPatch of [
		{},
		{ comment: "different" },
		{ answers: { one: { selected: ["A"] } } },
		{ unanswered: ["two"] },
	]) {
		const h = setup();
		const decision = h.decision({ method: "question", payload: { questions: [
			{ id: "one", question: "First", options: [{ label: "A" }] },
			{ id: "two", question: "Second", options: [{ label: "B" }] },
		] } });
		h.service.answer(decision.id, answer(decision, "answer", { answers, comment: "context" }));
		h.service.questionResolved(owner, {
			type: "question_resolved", id: decision.sourceRequestId, outcome: "comment-submitted",
			answers, comment: "context", unanswered: [], ...eventPatch,
		});
		expect(h.store.getDecision(decision.id)?.status).toBe(Object.keys(eventPatch).length === 0 ? "delivered" : "needs_review");
	}
});

test("native permission delivery requires the exact asked identity and persisted explicit choice", () => {
	const owner = { conv: "main", scope: "conv:main", sessionPath: "/sessions/main.jsonl" };
	for (const [choice, reply] of [["Allow once", "once"], ["Allow always", "always"], ["Deny", "reject"]]) {
		const h = setup();
		const key = { sessionID: "native-session", requestID: "permission-1", correlationId: crypto.randomUUID() };
		h.service.nativePermissionEvidence(owner, "asked", { ...key, id: key.requestID });
		const decision = h.decision({ permission: true, payload: {
			options: ["Allow once", "Allow always", "Deny"], nativePermission: key,
		} });
		h.service.answer(decision.id, answer(decision, "answer", { value: choice }));
		const receipt = { ...key, source: "user", choice, reply };
		h.service.nativePermissionEvidence({ ...owner, sessionPath: "/different" }, "replied", receipt);
		h.service.nativePermissionEvidence(owner, "replied", { ...receipt, correlationId: crypto.randomUUID() });
		expect(h.store.getDecision(decision.id)?.status).toBe("submitted");
		h.service.nativePermissionEvidence(owner, "replied", receipt);
		expect(h.store.getDecision(decision.id)).toMatchObject({ status: "delivered", reason: "native_permission_receipt" });
		const revision = h.store.getDecision(decision.id)?.revision;
		h.service.nativePermissionEvidence(owner, "replied", receipt);
		expect(h.store.getDecision(decision.id)?.revision).toBe(revision);
	}
});

test("stored native permission evidence publishes nothing and still binds a decision created after it at a later boundary", () => {
	const owner = { conv: "main", scope: "conv:main", sessionPath: "/sessions/main.jsonl" };
	const h = setup();
	const key = { sessionID: "native-session", requestID: "permission-1", correlationId: crypto.randomUUID() };
	const published = h.updates.length;
	h.service.recordNativePermissionEvidence(owner, "asked", { ...key, id: key.requestID });
	h.service.recordNativePermissionEvidence(owner, "asked", { ...key, id: key.requestID });
	expect(h.updates.length).toBe(published);
	const decision = h.decision({ permission: true, bindingState: "unknown", payload: {
		options: ["Allow once", "Allow always", "Deny"], nativePermission: key,
	} });
	h.service.reconcileNativePermissions(owner);
	expect(h.store.getDecision(decision.id)).toMatchObject({ bindingState: "live" });
});

test("cancel, cascades, old receipts and contradictory native outcomes remain unresolved", () => {
	const owner = { conv: "main", scope: "conv:main", sessionPath: "/sessions/main.jsonl" };
	for (const variant of ["cancel", "cascade", "old", "mismatch"]) {
		const h = setup();
		const key = { sessionID: "native-session", requestID: "permission-1", correlationId: crypto.randomUUID() };
		h.service.nativePermissionEvidence(owner, "asked", { ...key, id: key.requestID });
		const decision = h.decision({ permission: true, payload: {
			options: ["Allow once", "Deny"], nativePermission: key,
		} });
		const receipt = { ...key, source: variant === "cascade" ? "cascade" : "user",
			choice: "Allow once", reply: variant === "mismatch" ? "reject" : "once" };
		if (variant === "old") h.service.nativePermissionEvidence(owner, "replied", receipt);
		h.service.answer(decision.id, answer(decision, "answer", variant === "cancel" ? { cancelled: true } : { value: "Allow once" }));
		if (variant !== "old") h.service.nativePermissionEvidence(owner, "replied", receipt);
		expect(h.store.getDecision(decision.id)?.status).not.toBe("delivered");
		expect(h.service.list().counters.required).toBe(1);
	}
});

test("timeout after live submission preserves its route and never creates a follow-up", () => {
	const h = setup();
	const decision = h.decision({ method: "question", payload: {
		questions: [{ id: "one", question: "First", options: [{ label: "A" }] }],
	} });
	h.service.answer(decision.id, answer(decision, "answer", { answers: { one: { selected: ["A"] } } }));
	h.service.questionResolved({ conv: "main", scope: "conv:main", sessionPath: "/sessions/main.jsonl" }, {
		type: "question_resolved", id: decision.sourceRequestId, outcome: "timed_out", answers: {}, unanswered: ["one"],
	});
	expect(h.store.getDecision(decision.id)).toMatchObject({
		status: "needs_review", answerRoute: "live_response", bindingState: "expired",
	});
	expect(h.mainInputs).toEqual([]);
	expect(h.workDispatches).toEqual([]);
});

test("unproven native receipt returns to the badge at the bounded receipt deadline", async () => {
	const h = setup(10);
	const decision = h.decision({ permission: true, payload: {
		title: "Permission", options: ["Allow once", "Allow always", "Deny"],
	} });
	const reviewed = updateSignal(h.changes, (data) =>
		data.decision.id === decision.id && data.decision.status === "needs_review" && data.decision.reason === "receipt_unknown");
	h.service.answer(decision.id, answer(decision, "answer", { value: "Allow once" }));
	const update = await reviewed;
	expect(update.counters.needsReview).toBe(1);
	expect(update.decision.answerRoute).toBe("live_response");
	expect(h.sent).toHaveLength(1);
	expect(h.mainInputs).toEqual([]);
});

test("absent live owner accepts durable intent without pretending delivery", () => {
	const h = setup();
	const decision = h.decision();
	h.state.live = false;
	const result = h.service.answer(decision.id, answer(decision));
	expect(result).toMatchObject({ status: "needs_review", answerRoute: null, answer: { value: "A" } });
	expect(result.submissionId).toBeString();
	expect(h.sent).toEqual([]);
});

test("expired ordinary resume creates and dispatches the already accepted main input", () => {
	const h = setup();
	const decision = h.decision({ bindingState: "expired" });
	const result = h.service.answer(decision.id, answer(decision, "resume"));
	expect(result).toMatchObject({ status: "submitted", answerRoute: "follow_up_command" });
	expect(h.mainInputs).toHaveLength(1);
	expect(h.store.pendingMainUsers("main")).toHaveLength(1);
	const input = h.mainInputs[0]!;
	const text = (input.data as { text: string }).text;
	h.store.reconcileMainDecisionHistory("main", "/sessions/main.jsonl", [text]);
	h.service.refresh();
	expect(h.service.get(decision.id).status).toBe("delivered");
});

test("list and detail return DTOs with global counters and cursor validation", async () => {
	const h = setup();
	const first = h.decision({ bindingState: "expired" });
	h.decision();
	const response = await h.service.handleHttp(new Request("http://fixture/api/decisions?limit=1"));
	expect(response.status).toBe(200);
	const page = await response.json() as { decisions: unknown[]; nextCursor: string; counters: { unresolved: number } };
	expect(page.decisions).toHaveLength(1);
	expect(page.nextCursor).toBeString();
	expect(page.counters.unresolved).toBe(2);
	expect(h.service.get(first.id).allowedActions).toEqual(["resume", "recheck"]);
	const invalid = await h.service.handleHttp(new Request("http://fixture/api/decisions?limit=0"));
	expect(invalid.status).toBe(400);
});

test("cleanup attempts every socket and server stop despite gate and socket failures", async () => {
	const calls: string[] = [];
	const gateError = new Error("gate_fault");
	const socketError = new Error("socket_fault");
	const stopError = new Error("stop_fault");
	try {
		await cleanupInbox({
			async stop() { calls.push("stop"); throw stopError; },
		}, [
			{ async close() { calls.push("socket-one"); throw socketError; } },
			{ async close() { calls.push("socket-two"); } },
		], async () => { calls.push("gate"); throw gateError; });
		throw new Error("expected_cleanup_failure");
	} catch (error) {
		expect(error).toBeInstanceOf(AggregateError);
		if (!(error instanceof AggregateError)) throw error;
		expect(error.errors).toEqual([gateError, socketError, stopError]);
	}
	expect(calls).toEqual(["gate", "socket-one", "socket-two", "stop"]);
});

test("expiry before submission rejects the stale live route and requires explicit resume", () => {
	const h = setup();
	const decision = h.decision({ method: "question", payload: {
		questions: [{ id: "one", question: "First", options: [{ label: "A" }] }],
	} });
	const response = { answers: { one: { selected: ["A"] } } };
	h.service.questionResolved({ conv: "main", scope: "conv:main", sessionPath: "/sessions/main.jsonl" }, {
		type: "question_resolved", id: decision.sourceRequestId, outcome: "timed_out", answers: {}, unanswered: ["one"],
	});
	expect(() => h.service.answer(decision.id, answer(decision, "answer", response))).toThrow("decision_conflict");
	const current = h.store.getDecision(decision.id)!;
	expect(() => h.service.answer(decision.id, answer(current, "answer", response))).toThrow("invalid_decision_answer");
	expect(h.service.answer(decision.id, answer(current, "resume", response))).toMatchObject({
		status: "submitted", answerRoute: "follow_up_command",
	});
	expect(h.sent).toEqual([]);
	expect(h.mainInputs).toHaveLength(1);
});

test("changed options reject old revisions and values before any live send", () => {
	const h = setup();
	const owner = { conv: "main", scope: "conv:main", sessionPath: "/sessions/main.jsonl" };
	const original = h.service.observe(owner, {
		actionId: "changed-options", sourceRequestId: "changed-options",
		method: "select", permission: false, deadlineAt: null,
		payload: { title: "Choice", options: ["A", "B"] },
	})!;
	const changed = h.service.observe(owner, {
		actionId: "changed-options", sourceRequestId: "changed-options",
		method: "select", permission: false, deadlineAt: null,
		payload: { title: "Choice", options: ["C", "D"] },
	})!;
	expect(changed.revision).toBeGreaterThan(original.revision);
	expect(() => h.service.answer(original.id, answer(original))).toThrow("decision_conflict");
	expect(() => h.service.answer(changed.id, answer(changed))).toThrow("invalid_decision_answer");
	expect(h.sent).toEqual([]);
	h.service.answer(changed.id, answer(changed, "answer", { value: "C" }));
	expect(h.sent).toHaveLength(1);
});

test("a received recheck without replacement returns to review and remains required", () => {
	const h = setup();
	const decision = h.decision({ bindingState: "unknown" });
	const submitted = h.service.answer(decision.id, {
		expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "recheck",
	});
	expect(submitted.status).toBe("submitted");
	const input = h.mainInputs[0]!;
	h.store.reconcileMainDecisionHistory("main", "/sessions/main.jsonl", [(input.data as { text: string }).text]);
	h.service.settled("conv:main", h.store.newestSeq());
	expect(h.service.get(decision.id)).toMatchObject({
		status: "needs_review", reason: "recheck_incomplete", required: true, supersededBy: null,
	});
	expect(h.service.list().counters.needsReview).toBe(1);
});

const reloadOwner = { conv: "main", scope: "conv:main", sessionPath: "/sessions/main.jsonl" };
const reloadPayload = {
	toolCallId: "owning-tool", sourceEventSeq: 0,
	questions: [{ id: "install", header: "Install", question: "Install?", options: [{ label: "Yes", description: "Install now" }] }],
};

function closedReloadQuestion(h: ReturnType<typeof setup>, options: {
	permission?: boolean;
	resolution?: Record<string, unknown>;
	submit?: boolean;
	history?: boolean;
} = {}) {
	const old = h.decision({ sourceRequestId: "old", legacyActionId: "conv:main::old", method: "question",
		payload: reloadPayload, permission: options.permission });
	if (options.submit) h.service.answer(old.id, answer(old, "answer", { answers: { install: { selected: ["Yes"] } } }));
	h.service.questionResolved(reloadOwner, {
		type: "question_resolved", id: old.sourceRequestId, outcome: "cancelled",
		answers: {}, comment: "", unanswered: ["install"], ...options.resolution,
	});
	if (options.history !== false) h.store.appendEvent("main", "action.resolved", {
		actionId: old.legacyActionId, by: "cancelled",
		answer: { kind: "question", outcome: "cancelled", answers: {}, comment: "", ...options.resolution },
	});
	return old;
}

function reissue(h: ReturnType<typeof setup>, payload: Record<string, unknown> = reloadPayload) {
	return h.service.observe(reloadOwner, { sourceRequestId: "new", actionId: "conv:main::new",
		method: "question", permission: false, deadlineAt: null, payload });
}

test("different owning tools with identical structured question text remain two required decisions", () => {
	const h = setup();
	const old = closedReloadQuestion(h);
	reissue(h, { ...reloadPayload, toolCallId: "different-tool" });
	expect(h.service.list().counters).toMatchObject({ required: 2, unresolved: 2 });
	expect(h.store.getDecision(old.id)?.supersededBy).toBeNull();
});

for (const payload of [
	{ ...reloadPayload, toolCallId: "" },
	{ questions: reloadPayload.questions },
	{ ...reloadPayload, questions: [{ ...reloadPayload.questions[0], id: "different" }] },
	{ ...reloadPayload, questions: [{ ...reloadPayload.questions[0], question: "Changed?" }] },
	{ ...reloadPayload, questions: [{ ...reloadPayload.questions[0], multiSelect: true }] },
	{ ...reloadPayload, questions: [{ ...reloadPayload.questions[0], options: [{ label: "No" }] }] },
	{ ...reloadPayload, questions: [{ ...reloadPayload.questions[0], options: [{ label: "Yes", description: "Different effect" }] }] },
]) {
	test(`changed or missing native question identity is not replaced: ${JSON.stringify(payload)}`, () => {
		const h = setup();
		const old = closedReloadQuestion(h);
		reissue(h, payload);
		expect(h.service.list().counters.required).toBe(2);
		expect(h.store.getDecision(old.id)?.supersededBy).toBeNull();
	});
}

for (const resolution of [
	{ outcome: "answered", answers: { install: { selected: ["Yes"] } } },
	{ outcome: "answered", answers: {} },
	{ outcome: "comment-submitted", comment: "later" },
	{ outcome: "cancelled", answers: { install: { selected: ["Yes"] } } },
	{ outcome: "cancelled", comment: "partial intent" },
	{ outcome: "timed_out" },
	{ outcome: "unknown" },
]) {
	test(`uncertain native outcome does not authorize replacement: ${JSON.stringify(resolution)}`, () => {
		const h = setup();
		const old = closedReloadQuestion(h, { resolution });
		reissue(h);
		expect(h.service.list().counters.required).toBe(2);
		expect(h.store.getDecision(old.id)?.supersededBy).toBeNull();
	});
}

for (const variant of ["active", "permission", "submitted", "delivered", "closed", "no-history", "recheck",
	"other-session", "other-conversation", "new-permission", "new-optional", "new-submitted", "no-current-binding",
	"concurrent", "context-changed", "contradictory-history"] as const) {
	test(`native reissue preserves excluded decision state: ${variant}`, () => {
		const h = setup();
		const old = variant === "active"
			? h.decision({ sourceRequestId: "old", legacyActionId: "conv:main::old", method: "question", payload: reloadPayload })
			: closedReloadQuestion(h, {
				permission: variant === "permission", submit: variant === "submitted" || variant === "delivered",
				history: variant !== "no-history",
				...(variant === "delivered" ? { resolution: { outcome: "answered", answers: { install: { selected: ["Yes"] } }, unanswered: [] } } : {}),
			});
		if (variant === "closed") {
			const current = h.service.get(old.id);
			h.store.transitionDecision(old.id, current.revision, { status: "closed", reason: "user_authorized" });
		}
		if (variant === "recheck") {
			h.service.answer(old.id, { expectedRevision: h.service.get(old.id).revision, submissionId: crypto.randomUUID(), mode: "recheck" });
			h.service.questionResolved(reloadOwner, { type: "question_resolved", id: old.sourceRequestId, outcome: "cancelled" });
		}
		if (variant === "no-current-binding" || variant === "new-submitted") h.state.live = false;
		if (variant === "concurrent") h.decision({ method: "question", payload: reloadPayload });
		if (variant === "context-changed") h.store.appendEvent("main", "message.user", { text: "new instruction" });
		if (variant === "contradictory-history") h.store.appendEvent("main", "action.resolved", {
			actionId: old.legacyActionId, by: "user", answer: { kind: "question", outcome: "answered", answers: {} },
		});
		if (variant === "other-session") h.store.setThread("main", "/sessions/other.jsonl");
		if (variant === "other-conversation") {
			h.store.createConversation("other", "other");
			h.store.setThread("other", reloadOwner.sessionPath);
		}
		const before = h.store.getDecision(old.id);
		const next = h.service.observe({
			...reloadOwner,
			...(variant === "other-session" ? { sessionPath: "/sessions/other.jsonl" } : {}),
			...(variant === "other-conversation" ? { conv: "other", scope: "conv:other" } : {}),
		}, {
			actionId: "new", sourceRequestId: "new", method: "question", payload: reloadPayload, deadlineAt: null,
			permission: variant === "new-permission", required: variant !== "new-optional",
		});
		if (variant === "new-submitted" && next) {
			h.service.answer(next.id, answer(next, "answer", { answers: { install: { selected: ["Yes"] } } }));
			h.state.live = true;
		}
		h.service.list();
		expect(h.store.getDecision(old.id)?.supersededBy).toBeNull();
		expect(h.store.getDecision(old.id)?.status).toBe(before?.status);
		expect(h.store.eventsAfter("main", 0, -1).filter((event) => event.type === "decision.replacement")).toEqual([]);
	});
}

test("normal HTTP list reconciliation backfills an existing pair only after current binding and is idempotent", async () => {
	const h = setup();
	const old = closedReloadQuestion(h);
	h.state.live = false;
	const replacement = reissue(h);
	expect(h.service.list().counters.required).toBe(2);
	h.state.live = true;
	const request = () => new Request("http://fixture/api/decisions");
	const response = await h.service.handleHttp(request());
	expect(response.status).toBe(200);
	expect(await response.json()).toMatchObject({ counters: { required: 1, pending: 1, unresolved: 1 } });
	expect(h.store.getDecision(old.id)).toMatchObject({ status: "closed", supersededBy: replacement?.id });
	const history = h.store.eventsAfter("main", 0, -1);
	await h.service.handleHttp(request());
	expect(h.store.eventsAfter("main", 0, -1)).toEqual(history);
	expect(h.sent).toEqual([]);
	expect(h.mainInputs).toEqual([]);
	expect(h.workDispatches).toEqual([]);
});

// ---- deleting from the confirmation inbox ----

function dismissRequest(id: string, body: unknown) {
	return new Request(`http://fixture/api/decisions/${id}/dismiss`, { method: "POST", body: JSON.stringify(body) });
}

function resolutions(store: Store, actionId: string) {
	return store.eventsAfter("main", 0, -1).filter((event) => event.type === "action.resolved" &&
		(event.data as { actionId?: string }).actionId === actionId).map((event) => event.data);
}

test("deleting an answered item hides it from the inbox and keeps its record and answer", async () => {
	const h = setup();
	const decision = h.decision({ legacyActionId: "answered-card" });
	h.state.live = false;
	const answered = h.service.answer(decision.id, answer(decision));
	expect(answered).toMatchObject({ status: "needs_review", answer: { value: "A" } });
	const response = await h.service.handleHttp(dismissRequest(decision.id, { expectedRevision: answered.revision }));
	expect(response.status).toBe(200);
	expect(await response.json()).toMatchObject({ status: "closed", reason: "user_dismissed", answer: { value: "A" } });
	expect(h.service.list().decisions.map((d) => d.id)).not.toContain(decision.id);
	expect(h.store.getDecision(decision.id)).toMatchObject({ submissionId: answered.submissionId, answer: { value: "A" } });
	expect(h.sent).toEqual([]);
	expect(h.mainInputs).toEqual([]);
	expect(resolutions(h.store, "answered-card").at(-1)).toMatchObject({
		by: "user", receiptConfirmed: false, answer: { kind: "value", value: "A", reason: "Deleted from the inbox" },
	});
	expect(h.store.eventsAfter("main", 0, -1).some((event) => event.type === "decision.dismissed" &&
		(event.data as { decisionId: string; mode: string }).decisionId === decision.id && (event.data as { mode: string }).mode === "hide")).toBe(true);
});

test("deleting a live waiting question sends the native cancel, leaves the inbox and rejects later answers", async () => {
	const h = setup();
	const decision = h.decision({
		legacyActionId: "live-card", method: "question", required: true,
		payload: { questions: [{ id: "one", question: "First", options: [{ label: "A" }] }] },
	});
	expect(h.service.list().counters).toMatchObject({ pending: 1, required: 1 });
	const response = await h.service.handleHttp(dismissRequest(decision.id, { expectedRevision: decision.revision }));
	expect(response.status).toBe(200);
	expect(await response.json()).toMatchObject({ status: "closed", reason: "user_cancelled", answerRoute: "live_response", allowedActions: [] });
	expect(h.sent.map((d) => [d.id, d.answer])).toEqual([[decision.id, { cancelled: true }]]);
	expect(h.service.list()).toMatchObject({ decisions: [], counters: { pending: 0, unresolved: 0, required: 0 } });
	expect(h.updates.at(-1)?.decision).toMatchObject({ id: decision.id, status: "closed" });
	expect(resolutions(h.store, "live-card").at(-1)).toMatchObject({
		by: "user", answer: { kind: "cancel", reason: "Deleted from the inbox, so the question was cancelled" },
	});
	const late = await h.service.handleHttp(new Request(`http://fixture/api/decisions/${decision.id}/answer`, {
		method: "POST", body: JSON.stringify(answer(h.store.getDecision(decision.id)!, "answer", { answers: { one: { selected: ["A"] } } })),
	}));
	expect(late.status).toBe(409);
	expect(await late.json()).toMatchObject({ error: "decision_conflict", decision: { status: "closed" } });
	expect(h.service.answerAction({ actionId: "live-card", answers: { one: { selected: ["A"] } } }, "main")).toBe(false);
	expect(h.sent).toHaveLength(1);
});

test("deleting a live question whose native wait already ended closes it without a cancel error", () => {
	const h = setup();
	const decision = h.decision({ method: "question", payload: { questions: [{ id: "one", question: "First", options: [{ label: "A" }] }] } });
	h.state.goneOnSend = true;
	const result = h.service.dismiss(decision.id, { expectedRevision: decision.revision });
	expect(result).toMatchObject({ status: "closed", reason: "user_cancelled", answerRoute: "live_response" });
	expect(h.sent).toHaveLength(1);
	expect(h.errors).toEqual([]);
	expect(h.mainInputs).toEqual([]);
});

test("deleting a live question still reports a cancel that its open native wait did not accept", () => {
	const h = setup();
	const decision = h.decision();
	h.state.refuse = true;
	const result = h.service.dismiss(decision.id, { expectedRevision: decision.revision });
	expect(result).toMatchObject({ status: "closed", reason: "user_cancelled", answerRoute: "live_response" });
	expect(h.errors.map(String)).toEqual([`Error: decision_cancel_not_sent:${decision.id}`]);
});

test("deleting a waiting work question queues a cancel to that work and clears its required count", () => {
	const h = setup();
	const { work } = h.store.createWork({ ownerConv: "main", title: "Inbox delete", goal: "Ask the user", cwd: "/work",
		sessionPath: `/sessions/${crypto.randomUUID()}.jsonl`, requestKey: crypto.randomUUID(),
		sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "Ask" } });
	const decision = h.decision({
		workId: work.id, scope: `work:${work.id}`, sourceSessionPath: work.sessionPath, sourceCommandSeq: work.latestCommandSeq,
		bindingState: "closed", required: true, method: "confirm", payload: { title: "Ship it?" },
	});
	expect(h.service.get(decision.id).allowedActions).toContain("resume");
	const result = h.service.dismiss(decision.id, { expectedRevision: decision.revision });
	expect(result).toMatchObject({ status: "closed", reason: "user_cancelled", answerRoute: "follow_up_command" });
	const command = h.store["listWorkCommands"](work.id).at(-1)!;
	expect(command).toMatchObject({ id: result.commandId, kind: "instruct", requestKey: `decision-cancel:${decision.id}` });
	expect(command.payload).toMatchObject({ decision_id: decision.id, decision_operation: "cancel", question: { title: "Ship it?" } });
	expect(h.workDispatches).toEqual([work.id]);
	expect(h.sent).toEqual([]);
	expect(h.store.decisionCounters()).toMatchObject({ unresolved: 0, required: 0 });
});

test("deleting an expired main question tells main through a decision command input", () => {
	const h = setup();
	const decision = h.decision({ bindingState: "expired" });
	const result = h.service.dismiss(decision.id, { expectedRevision: decision.revision });
	expect(result).toMatchObject({ status: "closed", reason: "user_cancelled", answerRoute: "follow_up_command" });
	expect(h.mainInputs).toHaveLength(1);
	const input = h.mainInputs[0]!;
	expect(input.data).toMatchObject({ decision_id: decision.id, decision_operation: "cancel" });
	expect((input.data as { text: string }).text).toStartWith("ZGW_DECISION_COMMAND ");
	expect(h.sent).toEqual([]);
});

test("an answer in transit, a stale revision or a malformed request cannot delete an item", async () => {
	const h = setup();
	const decision = h.decision();
	const submitted = h.service.answer(decision.id, answer(decision));
	expect(submitted.status).toBe("submitted");
	const transit = await h.service.handleHttp(dismissRequest(decision.id, { expectedRevision: submitted.revision }));
	expect(transit.status).toBe(409);
	const other = h.decision();
	const stale = await h.service.handleHttp(dismissRequest(other.id, { expectedRevision: other.revision + 1 }));
	expect(stale.status).toBe(409);
	expect((await h.service.handleHttp(dismissRequest(other.id, { expectedRevision: other.revision, extra: true }))).status).toBe(400);
	expect((await h.service.handleHttp(dismissRequest("missing", { expectedRevision: 1 }))).status).toBe(404);
	expect(h.service.get(other.id).status).toBe("pending");
	expect(h.sent).toHaveLength(1);
});
