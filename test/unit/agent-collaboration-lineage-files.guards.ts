import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import type { Guard } from "../fixtures/mutation.ts";
import { settle } from "../fixtures/agent-collaboration-store.ts";
import { priorResult, parent, release } from "../fixtures/agent-collaboration-lineage.ts";
import { fixture, payload, sha, load } from "./agent-collaboration-artifacts.guards.ts";
export { load };
type Modules = Awaited<ReturnType<typeof load>>;

export const FILES: readonly Guard<Modules>[] = [
	{ name: "lineage publication keeps actual sealed bytes scoped after external release", run(modules) {
		// Given real output bytes and a Store release of a fixture-provider scoped artifact.
		using w = fixture(modules);
		const old = priorResult(w);
		const p = parent(w);
		release(w, p.binding, old.artifact);
		const current = w.store.getAgentRequest(p.id); ok(current);
		// When the production artifact service seals and commits the parent output.
		const files = w.artifacts.prepareResult({ requestId: p.id, expectedRevision: current.revision, files: [payload("SCOPED_OUTPUT")] }, p.binding);
		settle(w, p.binding);
		const prepared = w.store.getAgentRequest(p.id); ok(prepared);
		const result = w.store.commitAgentResult({ requestId: p.id, expectedRevision: prepared.revision, toolCallId: "scoped-result",
			outcome: "completed", text: "Result", artifacts: files.map(file => file.id) }, p.binding, w.gate);
		const artifact = result.manifest[0]; ok(artifact);
		// Then the recipient reads immutable bytes, while scoped output is never materialized as source.
		strictEqual(w.artifacts.readGranted({ requestId: p.id, artifactId: artifact.id, readOperationId: "scoped-output" }, w.main).toString(), "SCOPED_OUTPUT");
		strictEqual(w.artifacts.importSource({ requestId: p.id, artifactId: artifact.id, readOperationId: "no-copy" }, w.main), null);
		strictEqual(artifact.storageClass, "scoped_document");
		deepStrictEqual(artifact.provenance.inputArtifactIds, [old.artifact.id]);
	} },
	{ name: "lineage provider barrier rejects newly scoped output before recipient grant", async run(modules) {
		// Given actual stage IO paused at a subscribed provider barrier.
		using w = fixture(modules);
		const old = priorResult(w);
		const p = parent(w);
		const stage = w.store.beginAgentStage({ operationKey: "managed-output", source: { kind: "agent_path", path: "outputs/report.txt", sha256: sha(payload().bytes) },
			target: { agentId: "C", convId: "C", lifecycleEpoch: 1 }, ownerPrincipalRef: "fixture-owner", authority: null }, p.binding, w.gate);
		const entered = Promise.withResolvers<void>();
		const resumed = Promise.withResolvers<void>();
		const staging = w.artifacts.stage(stage.transferId, async () => { entered.resolve(); await resumed.promise; return payload(); });
		const failure = rejects(staging, { code: "scoped_path_requires_artifact" });
		await entered.promise;
		try {
			// When scoped content release wins before the provider supplies ordinary output bytes.
			release(w, p.binding, old.artifact);
		} finally { resumed.resolve(); }
		await failure;
		// Then real sealed bytes may be orphaned, but there is no accepted artifact or recipient grant.
		strictEqual(w.store.agentStage(stage.transferId)?.artifactId, null);
		strictEqual(w.store.agentStage(stage.transferId)?.state, "unknown");
		strictEqual(w.db.query<{ n: number }, []>("SELECT count(*) n FROM agent_artifact_grants WHERE grantee_conv='C'").get()?.n, 0);
	} },
];
