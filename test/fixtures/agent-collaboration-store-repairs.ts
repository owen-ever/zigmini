import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { world, request, consume, settle, finish } from "./agent-collaboration-store.ts";
import { publication } from "./agent-collaboration-store-artifacts.ts";
import type * as Storage from "../../src/store.ts";
import type { Guard } from "./mutation.ts";

type Modules = { readonly storage: typeof Storage };
const files = [{ sha256: "c".repeat(64), bytes: 10, mediaType: "text/plain", name: "answer.txt", sealedName: "parent-result" }];

function resumeParent(w: ReturnType<typeof world>) {
	const root = w.store.acceptAgentRequest(request(), w.main, w.gate);
	const a = consume(w, root.requestId);
	const child = w.store.acceptAgentRequest(request("child", "B"), a, w.gate);
	settle(w, a);
	finish(w, consume(w, child.requestId));
	const reply = w.store.agentActivations(child.requestId).find(item => item.direction === "reply"); ok(reply);
	const binding = { ...a, inputId: reply.inputId, activationId: reply.id };
	w.store.recordAgentBinding(binding);
	const completedChild = w.store.getAgentRequest(child.requestId); ok(completedChild);
	const claimed = w.store.claimAgentActivation({ activationId: reply.id, expectedRevision: reply.revision, requestRevision: completedChild.revision }, binding, w.gate);
	w.store.recordAgentActivationEvidence({ activationId: reply.id, expectedRevision: claimed.revision, state: "consumed", consumedEntry: "parent-reply-entry" }, binding);
	const parent = w.store.getAgentRequest(root.requestId); ok(parent);
	strictEqual(parent.state, "running");
	strictEqual(completedChild.parentId, parent.id);
	return { parent, binding, reply };
}

