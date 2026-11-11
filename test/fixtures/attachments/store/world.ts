import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { Database } from "bun:sqlite";
import type { Store } from "../../../../src/store.ts";
import type { AttachmentAdmission, AttachmentGate, AttachmentScope } from "../../../../src/attachments/types.ts";

export const sha = (value: string | Uint8Array): string => createHash("sha256").update(value).digest("hex");
export const scope: AttachmentScope = {
	ownerPrincipal: "fixture-owner", draftId: "10000000-0000-4000-8000-000000000001",
	convId: "main", convEpoch: 1, recipient: { kind: "main", id: "main", epoch: 1 },
};
export type Modules = {
	readonly Store: typeof Store;
	readonly attachmentRequestDigest: typeof import("../../../../src/attachments/store.ts").attachmentRequestDigest;
};
export function trash(root: string): void {
	const exact = realpathSync(root);
	assert(exact.startsWith(`${realpathSync(tmpdir())}/attachment-store-`));
	const destination = join(homedir(), ".Trash", basename(exact));
	console.log("ATTACHMENT_CLEANUP", JSON.stringify({ source: exact, destination: `~/.Trash/${basename(exact)}` }));
	renameSync(exact, destination);
}
export function world(m: Modules, existing?: string) {
	const root = existing ?? mkdtempSync(join(tmpdir(), "attachment-store-"));
	const store = new m.Store(join(root, "data"));
	const db: Database = store["db"];
	db.exec(`CREATE TABLE IF NOT EXISTS fixture_binding (
		conv TEXT PRIMARY KEY, conv_epoch INTEGER, recipient_epoch INTEGER, owner_active INTEGER);
		INSERT OR IGNORE INTO fixture_binding VALUES ('main',1,1,1);`);
	store.createConversation("main", "fixture");
	mkdirSync(join(root, "originals"), { recursive: true });
	const gate: AttachmentGate = {
		current(tx, requested) {
			assert.equal(tx, db);
			assert.equal(tx.inTransaction, true);
			const row = tx.query<{ conv_epoch: number; recipient_epoch: number; owner_active: number }, [string]>(
				"SELECT * FROM fixture_binding WHERE conv=?").get(requested.convId);
			if (!row) throw new Error("fixture_binding_missing");
			return { convEpoch: row.conv_epoch, recipient: { kind: "main", id: "main", epoch: row.recipient_epoch },
				ownerActive: row.owner_active === 1 };
		},
		original(tx, id) {
			assert.equal(tx, db);
			assert.equal(tx.inTransaction, true);
			const file = join(root, "originals", id);
			if (!existsSync(file)) return null;
			const bytes = readFileSync(file);
			return { bytes: bytes.length, sha256: sha(bytes) };
		},
		inspect(tx, admission) {
			assert.equal(tx, db);
			assert.equal(tx.inTransaction, true);
			assert.equal(admission.inspectedTextSha256, sha(admission.text));
			return undefined;
		},
	};
	function select(bytes = 7, owner = scope, operationId = crypto.randomUUID()) {
		return store.attachments.select({
			scope: owner, operationId, entryIdentity: { device: "1", inode: operationId },
			name: "same-name.txt", format: "txt", bytes,
			sourceIdentity: { canonicalLocation: "private-fixture-location", inode: operationId },
			jobGeneration: crypto.randomUUID(),
		}, gate);
	}
	function ready(body = "fixture", owner = scope) {
		const selected = select(Buffer.byteLength(body), owner);
		writeFileSync(join(root, "originals", selected.attachmentId), body, { mode: 0o600 });
		const sealed = store.attachments.seal(selected.attachmentId,
			{ expectedRevision: selected.revision, jobGeneration: selected.jobGeneration },
			{ bytes: Buffer.byteLength(body), sha256: sha(body) }, gate);
		const preparing = store.attachments.prepare(owner, selected.attachmentId, {
			expectedRevision: sealed.revision, operationId: crypto.randomUUID(), jobGeneration: crypto.randomUUID(), encoding: "utf-8",
		}, gate);
		const result = store.attachments.publish(selected.attachmentId,
			{ expectedRevision: preparing.revision, jobGeneration: preparing.jobGeneration },
			{ originalSha256: sha(body), preparationRevision: preparing.preparationRevision,
				representationSha256: sha(body), inspectedTextSha256: sha(body), readMode: "text" });
		return { attachmentId: selected.attachmentId, expectedRevision: result.revision,
			preparationRevision: preparing.preparationRevision, originalSha256: sha(body), representationSha256: sha(body) };
	}
	function input(attachments: AttachmentAdmission["attachments"], data: Readonly<Record<string, unknown>> = { text: "send" },
		submissionId = crypto.randomUUID(), owner = scope) {
		const base = { ...owner, submissionId, inspectedTextSha256: sha(String(data.text)), text: String(data.text), attachments };
		return { admission: { ...base, requestDigest: m.attachmentRequestDigest(base, data) }, data };
	}
	function admit(request: ReturnType<typeof input>) { return store.attachments.admit(request.admission, request.data, gate); }
	function counts() {
		return Object.fromEntries(["attachments", "attachment_grants", "attachment_submissions", "events"].map(table =>
			[table, db.query<{ n: number }, []>(`SELECT count(*) n FROM ${table}`).get()?.n]));
	}
	return { root, store, db, gate, select, ready, input, admit, counts,
		close() { store.close(); if (!existing) trash(root); } };
}
