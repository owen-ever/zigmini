import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { world, request, consume, settle, finish } from "./agent-collaboration-store.ts";
import { parentReply, consumeReply } from "./agent-collaboration-store-continuation.ts";
import type * as Storage from "../../src/store.ts";
import type { Guard } from "./mutation.ts";
import { collaborationNever } from "../../src/agent/collaboration-types.ts";
import type { Database } from "bun:sqlite";

type Modules = { readonly storage: typeof Storage };
export const OWNERSHIP_GUARDS: readonly Guard<Modules>[] = [
	{ name: "B3 parent cancellation waits for its consumed child reply settlement", run: ({ storage }) => {
		// Given an executing parent whose original request turn has already settled.
		const w = world(storage);
		try {
			const p = consumeReply(w, parentReply(w));
			// When the root owner cancels this logical execution.
			const receipt = w.store.cancelAgentRequest({ requestId: p.parent.id, expectedRevision: p.parent.revision, reason: "cancel" }, w.main);
			console.log("T2_B3", JSON.stringify({ receipt, reply: w.store.getAgentActivation(p.consumed.id), child: w.store.getAgentRequest(p.child.id) }));
			// Then exact reply settlement, not the completed child, determines cancellation.
			strictEqual(receipt.state, "cancel_requested");
			throws(() => w.store.settleAgentActivation({ activationId: p.consumed.id, expectedRevision: p.consumed.revision + 1,
				settlementId: "stale", ownedInFlight: 0, reconciled: true }, p.binding), { code: "settlement_conflict" });
			settle(w, p.binding);
			strictEqual(w.store.cancelAgentRequest({ requestId: p.parent.id, expectedRevision: receipt.revision, reason: "cancel" }, w.main).state, "cancelled");
			deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
			deepStrictEqual(w.db.query("SELECT data FROM agent_results WHERE id=?").get(p.result.id), { data: JSON.stringify(p.result) });
		} finally { w.close(); }
	} },
	{ name: "B4 reply decision blocks the parent while preserving the completed child", run: ({ storage }) => {
		// Given a consumed reply and a real pending native question in the same conversation.
		const w = world(storage);
		try {
			const p = consumeReply(w, parentReply(w));
			const decision = w.store.createDecision({ ownerConv: "A", scope: "conv:A", sourceSessionPath: p.binding.sessionPath,
				sourceRequestId: "parent-question", method: "confirm", required: true, bindingState: "live", payload: {} });
			// When the question is linked to the exact current reply.
			w.store.linkAgentDecision(decision.id, p.consumed.id);
			const link = w.db.query("SELECT request_id,activation_id FROM agent_question_links WHERE decision_id=?").get(decision.id);
			console.log("T2_B4", JSON.stringify({ link, parent: w.store.getAgentRequest(p.parent.id), child: w.store.getAgentRequest(p.child.id) }));
			// Then only the parent waits; preparation cannot bypass the unresolved question.
			deepStrictEqual(link, { request_id: p.parent.id, activation_id: p.consumed.id });
			strictEqual(w.store.getAgentRequest(p.parent.id)?.state, "waiting_owner");
			deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
			const waiting = w.store.getAgentRequest(p.parent.id); ok(waiting);
			throws(() => w.store.prepareAgentResult({ requestId: waiting.id, expectedRevision: waiting.revision, files: [] }, p.binding), { code: "result_conflict" });
			strictEqual(w.store.getDecision(decision.id)?.status, "pending");
		} finally { w.close(); }
	} },
	{ name: "B5 reply stage seals and admits the next child with the parent origin", run: ({ storage }) => {
		// Given the same parent continuation, with no unresolved decision.
		const w = world(storage);
		try {
			const p = consumeReply(w, parentReply(w));
			// When a normal stage proceeds through claim, seal and explicit child admission.
			const stage = w.store.beginAgentStage({ operationKey: "parent-stage", source: { kind: "agent_path", path: "outputs/answer.txt", sha256: "c".repeat(64) },
				target: { agentId: "C", convId: "C", lifecycleEpoch: 1 }, ownerPrincipalRef: "owner:fixture", authority: null }, p.binding, w.gate);
			const claimed = w.store.claimAgentStage(stage.transferId, stage.revision, w.gate);
			const artifact = w.store.sealAgentStage({ transferId: claimed.transferId, expectedRevision: claimed.revision,
				sha256: "c".repeat(64), bytes: 1, mediaType: "text/plain", name: "answer.txt", sealedName: "parent-file" }, w.gate);
			const next = w.store.acceptAgentRequest({ ...request("next-child", "C"), files: [artifact.id] }, p.binding, w.gate);
			// Then the exact parent/root and stage source activation survive to the committed file.
			strictEqual(stage.originRequestId, p.parent.id);
			strictEqual(w.store.getAgentRequest(next.requestId)?.parentId, p.parent.id);
			strictEqual(w.store.getAgentRequest(next.requestId)?.rootId, p.parent.rootId);
			strictEqual(w.store.agentArtifact(artifact.id)?.provenance.sourceActivationId, p.consumed.id);
			deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
			settle(w, p.binding);
			const result = finish(w, consume(w, next.requestId));
			strictEqual(w.store.getAgentRequest(next.requestId)?.resultId, result.id);
			console.log("T2_B5", JSON.stringify({ stage, next, resultId: result.id }));
		} finally { w.close(); }
	} },
	{ name: "ownership unknown reply updates only its current parent and exact evidence resumes it", run: ({ storage }) => {
		// Given a claimed child reply whose ACK is lost.
		const w = world(storage);
		try {
			const p = parentReply(w);
			// When delivery is uncertain, then exact consumption evidence arrives.
			const unknown = w.store.recordAgentActivationEvidence({ activationId: p.claimed.id, expectedRevision: p.claimed.revision, state: "unknown" }, p.binding);
			// Then the logical parent is unresolved, not the completed correlation child.
			strictEqual(w.store.getAgentRequest(p.parent.id)?.state, "unresolved_delivery");
			deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
			throws(() => w.store.claimAgentActivation({ activationId: unknown.id, expectedRevision: unknown.revision, requestRevision: p.child.revision }, p.binding, w.gate), { code: "activation_revision_conflict" });
			w.store.recordAgentActivationEvidence({ activationId: unknown.id, expectedRevision: unknown.revision, state: "consumed", consumedEntry: "resolved" }, p.binding);
			strictEqual(w.store.getAgentRequest(p.parent.id)?.state, "running");
			deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
			strictEqual(w.store.getAgentActivation(unknown.id)?.requestId, p.child.id);
		} finally { w.close(); }
	} },
	...(["steer", "generation", "cancel", "epoch", "session"] as const).map(change => ({
		name: `ownership reply decision rejects ${change} without reopening any request`,
		run: ({ storage }: Modules) => {
			// Given a consumed reply invalidated through a real Store transition.
			const w = world(storage);
			try {
				const p = consumeReply(w, parentReply(w));
				switch (change) {
					case "steer": w.store.recordAgentBinding({ ...p.binding, inputId: "owner:new", activationId: null, ownerInputRevision: 2 }); break;
					// The same execution rebound by a newer gateway generation: the request keeps running, only the binding is stale.
					case "generation": w.store.recordAgentBinding({ ...p.binding, gatewayGeneration: "generation:replacement" }); break;
					case "cancel": w.store.cancelAgentRequest({ requestId: p.parent.id, expectedRevision: p.parent.revision, reason: "cancel" }, w.main); break;
					case "epoch": w.store.advanceAgentLifecycle("A", 1); break;
					case "session": w.store.setThread("A", "session:replacement"); break;
					default: return collaborationNever(change);
				}
				const before = w.store.getAgentRequest(p.parent.id);
				const decision = w.store.createDecision({ ownerConv: "A", scope: "conv:A", sourceSessionPath: p.binding.sessionPath,
					sourceRequestId: "late-question", method: "confirm", bindingState: "live", payload: {} });
				// When the stale activation attempts to attach a question.
				throws(() => w.store.linkAgentDecision(decision.id, p.consumed.id), { code: "decision_link_conflict" });
				// Then neither parent nor child nor a dependency link changes.
				deepStrictEqual(w.store.getAgentRequest(p.parent.id), before);
				deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
				strictEqual(w.db.query<{ n: number }, [string]>("SELECT count(*) n FROM agent_question_links WHERE decision_id=?").get(decision.id)?.n, 0);
			} finally { w.close(); }
		},
	})),
	{ name: "ownership pending transfer links the parent and blocks admission until its exact answer", run: ({ storage }) => {
		// Given a completed child file that needs separate retransfer authority.
		const w = world(storage);
		try {
			const p = consumeReply(w, parentReply(w));
			const grant = w.store.agentArtifactGrant(p.artifact.id, "A", p.child.id); ok(grant);
			const stage = w.store.beginAgentStage({ operationKey: "retransfer", source: { kind: "artifact", requestId: p.child.id,
				artifactId: p.artifact.id, grantId: grant.grantId, grantRevision: grant.revision, sha256: p.artifact.sha256 },
				target: { agentId: "C", convId: "C", lifecycleEpoch: 1 }, ownerPrincipalRef: "owner:fixture", authority: null }, p.binding, w.gate);
			ok(stage.decisionId); ok(stage.decisionRevision);
			// When admission tries to bypass that unresolved transfer.
			throws(() => w.store.acceptAgentRequest(request("premature", "C"), p.binding, w.gate), { code: "parent_conflict" });
			// Then the link owns the parent and exact allow can finish the same transfer.
			deepStrictEqual(w.db.query("SELECT request_id,activation_id FROM agent_question_links WHERE decision_id=?").get(stage.decisionId),
				{ request_id: p.parent.id, activation_id: p.consumed.id });
			const ready = w.store.answerAgentStage({ transferId: stage.transferId, expectedRevision: stage.decisionRevision,
				submissionId: crypto.randomUUID(), scopeDigest: stage.scopeDigest, choice: "allow", ownerPrincipalRef: "owner:fixture" }, w.gate);
			const claimed = w.store.claimAgentStage(ready.transferId, ready.revision, w.gate);
			const artifact = w.store.sealAgentStage({ transferId: claimed.transferId, expectedRevision: claimed.revision,
				sha256: p.artifact.sha256, bytes: 10, mediaType: "application/pdf", name: "copy.pdf", sealedName: "retransfer" }, w.gate);
			const next = w.store.acceptAgentRequest({ ...request("next", "C"), files: [artifact.id] }, p.binding, w.gate);
			strictEqual(w.store.getAgentRequest(next.requestId)?.parentId, p.parent.id);
			deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
		} finally { w.close(); }
	} },
	{ name: "ownership parent stage remains active through cancellation and rejects late sealing", run: ({ storage }) => {
		// Given a real parent stage that has entered exporter work before cancellation.
		const w = world(storage);
		try {
			const p = consumeReply(w, parentReply(w));
			const stage = w.store.beginAgentStage({ operationKey: "active-stage", source: { kind: "agent_path", path: "outputs/a", sha256: "a".repeat(64) },
				target: { agentId: "C", convId: "C", lifecycleEpoch: 1 }, ownerPrincipalRef: "owner:fixture", authority: null }, p.binding, w.gate);
			const active = w.store.claimAgentStage(stage.transferId, stage.revision, w.gate);
			settle(w, p.binding);
			// When cancellation wins before the exporter seals its file.
			const cancelling = w.store.cancelAgentRequest({ requestId: p.parent.id, expectedRevision: p.parent.revision, reason: "cancel-stage" }, w.main);
			// Then no artifact can commit and the unproven export remains nonterminal.
			strictEqual(cancelling.state, "cancel_requested");
			throws(() => w.store.sealAgentStage({ transferId: active.transferId, expectedRevision: active.revision,
				sha256: "a".repeat(64), bytes: 1, mediaType: "text/plain", name: "a", sealedName: "late" }, w.gate), { code: "transfer_scope_changed" });
			w.store.markAgentStageUnknown(active.transferId, active.revision);
			strictEqual(w.store.cancelAgentRequest({ requestId: p.parent.id, expectedRevision: cancelling.revision, reason: "cancel-stage" }, w.main).state, "cancel_requested");
			strictEqual(w.store.agentStage(active.transferId)?.artifactId, null);
			deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
		} finally { w.close(); }
	} },
	{ name: "ownership replaced reply binding invalidates its stage before claim", run: ({ storage }) => {
		// Given a ready stage from the parent continuation.
		const w = world(storage);
		try {
			const p = consumeReply(w, parentReply(w));
			const stage = w.store.beginAgentStage({ operationKey: "old-stage", source: { kind: "agent_path", path: "outputs/a", sha256: "a".repeat(64) },
				target: { agentId: "C", convId: "C", lifecycleEpoch: 1 }, ownerPrincipalRef: "owner:fixture", authority: null }, p.binding, w.gate);
			// When an actual owner input changes the current binding.
			w.store.recordAgentBinding({ ...p.binding, inputId: "owner:next", activationId: null, ownerInputRevision: 2 });
			// Then the stale stage cannot start a helper or create any new artifact.
			throws(() => w.store.claimAgentStage(stage.transferId, stage.revision, w.gate), { code: "stage_conflict" });
			strictEqual(w.store.agentStage(stage.transferId)?.state, "invalidated");
			deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
		} finally { w.close(); }
	} },
	{ name: "ownership permission answer queues exactly the parent continuation and keeps its child terminal", run: ({ storage }) => {
		// Given a permission question linked to the running parent and answered through Store transitions.
		const w = world(storage);
		try {
			const p = consumeReply(w, parentReply(w));
			const decision = w.store.createDecision({ ownerConv: "A", scope: "conv:A", sourceSessionPath: p.binding.sessionPath,
				sourceRequestId: "parent-permission", method: "select", permission: true, bindingState: "live", payload: { options: ["Allow", "Deny"] } });
			w.store.linkAgentDecision(decision.id, p.consumed.id);
			const submitted = w.store.submitDecision(decision.id, { expectedRevision: decision.revision, submissionId: crypto.randomUUID(),
				mode: "answer", response: { value: "Allow" }, liveBinding: { sourceSessionPath: p.binding.sessionPath, sourceRequestId: "parent-permission" } });
			const answered = w.store.transitionDecision(decision.id, submitted.revision, { status: "delivered", reason: "permission_receipt" });
			const outcome = { decisionId: decision.id, decisionRevision: answered.revision, outcome: "allowed" as const, logicalOperationId: "parent-operation",
				continuationId: "parent-continuation", collaborationRequestId: p.parent.id, blockedActivationId: p.consumed.id,
				originInputSeq: p.consumed.inputSeq, lifecycleEpoch: 1, authorityEpoch: 4, policyRevision: 2 };
			w.db.exec("CREATE TABLE fixture_outcome(decision_id TEXT PRIMARY KEY,data TEXT)");
			w.db.query("INSERT INTO fixture_outcome VALUES (?,?)").run(decision.id, JSON.stringify(outcome));
			const gate = { ...w.gate, mode: "authority" as const,
				permissionOutcome: (tx: Database, id: string) => {
					const row = tx.query<{ data: string }, [string]>("SELECT data FROM fixture_outcome WHERE decision_id=?").get(id);
					const stored: typeof outcome | null = row ? JSON.parse(row.data) : null;
					return stored;
				},
				access: (_tx: Database, agentId: string) => ({ agentId, lifecycleEpoch: 1, accessState: "open" as const, authorityEpoch: 4, policyRevision: 2 }) };
			// When the same actual permission outcome is accepted twice.
			const receipt = w.store.acceptCollaborationPermissionOutcome(outcome, p.binding, gate);
			deepStrictEqual(w.store.acceptCollaborationPermissionOutcome(outcome, p.binding, gate), receipt);
			// Then one parent intent is stored, and an unrelated request selector cannot borrow it.
			deepStrictEqual(w.store.getEvent(receipt.inputSeq)?.data, { origin: "agent_tool_permission", outcome });
			throws(() => w.store.acceptCollaborationPermissionOutcome({ ...outcome, collaborationRequestId: p.child.id }, p.binding, gate), { code: "submission_conflict" });
			deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
			strictEqual(w.store.recentEvents("A").filter(e => e.type === "agent.collaboration.input" && e.seq === receipt.inputSeq).length, 1);
		} finally { w.close(); }
	} },
];