export const REPAIR_GUARDS: readonly Guard<Modules>[] = [
	{ name: "B1 cancelled request rejects late content release after exact reader settlement", run: ({ storage }) => {
		// Given a reader started on a real independently authorized scoped input.
		const w = world(storage);
		try {
			const p = publication(w);
			const pending = w.store.beginAgentStage({ operationKey: "cancel-copy", source: { kind: "artifact", requestId: p.requestId, artifactId: p.artifact.id,
				grantId: p.grant.grantId, grantRevision: p.grant.revision, sha256: p.artifact.sha256 },
				target: { agentId: "B", convId: "B", lifecycleEpoch: 1 }, ownerPrincipalRef: "owner:fixture", authority: null }, w.main, w.gate);
			ok(pending.decisionRevision);
			const ready = w.store.answerAgentStage({ transferId: pending.transferId, expectedRevision: pending.decisionRevision, submissionId: crypto.randomUUID(),
				scopeDigest: pending.scopeDigest, choice: "allow", ownerPrincipalRef: "owner:fixture" }, w.gate);
			const staging = w.store.claimAgentStage(ready.transferId, ready.revision, w.gate);
			const artifact = w.store.sealAgentStage({ transferId: staging.transferId, expectedRevision: staging.revision, sha256: p.artifact.sha256,
				bytes: 10, mediaType: "application/pdf", name: "copy.pdf", sealedName: "cancel-copy" }, w.gate);
			const accepted = w.store.acceptAgentRequest({ ...request("cancel-copy-request", "B"), files: [artifact.id] }, w.main, w.gate);
			const binding = consume(w, accepted.requestId);
			const reader = w.store.beginAgentArtifactRead({ requestId: accepted.requestId, artifactId: artifact.id, readOperationId: "cancel-read" }, binding, w.gate);
			const running = w.store.getAgentRequest(accepted.requestId); ok(running);
			const cancelling = w.store.cancelAgentRequest({ requestId: running.id, expectedRevision: running.revision, reason: "cancel" }, w.main);
			strictEqual(cancelling.state, "cancel_requested");
			throws(() => w.store.claimAgentArtifactReadRelease(reader.readId, binding, w.gate), { code: "read_cancelled" });
			settle(w, binding);
			w.store.settleAgentArtifactReader(reader.readId, { helperStopped: true, leaseReleased: true });
			const cancelled = w.store.cancelAgentRequest({ requestId: running.id, expectedRevision: cancelling.revision, reason: "cancel" }, w.main);
			strictEqual(cancelled.state, "cancelled");
			deepStrictEqual(w.store.agentBinding(binding.convId), binding);
			// When the same read and binding attempt a late payload release.
			const before = w.store.recentEvents(binding.convId).filter(event => event.type === "agent.collaboration.release");
			console.log("T2_B1_BEFORE", JSON.stringify({ cancelled, readId: reader.readId, releases: before.length }));
			throws(() => w.store.claimAgentArtifactReadRelease(reader.readId, binding, w.gate), { code: "read_cancelled" });
			// Then no release event/content claim exists and cancellation cannot regress.
			deepStrictEqual(w.store.recentEvents(binding.convId).filter(event => event.type === "agent.collaboration.release"), before);
			strictEqual(w.db.query<{ n: number }, [string]>("SELECT count(*) n FROM events WHERE type='agent.collaboration.release' AND json_extract(data,'$.readOperationId')=?").get(reader.readId)?.n, 0);
			strictEqual(w.store.getAgentRequest(running.id)?.state, "cancelled");
		} finally { w.close(); }
	} },
	{ name: "B2 exact consumed child reply prepares and commits the parent result manifest", run: ({ storage }) => {
		// Given a real parent resumed by its child's completed reply.
		const w = world(storage);
		try {
			const { parent, binding, reply } = resumeParent(w);
			console.log("T2_B2_BEFORE", JSON.stringify({ parentId: parent.id, parentState: parent.state, activationRequestId: reply.requestId }));
			// When the continuation publishes a file result through prepare, settle and commit.
			const staged = w.store.prepareAgentResult({ requestId: parent.id, expectedRevision: parent.revision, files }, binding);
			settle(w, binding);
			const preparing = w.store.getAgentRequest(parent.id); ok(preparing);
			const result = w.store.commitAgentResult({ requestId: parent.id, expectedRevision: preparing.revision, toolCallId: "parent-result",
				outcome: "completed", text: "Answer", artifacts: staged.map(artifact => artifact.id) }, binding, w.gate);
			// Then the stored manifest, recipient grant and reply all belong to the parent.
			strictEqual(staged.length, 1);
			strictEqual(result.requestId, parent.id);
			strictEqual(result.activationId, reply.id);
			const artifact = result.manifest[0]; ok(artifact);
			strictEqual(artifact.id, staged[0]?.id);
			strictEqual(artifact.sha256, files[0]?.sha256);
			deepStrictEqual(artifact.provenance.producedBy, { requestId: parent.id, activationId: reply.id, producerConv: binding.convId });
			deepStrictEqual(w.store.agentArtifact(artifact.id), artifact);
			strictEqual(artifact.resultId, result.id);
			strictEqual(artifact.state, "committed");
			strictEqual(w.store.getAgentRequest(parent.id)?.resultId, result.id);
			strictEqual(w.store.getAgentRequest(parent.id)?.state, "completed");
			strictEqual(w.store.agentArtifactGrant(artifact.id, "main", parent.id)?.revoked, false);
			strictEqual(w.store.agentActivations(parent.id).filter(item => item.direction === "reply").length, 1);
			console.log("T2_B2_COMMITTED", JSON.stringify({ result, grant: w.store.agentArtifactGrant(artifact.id, "main", parent.id) }));
		} finally { w.close(); }
	} },
	{ name: "B2 unrelated running request cannot borrow another parents reply", run: ({ storage }) => {
		// Given another running request in the same conversation, with its turn settled.
		const w = world(storage);
		try {
			const unrelated = w.store.acceptAgentRequest(request("unrelated"), w.main, w.gate);
			settle(w, consume(w, unrelated.requestId));
			const { binding } = resumeParent(w);
			const current = w.store.getAgentRequest(unrelated.requestId); ok(current);
			strictEqual(current.state, "running");
			// When a valid but unrelated reply tries to prepare this request's files.
			throws(() => w.store.prepareAgentResult({ requestId: current.id, expectedRevision: current.revision, files }, binding), { code: "result_conflict" });
			// Then no parent result preparation or artifact was committed.
			deepStrictEqual(w.store.getAgentRequest(current.id), current);
			strictEqual(w.db.query<{ n: number }, [string]>("SELECT count(*) n FROM agent_artifacts WHERE request_id=?").get(current.id)?.n, 0);
		} finally { w.close(); }
	} },
	...(["revision", "old_binding", "changed_binding", "epoch"] as const).map(change => ({
		name: `B2 parent result preparation rejects ${change} continuation`,
		run: ({ storage }: Modules) => {
			// Given an actual consumed reply followed by one stale continuation dimension.
			const w = world(storage);
			try {
				const { parent, binding } = resumeParent(w);
				const next = change === "epoch" ? { ...binding, lifecycleEpoch: w.store.advanceAgentLifecycle("A", 1) }
					: { ...binding, inputId: "owner:later", ownerInputRevision: 2 };
				if (change !== "revision") w.store.recordAgentBinding(next);
				const caller = change === "changed_binding" || change === "epoch" ? next : binding;
				const expectedRevision = parent.revision + (change === "revision" ? 1 : 0);
				// When stale revision/binding/epoch is used for the same parent.
				throws(() => w.store.prepareAgentResult({ requestId: parent.id, expectedRevision, files }, caller),
					{ code: change === "old_binding" ? "binding_conflict" : "result_conflict" });
				// Then the refused preparation creates no artifact or revision transition.
				deepStrictEqual(w.store.getAgentRequest(parent.id), parent);
				strictEqual(w.db.query<{ n: number }, [string]>("SELECT count(*) n FROM agent_artifacts WHERE request_id=?").get(parent.id)?.n, 0);
			} finally { w.close(); }
		},
	})),
];
