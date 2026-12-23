import { spyOn } from "bun:test";
import { deepStrictEqual, strictEqual, throws, ok, rejects } from "node:assert/strict";
import * as fs from "node:fs";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";
import { request, consume, settle } from "../fixtures/agent-collaboration-store.ts";
import { fixture, payload, sha, start, load } from "./agent-collaboration-artifacts.guards.ts";
import type { CollaborationGate } from "../../src/agent/collaboration-types.ts";
export { load };

type Modules = Awaited<ReturnType<typeof load>>;
export const BOUNDARIES: readonly Guard<Modules>[] = [
	{ name: "source filenames preserve Unicode boundaries and exclusive immutable names", run(modules) {
		// Given long Unicode names and an occupied immutable identifier.
		using w = fixture(modules);
		const long = "한".repeat(100) + ".txt";
		const first = w.files.publish({ directory: ["source"], name: long, bytes: payload().bytes, immutable: true, exact: true });
		// When the same exact name is attempted again.
		throws(() => w.files.publish({ directory: ["source"], name: long, bytes: Buffer.from("replace"), immutable: true, exact: true }), { code: "file_exists" });
		// Then the stored basename fits without a split code point and retains the first bytes.
		strictEqual(first.name, "한".repeat(60));
		strictEqual(fs.statSync(join(w.root, "source", first.name)).mode & 0o777, 0o400);
		strictEqual(w.files.read(["source", first.name]).toString(), "INPUT_292");
	} },
	{ name: "external growth during descriptor read is rejected without mixed bytes", run(modules) {
		// Given a real file and an event inserted immediately after its first actual read.
		using w = fixture(modules);
		const path = join(w.root, "mutable");
		fs.writeFileSync(path, "old");
		const read = fs.readSync;
		// Preserve both native readSync overloads; this observes real IO rather than replacing it.
		const writer = spyOn(fs, "readSync").mockImplementationOnce((...args:
			[number, NodeJS.ArrayBufferView, number, number, fs.ReadPosition | null] |
			[number, NodeJS.ArrayBufferView, fs.ReadOptions?]) => {
			const count = args.length === 5 ? read(...args) : read(...args);
			fs.writeFileSync(path, "longer new bytes");
			return count;
		});
		try {
			// When the writer grows the file before fstat and EOF are checked.
			throws(() => w.files.read(["mutable"]), { code: "file_changed" });
			// Then the exact writer ran; no timing wait or synthetic read result was involved.
			strictEqual(fs.statSync(path).size, 16);
		} finally { writer.mockRestore(); }
	} },
	{ name: "result publication failure does not accept a partial manifest", run(modules) {
		// Given a two-file result and a fault at its second real publication boundary.
		using w = fixture(modules);
		const accepted = w.store.acceptAgentRequest(request(), w.main, w.gate);
		const binding = consume(w, accepted.requestId);
		const current = w.store.getAgentRequest(accepted.requestId); ok(current);
		const publish = w.files.publish.bind(w.files);
		let calls = 0;
		const failure = spyOn(w.files, "publish").mockImplementation(input => {
			if (++calls === 2) throw new Error("second_publish_failed");
			return publish(input);
		});
		try {
			// When the batch cannot finish.
			throws(() => w.artifacts.prepareResult({ requestId: current.id, expectedRevision: current.revision, files: [payload(), payload("two")] }, binding), /second_publish_failed/);
			// Then the first seal is unreferenced, not a partially accepted result.
			strictEqual(w.db.query<{ n: number }, []>("SELECT count(*) n FROM agent_artifacts").get()?.n, 0);
			strictEqual(w.store.getAgentRequest(current.id)?.state, "running");
		} finally { failure.mockRestore(); }
	} },
	{ name: "authority epoch changes fence the final bytes release", async run(modules) {
		// Given an authority-mode fixture port with real Store-pinned recipient epoch.
		using w = fixture(modules);
		let epoch = 1;
		const gate: CollaborationGate = { mode: "authority", assertAccess: w.gate.assertAccess,
			access: (_tx, agentId) => ({ agentId, lifecycleEpoch: 1, accessState: "open", authorityEpoch: epoch, policyRevision: 1 }) };
		const service = new modules.artifacts.AgentArtifacts(w.files, w.store, gate);
		const stage = w.store.beginAgentStage({ operationKey: "epoch-stage", source: { kind: "agent_path", path: "source/input", sha256: sha(payload().bytes) },
			target: { agentId: "A", convId: "A", lifecycleEpoch: 1 }, ownerPrincipalRef: "fixture-owner", authority: null }, w.main, gate);
		const artifact = await service.stage(stage.transferId, async () => payload());
		const accepted = w.store.acceptAgentRequest({ ...request(), files: [artifact.id] }, w.main, gate);
		const queued = w.store.agentActivations(accepted.requestId)[0]; ok(queued);
		const saved = w.store.agentBinding("A"); ok(saved);
		const target = { ...saved, activationId: queued.id, inputId: queued.inputId };
		w.store.recordAgentBinding(target);
		const claimed = w.store.claimAgentActivation({ activationId: queued.id, expectedRevision: queued.revision, requestRevision: accepted.revision }, target, gate);
		w.store.recordAgentActivationEvidence({ activationId: claimed.id, expectedRevision: claimed.revision, state: "consumed", consumedEntry: "entry:authority" }, target);
		const read = w.files.read.bind(w.files);
		const revoke = spyOn(w.files, "read").mockImplementation(parts => { const bytes = read(parts); epoch++; return bytes; });
		try {
			// When the provider revokes the old authority epoch after actual filesystem readback.
			throws(() => service.readGranted({ requestId: accepted.requestId, artifactId: artifact.id, readOperationId: "epoch-release" }, target), { code: "authority_epoch_mismatch" });
			// Then no release was recorded under the old grant.
			strictEqual(w.store.eventsAfter(target.convId, 0, -1).filter(e => e.type === "agent.collaboration.release").length, 0);
		} finally { revoke.mockRestore(); }
	} },
	{ name: "scoped stage waits for authority and never creates a source copy", async run(modules) {
		// Given a fixture export ledger, not the real 293 exporter.
		using w = fixture(modules);
		const input = payload();
		w.db.query("INSERT INTO fixture_exports VALUES ('grant',1,0,?)").run(sha(input.bytes));
		const stage = w.store.beginAgentStage({ operationKey: "attachment", source: { kind: "attachment", origin: {
			attachmentId: "attachment", sourceGrantId: "grant", sourceGrantRevision: 1, originMessageSeq: 1,
			sourceConvId: "main", sourceRecipientId: "main", sourceConvEpoch: 1, sourceRecipientEpoch: 1,
			originalSha256: sha(input.bytes), bytes: input.bytes.length, format: "text", name: input.name } },
			target: { agentId: "A", convId: "A", lifecycleEpoch: 1 }, ownerPrincipalRef: "fixture-owner", authority: null }, w.main, w.gate);
		let calls = 0;
		const provide = async () => { calls++; return input; };
		// When the original operation waits, then receives its exact fixture owner answer.
		await rejects(w.artifacts.stage(stage.transferId, provide), { code: "stage_conflict" });
		strictEqual(calls, 0);
		ok(stage.decisionRevision);
		w.store.answerAgentStage({ transferId: stage.transferId, expectedRevision: stage.decisionRevision, submissionId: "answer",
			scopeDigest: stage.scopeDigest, choice: "allow", ownerPrincipalRef: "fixture-owner" }, w.gate);
		const artifact = await w.artifacts.stage(stage.transferId, provide);
		const accepted = w.store.acceptAgentRequest({ ...request(), files: [artifact.id] }, w.main, w.gate);
		const target = consume(w, accepted.requestId);
		// Then bytes are independent, source publication is absent, and outputs inherit server scope.
		w.db.query("UPDATE fixture_exports SET revoked=1").run();
		strictEqual(w.artifacts.readGranted({ requestId: accepted.requestId, artifactId: artifact.id, readOperationId: "independent" }, target).toString(), "INPUT_292");
		strictEqual(w.artifacts.importSource({ requestId: accepted.requestId, artifactId: artifact.id, readOperationId: "copy" }, target), null);
		strictEqual(fs.existsSync(join(w.root, "A/knowledge")), false);
		const current = w.store.getAgentRequest(accepted.requestId); ok(current);
		const result = w.artifacts.prepareResult({ requestId: current.id, expectedRevision: current.revision, files: [payload("OUTPUT_292")] }, target)[0]; ok(result);
		strictEqual(result.storageClass, "scoped_document");
		deepStrictEqual(result.provenance.inputArtifactIds, [artifact.id]);
		strictEqual(result.provenance.producedBy?.activationId, target.activationId);
	} },
	{ name: "artifact release fences revocation after real readback", async run(modules) {
		// Given a real readback with a revoke inserted before final release.
		using w = fixture(modules);
		const artifact = await w.artifacts.stage(start(w).transferId, async () => payload());
		const accepted = w.store.acceptAgentRequest({ ...request(), files: [artifact.id] }, w.main, w.gate);
		const target = consume(w, accepted.requestId);
		const grant = w.store.agentArtifactGrant(artifact.id, target.convId, accepted.requestId); ok(grant);
		const read = w.files.read.bind(w.files);
		const barrier = spyOn(w.files, "read").mockImplementation(parts => {
			const bytes = read(parts);
			w.store.revokeAgentArtifactGrant({ requestId: accepted.requestId, artifactId: artifact.id, grantId: grant.grantId,
				expectedRevision: grant.revision, operationId: "revoke", ownerPrincipalRef: "fixture-owner", granteeConv: target.convId });
			return bytes;
		});
		try {
			// When the core has read all bytes but the grant is no longer active.
			throws(() => w.artifacts.readGranted({ requestId: accepted.requestId, artifactId: artifact.id, readOperationId: "late" }, target), { code: "artifact_revoked" });
			// Then no content release receipt was produced and the reader was settled.
			strictEqual(w.store.eventsAfter(target.convId, 0, -1).filter(e => e.type === "agent.collaboration.release").length, 0);
			strictEqual(w.store.eventsAfter(target.convId, 0, -1).filter(e => e.type === "agent.collaboration.reader.settled").length, 1);
		} finally { barrier.mockRestore(); }
	} },
	{ name: "result rejects operation limits before publishing any file", run(modules) {
		// Given a running result producer.
		using w = fixture(modules);
		const accepted = w.store.acceptAgentRequest(request(), w.main, w.gate);
		const binding = consume(w, accepted.requestId);
		const current = w.store.getAgentRequest(accepted.requestId); ok(current);
		// When the operation contains too many files or one oversized file.
		for (const files of [Array.from({ length: 11 }, () => payload()), [payload(), { ...payload(), bytes: Buffer.alloc(10 * 1024 * 1024 + 1) }]]) {
			throws(() => w.artifacts.prepareResult({ requestId: current.id, expectedRevision: current.revision, files }, binding), { code: "result_too_large" });
		}
		// Then neither an artifact directory nor a manifest was published.
		strictEqual(fs.existsSync(join(w.root, ".collaboration")), false);
		strictEqual(w.store.getAgentRequest(current.id)?.state, "running");
	} },
	{ name: "result accepts ten ten-MiB files with one coherent manifest", run(modules) {
		// Given the exact aggregate boundary and a consumed producer.
		using w = fixture(modules);
		const accepted = w.store.acceptAgentRequest(request(), w.main, w.gate);
		const binding = consume(w, accepted.requestId);
		const current = w.store.getAgentRequest(accepted.requestId); ok(current);
		const bytes = Buffer.alloc(10 * 1024 * 1024, 42);
		// When ten independent files are sealed in one operation.
		const files = w.artifacts.prepareResult({ requestId: current.id, expectedRevision: current.revision,
			files: Array.from({ length: 10 }, (_, i) => ({ bytes, name: `${i}.bin`, mediaType: "application/octet-stream" })) }, binding);
		// Then all immutable manifests name the same input digest and exactly 100 MiB total.
		strictEqual(files.length, 10);
		strictEqual(files.reduce((sum, file) => sum + file.bytes, 0), 100 * 1024 * 1024);
		for (const file of files) strictEqual(file.sha256, sha(bytes));
	} },
	{ name: "special files fail before a blocking read and stale epochs release no bytes", async run(modules) {
		// Given a real FIFO and a granted artifact.
		using w = fixture(modules);
		const fifo = Bun.spawn(["mkfifo", join(w.root, "pipe")], { stdout: "pipe", stderr: "pipe" });
		strictEqual(await fifo.exited, 0);
		throws(() => w.files.read(["pipe"]), { code: "not_single_regular_file" });
		const artifact = await w.artifacts.stage(start(w).transferId, async () => payload());
		const accepted = w.store.acceptAgentRequest({ ...request(), files: [artifact.id] }, w.main, w.gate);
		const target = consume(w, accepted.requestId);
		// When the caller claims a different lifecycle from the stored binding.
		throws(() => w.artifacts.readGranted({ requestId: accepted.requestId, artifactId: artifact.id, readOperationId: "epoch" },
			{ ...target, lifecycleEpoch: target.lifecycleEpoch + 1 }), { code: "binding_conflict" });
		// Then it has no release receipt.
		strictEqual(w.store.eventsAfter(target.convId, 0, -1).filter(e => e.type === "agent.collaboration.release").length, 0);
	} },
	{ name: "tampered sealed bytes fail digest readback before release", async run(modules) {
		// Given a real sealed artifact whose inode is modified by its host owner.
		using w = fixture(modules);
		const artifact = await w.artifacts.stage(start(w).transferId, async () => payload());
		const accepted = w.store.acceptAgentRequest({ ...request(), files: [artifact.id] }, w.main, w.gate);
		const target = consume(w, accepted.requestId);
		const path = join(w.root, ".collaboration/artifacts", artifact.sealedName);
		fs.chmodSync(path, 0o600);
		fs.writeFileSync(path, "WRONG_292");
		// When the same grant tries to read the changed file.
		throws(() => w.artifacts.readGranted({ requestId: accepted.requestId, artifactId: artifact.id, readOperationId: "tamper" }, target), { code: "artifact_digest_conflict" });
		// Then the stale digest never reaches a release receipt.
		strictEqual(w.store.eventsAfter(target.convId, 0, -1).filter(e => e.type === "agent.collaboration.release").length, 0);
	} },
	{ name: "managed path restaging is rejected before its provider runs", async run(modules) {
		// Given a path selector that tries to bypass the artifact grant boundary.
		using w = fixture(modules);
		const stage = start(w, { kind: "agent_path", path: ".collaboration/artifacts/private", sha256: sha(payload().bytes) });
		let calls = 0;
		// When stage is attempted.
		await rejects(w.artifacts.stage(stage.transferId, async () => { calls++; return payload(); }), { code: "managed_artifact_path" });
		// Then there is no provider read or accepted artifact.
		strictEqual(calls, 0);
		strictEqual(w.store.agentStage(stage.transferId)?.artifactId, null);
	} },
	{ name: "an ancestor rename is detected using directory descriptor identity", run(modules) {
		// Given a directory already opened below the trusted root.
		using w = fixture(modules);
		fs.mkdirSync(join(w.root, "source"));
		// When a real rename and replacement occur inside the descriptor operation.
		throws(() => w.files["directory"](["source"], false, () => {
			fs.renameSync(join(w.root, "source"), join(w.root, "moved"));
			fs.mkdirSync(join(w.root, "source"));
			return "not released";
		}), { code: "file_changed" });
		// Then both real directories remain for owned cleanup, and no content was released.
		deepStrictEqual(fs.readdirSync(w.root).sort(), ["moved", "source"]);
	} },
	{ name: "interrupted writes leave only unreferenced pending bytes", run(modules) {
		// Given the real write primitive interrupted after writing a prefix.
		using w = fixture(modules);
		const write = fs.writeFileSync;
		const failure = spyOn(fs, "writeFileSync").mockImplementationOnce((file, _data, options) => {
			write(file, Buffer.from("partial"), options);
			throw new Error("injected_write_failure");
		});
		try {
			// When publication fails before sync and atomic rename.
			throws(() => w.files.publish({ directory: ["source"], name: "complete.txt", bytes: payload().bytes, immutable: true }), /injected_write_failure/);
			// Then the requested final name is absent and pending content is not represented as success.
			const entries = fs.readdirSync(join(w.root, "source"));
			strictEqual(entries.length, 1);
			ok(entries[0]?.startsWith(".pending-"));
			strictEqual(fs.existsSync(join(w.root, "source/complete.txt")), false);
		} finally { failure.mockRestore(); }
	} },
	{ name: "trash protects live grants and preserves tombstones after explicit revoke", async run(modules) {
		// Given a committed independent source copy.
		using w = fixture(modules);
		const artifact = await w.artifacts.stage(start(w).transferId, async () => payload());
		const accepted = w.store.acceptAgentRequest({ ...request(), files: [artifact.id] }, w.main, w.gate);
		const target = consume(w, accepted.requestId);
		const copy = w.artifacts.importSource({ requestId: accepted.requestId, artifactId: artifact.id, readOperationId: "copy" }, target); ok(copy);
		const sealed = w.files.list([".collaboration", "artifacts"]).find((entry) => entry.name === artifact.sealedName)?.identity ?? "";
		throws(() => w.artifacts.trash(artifact.id, sealed), { code: "artifact_busy" });
		const cancellation = w.store.cancelAgentRequest({ requestId: accepted.requestId, expectedRevision: w.store.getAgentRequest(accepted.requestId)?.revision ?? 0, reason: "test" }, w.main);
		settle(w, target);
		w.store.cancelAgentRequest({ requestId: accepted.requestId, expectedRevision: cancellation.revision, reason: "test" }, w.main);
		const grant = w.store.agentArtifactGrant(artifact.id, target.convId, accepted.requestId); ok(grant);
		w.store.revokeAgentArtifactGrant({ requestId: accepted.requestId, artifactId: artifact.id, grantId: grant.grantId,
			expectedRevision: grant.revision, operationId: "revoke", ownerPrincipalRef: "fixture-owner", granteeConv: target.convId });
		// When explicit Trash runs after Store references have settled.
		const tombstone = w.artifacts.trash(artifact.id, sealed);
		// Then retry keeps identity, read is gone, and the earlier independent source copy remains.
		strictEqual(tombstone.state, "trashed");
		strictEqual(w.artifacts.trash(artifact.id, sealed).sha256, artifact.sha256);
		throws(() => w.artifacts.readGranted({ requestId: accepted.requestId, artifactId: artifact.id, readOperationId: "gone" }, target), { code: "artifact_revoked" });
		strictEqual(fs.readFileSync(join(w.root, "A/knowledge", copy.path), "utf8"), "INPUT_292");
		strictEqual(fs.readFileSync(join(w.root, ".collaboration/trash", artifact.sealedName), "utf8"), "INPUT_292");
	} },
];
