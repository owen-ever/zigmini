import { ok, strictEqual } from "node:assert/strict";
import { request, consume, settle, type world } from "./agent-collaboration-store.ts";

/** A real completed child with a file, followed by its claimed (not yet consumed) reply. */
export function parentReply(w: ReturnType<typeof world>) {
	const root = w.store.acceptAgentRequest(request(), w.main, w.gate);
	const a = consume(w, root.requestId);
	const accepted = w.store.acceptAgentRequest(request("child", "B"), a, w.gate);
	settle(w, a);
	const b = consume(w, accepted.requestId);
	const running = w.store.getAgentRequest(accepted.requestId); ok(running);
	const files = w.store.prepareAgentResult({ requestId: running.id, expectedRevision: running.revision,
		files: [{ sha256: "a".repeat(64), bytes: 10, mediaType: "application/pdf", name: "child.pdf", sealedName: "child-result" }] }, b);
	settle(w, b);
	const preparing = w.store.getAgentRequest(accepted.requestId); ok(preparing);
	const result = w.store.commitAgentResult({ requestId: preparing.id, expectedRevision: preparing.revision,
		toolCallId: "child-result", outcome: "completed", text: "DONE", artifacts: files.map(file => file.id) }, b, w.gate);
	const child = w.store.getAgentRequest(accepted.requestId); ok(child);
	const artifact = result.manifest[0]; ok(artifact);
	const reply = w.store.agentActivations(child.id).find(item => item.direction === "reply"); ok(reply);
	const binding = { ...a, inputId: reply.inputId, activationId: reply.id };
	w.store.recordAgentBinding(binding);
	const claimed = w.store.claimAgentActivation({ activationId: reply.id, expectedRevision: reply.revision, requestRevision: child.revision }, binding, w.gate);
	const parent = w.store.getAgentRequest(root.requestId); ok(parent);
	strictEqual(child.state, "completed");
	return { parent, child, result, artifact, binding, claimed };
}

export function consumeReply(w: ReturnType<typeof world>, p: ReturnType<typeof parentReply>) {
	const consumed = w.store.recordAgentActivationEvidence({ activationId: p.claimed.id, expectedRevision: p.claimed.revision,
		state: "consumed", consumedEntry: "parent-reply-entry" }, p.binding);
	strictEqual(consumed.requestId, p.child.id);
	const parent = w.store.getAgentRequest(p.parent.id); ok(parent);
	strictEqual(parent.state, "running");
	return { ...p, parent, consumed };
}

export function parentHold(w: ReturnType<typeof world>) {
	const p = consumeReply(w, parentReply(w));
	const reader = w.store.beginAgentArtifactRead({ requestId: p.child.id, artifactId: p.artifact.id, readOperationId: "parent-read" }, p.binding, w.gate);
	const representation = { sha256: "b".repeat(64), revision: 1, view: "text" as const, range: { start: 0, end: 10 }, coverageDigest: "coverage", scanRevision: "scan" };
	const hold = w.store.createArtifactSecurityHold({ readOperationId: reader.readId, representation, originInputSeq: p.consumed.inputSeq,
		ownerPrincipalRef: "owner:fixture", readArguments: { requestId: p.child.id, artifactId: p.artifact.id, view: "text" } }, p.binding, w.gate);
	return { ...p, reader, representation, hold };
}

export function queueParentRead(w: ReturnType<typeof world>, p: ReturnType<typeof parentHold>) {
	settle(w, p.binding);
	w.store.settleAgentArtifactReader(p.reader.readId, { helperStopped: true, leaseReleased: true });
	const settled = w.store.settleArtifactRead(p.hold.id, { settlementId: "read-settled", ownedInFlight: 0, reconciled: true }, p.binding);
	const review = w.store.reviewArtifactHold({ holdId: settled.id, expectedRevision: settled.revision, submissionId: crypto.randomUUID(),
		scopeDigest: settled.scopeDigest, choice: "allow", ownerPrincipalRef: "owner:fixture" }, p.binding, w.gate);
	return w.store.resumeArtifactRead({ holdId: settled.id, expectedRevision: review.revision, resumeSubmissionId: crypto.randomUUID(),
		readOperationId: settled.readOperationId, scopeDigest: settled.scopeDigest, ownerPrincipalRef: "owner:fixture" }, p.binding, w.gate);
}
