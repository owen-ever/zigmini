import { strictEqual, deepStrictEqual, throws, ok } from "node:assert/strict";
import { world, request, consume, settle, finish } from "./agent-collaboration-store.ts";
import type * as Storage from "../../src/store.ts";
import type { Guard } from "./mutation.ts";

type Modules = { readonly storage: typeof Storage };
export const CORE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "Q-09 parent ancestry has no depth cap and one unfinished child", run: ({ storage }) => {
		// Given independent owner roots and a seven-agent chain.
		const w = world(storage);
		try {
			const first = w.store.acceptAgentRequest(request("root", "A"), w.main, w.gate);
			let binding = consume(w, first.requestId);
			let parentId = first.requestId;
			const chain = [first.requestId];
			// When five nested peer requests are admitted.
			for (const target of ["B", "C", "D", "E", "F"]) {
				const child = w.store.acceptAgentRequest(request(`call:${target}`, target), binding, w.gate);
				const stored = w.store.getAgentRequest(child.requestId);
				strictEqual(stored?.parentId, parentId);
				strictEqual(stored?.rootId, first.requestId);
				throws(() => w.store.acceptAgentRequest({ ...request(`other:${target}`, "G"), text: "Other" }, binding, w.gate), { code: "unfinished_child" });
				chain.push(child.requestId);
				parentId = child.requestId;
				binding = consume(w, child.requestId);
			}
			// Then only ancestry cycles are rejected, not question count/depth.
			strictEqual(chain.length, 6);
			throws(() => w.store.acceptAgentRequest(request("cycle", "A"), binding, w.gate), { code: "cycle_detected" });
			strictEqual(w.db.query<{ n: number }, []>("SELECT count(*) n FROM agent_requests").get()?.n, 6);
			console.log("T2_ANCESTRY", JSON.stringify(w.db.query("SELECT id,root_id,parent_id,target_agent,state FROM agent_requests").all()));
		} finally { w.close(); }
	} },
	{ name: "Q-04 consumed evidence cannot regress after late ACK or reopen", run: ({ storage }) => {
		// Given an exact input consumed before its transport ACK.
		const w = world(storage);
		try {
			const accepted = w.store.acceptAgentRequest(request(), w.main, w.gate);
			const binding = consume(w, accepted.requestId);
			if (binding.activationId === null) throw new TypeError("fixture_activation_missing");
			const consumed = w.store.getAgentActivation(binding.activationId);
			ok(consumed);
			const result = finish(w, binding);
			// When old ACKs and unknown delivery observations arrive out of order.
			const reopened = w.reopen();
			for (const state of ["acknowledged", "unknown"] as const) reopened.recordAgentActivationEvidence({ activationId: consumed.id, expectedRevision: 2, state }, binding);
			// Then result, consumed evidence and the single reply intent survive.
			strictEqual(reopened.getAgentRequest(accepted.requestId)?.resultId, result.id);
			strictEqual(reopened.getAgentActivation(consumed.id)?.state, "consumed");
			strictEqual(reopened.getAgentActivation(consumed.id)?.consumedEntry, consumed.consumedEntry);
			strictEqual(reopened.agentActivations(accepted.requestId).filter(a => a.direction === "reply").length, 1);
		} finally { w.close(); }
	} },
	{ name: "Q-10 uncertain dispatch is durable and cannot be claimed again", run: ({ storage }) => {
		// Given an activation whose transport boundary has been entered.
		const w = world(storage);
		try {
			const accepted = w.store.acceptAgentRequest(request(), w.main, w.gate);
			const queued = w.store.agentActivations(accepted.requestId)[0];
			const saved = w.store.agentBinding("A");
			ok(queued); ok(saved);
			const binding = { ...saved, activationId: queued.id, inputId: queued.inputId };
			w.store.recordAgentBinding(binding);
			const attempted = w.store.claimAgentActivation({ activationId: queued.id, expectedRevision: 1, requestRevision: 1 }, binding, w.gate);
			// When the transport reports a lost response and the Store is reopened.
			const unknown = w.store.recordAgentActivationEvidence({ activationId: queued.id, expectedRevision: attempted.revision, state: "unknown" }, binding);
			const reopened = w.reopen();
			// Then unknown is nonterminal and a fresh dispatch is forbidden.
			strictEqual(reopened.getAgentActivation(queued.id)?.state, "unknown");
			strictEqual(reopened.getAgentRequest(accepted.requestId)?.state, "unresolved_delivery");
			throws(() => reopened.claimAgentActivation({ activationId: queued.id, expectedRevision: unknown.revision, requestRevision: 3 }, binding, w.gate));
		} finally { w.close(); }
	} },
	{ name: "Q-06 unresolved exact decision blocks terminal result", run: ({ storage }) => {
		// Given a running request with an owning pending decision.
		const w = world(storage);
		try {
			const accepted = w.store.acceptAgentRequest(request(), w.main, w.gate);
			const binding = consume(w, accepted.requestId);
			ok(binding.activationId);
			const decision = w.store.createDecision({ ownerConv: "A", scope: "conv:A", sourceSessionPath: binding.sessionPath, sourceRequestId: "question:1", method: "confirm", bindingState: "live", payload: {} });
			w.store.linkAgentDecision(decision.id, binding.activationId);
			settle(w, binding);
			const req = w.store.getAgentRequest(accepted.requestId); ok(req);
			// When a result is submitted before the owner has answered.
			throws(() => w.store.commitAgentResult({ requestId: req.id, expectedRevision: req.revision, toolCallId: "result", outcome: "completed", text: "DONE", artifacts: [] }, binding, w.gate), { code: "result_conflict" });
			// Then the original question and result absence are preserved.
			strictEqual(w.store.getDecision(decision.id)?.status, "pending");
			strictEqual(w.store.getAgentRequest(req.id)?.resultId, null);
		} finally { w.close(); }
	} },
	{ name: "Q-11 cancel CAS fences results and waits for exact quiescence", run: ({ storage }) => {
		// Given a running request and its current revision.
		const w = world(storage);
		try {
			const accepted = w.store.acceptAgentRequest(request(), w.main, w.gate);
			const binding = consume(w, accepted.requestId);
			const running = w.store.getAgentRequest(accepted.requestId); ok(running);
			// When cancellation wins before result submission.
			const cancelled = w.store.cancelAgentRequest({ requestId: running.id, expectedRevision: running.revision, reason: "owner_cancel" }, w.main);
			// Then the active request is not falsely quiescent and late results cannot wake its requester.
			strictEqual(cancelled.state, "cancel_requested");
			settle(w, binding);
			throws(() => w.store.commitAgentResult({ requestId: running.id, expectedRevision: running.revision, toolCallId: "late-result", outcome: "completed", text: "late", artifacts: [] }, binding, w.gate), { code: "result_conflict" });
			strictEqual(w.store.agentActivations(running.id).filter(a => a.direction === "reply").length, 0);
			strictEqual(w.store.cancelAgentRequest({ requestId: running.id, expectedRevision: cancelled.revision, reason: "owner_cancel" }, w.main).state, "cancelled");
		} finally { w.close(); }
	} },
	{ name: "Q-03 admission rolls back receipts and rows on a late write fault", run: ({ storage }) => {
		// Given a failure at the last operation receipt write.
		const w = world(storage);
		try {
			w.db.exec("CREATE TRIGGER reject_receipt BEFORE INSERT ON events WHEN NEW.type='agent.collaboration.operation' BEGIN SELECT RAISE(ABORT,'receipt_fault'); END");
			// When admission fails after creating the request and input intent.
			throws(() => w.store.acceptAgentRequest(request(), w.main, w.gate), /receipt_fault/);
			// Then all related rows and both cards rolled back.
			strictEqual(w.db.query<{ n: number }, []>("SELECT count(*) n FROM agent_requests").get()?.n, 0);
			deepStrictEqual(w.store.recentEvents("main").filter(e => e.type === "message.collaboration"), []);
			deepStrictEqual(w.db.query("PRAGMA foreign_key_check").all(), []);
		} finally { w.close(); }
	} },
];
