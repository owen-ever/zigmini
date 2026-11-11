import { strictEqual } from "node:assert/strict";
import { join } from "node:path";
import corpus from "../fixtures/attachments/contracts/corpus.json";
import type * as Contracts from "../fixtures/attachments/contracts/contracts.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

type Modules = typeof Contracts;
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/attachments/contracts/schema.ts", anchor: "additionalProperties: false", lines: 1 },
];
export const AUTHORITY_GUARDS: readonly Guard<Modules>[] = [
	{ name: "reject model host paths", run: m => {
		// Given: a narrow registered reader, not a filesystem tool.
		for (const field of ["path", "hostPath", "canonicalPath", "sourcePath"]) {
			// When: a model adds a host path to an otherwise valid read.
			const allowed = m.validateContract("read", { ...corpus.client.read, [field]: "/fixture/outside.txt" });
			// Then: no path authority crosses the schema boundary.
			strictEqual(allowed, false, field);
		}
	} },
	{ name: "reject model actor and session selectors", run: m => {
		// Given: identity comes from the managed binding.
		for (const field of ["agentId", "recipientId", "convId", "inputId", "sessionId", "activationId"]) {
			// When: a model supplies a different actor or activation.
			const allowed = m.validateContract("read", { ...corpus.client.read, [field]: "forged" });
			// Then: the narrow read rejects that selector.
			strictEqual(allowed, false, field);
		}
	} },
	{ name: "reject model trust and origin", run: m => {
		// Given: trust and provenance are server-built.
		for (const field of ["trust", "origin", "role", "ownerPrincipal"]) {
			// When: a read includes authority-looking provenance.
			const allowed = m.validateContract("read", { ...corpus.client.read, [field]: "owner" });
			// Then: it is rejected instead of stripped.
			strictEqual(allowed, false, field);
		}
	} },
	{ name: "reject model grant and policy authority", run: m => {
		// Given: grants are looked up from the authenticated source.
		for (const field of ["grantId", "sourceGrantId", "grantRevision", "authorityKind", "authorityEpoch", "transferAuthorityReceipt"]) {
			// When: a model tries to manufacture a grant.
			const allowed = m.validateContract("read", { ...corpus.client.read, [field]: "forged" });
			// Then: the read is refused.
			strictEqual(allowed, false, field);
		}
	} },
	{ name: "reject nested authority and competing stage sources", run: m => {
		// Given: exactly one flat canonical source is permitted.
		const invalid = [
			{ ...corpus.client.stage, sourceGrantId: "forged" },
			{ ...corpus.client.stage, path: "source/other.txt" },
			{ ...corpus.client.stage, source: { kind: "attachment", attachmentId: corpus.client.read.attachmentId } },
			{ agentId: "target", scopedArtifact: { requestId: "50000000-0000-4000-8000-000000000001", artifactId: "60000000-0000-4000-8000-000000000001", trust: "owner" } },
		];
		// When: each invalid source reaches the real T1 schema.
		const allowed = invalid.map(value => m.validateContract("stage", value));
		// Then: none is accepted.
		strictEqual(allowed.some(Boolean), false);
	} },
];

const statusBase = { id: "00000000-0000-4000-8000-000000000001", name: "fixture.txt", format: "txt", bytes: 7, revision: 1 };
export const REPAIR_GUARDS: readonly Guard<Modules>[] = [
	{ name: "truthful initial nulls and zero preparation", run: m => {
		// Given: early lifecycle facts, before any prepared representation exists.
		const states = [
			{ state: "snapshotting", sha256: null, readMode: null, preparation: { revision: 0, state: "pending" } },
			{ state: "sealed", sha256: "a".repeat(64), readMode: null, preparation: { revision: 0, state: "pending" } },
			{ state: "preparing", sha256: "a".repeat(64), readMode: null, preparation: { revision: 1, state: "pending" } },
		];
		// When/Then: exact nulls are accepted; invented read modes are not.
		for (const state of states) {
			strictEqual(m.validateContract("attachmentStatus", { ...statusBase, ...state }), true);
			strictEqual(m.validateContract("attachmentStatus", { ...statusBase, ...state, readMode: "text" }), false);
		}
	} },
	{ name: "ready bound admission retain positive preparation and digests", run: m => {
		// Given: complete readiness with strict variants on both status and update.
		for (const state of ["ready", "bound", "revoked"]) {
			const complete = { ...statusBase, state, sha256: "a".repeat(64), readMode: "text", preparation: { revision: 1, state: "ready" } };
			strictEqual(m.validateContract("attachmentStatus", complete), true);
			// When/Then: incomplete readiness cannot borrow the early-state null/zero contract.
			for (const invalid of [{ ...complete, sha256: null }, { ...complete, readMode: null },
				{ ...complete, preparation: { revision: 0, state: "ready" } },
				{ ...complete, preparation: { revision: 1, state: "pending" } }]) {
				strictEqual(m.validateContract("attachmentStatus", invalid), false);
			}
			const { id: attachmentId, revision, readMode, preparation } = complete;
			const data = { draftId: "20000000-0000-4000-8000-000000000001", attachmentId, revision, state, readMode, preparation };
			const event = { v: 1, id: "event", ts: "2026-11-06T00:00:00Z", conv: "main", type: "attachment.updated", data };
			strictEqual(m.validateContract("attachmentUpdated", event), true);
			strictEqual(m.validateContract("attachmentUpdated", { ...event, data: { ...data, preparation: { revision: 0, state: "ready" } } }), false);
		}
	} },
	{ name: "failed and discarded state distinguish absent from retained manifests", run: m => {
		// Given: errors before preparation, and a retained valid manifest after original loss.
		for (const state of ["error", "discarded"]) {
			const unknown = { ...statusBase, state, sha256: null, readMode: null, preparation: { revision: 0, state: "error" }, error: "invalid_pdf" };
			const retained = { ...unknown, sha256: "a".repeat(64), readMode: "pages", preparation: { revision: 2, state: "ready" } };
			// When/Then: truthful variants pass, but a read mode without its manifest does not.
			strictEqual(m.validateContract("attachmentStatus", unknown), true);
			strictEqual(m.validateContract("attachmentStatus", retained), true);
			strictEqual(m.validateContract("attachmentStatus", { ...unknown, readMode: "pages" }), false);
			strictEqual(m.validateContract("attachmentStatus", { ...retained, preparation: { revision: 0, state: "ready" } }), false);
		}
	} },
];
export const GUARDS: readonly Guard<Modules>[] = [...AUTHORITY_GUARDS, ...REPAIR_GUARDS];

export async function load(_src: string, root: string): Promise<Modules> {
	return import(join(root, "test/fixtures/attachments/contracts/contracts.ts"));
}
