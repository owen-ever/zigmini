import { strictEqual, deepStrictEqual, throws, ok } from "node:assert/strict";
import { world, request } from "./agent-collaboration-store.ts";
import { publication, heldRead } from "./agent-collaboration-store-artifacts.ts";
import type * as Storage from "../../src/store.ts";
import type { Guard } from "./mutation.ts";
import type { StageSource } from "../../src/agent/collaboration-types.ts";

type Modules = { readonly storage: typeof Storage };
function transfer(w: ReturnType<typeof world>, source: StageSource) {
	const pending = w.store.beginAgentStage({ operationKey: "stage:copy", source, target: { agentId: "B", convId: "B", lifecycleEpoch: 1 }, ownerPrincipalRef: "owner:fixture", authority: null }, w.main, w.gate);
	const ready = pending.state === "ready" ? pending : w.store.answerAgentStage({ transferId: pending.transferId, expectedRevision: 1, submissionId: crypto.randomUUID(), scopeDigest: pending.scopeDigest, choice: "allow", ownerPrincipalRef: "owner:fixture" }, w.gate);
	throws(() => w.store.claimAgentStage(ready.transferId, ready.revision + 1, w.gate), { code: "stage_conflict" });
	const staging = w.store.claimAgentStage(ready.transferId, ready.revision, w.gate);
	const sha256 = source.kind === "attachment" ? source.origin.originalSha256 : source.sha256;
	return w.store.sealAgentStage({ transferId: staging.transferId, expectedRevision: staging.revision, sha256, bytes: 10, mediaType: "application/pdf", name: "copy.pdf", sealedName: "sealed-copy" }, w.gate);
}
export const TRANSFER_GUARDS: readonly Guard<Modules>[] = [
	...([true, false] as const).map(commitFirst => ({
		name: `J03 downstream copy independence when commitFirst=${commitFirst}`,
		run: ({ storage }: Modules) => {
			// Given an existing result and a newly authorized independent transfer.
			const w = world(storage);
			try {
				const p = publication(w);
				const artifact = transfer(w, { kind: "artifact", requestId: p.requestId, artifactId: p.artifact.id, grantId: p.grant.grantId, grantRevision: 1, sha256: p.artifact.sha256 });
				const admission = { ...request("copy-request", "B"), files: [artifact.id] };
				const accepted = commitFirst ? w.store.acceptAgentRequest(admission, w.main, w.gate) : null;
				// When source revoke is ordered before or after the new recipient grant commit.
				w.store.revokeAgentArtifactGrant({ requestId: p.requestId, artifactId: p.artifact.id, grantId: p.grant.grantId, expectedRevision: 1, operationId: crypto.randomUUID(), ownerPrincipalRef: "owner:fixture", granteeConv: "main" });
				// Then only a committed downstream copy remains independently readable.
				if (accepted) {
					const grant = w.store.agentArtifactGrant(artifact.id, "B", accepted.requestId); ok(grant);
					strictEqual(grant.revoked, false);
					strictEqual(w.store.agentArtifact(artifact.id)?.storageClass, "scoped_document");
					strictEqual(w.store.agentArtifact(artifact.id)?.provenance.sourceArtifactId, p.artifact.id);
					throws(() => w.store.acceptAgentRequest({ ...admission, toolCallId: "reuse", text: "different" }, w.main, w.gate), { code: "artifact_already_bound" });
				} else {
					throws(() => w.store.acceptAgentRequest(admission, w.main, w.gate));
					strictEqual(w.db.query<{ n: number }, []>("SELECT count(*) n FROM agent_artifact_grants WHERE grantee_conv='B'").get()?.n, 0);
				}
			} finally { w.close(); }
		},
	})),
	{ name: "J03 export unknown cannot be replayed through claim or reopen", run: ({ storage }) => {
		// Given a stage which has entered export.
		const w = world(storage);
		try {
			const input = { operationKey: "unknown-export", source: { kind: "agent_path" as const, path: "brief.txt", sha256: "a".repeat(64) }, target: { agentId: "B", convId: "B", lifecycleEpoch: 1 }, ownerPrincipalRef: "owner:fixture", authority: null };
			const stage = w.store.beginAgentStage(input, w.main, w.gate);
			const staging = w.store.claimAgentStage(stage.transferId, 1, w.gate);
			// When the exporter reports uncertain completion.
			const unknown = w.store.markAgentStageUnknown(stage.transferId, staging.revision);
			const reopened = w.reopen();
			// Then the original operation is query-only and no artifact or grant appears.
			strictEqual(reopened.beginAgentStage(input, w.main, w.gate).state, "unknown");
			throws(() => reopened.claimAgentStage(stage.transferId, unknown.revision, w.gate));
			strictEqual(w.db.query<{ n: number }, []>("SELECT count(*) n FROM agent_artifacts").get()?.n, 0);
		} finally { w.close(); }
	} },
	{ name: "J04 owner steer and changed representation fence old review", run: ({ storage }) => {
		// Given an allowed hold on the original input.
		const w = world(storage);
		try {
			const p = heldRead(w);
			const review = w.store.reviewArtifactHold({ holdId: p.hold.id, expectedRevision: 1, submissionId: crypto.randomUUID(), scopeDigest: p.hold.scopeDigest, choice: "allow", ownerPrincipalRef: "owner:fixture" }, w.main, w.gate);
			throws(() => w.store.claimArtifactRelease({ holdId: p.hold.id, expectedRevision: review.revision, representation: { ...p.representation, scanRevision: "scan:2" } }, w.main, w.gate));
			// When a later owner input replaces the originating binding.
			w.store.recordAgentBinding({ ...w.main, inputId: "owner:next", ownerInputRevision: 2 });
			// Then stale allowance is invalidated rather than copied onto the new owner turn.
			strictEqual(w.store.artifactSecurityHold(p.hold.id)?.state, "invalidated");
			throws(() => w.store.claimArtifactRelease({ holdId: p.hold.id, expectedRevision: review.revision, representation: p.representation }, w.main, w.gate));
		} finally { w.close(); }
	} },
	{ name: "J04 lost content receipt is unknown and late acknowledgement is monotonic", run: ({ storage }) => {
		// Given an exact release reservation in the still-open original binding.
		const w = world(storage);
		try {
			const p = heldRead(w);
			const review = w.store.reviewArtifactHold({ holdId: p.hold.id, expectedRevision: 1, submissionId: crypto.randomUUID(), scopeDigest: p.hold.scopeDigest, choice: "allow", ownerPrincipalRef: "owner:fixture" }, w.main, w.gate);
			w.store.claimArtifactRelease({ holdId: p.hold.id, expectedRevision: review.revision, representation: p.representation }, w.main, w.gate);
			const hold = w.store.artifactSecurityHold(p.hold.id); ok(hold);
			const binding = { inputId: hold.readScope.inputId, activationId: hold.readScope.activationId, managedBindingDigest: hold.readScope.managedBindingDigest };
			const evidence = { holdId: hold.id, dispatchReceiptId: hold.continuation.dispatchReceiptId, releaseReceiptId: hold.continuation.releaseReceiptId };
			// When delivery becomes uncertain and later exact receipt arrives.
			w.store.recordArtifactDelivery({ ...evidence, state: "unknown" }, binding);
			const reopened = w.reopen();
			strictEqual(reopened.artifactSecurityHold(hold.id)?.continuation.state, "unknown");
			w.store.recordArtifactDelivery({ ...evidence, state: "released" }, binding);
			w.store.recordArtifactDelivery({ ...evidence, state: "unknown" }, binding);
			// Then the original claim is not replayed and delivered evidence never regresses.
			strictEqual(w.store.artifactSecurityHold(hold.id)?.continuation.state, "released");
			strictEqual(w.store.recentEvents("main").filter(e => e.type === "agent.collaboration.release").length, 1);
		} finally { w.close(); }
	} },
	{ name: "Q-12 lifecycle change fences old grants without inventing authority epoch", run: ({ storage }) => {
		// Given a granted independent copy in B's first lifecycle.
		const w = world(storage);
		try {
			const artifact = transfer(w, { kind: "agent_path", path: "brief.txt", sha256: "a".repeat(64) });
			const accepted = w.store.acceptAgentRequest({ ...request("file", "B"), files: [artifact.id] }, w.main, w.gate);
			const grant = w.store.agentArtifactGrant(artifact.id, "B", accepted.requestId); ok(grant);
			const binding = w.store.agentBinding("B"); ok(binding);
			strictEqual(grant.recipientAuthorityEpoch, undefined);
			// When restore advances only the lifecycle counter.
			w.store.advanceAgentLifecycle("B", 1);
			// Then the stale grant cannot be used and clone begins with no grants.
			throws(() => w.store.beginAgentArtifactRead({ requestId: accepted.requestId, artifactId: artifact.id, readOperationId: "old-epoch" }, binding, w.gate));
			w.actor("clone");
			deepStrictEqual(w.db.query("SELECT grant_id FROM agent_artifact_grants WHERE grantee_conv='clone'").all(), []);
		} finally { w.close(); }
	} },
];
