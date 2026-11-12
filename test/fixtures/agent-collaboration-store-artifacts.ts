import { strictEqual, deepStrictEqual, throws, ok } from "node:assert/strict";
import { world, request, consume, settle } from "./agent-collaboration-store.ts";
import type * as Storage from "../../src/store.ts";
import type { Guard } from "./mutation.ts";
import { collaborationDigest } from "../../src/agent/collaboration-types.ts";

type Modules = { readonly storage: typeof Storage };
const digest = "a".repeat(64);
export function publication(w: ReturnType<typeof world>) {
	const accepted = w.store.acceptAgentRequest(request(), w.main, w.gate);
	const binding = consume(w, accepted.requestId);
	const current = w.store.getAgentRequest(accepted.requestId); ok(current);
	const artifacts = w.store.prepareAgentResult({
		requestId: current.id, expectedRevision: current.revision,
		files: [{ sha256: digest, bytes: 10, mediaType: "application/pdf", name: "result.pdf", sealedName: "sealed-result" }],
	}, binding);
	settle(w, binding);
	const prepared = w.store.getAgentRequest(current.id); ok(prepared);
	const result = w.store.commitAgentResult({ requestId: prepared.id, expectedRevision: prepared.revision, toolCallId: "result:1", text: "DONE", outcome: "completed", artifacts: artifacts.map(a => a.id) }, binding, w.gate);
	const artifact = result.manifest[0]; ok(artifact);
	const grant = w.store.agentArtifactGrant(artifact.id, w.main.convId, current.id); ok(grant);
	return { artifact, grant, result, requestId: current.id };
}

export function heldRead(w: ReturnType<typeof world>) {
	const p = publication(w);
	const read = w.store.beginAgentArtifactRead({ requestId: p.requestId, artifactId: p.artifact.id, readOperationId: "read:1" }, w.main, w.gate);
	const input = w.store.appendEvent("main", "main.input", { origin: "user", input_ref: { message_seq: 1 }, session_path: w.main.sessionPath });
	const representation = { sha256: "b".repeat(64), revision: 1, view: "text" as const, range: { start: 0, end: 10 }, coverageDigest: "coverage:1", scanRevision: "scan:1" };
	const hold = w.store.createArtifactSecurityHold({
		readOperationId: read.readId, representation, originInputSeq: input.seq, ownerPrincipalRef: "owner:fixture",
		readArguments: { requestId: p.requestId, artifactId: p.artifact.id, view: "text" },
	}, w.main, w.gate);
	w.store.settleAgentArtifactReader(read.readId, { helperStopped: true, leaseReleased: true });
	return { ...p, hold, representation, read };
}

