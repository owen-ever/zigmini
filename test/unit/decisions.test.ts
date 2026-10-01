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
	const state = { live: true };
	const service = new DecisionService(store, {
		liveBinding: (decision) => state.live && decision.sourceSessionPath !== null
			? { sourceSessionPath: decision.sourceSessionPath, sourceRequestId: decision.sourceRequestId } : undefined,
		sendLive: (decision) => { sent.push(decision); return state.live; },
		dispatchWork: async (id) => { workDispatches.push(id); },
		dispatchMain: async (input) => { mainInputs.push(input); },
		reconcile: async () => {},
	}, (update) => { updates.push(update); changes.emit("update", update); }, { receiptTimeoutMs });
	cleanups.push(() => { service.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); });
	const decision = (patch: Partial<Parameters<Store["createDecision"]>[0]> = {}) => store.createDecision({
		ownerConv: "main", scope: "conv:main", sourceSessionPath: "/sessions/main.jsonl",
		sourceRequestId: crypto.randomUUID(), method: "select", payload: { title: "Choose", options: ["A", "B"] },
		bindingState: "live", ...patch,
	});
	return { store, service, sent, workDispatches, mainInputs, updates, changes, state, decision };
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
	h.service.settled("conv:main");
	expect(h.service.get(decision.id)).toMatchObject({
		status: "needs_review", reason: "recheck_incomplete", required: true, supersededBy: null,
	});
	expect(h.service.list().counters.needsReview).toBe(1);
});
