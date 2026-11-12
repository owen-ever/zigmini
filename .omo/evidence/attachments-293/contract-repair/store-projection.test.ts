import { expect, test } from "bun:test";
import { throws } from "node:assert/strict";
import { copyFileSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { load } from "../../../../test/unit/attachment-store.guards.ts";
import { scope, sha, world } from "../../../../test/fixtures/attachments/store/world.ts";
import { validateContract } from "../../../../test/fixtures/attachments/contracts/contracts.ts";
import type { AttachmentJob } from "../../../../src/attachments/types.ts";

const root = resolve(import.meta.dir, "../../../..");
const modules = await load(join(root, "src"));
const original = join(root, "test/fixtures/attachments/contracts/schema.ts");
const bytes = readFileSync(original);
const originalSha256 = sha(bytes);
const cas = (job: AttachmentJob) => ({ expectedRevision: job.revision, jobGeneration: job.jobGeneration });
const stale = (error: unknown) => error instanceof Error && "code" in error && error.code === "attachment_cas_conflict";

function fixture() {
	const w = world(modules);
	const store = w.store.attachments;
	const selected = w.select(bytes.length);
	const id = selected.attachmentId;
	function seal() {
		copyFileSync(original, join(w.root, "originals", id));
		return store.seal(id, cas(selected), { bytes: bytes.length, sha256: originalSha256 }, w.gate);
	}
	function prepare(job: AttachmentJob) {
		return store.prepare(scope, id, { expectedRevision: job.revision, operationId: crypto.randomUUID(),
			jobGeneration: crypto.randomUUID(), encoding: "utf-8" }, w.gate);
	}
	const manifest = (job: AttachmentJob) => ({ originalSha256, preparationRevision: job.preparationRevision,
		representationSha256: originalSha256, inspectedTextSha256: originalSha256, readMode: "text" as const });
	function check() {
		const status = store.status(scope, id, w.gate);
		const update = { v: 1, id: "fixture-event", ts: "2026-11-06T00:00:00Z", conv: scope.convId,
			type: "attachment.updated", data: { draftId: scope.draftId, attachmentId: id, revision: status.revision,
				state: status.state, preparation: status.preparation, readMode: status.readMode,
				...(status.error ? { error: status.error } : {}) } };
		expect(validateContract("attachmentStatus", JSON.parse(JSON.stringify(status)))).toBe(true);
		expect(validateContract("attachmentUpdated", JSON.parse(JSON.stringify(update)))).toBe(true);
		console.log("PROJECTION", JSON.stringify({ state: status.state, sha256: status.sha256,
			readMode: status.readMode, preparation: status.preparation }));
		return status;
	}
	return { w, store, id, selected, seal, prepare, manifest, check };
}

test("P1 real Store selection through binding roundtrips truthful status and update", () => {
	// Given: the real isolated Store, sealed fixture bytes, and existing admission gate.
	const f = fixture();
	try {
		// When: each real lifecycle transition is projected.
		expect(f.check()).toMatchObject({ sha256: null, readMode: null, preparation: { revision: 0, state: "pending" } });
		const sealed = f.seal();
		expect(f.check()).toMatchObject({ sha256: originalSha256, readMode: null, preparation: { revision: 0 } });
		const preparing = f.prepare(sealed);
		expect(f.check()).toMatchObject({ readMode: null, preparation: { revision: 1, state: "pending" } });
		const ready = f.store.publish(f.id, cas(preparing), f.manifest(preparing));
		expect(f.check()).toMatchObject({ readMode: "text", preparation: { revision: 1, state: "ready" } });
		const accepted = f.w.admit(f.w.input([{ attachmentId: f.id, expectedRevision: ready.revision,
			preparationRevision: 1, originalSha256, representationSha256: originalSha256 }]));
		// Then: binding preserves complete metadata, without relaxing admission.
		expect(f.check().state).toBe("bound");
		expect(accepted.attachments.every(item => validateContract("ownerDocument", item))).toBe(true);
	} finally { f.w.close(); }
});

test("failures and discards before preparation keep unknown facts null", () => {
	for (const stage of ["selected", "sealed", "preparing"] as const) {
		for (const outcome of ["error", "discarded"] as const) {
			// Given: a real job at each pre-preparation boundary.
			const f = fixture();
			try {
				const job = stage === "selected" ? f.selected : stage === "sealed" ? f.seal() : f.prepare(f.seal());
				// When: that job fails or the owner discards it.
				if (outcome === "error") f.store.failJob(f.id, cas(job), "encoding_required");
				else f.store.discard(scope, f.id, job.revision, f.w.gate);
				// Then: both status and update remain truthful and late completion cannot resurrect it.
				expect(f.check()).toMatchObject({ state: outcome, sha256: stage === "selected" ? null : originalSha256,
					readMode: null, preparation: { revision: stage === "preparing" ? 1 : 0 } });
				throws(() => f.store.publish(f.id, cas(job), { ...f.manifest(job), preparationRevision: 1 }), stale);
			} finally { f.w.close(); }
		}
	}
});

test("repreparation and recovery cannot project an old manifest as current ready", () => {
	const f = fixture();
	try {
		// Given: a successfully prepared representation and its old worker receipt.
		const first = f.prepare(f.seal());
		const ready = f.store.publish(f.id, cas(first), f.manifest(first));
		// When: a new preparation replaces it and startup changes the worker generation.
		const second = f.prepare(ready);
		expect(f.check()).toMatchObject({ state: "preparing", readMode: null, preparation: { revision: 2, state: "pending" } });
		const recovered = f.store.recover(f.id, second.revision, crypto.randomUUID(), f.w.gate);
		expect(f.check()).toMatchObject({ state: "sealed", readMode: null, preparation: { revision: 2, state: "pending" } });
		// Then: stale workers fail; a new revision alone can publish the current manifest.
		throws(() => f.store.publish(f.id, cas(first), f.manifest(first)), stale);
		throws(() => f.store.publish(f.id, cas(second), f.manifest(second)), stale);
		const third = f.prepare(recovered);
		f.store.publish(f.id, cas(third), f.manifest(third));
		expect(f.check()).toMatchObject({ state: "ready", readMode: "text", preparation: { revision: 3, state: "ready" } });
	} finally { f.w.close(); }
});

test("retained manifest after discard or missing original is metadata not admission", () => {
	for (const outcome of ["discarded", "error"] as const) {
		const f = fixture();
		try {
			// Given: an actual published manifest.
			const preparing = f.prepare(f.seal());
			const ready = f.store.publish(f.id, cas(preparing), f.manifest(preparing));
			// When: the owner discards it or recovery finds its original unavailable.
			if (outcome === "discarded") f.store.discard(scope, f.id, ready.revision, f.w.gate);
			else f.store.recover(f.id, ready.revision, crypto.randomUUID(), { ...f.w.gate, original: () => null });
			const status = f.check();
			// Then: the retained manifest is truthful but neither terminal state may be admitted.
			expect(status).toMatchObject({ state: outcome, readMode: "text", preparation: { revision: 1, state: "ready" } });
			expect(() => f.w.admit(f.w.input([{ attachmentId: f.id, expectedRevision: status.revision,
				preparationRevision: 1, originalSha256, representationSha256: originalSha256 }]))).toThrow("attachment_not_ready");
		} finally { f.w.close(); }
	}
});