export const ARTIFACT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "J03 pending stage has no fake artifact and owner answer cannot be generic", run: ({ storage }) => {
		// Given a selected scoped resource requiring new transfer authority.
		const w = world(storage);
		try {
			const p = publication(w);
			const stage = w.store.beginAgentStage({ operationKey: "stage:1", source: { kind: "artifact", requestId: p.requestId, artifactId: p.artifact.id, grantId: p.grant.grantId, grantRevision: p.grant.revision, sha256: p.artifact.sha256 },
				target: { agentId: "B", convId: "B", lifecycleEpoch: 1 }, ownerPrincipalRef: "owner:fixture", authority: null }, w.main, w.gate);
			ok(stage.decisionId);
			const decisionId = stage.decisionId;
			// When a generic answer tries to consume the gateway-owned purpose.
			throws(() => w.store.submitDecision(decisionId, { expectedRevision: 1, submissionId: crypto.randomUUID(), mode: "resume", response: { confirmed: true } }));
			// Then only exact owner transfer answer can create the ready continuation, not bytes or a grant.
			strictEqual(stage.artifactId, null);
			const ready = w.store.answerAgentStage({ transferId: stage.transferId, expectedRevision: 1, submissionId: crypto.randomUUID(), scopeDigest: stage.scopeDigest, choice: "allow", ownerPrincipalRef: "owner:fixture" }, w.gate);
			strictEqual(ready.state, "ready");
			strictEqual(w.store.getDecision(stage.decisionId)?.answerRoute, "collaboration_stage");
			strictEqual(w.db.query<{ n: number }, []>("SELECT count(*) n FROM agent_artifacts").get()?.n, 1);
			strictEqual(w.db.query<{ n: number }, []>("SELECT count(*) n FROM agent_artifact_grants").get()?.n, 1);
		} finally { w.close(); }
	} },
	{ name: "J05 completed result grant revoke leaves result immutable and blocks new reads", run: ({ storage }) => {
		// Given an actual completed result and its independently scoped read grant.
		const w = world(storage);
		try {
			const p = publication(w);
			const before = w.store.getAgentRequest(p.requestId);
			const input = { requestId: p.requestId, artifactId: p.artifact.id, grantId: p.grant.grantId, expectedRevision: p.grant.revision, operationId: crypto.randomUUID(), ownerPrincipalRef: "owner:fixture", granteeConv: "main" };
			throws(() => w.store.revokeAgentArtifactGrant({ ...input, expectedRevision: 3 }), { code: "grant_revision_conflict" });
			// When exact revocation wins.
			const revoked = w.store.revokeAgentArtifactGrant(input);
			// Then duplicate receipt is stable, completed state survives, cancel conflicts and future bytes cannot be claimed.
			deepStrictEqual(w.store.revokeAgentArtifactGrant(input), revoked);
			deepStrictEqual(w.store.getAgentRequest(p.requestId), before);
			throws(() => w.store.cancelAgentRequest({ requestId: p.requestId, expectedRevision: before?.revision ?? 0, reason: "late" }, w.main));
			throws(() => w.store.beginAgentArtifactRead({ requestId: p.requestId, artifactId: p.artifact.id, readOperationId: "late-read" }, w.main, w.gate), { code: "artifact_revoked" });
		} finally { w.close(); }
	} },
	{ name: "J04 review alone cannot resume before exact settle and never creates user input", run: ({ storage }) => {
		// Given an artifact-only hold with a finished native read (not an open send closure).
		const w = world(storage);
		try {
			const p = heldRead(w);
			const reviewInput = { holdId: p.hold.id, expectedRevision: p.hold.revision, submissionId: crypto.randomUUID(), scopeDigest: p.hold.scopeDigest, choice: "allow" as const, ownerPrincipalRef: "owner:fixture" };
			// When the owner records allowance without exact originating turn settlement.
			const review = w.store.reviewArtifactHold(reviewInput, w.main, w.gate);
			deepStrictEqual(w.store.reviewArtifactHold(reviewInput, w.main, w.gate), review);
			const resume = { holdId: p.hold.id, expectedRevision: review.revision, resumeSubmissionId: crypto.randomUUID(), readOperationId: p.hold.readOperationId, scopeDigest: p.hold.scopeDigest, ownerPrincipalRef: "owner:fixture" };
			// Then allowance has no content or queue side effects and premature resume conflicts.
			strictEqual(review.contentReleased, false);
			throws(() => w.store.resumeArtifactRead(resume, w.main, w.gate), { code: "artifact_read_not_settled" });
			strictEqual(w.store.artifactSecurityHold(p.hold.id)?.continuation.state, "unrequested");
			deepStrictEqual(w.store.recentEvents("main").filter(e => e.type === "message.user"), []);
		} finally { w.close(); }
	} },
	{ name: "J04 exact settle review resume dispatch release use one durable fresh binding", run: ({ storage }) => {
		// Given a held result read, exact settlement, and an owner review receipt.
		const w = world(storage);
		try {
			const p = heldRead(w);
			w.store.settleArtifactRead(p.hold.id, { settlementId: "settlement:1", ownedInFlight: 0, reconciled: true }, w.main);
			const hold = w.store.artifactSecurityHold(p.hold.id); ok(hold);
			const review = w.store.reviewArtifactHold({ holdId: hold.id, expectedRevision: hold.revision, submissionId: crypto.randomUUID(), scopeDigest: hold.scopeDigest, choice: "allow", ownerPrincipalRef: "owner:fixture" }, w.main, w.gate);
			const resume = { holdId: hold.id, expectedRevision: review.revision, resumeSubmissionId: crypto.randomUUID(), readOperationId: hold.readOperationId, scopeDigest: hold.scopeDigest, ownerPrincipalRef: "owner:fixture" };
			// When resume, dispatch and content claim occur through the same Store.
			w.store.resumeArtifactRead(resume, w.main, w.gate);
			w.store.dispatchArtifactRead(hold.id, w.main, w.gate);
			const binding = w.store.agentBinding("main"); ok(binding);
			const current = w.store.artifactSecurityHold(hold.id); ok(current);
			const released = w.store.claimArtifactRelease({ holdId: hold.id, expectedRevision: current.revision, representation: p.representation }, binding, w.gate);
			// Then one binding and one release are durable; duplicate resume is only a receipt read.
			strictEqual(released.kind, "collaboration_artifact");
			ok(current.continuation.targetBinding);
			strictEqual(current.continuation.boundScopeDigest, collaborationDigest([hold.scopeDigest, hold.continuation.id, current.continuation.targetBinding]));
			strictEqual(w.store.resumeArtifactRead(resume, binding, w.gate).continuationId, hold.continuation.id);
			throws(() => w.store.claimArtifactRelease({ holdId: hold.id, expectedRevision: current.revision, representation: p.representation }, binding, w.gate));
			strictEqual(w.reopen().artifactSecurityHold(hold.id)?.continuation.targetBinding?.inputId, binding.inputId);
		} finally { w.close(); }
	} },
];
