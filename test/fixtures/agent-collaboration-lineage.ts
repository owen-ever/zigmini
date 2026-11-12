import { ok } from "node:assert/strict";
import type { CollaborationBinding, StageSource } from "../../src/agent/collaboration-types.ts";
import { world, request, consume, settle } from "./agent-collaboration-store.ts";

export type World = ReturnType<typeof world>;
export const sealedFile = { sha256: "a".repeat(64), bytes: 10, mediaType: "text/plain", name: "answer.txt", sealedName: "fixture-seal" };

export function stage(w: World, binding: CollaborationBinding, input: { readonly target: string; readonly scoped?: boolean; readonly path?: string }) {
	const key = crypto.randomUUID();
	let source: StageSource = { kind: "agent_path", path: input.path ?? "source/input.txt", sha256: sealedFile.sha256 };
	if (input.scoped) {
		w.db.query("INSERT INTO fixture_exports VALUES (?,1,0,?)").run(key, sealedFile.sha256);
		source = { kind: "attachment", origin: { attachmentId: key, sourceGrantId: key, sourceGrantRevision: 1,
			originMessageSeq: 1, sourceConvId: binding.convId, sourceRecipientId: binding.convId, sourceConvEpoch: 1,
			sourceRecipientEpoch: binding.lifecycleEpoch, originalSha256: sealedFile.sha256, bytes: 10, format: "text", name: "input.txt" } };
	}
	const pending = w.store.beginAgentStage({ operationKey: key, source, target: { agentId: input.target, convId: input.target, lifecycleEpoch: 1 },
		ownerPrincipalRef: "fixture-owner", authority: null }, binding, w.gate);
	if (pending.decisionRevision === null) return pending;
	return w.store.answerAgentStage({ transferId: pending.transferId, expectedRevision: pending.decisionRevision,
		submissionId: key, scopeDigest: pending.scopeDigest, choice: "allow", ownerPrincipalRef: "fixture-owner" }, w.gate);
}

export function seal(w: World, ready: ReturnType<typeof stage>) {
	const claimed = w.store.claimAgentStage(ready.transferId, ready.revision, w.gate);
	return w.store.sealAgentStage({ transferId: claimed.transferId, expectedRevision: claimed.revision, ...sealedFile }, w.gate);
}

export function prepare(w: World, binding: CollaborationBinding, requestId: string) {
	const current = w.store.getAgentRequest(requestId); ok(current);
	return w.store.prepareAgentResult({ requestId, expectedRevision: current.revision, files: [sealedFile] }, binding);
}

export function complete(w: World, binding: CollaborationBinding, input: { readonly requestId: string; readonly files?: boolean }) {
	const current = w.store.getAgentRequest(input.requestId); ok(current);
	const files = w.store.prepareAgentResult({ requestId: current.id, expectedRevision: current.revision, files: input.files ? [sealedFile] : [] }, binding);
	settle(w, binding);
	const prepared = w.store.getAgentRequest(current.id); ok(prepared);
	return w.store.commitAgentResult({ requestId: current.id, expectedRevision: prepared.revision, toolCallId: crypto.randomUUID(),
		outcome: "completed", text: "Reply", artifacts: files.map(file => file.id) }, binding, w.gate);
}

export function reply(w: World, childId: string, consumed = true) {
	const child = w.store.getAgentRequest(childId); ok(child);
	const queued = w.store.agentActivations(childId).find(item => item.direction === "reply"); ok(queued);
	const previous = w.store.agentBinding(queued.targetConv); ok(previous);
	const { readContinuationId: _readContinuationId, ...executionBinding } = previous;
	const binding = { ...executionBinding, inputId: queued.inputId, activationId: queued.id };
	w.store.recordAgentBinding(binding);
	const claimed = w.store.claimAgentActivation({ activationId: queued.id, expectedRevision: queued.revision, requestRevision: child.revision }, binding, w.gate);
	if (consumed) w.store.recordAgentActivationEvidence({ activationId: claimed.id, expectedRevision: claimed.revision, state: "consumed", consumedEntry: `entry:${claimed.id}` }, binding);
	return { binding, claimed };
}

/** An unrelated completed producer grants A a file before the tested parent exists. */
export function priorResult(w: World, scoped = true) {
	const a = w.store.agentBinding("A"); ok(a);
	const input = seal(w, stage(w, a, { target: "B", scoped }));
	const accepted = w.store.acceptAgentRequest({ ...request(crypto.randomUUID(), "B"), files: [input.id] }, a, w.gate);
	const result = complete(w, consume(w, accepted.requestId), { requestId: accepted.requestId, files: true });
	const artifact = result.manifest[0]; ok(artifact);
	return { artifact, result, input };
}

export function parent(w: World) {
	const accepted = w.store.acceptAgentRequest(request(crypto.randomUUID()), w.main, w.gate);
	return { id: accepted.requestId, binding: consume(w, accepted.requestId) };
}

export function beginRead(w: World, binding: CollaborationBinding, artifact: ReturnType<typeof priorResult>["artifact"]) {
	ok(artifact.requestId);
	return w.store.beginAgentArtifactRead({ requestId: artifact.requestId, artifactId: artifact.id, readOperationId: crypto.randomUUID() }, binding, w.gate);
}

export function release(w: World, binding: CollaborationBinding, artifact: ReturnType<typeof priorResult>["artifact"]) {
	const reader = beginRead(w, binding, artifact);
	w.store.claimAgentArtifactReadRelease(reader.readId, binding, w.gate);
	w.store.settleAgentArtifactReader(reader.readId, { helperStopped: true, leaseReleased: true });
	return reader;
}

export function hold(w: World, binding: CollaborationBinding, artifact: ReturnType<typeof priorResult>["artifact"]) {
	const reader = beginRead(w, binding, artifact);
	const activation = binding.activationId === null ? null : w.store.getAgentActivation(binding.activationId); ok(activation); ok(artifact.requestId);
	const representation = { sha256: "b".repeat(64), revision: 1, view: "text" as const, range: { start: 0, end: 10 }, coverageDigest: "coverage", scanRevision: "scan" };
	const saved = w.store.createArtifactSecurityHold({ readOperationId: reader.readId, representation, originInputSeq: activation.inputSeq,
		ownerPrincipalRef: "fixture-owner", readArguments: { requestId: artifact.requestId, artifactId: artifact.id, view: "text" } }, binding, w.gate);
	w.store.settleAgentArtifactReader(reader.readId, { helperStopped: true, leaseReleased: true });
	const review = w.store.reviewArtifactHold({ holdId: saved.id, expectedRevision: saved.revision, submissionId: crypto.randomUUID(),
		scopeDigest: saved.scopeDigest, choice: "allow", ownerPrincipalRef: "fixture-owner" }, binding, w.gate);
	return { saved, review, representation };
}
