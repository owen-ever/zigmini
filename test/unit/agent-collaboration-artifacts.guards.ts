import { deepStrictEqual, strictEqual, throws, ok, rejects } from "node:assert/strict";
import { spyOn } from "bun:test";
import * as fs from "node:fs";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";
import type * as Core from "../../src/agent/file-core.ts";
import type * as Artifacts from "../../src/agent/artifacts.ts";
import type * as Storage from "../../src/store.ts";
import { world, request, consume, settle } from "../fixtures/agent-collaboration-store.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

export async function load(src: string) {
	const core: typeof Core = await import(join(src, "agent/file-core.ts"));
	const artifacts: typeof Artifacts = await import(join(src, "agent/artifacts.ts"));
	const storage: typeof Storage = await import(join(src, "store.ts"));
	return { core, artifacts, storage };
}
type Modules = Awaited<ReturnType<typeof load>>;

export function fixture(modules: Modules) {
	const w = world(modules.storage);
	const root = join(w.dir, "agents");
	mkdirSync(root);
	const files = new modules.core.AgentContentFiles(realpathSync(root));
	return { ...w, root, files, artifacts: new modules.artifacts.AgentArtifacts(files, w.store, w.gate),
		[Symbol.dispose]() { files[Symbol.dispose](); w.close(); } };
}
/** Bug 469: a temp folder removed when its `using` scope ends (after the files declared later in it). */
function ownedRoot(prefix: string) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
	return { root, [Symbol.dispose]() { removeOwnedTemp(root); } };
}
export const payload = (text = "INPUT_292") => ({ name: "보고서.txt", mediaType: "text/plain", bytes: Buffer.from(text) });
export const sha = (bytes: Uint8Array) => new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
export function start(w: ReturnType<typeof fixture>, source = { kind: "agent_path" as const, path: "source/brief.txt", sha256: sha(payload().bytes) }) {
	return w.store.beginAgentStage({ operationKey: crypto.randomUUID(), source,
		target: { agentId: "A", convId: "A", lifecycleEpoch: 1 }, ownerPrincipalRef: "fixture-owner", authority: null }, w.main, w.gate);
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "sealed bytes survive caller mutation and exclusive name collisions", run: ({ core }) => {
		// Given an owned filesystem and one occupied Unicode name.
		using temp = ownedRoot("artifact-core-");
		const root = temp.root;
		using files = new core.AgentContentFiles(root);
		const input = Buffer.from("original");
		const first = files.publish({ directory: ["source"], name: "한글.txt", bytes: input, immutable: true });
		input.fill(0);
		// When the same name is published with different bytes.
		const second = files.publish({ directory: ["source"], name: "한글.txt", bytes: Buffer.from("next"), immutable: true });
		// Then both actual names and independently read bytes are preserved.
		deepStrictEqual([first.name, second.name], ["한글.txt", "한글 (2).txt"]);
		strictEqual(files.read(["source", first.name]).toString(), "original");
		strictEqual(readFileSync(join(root, "source", second.name), "utf8"), "next");
	} },
	{ name: "artifact file core refuses linked files and linked ancestors", run: ({ core }) => {
		// Given actual hardlinks and a directory symlink.
		using temp = ownedRoot("artifact-links-");
		const root = temp.root;
		mkdirSync(join(root, "source"));
		writeFileSync(join(root, "original"), "secret");
		writeFileSync(join(root, "regular"), "separate");
		linkSync(join(root, "original"), join(root, "source", "hard"));
		symlinkSync("../regular", join(root, "source", "symbolic"));
		symlinkSync("source", join(root, "alias"));
		using files = new core.AgentContentFiles(root);
		// When the protected reader is asked for these entries.
		const reads = spyOn(fs, "readSync");
		try {
			for (const path of [["source", "hard"], ["source", "symbolic"], ["alias", "hard"]]) {
				// Then none reads or releases bytes, including a hardlink rejected by a later check.
				throws(() => files.read(path), core.AgentContentError);
			}
			strictEqual(reads.mock.calls.length, 0);
		} finally { reads.mockRestore(); }
	} },
	{ name: "artifact file core enforces ten MiB and rejects traversal", run: ({ core }) => {
		// Given the exact per-file boundary.
		using temp = ownedRoot("artifact-limits-");
		const root = temp.root;
		using files = new core.AgentContentFiles(root);
		const bytes = Buffer.alloc(10 * 1024 * 1024, 42);
		const result = files.publish({ directory: ["source"], name: "limit.bin", bytes, immutable: true });
		// When the boundary and invalid paths are read or published.
		strictEqual(files.read(["source", result.name]).byteLength, bytes.byteLength);
		// Then an extra byte and path traversal fail rather than truncate.
		throws(() => files.publish({ directory: ["source"], name: "large.bin", bytes: Buffer.alloc(bytes.length + 1), immutable: true }), { code: "too_large" });
		throws(() => files.read(["..", "original"]), { code: "invalid_path" });
	} },
	{ name: "stage seals real bytes and copies only after the request grant commits", async run(modules) {
		// Given a real stage and independently owned input bytes.
		using w = fixture(modules);
		const stage = start(w);
		const input = payload();
		const artifact = await w.artifacts.stage(stage.transferId, async () => input);
		input.bytes.fill(0);
		// When admission commits the target grant and materializes twice with distinct operations.
		throws(() => w.artifacts.importSource({ requestId: "absent", artifactId: artifact.id, readOperationId: "early" }, w.main), { code: "artifact_unbound" });
		const accepted = w.store.acceptAgentRequest({ ...request(), files: [artifact.id] }, w.main, w.gate);
		const target = consume(w, accepted.requestId);
		const read = { requestId: accepted.requestId, artifactId: artifact.id, readOperationId: "copy1" };
		const first = w.artifacts.importSource(read, target);
		const second = w.artifacts.importSource({ ...read, readOperationId: "copy2" }, target);
		// Then actual stored names, origin, digest and sealed bytes agree, and the repeat (G19) returns the first copy without a second file.
		ok(first); ok(second);
		strictEqual(first.name, `${accepted.requestId.slice(0, 8)}--보고서.txt`);
		deepStrictEqual(second, first);
		deepStrictEqual(fs.readdirSync(join(w.root, "A/knowledge/source")), [first.name]);
		strictEqual(first.origin, "collaboration-copy");
		strictEqual(readFileSync(join(w.root, "A/knowledge", first.path), "utf8"), "INPUT_292");
		writeFileSync(join(w.root, "A/knowledge", first.path), "changed source copy");
		strictEqual(w.artifacts.readGranted({ ...read, readOperationId: "read" }, target).toString(), "INPUT_292");
		strictEqual(artifact.sha256, sha(Buffer.from("INPUT_292")));
		console.log("T3_MANIFEST", JSON.stringify({ artifact, copies: [first, second], readbackSha: artifact.sha256 }));
	} },
	{ name: "stage digest mismatch leaves no accepted artifact and is not replayed", async run(modules) {
		// Given a claimed operation whose provider returns different bytes.
		using w = fixture(modules);
		const stage = start(w);
		// When the bytes fail their pinned digest.
		await rejects(w.artifacts.stage(stage.transferId, async () => payload("wrong")), { code: "artifact_digest_conflict" });
		// Then it remains uncertain with no accepted manifest and a retry never calls the provider.
		strictEqual(w.store.agentStage(stage.transferId)?.state, "unknown");
		strictEqual(w.store.agentStage(stage.transferId)?.artifactId, null);
		strictEqual(existsSync(join(w.root, ".collaboration")), false);
		let called = false;
		await rejects(w.artifacts.stage(stage.transferId, async () => { called = true; return payload(); }), { code: "stage_conflict" });
		strictEqual(called, false);
	} },
	{ name: "stage rechecks the binding after its exact provider barrier", async run(modules) {
		// Given a real operation suspended at its provider boundary.
		using w = fixture(modules);
		const stage = start(w);
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const result = w.artifacts.stage(stage.transferId, async () => { entered.resolve(); await release.promise; return payload(); });
		const failure = rejects(result, (error: unknown) => error instanceof Error && "code" in error && ["binding_conflict", "stage_conflict"].includes(String(error.code)));
		await entered.promise;
		// When an owner steer changes the stored binding before export completes.
		w.store.recordAgentBinding({ ...w.main, inputId: "owner:next", ownerInputRevision: 2 });
		release.resolve();
		await failure;
		// Then no artifact is accepted for the old input.
		strictEqual(w.store.agentStage(stage.transferId)?.artifactId, null);
	} },
	{ name: "read rejects another request and a revoked exact grant", async run(modules) {
		// Given a real grant on sealed bytes.
		using w = fixture(modules);
		const artifact = await w.artifacts.stage(start(w).transferId, async () => payload());
		const accepted = w.store.acceptAgentRequest({ ...request(), files: [artifact.id] }, w.main, w.gate);
		const target = consume(w, accepted.requestId);
		const grant = w.store.agentArtifactGrant(artifact.id, target.convId, accepted.requestId); ok(grant);
		// When wrong scope and later exact revocation reach read.
		throws(() => w.artifacts.readGranted({ requestId: "wrong", artifactId: artifact.id, readOperationId: "wrong" }, target), { code: "artifact_forbidden" });
		w.store.revokeAgentArtifactGrant({ requestId: accepted.requestId, artifactId: artifact.id, grantId: grant.grantId, expectedRevision: grant.revision,
			operationId: "revoke", ownerPrincipalRef: "fixture-owner", granteeConv: target.convId });
		// Then read returns no bytes.
		throws(() => w.artifacts.readGranted({ requestId: accepted.requestId, artifactId: artifact.id, readOperationId: "revoked" }, target), { code: "artifact_revoked" });
	} },
	{ name: "result sealing derives producedBy and preserves immutable output bytes", run(modules) {
		// Given an actually consumed request and owned output bytes.
		using w = fixture(modules);
		const accepted = w.store.acceptAgentRequest(request(), w.main, w.gate);
		const binding = consume(w, accepted.requestId);
		const current = w.store.getAgentRequest(accepted.requestId); ok(current);
		const input = payload("OUTPUT_292");
		// When the output is sealed and its caller buffer later changes.
		const artifacts = w.artifacts.prepareResult({ requestId: current.id, expectedRevision: current.revision, files: [input] }, binding);
		input.bytes.fill(0);
		const artifact = artifacts[0]; ok(artifact);
		settle(w, binding);
		const prepared = w.store.getAgentRequest(current.id); ok(prepared);
		const result = w.store.commitAgentResult({ requestId: current.id, expectedRevision: prepared.revision, toolCallId: "result", outcome: "completed", text: "DONE", artifacts: [artifact.id] }, binding, w.gate);
		// Then the requester reads sealed output with server-derived lineage.
		const bytes = w.artifacts.readGranted({ requestId: current.id, artifactId: artifact.id, readOperationId: "result-read" }, w.main);
		strictEqual(bytes.toString(), "OUTPUT_292");
		deepStrictEqual(artifact.provenance.producedBy, { requestId: current.id, activationId: binding.activationId, producerConv: binding.convId });
		deepStrictEqual(artifact.provenance.inputArtifactIds, []);
		strictEqual(result.manifest[0]?.resultId, result.id);
	} },
];
