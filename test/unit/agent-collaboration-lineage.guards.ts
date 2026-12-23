import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";
import { world, request, consume, settle } from "../fixtures/agent-collaboration-store.ts";
import { stage, seal, prepare, complete, reply, priorResult, parent, beginRead, release, hold, sealedFile } from "../fixtures/agent-collaboration-lineage.ts";

export async function load(src: string) {
	const storage: typeof import("../../src/store.ts") = await import(join(src, "store.ts"));
	return { storage };
}
type Modules = Awaited<ReturnType<typeof load>>;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "lineage preserves sorted direct inputs in every explicit output", run({ storage }) {
		// Given two independently staged inputs, only one scoped.
		const w = world(storage);
		try {
			const inputs = [seal(w, stage(w, w.main, { target: "A", scoped: true })), seal(w, stage(w, w.main, { target: "A" }))];
			const accepted = w.store.acceptAgentRequest({ ...request(), files: inputs.map(item => item.id).reverse() }, w.main, w.gate);
			const binding = consume(w, accepted.requestId);
			// When renamed output bytes are prepared.
			const files = prepare(w, binding, accepted.requestId);
			// Then the class and lineage come from the admitted inputs, not output names.
			strictEqual(files[0]?.storageClass, "scoped_document");
			deepStrictEqual(files[0]?.provenance.inputArtifactIds, inputs.map(item => item.id).sort());
			deepStrictEqual(files[0]?.provenance.producedBy, { requestId: accepted.requestId, activationId: binding.activationId, producerConv: "A" });
		} finally { w.close(); }
	} },
	...(["started", "prior-owner", "other-binding", "released", "revoked-after-release"] as const).map(mode => ({
		name: `lineage exact raw exposure when ${mode}`,
		run({ storage }: Modules) {
			// Given a scoped grant from an unrelated completed producer.
			const w = world(storage);
			try {
				const old = priorResult(w);
				const owner = w.store.agentBinding("A"); ok(owner);
				if (mode === "prior-owner") release(w, owner, old.artifact);
				const p = parent(w);
				if (mode === "started") {
					const reader = beginRead(w, p.binding, old.artifact);
					w.store.settleAgentArtifactReader(reader.readId, { helperStopped: true, leaseReleased: true });
				}
				if (mode === "other-binding") {
					// The lookup finds a read by its execution; one recorded under another binding of that execution still does not count.
					const grant = w.store.agentArtifactGrant(old.artifact.id, "A", old.result.requestId); ok(grant);
					w.store.appendEvent("A", "agent.collaboration.reader", { readId: mode, grant, binding: { ...p.binding, gatewayGeneration: "generation:0" } });
					w.store.appendEvent("A", "agent.collaboration.release", { readOperationId: mode });
				}
				if (mode === "released" || mode === "revoked-after-release") release(w, p.binding, old.artifact);
				if (mode === "revoked-after-release") {
					const grant = w.store.agentArtifactGrant(old.artifact.id, "A", old.result.requestId); ok(grant);
					w.store.revokeAgentArtifactGrant({ requestId: old.result.requestId, artifactId: old.artifact.id, grantId: grant.grantId,
						expectedRevision: grant.revision, operationId: "revoke", ownerPrincipalRef: "fixture-owner", granteeConv: "A" });
				}
				// When a reopened Store prepares the unrelated parent publication.
				const current = w.store.getAgentRequest(p.id); ok(current);
				const files = w.reopen().prepareAgentResult({ requestId: p.id, expectedRevision: current.revision, files: [sealedFile] }, p.binding);
				// Then only exact release claims survive, including ACK loss and later revocation.
				const exposed = mode === "released" || mode === "revoked-after-release";
				strictEqual(files[0]?.storageClass, exposed ? "scoped_document" : "source_copy");
				deepStrictEqual(files[0]?.provenance.inputArtifactIds, exposed ? [old.artifact.id] : []);
			} finally { w.close(); }
		},
	})),
	...([false, true] as const).map(withFiles => ({
		name: `lineage consumed child preserves scoped inputs when files=${withFiles}`,
		run({ storage }: Modules) {
			// Given a scoped child and no scoped direct parent input.
			const w = world(storage);
			try {
				const p = parent(w);
				const input = seal(w, stage(w, p.binding, { target: "B", scoped: true }));
				const child = w.store.acceptAgentRequest({ ...request("child", "B"), files: [input.id] }, p.binding, w.gate);
				settle(w, p.binding);
				const result = complete(w, consume(w, child.requestId), { requestId: child.requestId, files: withFiles });
				const resumed = reply(w, child.requestId);
				// When the actual reply activation publishes for its parent.
				const files = prepare(w, resumed.binding, p.id);
				// Then text-only replies retain scoped inputs and file replies also retain result IDs.
				strictEqual(files[0]?.storageClass, "scoped_document");
				deepStrictEqual(files[0]?.provenance.inputArtifactIds, [input.id, ...result.manifest.map(item => item.id)].sort());
			} finally { w.close(); }
		},
	})),
	{ name: "lineage excludes an unconsumed child reply from managed output staging", run({ storage }) {
		// Given a completed scoped child whose reply remains queued.
		const w = world(storage);
		try {
			const p = parent(w);
			const input = seal(w, stage(w, p.binding, { target: "B", scoped: true }));
			const child = w.store.acceptAgentRequest({ ...request("child", "B"), files: [input.id] }, p.binding, w.gate);
			complete(w, consume(w, child.requestId), { requestId: child.requestId, files: true });
			// When the still-current parent stages independent output without consuming that reply.
			const artifact = seal(w, stage(w, p.binding, { target: "C", path: "outputs/ordinary.txt" }));
			// Then root membership alone does not taint the output.
			strictEqual(artifact.storageClass, "source_copy");
		} finally { w.close(); }
	} },
	...([false, true] as const).map(fresh => ({
		name: `lineage held release joins its original execution when fresh=${fresh}`,
		run({ storage }: Modules) {
			// Given an external scoped result and a pending ordinary child for a later parent continuation.
			const w = world(storage);
			try {
				const old = priorResult(w);
				const p = parent(w);
				const child = w.store.acceptAgentRequest(request("later-child", "C"), p.binding, w.gate);
				const h = hold(w, p.binding, old.artifact);
				let binding = p.binding;
				let revision = h.review.revision;
				if (fresh) {
					settle(w, p.binding);
					const settled = w.store.settleArtifactRead(h.saved.id, { settlementId: "held-settled", ownedInFlight: 0, reconciled: true }, p.binding);
					w.store.resumeArtifactRead({ holdId: settled.id, expectedRevision: settled.revision, resumeSubmissionId: "resume",
						readOperationId: settled.readOperationId, scopeDigest: settled.scopeDigest, ownerPrincipalRef: "fixture-owner" }, p.binding, w.gate);
					const dispatched = w.store.dispatchArtifactRead(h.saved.id, p.binding, w.gate);
					const current = w.store.agentBinding("A"); ok(current); binding = current; revision = dispatched.revision;
				}
				w.store.claimArtifactRelease({ holdId: h.saved.id, expectedRevision: revision, representation: h.representation }, binding, w.gate);
				const claimed = w.store.artifactSecurityHold(h.saved.id); ok(claimed);
				const receiptBinding = claimed.continuation.targetBinding ?? { inputId: h.saved.readScope.inputId,
					activationId: h.saved.readScope.activationId, managedBindingDigest: h.saved.readScope.managedBindingDigest };
				w.store.recordArtifactDelivery({ holdId: claimed.id, dispatchReceiptId: claimed.continuation.dispatchReceiptId,
					releaseReceiptId: claimed.continuation.releaseReceiptId, state: "released" }, receiptBinding);
				if (fresh) w.store.settleArtifactRead(h.saved.id, { settlementId: "fresh-settled", ownedInFlight: 0, reconciled: true }, binding);
				else settle(w, p.binding);
				complete(w, consume(w, child.requestId), { requestId: child.requestId });
				const resumed = reply(w, child.requestId);
				// When the parent publishes after its exact later child reply.
				const files = prepare(w, resumed.binding, p.id);
				// Then both original and fresh held releases belong to the originating execution.
				strictEqual(files[0]?.storageClass, "scoped_document");
				deepStrictEqual(files[0]?.provenance.inputArtifactIds, [old.artifact.id]);
			} finally { w.close(); }
		},
	})),
	...(["begin", "claim", "seal", "admission"] as const).map(boundary => ({
		name: `lineage managed output rechecks at ${boundary}`,
		run({ storage }: Modules) {
			// Given an ordinary output stage which races a scoped release in the same activation.
			const w = world(storage);
			try {
				const old = priorResult(w);
				const p = parent(w);
				if (boundary === "begin") release(w, p.binding, old.artifact);
				const begin = () => stage(w, p.binding, { target: "C", path: "outputs/renamed.txt" });
				if (boundary === "begin") {
					// When the release already won, Then begin refuses before any stage is inserted.
					throws(begin, { code: "scoped_path_requires_artifact" });
					return;
				}
				const ready = begin();
				if (boundary === "claim") {
					release(w, p.binding, old.artifact);
					throws(() => w.store.claimAgentStage(ready.transferId, ready.revision, w.gate), { code: "scoped_path_requires_artifact" });
					strictEqual(w.store.agentStage(ready.transferId)?.artifactId, null);
					return;
				}
				const claimed = w.store.claimAgentStage(ready.transferId, ready.revision, w.gate);
				if (boundary === "seal") {
					release(w, p.binding, old.artifact);
					throws(() => w.store.sealAgentStage({ transferId: claimed.transferId, expectedRevision: claimed.revision, ...sealedFile }, w.gate), { code: "scoped_path_requires_artifact" });
					strictEqual(w.store.agentStage(ready.transferId)?.artifactId, null);
					return;
				}
				const artifact = w.store.sealAgentStage({ transferId: claimed.transferId, expectedRevision: claimed.revision, ...sealedFile }, w.gate);
				release(w, p.binding, old.artifact);
				// When recipient admission is attempted after the release, Then no downstream grant is committed.
				throws(() => w.store.acceptAgentRequest({ ...request("restage", "C"), files: [artifact.id] }, p.binding, w.gate), { code: "scoped_path_requires_artifact" });
				strictEqual(w.store.agentArtifact(artifact.id)?.requestId, null);
				strictEqual(w.db.query<{ n: number }, [string]>("SELECT count(*) n FROM agent_artifact_grants WHERE artifact_id=?").get(artifact.id)?.n, 0);
			} finally { w.close(); }
		},
	})),
	{ name: "lineage scoped execution still admits unrelated ordinary source", run({ storage }) {
		// Given actual scoped release and an unrelated ordinary source.
		const w = world(storage);
		try {
			const old = priorResult(w);
			const p = parent(w);
			release(w, p.binding, old.artifact);
			const artifact = seal(w, stage(w, p.binding, { target: "C", path: "source/ordinary.txt" }));
			// When the ordinary source is explicitly admitted.
			const accepted = w.store.acceptAgentRequest({ ...request("ordinary", "C"), files: [artifact.id] }, p.binding, w.gate);
			// Then the independent ordinary grant remains valid.
			strictEqual(w.store.agentArtifactGrant(artifact.id, "C", accepted.requestId)?.revoked, false);
			strictEqual(w.store.agentArtifact(artifact.id)?.storageClass, "source_copy");
		} finally { w.close(); }
	} },
	{ name: "lineage later scoped release cannot revoke an already committed independent copy", run({ storage }) {
		// Given a managed ordinary copy whose downstream commit precedes scoped exposure.
		const w = world(storage);
		try {
			const old = priorResult(w);
			const p = parent(w);
			const artifact = seal(w, stage(w, p.binding, { target: "C", path: "outputs/independent.txt" }));
			const accepted = w.store.acceptAgentRequest({ ...request("independent", "C"), files: [artifact.id] }, p.binding, w.gate);
			// When the source execution receives scoped bytes later.
			release(w, p.binding, old.artifact);
			// Then the committed downstream copy is not retroactively revoked.
			strictEqual(w.store.agentArtifactGrant(artifact.id, "C", accepted.requestId)?.revoked, false);
			strictEqual(w.store.agentArtifact(artifact.id)?.storageClass, "source_copy");
		} finally { w.close(); }
	} },
];
