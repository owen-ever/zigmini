import { strictEqual, throws, ok, deepStrictEqual } from "node:assert/strict";
import { world, request, consume, settle, finish } from "./agent-collaboration-store.ts";
import { publication } from "./agent-collaboration-store-artifacts.ts";
import type * as Storage from "../../src/store.ts";
import type { Guard } from "./mutation.ts";
import type { AttachmentOrigin } from "../../src/agent/collaboration-types.ts";

type Modules = { readonly storage: typeof Storage };
export const BOUNDARY_GUARDS: readonly Guard<Modules>[] = [
	{ name: "Q-12 queued request without files cannot cross target restore epoch", run: ({ storage }) => {
		// Given a request accepted in A's first lifecycle, before dispatch.
		const w = world(storage);
		try {
			const accepted = w.store.acceptAgentRequest(request(), w.main, w.gate);
			const queued = w.store.agentActivations(accepted.requestId)[0]; ok(queued);
			const original = w.store.agentBinding("A"); ok(original);
			w.store.advanceAgentLifecycle("A", 1);
			const binding = { ...original, lifecycleEpoch: 2, inputId: queued.inputId, activationId: queued.id };
			w.store.recordAgentBinding(binding);
			// When the restored agent tries to claim an old queued input.
			throws(() => w.store.claimAgentActivation({ activationId: queued.id, expectedRevision: 1, requestRevision: 1 }, binding, w.gate), { code: "lifecycle_conflict" });
			// Then the old activation remains undispatched rather than acquiring a new epoch.
			strictEqual(w.store.getAgentActivation(queued.id)?.state, "queued");
		} finally { w.close(); }
	} },
	{ name: "J03 source eligibility participates in the same transaction and cannot fallback", run: ({ storage }) => {
		// Given a real SQLite source eligibility row consumed through the narrow 293 port.
		const w = world(storage);
		try {
			const origin: AttachmentOrigin = { attachmentId: "attachment:1", sourceGrantId: "source-grant:1", sourceGrantRevision: 1, originMessageSeq: 1,
				sourceConvId: "main", sourceRecipientId: "main", sourceConvEpoch: 1, sourceRecipientEpoch: 1, originalSha256: "a".repeat(64), bytes: 10, format: "pdf", name: "selected.pdf" };
			w.db.query("INSERT INTO fixture_exports VALUES (?,1,0,?)").run(origin.sourceGrantId, origin.originalSha256);
			const pending = w.store.beginAgentStage({ operationKey: "attachment-stage", source: { kind: "attachment", origin }, target: { agentId: "B", convId: "B", lifecycleEpoch: 1 }, ownerPrincipalRef: "owner:fixture", authority: null }, w.main, w.gate);
			const ready = w.store.answerAgentStage({ transferId: pending.transferId, expectedRevision: 1, submissionId: crypto.randomUUID(), scopeDigest: pending.scopeDigest, choice: "allow", ownerPrincipalRef: "owner:fixture" }, w.gate);
			const staging = w.store.claimAgentStage(ready.transferId, ready.revision, w.gate);
			const artifact = w.store.sealAgentStage({ transferId: staging.transferId, expectedRevision: staging.revision, sha256: origin.originalSha256, bytes: 10, mediaType: "application/pdf", name: origin.name, sealedName: "sealed-selected" }, w.gate);
			// When the source is revoked after sealing but before request admission.
			w.db.query("UPDATE fixture_exports SET revoked=1,revision=2 WHERE grant_id=?").run(origin.sourceGrantId);
			// Then the transaction creates neither request nor recipient grant; an absent adapter is not permission.
			throws(() => w.store.acceptAgentRequest({ ...request("attachment-request", "B"), files: [artifact.id] }, w.main, w.gate), /fixture_export_ineligible/);
			strictEqual(w.db.query<{ n: number }, []>("SELECT count(*) n FROM agent_requests").get()?.n, 0);
			strictEqual(w.db.query<{ n: number }, []>("SELECT count(*) n FROM agent_artifact_grants").get()?.n, 0);
			const absent = { mode: "standalone" as const, assertAccess: w.gate.assertAccess };
			throws(() => w.store.acceptAgentRequest({ ...request("no-adapter", "B"), files: [artifact.id] }, w.main, absent), { code: "attachment_eligibility_unavailable" });
		} finally { w.close(); }
	} },
	...([true, false] as const).map(releaseFirst => ({
		name: `J05 raw content release serializes with revoke when releaseFirst=${releaseFirst}`,
		run: ({ storage }: Modules) => {
			// Given one started reader on an independently granted completed result.
			const w = world(storage);
			try {
				const p = publication(w);
				const reader = w.store.beginAgentArtifactRead({ requestId: p.requestId, artifactId: p.artifact.id, readOperationId: "raw:1" }, w.main, w.gate);
				const released = releaseFirst ? w.store.claimAgentArtifactReadRelease(reader.readId, w.main, w.gate) : null;
				// When revoke commits before or after the shared release claim.
				const receipt = w.store.revokeAgentArtifactGrant({ requestId: p.requestId, artifactId: p.artifact.id, grantId: p.grant.grantId, expectedRevision: 1, operationId: crypto.randomUUID(), ownerPrincipalRef: "owner:fixture", granteeConv: "main" });
				// Then a late payload is fenced, or the earlier release is truthfully preserved.
				throws(() => w.store.claimAgentArtifactReadRelease(reader.readId, w.main, w.gate));
				strictEqual(receipt.activeReaders[0]?.state, released ? "release_preceded_revoke" : "stop_requested");
				strictEqual(w.store.recentEvents("main").filter(e => e.type === "agent.collaboration.release").length, released ? 1 : 0);
				w.store.settleAgentArtifactReader(reader.readId, { helperStopped: true, leaseReleased: true });
			} finally { w.close(); }
		},
	})),
	{ name: "Q-09 completed child permits another child through the exact parent reply binding", run: ({ storage }) => {
		// Given A awaiting B, and B's committed result arriving after A settles.
		const w = world(storage);
		try {
			const root = w.store.acceptAgentRequest(request(), w.main, w.gate);
			const a = consume(w, root.requestId);
			const child = w.store.acceptAgentRequest(request("child", "B"), a, w.gate);
			settle(w, a);
			const b = consume(w, child.requestId);
			finish(w, b);
			const reply = w.store.agentActivations(child.requestId).find(activation => activation.direction === "reply"); ok(reply);
			const binding = { ...a, inputId: reply.inputId, activationId: reply.id };
			w.store.recordAgentBinding(binding);
			const childRequest = w.store.getAgentRequest(child.requestId); ok(childRequest);
			const claimed = w.store.claimAgentActivation({ activationId: reply.id, expectedRevision: reply.revision, requestRevision: childRequest.revision }, binding, w.gate);
			w.store.recordAgentActivationEvidence({ activationId: reply.id, expectedRevision: claimed.revision, state: "consumed", consumedEntry: "reply-entry" }, binding);
			// When A submits a different question under its resumed parent.
			const next = w.store.acceptAgentRequest({ ...request("child:2", "B"), text: "Different question" }, binding, w.gate);
			// Then its root and parent are inherited, not a model-selected new root.
			strictEqual(w.store.getAgentRequest(next.requestId)?.parentId, root.requestId);
			strictEqual(w.store.getAgentRequest(next.requestId)?.rootId, root.requestId);
		} finally { w.close(); }
	} },
	{ name: "Q-15 malformed request and forged parent never create rows", run: ({ storage }) => {
		// Given the trusted Store input boundary.
		const w = world(storage);
		try {
			// When malformed text/files or an invented activation is submitted.
			throws(() => w.store.acceptAgentRequest({ ...request(), text: "" }, w.main, w.gate));
			throws(() => w.store.acceptAgentRequest({ ...request(), files: ["same", "same"] }, w.main, w.gate));
			throws(() => w.store.acceptAgentRequest(request(), { ...w.main, activationId: "invented" }, w.gate));
			// Then all admission state remains empty.
			deepStrictEqual(w.db.query("SELECT id FROM agent_requests").all(), []);
			deepStrictEqual(w.db.query("PRAGMA foreign_key_check").all(), []);
		} finally { w.close(); }
	} },
];
