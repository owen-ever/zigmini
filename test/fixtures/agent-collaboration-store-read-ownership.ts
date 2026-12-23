import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { world, request, consume, settle } from "./agent-collaboration-store.ts";
import { publication } from "./agent-collaboration-store-artifacts.ts";
import { parentReply, consumeReply, parentHold, queueParentRead } from "./agent-collaboration-store-continuation.ts";
import type * as Storage from "../../src/store.ts";
import type { Guard } from "./mutation.ts";

type Modules = { readonly storage: typeof Storage };
export const READ_OWNERSHIP_GUARDS: readonly Guard<Modules>[] = [
	...([false, true] as const).map(settledBeforeCancel => ({
		name: `B6 released read waits for exact fresh settlement when settledBeforeCancel=${settledBeforeCancel}`,
		run: ({ storage }: Modules) => {
			// Given released content, independently settled origin, and a distinct fresh execution.
			const w = world(storage);
			try {
				const p = parentHold(w); queueParentRead(w, p);
				const dispatched = w.store.dispatchArtifactRead(p.hold.id, p.binding, w.gate);
				const fresh = w.store.agentBinding("A"); ok(fresh); ok(dispatched.continuation.targetBinding);
				w.store.claimArtifactRelease({ holdId: p.hold.id, expectedRevision: dispatched.revision, representation: p.representation }, fresh, w.gate);
				const claimed = w.store.artifactSecurityHold(p.hold.id); ok(claimed);
				const delivered = w.store.recordArtifactDelivery({ holdId: claimed.id, dispatchReceiptId: claimed.continuation.dispatchReceiptId,
					releaseReceiptId: claimed.continuation.releaseReceiptId, state: "released" }, dispatched.continuation.targetBinding);
				strictEqual(delivered.continuation.state, "released");
				const settlements = () => w.store.recentEvents("A").filter(e => e.type === "agent.collaboration.read.settled");
				strictEqual(settlements().length, 0);
				const owner = { ...p.binding, activationId: null, inputId: "owner:after-release", ownerInputRevision: 2 };
				w.store.recordAgentBinding(owner);
				const evidence = { settlementId: "fresh-settled", ownedInFlight: 0, reconciled: true };
				if (settledBeforeCancel) w.store.settleArtifactRead(p.hold.id, evidence, fresh);
				const parent = w.store.getAgentRequest(p.parent.id); ok(parent);
				// When cancellation observes content delivery, not execution quiescence.
				const cancelling = w.store.cancelAgentRequest({ requestId: parent.id, expectedRevision: parent.revision, reason: "released-before-settle" }, w.main);
				console.log("T2_B6", JSON.stringify({ settledBeforeCancel, delivery: delivered.continuation.state, settlements: settlements().length, state: cancelling.state }));
				// Then only the exact fresh settlement permits terminal cancellation.
				strictEqual(cancelling.state, settledBeforeCancel ? "cancelled" : "cancel_requested");
				if (!settledBeforeCancel) {
					for (const wrong of [p.binding, owner, { ...fresh, inputId: "wrong" }]) {
						throws(() => w.store.settleArtifactRead(p.hold.id, evidence, wrong), { code: "artifact_read_not_settled" });
					}
					throws(() => w.store.settleArtifactRead(p.hold.id, { ...evidence, ownedInFlight: 1 }, fresh), { code: "artifact_read_not_settled" });
					throws(() => w.store.settleArtifactRead(p.hold.id, { ...evidence, reconciled: false }, fresh), { code: "artifact_read_not_settled" });
					strictEqual(settlements().length, 0);
					const pending = w.store.cancelAgentRequest({ requestId: parent.id, expectedRevision: cancelling.revision, reason: "still-unsettled" }, w.main);
					strictEqual(pending.state, "cancel_requested");
					w.store.settleArtifactRead(p.hold.id, evidence, fresh);
					strictEqual(w.store.cancelAgentRequest({ requestId: parent.id, expectedRevision: pending.revision, reason: "exact-settled" }, w.main).state, "cancelled");
				}
				strictEqual(settlements().length, 1);
				deepStrictEqual(w.store.agentBinding("A"), owner);
				deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
				deepStrictEqual(w.db.query("SELECT data FROM agent_results WHERE id=?").get(p.result.id), { data: JSON.stringify(p.result) });
				deepStrictEqual(w.store.artifactSecurityHold(p.hold.id)?.continuation.settledReceipt, dispatched.continuation.settledReceipt);
			} finally { w.close(); }
		},
	})),
	...([false, true] as const).map(settled => ({
		name: `B1 grant cancellation remains enforced in a new owner turn when settled=${settled}`,
		run: ({ storage }: Modules) => {
			// Given a granted input whose request is cancelled through real Store transitions.
			const w = world(storage);
			try {
				const stage = w.store.beginAgentStage({ operationKey: "grant-input", source: { kind: "agent_path", path: "brief.txt", sha256: "a".repeat(64) },
					target: { agentId: "B", convId: "B", lifecycleEpoch: 1 }, ownerPrincipalRef: "owner:fixture", authority: null }, w.main, w.gate);
				const staging = w.store.claimAgentStage(stage.transferId, stage.revision, w.gate);
				const artifact = w.store.sealAgentStage({ transferId: staging.transferId, expectedRevision: staging.revision,
					sha256: "a".repeat(64), bytes: 1, mediaType: "text/plain", name: "brief.txt", sealedName: "grant-input" }, w.gate);
				const accepted = w.store.acceptAgentRequest({ ...request("grant-request", "B"), files: [artifact.id] }, w.main, w.gate);
				const binding = consume(w, accepted.requestId);
				const running = w.store.getAgentRequest(accepted.requestId); ok(running);
				const cancelling = w.store.cancelAgentRequest({ requestId: running.id, expectedRevision: running.revision, reason: "cancel-grant" }, w.main);
				if (settled) {
					settle(w, binding);
					strictEqual(w.store.cancelAgentRequest({ requestId: running.id, expectedRevision: cancelling.revision, reason: "cancel-grant" }, w.main).state, "cancelled");
				}
				const owner = { ...binding, activationId: null, inputId: "owner:new-read", ownerInputRevision: 2 };
				w.store.recordAgentBinding(owner);
				// When a later owner turn tries to use the old grant without any collaboration execution.
				throws(() => w.store.beginAgentArtifactRead({ requestId: running.id, artifactId: artifact.id, readOperationId: "new-owner-read" }, owner, w.gate), { code: "read_cancelled" });
				// Then the persistent grant fence is independently enforced, not masked by an execution fence.
				strictEqual(w.store.recentEvents("B").filter(e => e.type === "agent.collaboration.reader").length, 0);
			} finally { w.close(); }
		},
	})),
	{ name: "ownership reader on a child grant keeps its cancelled parent unsettled and cannot release", run: ({ storage }) => {
		// Given a parent reading its completed child's result after its native turn settles.
		const w = world(storage);
		try {
			const p = consumeReply(w, parentReply(w));
			const read = w.store.beginAgentArtifactRead({ requestId: p.child.id, artifactId: p.artifact.id, readOperationId: "late-reader" }, p.binding, w.gate);
			settle(w, p.binding);
			// When cancellation races the still-owned reader.
			const cancelling = w.store.cancelAgentRequest({ requestId: p.parent.id, expectedRevision: p.parent.revision, reason: "cancel" }, w.main);
			// Then child grant ownership cannot hide the live parent reader or permit late bytes.
			strictEqual(cancelling.state, "cancel_requested");
			throws(() => w.store.claimAgentArtifactReadRelease(read.readId, p.binding, w.gate), { code: "read_cancelled" });
			w.store.settleAgentArtifactReader(read.readId, { helperStopped: true, leaseReleased: true });
			const cancelled = w.store.cancelAgentRequest({ requestId: p.parent.id, expectedRevision: cancelling.revision, reason: "cancel" }, w.main);
			strictEqual(cancelled.state, "cancelled");
			throws(() => w.store.claimAgentArtifactReadRelease(read.readId, p.binding, w.gate), { code: "read_cancelled" });
			deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
			strictEqual(w.store.recentEvents("A").filter(e => e.type === "agent.collaboration.release").length, 0);
		} finally { w.close(); }
	} },
	...(["an owner turn", "another request"] as const).map(reading => ({
		name: `ownership reader of ${reading} on a request's file ${reading === "an owner turn" ? "keeps" : "does not keep"} that request unsettled`,
		run: ({ storage }: Modules) => {
			// Given an open request with a file, and a turn of the same agent outside that request that reads the file.
			const w = world(storage);
			try {
				const stage = w.store.beginAgentStage({ operationKey: "read-file", source: { kind: "agent_path", path: "brief.txt", sha256: "a".repeat(64) },
					target: { agentId: "B", convId: "B", lifecycleEpoch: 1 }, ownerPrincipalRef: "owner:fixture", authority: null }, w.main, w.gate);
				const staging = w.store.claimAgentStage(stage.transferId, stage.revision, w.gate);
				const artifact = w.store.sealAgentStage({ transferId: staging.transferId, expectedRevision: staging.revision,
					sha256: "a".repeat(64), bytes: 1, mediaType: "text/plain", name: "brief.txt", sealedName: "read-file" }, w.gate);
				const accepted = w.store.acceptAgentRequest({ ...request("with-file", "B"), files: [artifact.id] }, w.main, w.gate);
				// The owner's turn goes on while the request waits in the queue.
				let binding = w.store.agentBinding("B"); ok(binding);
				strictEqual(binding.activationId, null);
				if (reading === "another request") {
					const own = consume(w, accepted.requestId);
					w.store.acceptAgentRequest(request("child", "C"), own, w.gate);
					settle(w, own);
					binding = consume(w, w.store.acceptAgentRequest(request("later", "B"), w.main, w.gate).requestId);
				}
				const read = w.store.beginAgentArtifactRead({ requestId: accepted.requestId, artifactId: artifact.id, readOperationId: "later-reader" }, binding, w.gate);
				// When the request of the file is cancelled while that read goes on.
				const cancel = () => { const now = w.store.getAgentRequest(accepted.requestId); ok(now);
					return w.store.cancelAgentRequest({ requestId: now.id, expectedRevision: now.revision, reason: "cancel" }, w.main).state; };
				// Then a read outside any execution belongs to the request of the file, and a read inside one to its execution.
				strictEqual(cancel(), reading === "an owner turn" ? "cancel_requested" : "cancelled");
				w.store.settleAgentArtifactReader(read.readId, { helperStopped: true, leaseReleased: true });
				if (reading === "an owner turn") strictEqual(cancel(), "cancelled");
			} finally { w.close(); }
		},
	})),
	{ name: "ownership raw read release cannot bypass a parent question with a completed child grant", run: ({ storage }) => {
		// Given an already-started reader and a later real question on the executing parent.
		const w = world(storage);
		try {
			const p = consumeReply(w, parentReply(w));
			const read = w.store.beginAgentArtifactRead({ requestId: p.child.id, artifactId: p.artifact.id, readOperationId: "question-reader" }, p.binding, w.gate);
			const decision = w.store.createDecision({ ownerConv: "A", scope: "conv:A", sourceSessionPath: p.binding.sessionPath,
				sourceRequestId: "read-question", method: "confirm", bindingState: "live", payload: {} });
			w.store.linkAgentDecision(decision.id, p.consumed.id);
			// When computed content tries to cross the pending dependency.
			throws(() => w.store.claimAgentArtifactReadRelease(read.readId, p.binding, w.gate), { code: "request_blocked" });
			// Then the pending question and immutable result survive without any release.
			strictEqual(w.store.getDecision(decision.id)?.status, "pending");
			deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
			strictEqual(w.store.recentEvents("A").filter(e => e.type === "agent.collaboration.release").length, 0);
		} finally { w.close(); }
	} },
	{ name: "ownership hold links only the parent and completes one read-only release", run: ({ storage }) => {
		// Given an actual child result read that the scanner holds.
		const w = world(storage);
		try {
			const p = parentHold(w);
			// When the held dependency is recorded and explicitly resumed after settlement.
			const link = w.db.query("SELECT request_id,activation_id FROM agent_question_links WHERE decision_id=?").get(p.hold.id);
			// Then the parent waits, while review/resume never reopens the producer child.
			deepStrictEqual(link, { request_id: p.parent.id, activation_id: p.consumed.id });
			strictEqual(w.store.getAgentRequest(p.parent.id)?.state, "waiting_owner");
			deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
			deepStrictEqual(w.store.createArtifactSecurityHold({ readOperationId: p.reader.readId, representation: p.representation,
				originInputSeq: p.consumed.inputSeq, ownerPrincipalRef: "owner:fixture",
				readArguments: { requestId: p.child.id, artifactId: p.artifact.id, view: "text" } }, p.binding, w.gate), p.hold);
			queueParentRead(w, p);
			const dispatched = w.store.dispatchArtifactRead(p.hold.id, p.binding, w.gate);
			const fresh = w.store.agentBinding("A"); ok(fresh); ok(dispatched.continuation.targetBinding);
			strictEqual(fresh.activationId, null);
			strictEqual(fresh.readContinuationId, p.hold.continuation.id);
			throws(() => w.store.beginAgentArtifactRead({ requestId: p.child.id, artifactId: p.artifact.id, readOperationId: "different-read" }, fresh, w.gate), { code: "read_only_continuation" });
			throws(() => w.store.prepareAgentResult({ requestId: p.parent.id, expectedRevision: p.parent.revision, files: [] }, fresh), { code: "read_only_continuation" });
			throws(() => w.store.commitAgentResult({ requestId: p.parent.id, expectedRevision: p.parent.revision, toolCallId: "readonly-result",
				outcome: "completed", text: "DONE", artifacts: [] }, fresh, w.gate), { code: "read_only_continuation" });
			throws(() => w.store.acceptAgentRequest(request("readonly-child", "C"), fresh, w.gate), { code: "read_only_continuation" });
			throws(() => w.store.beginAgentStage({ operationKey: "readonly-stage", source: { kind: "agent_path", path: "outputs/a", sha256: "a".repeat(64) },
				target: { agentId: "C", convId: "C", lifecycleEpoch: 1 }, ownerPrincipalRef: "owner:fixture", authority: null }, fresh, w.gate), { code: "read_only_continuation" });
			const released = w.store.claimArtifactRelease({ holdId: p.hold.id, expectedRevision: dispatched.revision, representation: p.representation }, fresh, w.gate);
			strictEqual(released.requestId, p.child.id);
			const claimed = w.store.artifactSecurityHold(p.hold.id); ok(claimed);
			w.store.recordArtifactDelivery({ holdId: claimed.id, dispatchReceiptId: claimed.continuation.dispatchReceiptId,
				releaseReceiptId: claimed.continuation.releaseReceiptId, state: "released" }, dispatched.continuation.targetBinding);
			strictEqual(w.store.artifactSecurityHold(p.hold.id)?.continuation.state, "released");
			deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
			strictEqual(w.store.recentEvents("A").filter(e => e.type === "agent.collaboration.release").length, 1);
		} finally { w.close(); }
	} },
	{ name: "ownership held release fences parent cancellation even after read-only binding dispatch", run: ({ storage }) => {
		// Given a dispatched read-only continuation with immutable origin and a live grant.
		const w = world(storage);
		try {
			const p = parentHold(w);
			queueParentRead(w, p);
			const dispatched = w.store.dispatchArtifactRead(p.hold.id, p.binding, w.gate);
			const fresh = w.store.agentBinding("A"); ok(fresh);
			const parent = w.store.getAgentRequest(p.parent.id); ok(parent);
			// When the owner cancels while that continuation is still in flight.
			const cancelling = w.store.cancelAgentRequest({ requestId: parent.id, expectedRevision: parent.revision, reason: "cancel-read" }, w.main);
			// Then release is fenced and only exact fresh settlement can finish cancellation.
			strictEqual(cancelling.state, "cancel_requested");
			throws(() => w.store.claimArtifactRelease({ holdId: p.hold.id, expectedRevision: dispatched.revision, representation: p.representation }, fresh, w.gate), { code: "read_cancelled" });
			throws(() => w.store.settleArtifactRead(p.hold.id, { settlementId: "wrong", ownedInFlight: 0, reconciled: true }, { ...fresh, inputId: "wrong" }), { code: "artifact_read_not_settled" });
			w.store.settleArtifactRead(p.hold.id, { settlementId: "fresh-settled", ownedInFlight: 0, reconciled: true }, fresh);
			strictEqual(w.store.cancelAgentRequest({ requestId: parent.id, expectedRevision: cancelling.revision, reason: "cancel-read" }, w.main).state, "cancelled");
			deepStrictEqual(w.store.artifactSecurityHold(p.hold.id)?.continuation.settledReceipt, dispatched.continuation.settledReceipt);
			deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
			strictEqual(w.store.recentEvents("A").filter(e => e.type === "agent.collaboration.release").length, 0);
		} finally { w.close(); }
	} },
	{ name: "ownership cancelled parent prevents queued read-only dispatch despite the completed grant", run: ({ storage }) => {
		// Given an allowed read with exact old settlement, queued but not dispatched.
		const w = world(storage);
		try {
			const p = parentHold(w);
			queueParentRead(w, p);
			const parent = w.store.getAgentRequest(p.parent.id); ok(parent);
			w.store.cancelAgentRequest({ requestId: parent.id, expectedRevision: parent.revision, reason: "queued-cancel" }, w.main);
			// When the queued read tries to dispatch through the unchanged old binding.
			throws(() => w.store.dispatchArtifactRead(p.hold.id, p.binding, w.gate), { code: "read_cancelled" });
			// Then no fresh binding or content claim can be made from the child's grant.
			deepStrictEqual(w.store.agentBinding("A"), p.binding);
			deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
			strictEqual(w.store.recentEvents("A").filter(e => e.type === "agent.collaboration.read.dispatch").length, 0);
		} finally { w.close(); }
	} },
	{ name: "ownership read-only release cannot bypass a different pending parent decision", run: ({ storage }) => {
		// Given a read-only dispatch, then another real question linked to its original execution.
		const w = world(storage);
		try {
			const p = parentHold(w);
			const decision = w.store.createDecision({ ownerConv: "A", scope: "conv:A", sourceSessionPath: p.binding.sessionPath,
				sourceRequestId: "other-question", method: "confirm", bindingState: "live", payload: {} });
			w.store.linkAgentDecision(decision.id, p.consumed.id);
			// When owner review tries to bypass an unrelated unresolved decision.
			throws(() => queueParentRead(w, p), { code: "request_blocked" });
			// Then excluding the held read's own decision does not exclude the other one.
			strictEqual(w.store.getDecision(decision.id)?.status, "pending");
			strictEqual(w.store.artifactSecurityHold(p.hold.id)?.state, "allowed");
			strictEqual(w.store.recentEvents("A").filter(e => e.type === "agent.collaboration.read.dispatch").length, 0);
			deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
		} finally { w.close(); }
	} },
	{ name: "ownership parentless main reply handles a result without reopening it or creating a root", run: ({ storage }) => {
		// Given a finished main-to-agent request and its result notification.
		const w = world(storage);
		try {
			const p = publication(w);
			const before = w.store.getAgentRequest(p.requestId); ok(before);
			const reply = w.store.agentActivations(p.requestId).find(item => item.direction === "reply"); ok(reply);
			const binding = { ...w.main, inputId: reply.inputId, activationId: reply.id };
			w.store.recordAgentBinding(binding);
			const claimed = w.store.claimAgentActivation({ activationId: reply.id, expectedRevision: reply.revision, requestRevision: before.revision }, binding, w.gate);
			const unknown = w.store.recordAgentActivationEvidence({ activationId: reply.id, expectedRevision: claimed.revision, state: "unknown" }, binding);
			w.store.recordAgentActivationEvidence({ activationId: reply.id, expectedRevision: unknown.revision, state: "consumed", consumedEntry: "main-result" }, binding);
			const read = w.store.beginAgentArtifactRead({ requestId: p.requestId, artifactId: p.artifact.id, readOperationId: "main-result-read" }, binding, w.gate);
			const release = w.store.claimAgentArtifactReadRelease(read.readId, binding, w.gate);
			strictEqual(release.artifactId, p.artifact.id);
			w.store.settleAgentArtifactReader(read.readId, { helperStopped: true, leaseReleased: true });
			// When main handles the notification and records a question, without an owner turn.
			const decision = w.store.createDecision({ ownerConv: "main", scope: "conv:main", sourceSessionPath: binding.sessionPath,
				sourceRequestId: "main-result-question", method: "confirm", bindingState: "live", payload: {} });
			w.store.linkAgentDecision(decision.id, reply.id);
			// Then the question has no collaboration execution owner and the result is immutable.
			deepStrictEqual(w.db.query("SELECT request_id,activation_id FROM agent_question_links WHERE decision_id=?").get(decision.id), { request_id: null, activation_id: reply.id });
			deepStrictEqual(w.store.getAgentRequest(p.requestId), before);
			throws(() => w.store.acceptAgentRequest(request("notification-child", "C"), binding, w.gate), { code: "parent_conflict" });
			strictEqual(w.db.query<{ n: number }, []>("SELECT count(*) n FROM agent_requests").get()?.n, 1);
			settle(w, binding);
		} finally { w.close(); }
	} },
	{ name: "ownership steered read-only execution still needs its own exact settlement", run: ({ storage }) => {
		// Given a dispatched read that is invalidated by a new owner input.
		const w = world(storage);
		try {
			const p = parentHold(w);
			queueParentRead(w, p);
			const dispatched = w.store.dispatchArtifactRead(p.hold.id, p.binding, w.gate);
			const fresh = w.store.agentBinding("A"); ok(fresh);
			const owner = { ...p.binding, activationId: null, inputId: "owner:steer", ownerInputRevision: 2 };
			w.store.recordAgentBinding(owner);
			const parent = w.store.getAgentRequest(p.parent.id); ok(parent);
			// When cancellation observes the invalidated but not settled old read execution.
			const cancelling = w.store.cancelAgentRequest({ requestId: parent.id, expectedRevision: parent.revision, reason: "cancel-old-read" }, w.main);
			// Then only that old input is reconciled; the fresh owner binding is not modified.
			strictEqual(cancelling.state, "cancel_requested");
			w.store.settleArtifactRead(p.hold.id, { settlementId: "old-read-stopped", ownedInFlight: 0, reconciled: true }, fresh);
			strictEqual(w.store.cancelAgentRequest({ requestId: parent.id, expectedRevision: cancelling.revision, reason: "cancel-old-read" }, w.main).state, "cancelled");
			deepStrictEqual(w.store.agentBinding("A"), owner);
			deepStrictEqual(w.store.artifactSecurityHold(p.hold.id)?.continuation.settledReceipt, dispatched.continuation.settledReceipt);
			deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
		} finally { w.close(); }
	} },
	{ name: "ownership allowed queued hold still blocks a parent stage before read delivery", run: ({ storage }) => {
		// Given an allowed held read that is queued, not yet dispatched or delivered.
		const w = world(storage);
		try {
			const p = parentHold(w);
			queueParentRead(w, p);
			strictEqual(w.store.artifactSecurityHold(p.hold.id)?.state, "allowed");
			strictEqual(w.store.artifactSecurityHold(p.hold.id)?.continuation.state, "queued");
			// When the old parent binding attempts a different stage before resolving this read.
			throws(() => w.store.beginAgentStage({ operationKey: "bypass-queued-read", source: { kind: "agent_path", path: "outputs/a", sha256: "a".repeat(64) },
				target: { agentId: "C", convId: "C", lifecycleEpoch: 1 }, ownerPrincipalRef: "owner:fixture", authority: null }, p.binding, w.gate), { code: "transfer_scope_changed" });
			// Then review success has not removed the unresolved read dependency.
			strictEqual(w.db.query<{ n: number }, []>("SELECT count(*) n FROM agent_artifact_stages").get()?.n, 0);
			deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
		} finally { w.close(); }
	} },
];
