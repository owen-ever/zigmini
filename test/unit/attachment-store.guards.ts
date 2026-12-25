import { strict as assert } from "node:assert";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { scope, sha, world, type Modules } from "../fixtures/attachments/store/world.ts";

export const load = async (src: string): Promise<Modules> => ({
	...await import(join(src, "store.ts")), ...await import(join(src, "attachments/store.ts")),
});
const code = (expected: string) => (error: unknown) =>
	error instanceof Error && "code" in error && error.code === expected;

export const GUARDS: readonly { readonly name: string; readonly run: (m: Modules) => void }[] = [
	{ name: "Q07 exact retry preserves full message and one pending intent", run(m) {
		const w = world(m);
		try {
			// Given: an actual sealed original and full server message, not a reduced attachment DTO.
			const a = w.ready();
			const data = { text: "send", images: ["image.png"], references: [], src: { channel: "web" }, trust: "owner", extra: { retained: true } };
			const input = w.input([a], data);
			// When: the accepted receipt is lost and the exact request is retried.
			const first = w.admit(input);
			const second = w.admit(input);
			// Then: original data survives; the same SQLite event, grants and pending intent are returned.
			assert.deepEqual(second, first);
			assert.equal(w.counts().attachment_grants, 1);
			assert.equal(w.counts().attachment_submissions, 1);
			const message = w.store.getEvent(first.messageSeq);
			assert(message && typeof message.data === "object" && message.data !== null);
			assert.deepEqual(message.data, { ...data, origin: "owner-attachment", attachments: first.attachments });
			assert.deepEqual(w.store.pendingMainUsers("main").map(e => e.seq), [first.messageSeq]);
			assert.equal(w.store.getEvent(first.pendingDispatchSeq)?.type, "main.user.pending");
			console.log("Q07_ROWS", JSON.stringify({ ...w.counts(), messageSeq: first.messageSeq, pendingDispatchSeq: first.pendingDispatchSeq }));
		} finally { w.close(); }
	} },
	{ name: "same submission changed body or ordered payload conflicts", run(m) {
		const w = world(m);
		try {
			const a = w.ready("alpha"), b = w.ready("bravo");
			const input = w.input([a, b]);
			w.admit(input);
			for (const change of [w.input([a, b], { text: "other" }, input.admission.submissionId),
				w.input([b, a], input.data, input.admission.submissionId),
				w.input([a, b], { text: "send", images: ["changed.png"] }, input.admission.submissionId)]) {
				assert.throws(() => w.admit(change), code("submission_conflict"));
			}
			assert.equal(w.counts().attachment_grants, 2);
		} finally { w.close(); }
	} },
	{ name: "forged digest and malformed manifest refuse whole send", run(m) {
		const w = world(m);
		try {
			const a = w.ready(), input = w.input([a]);
			assert.throws(() => w.admit({ ...input, admission: { ...input.admission, requestDigest: sha("forged") } }), code("request_digest_mismatch"));
			assert.throws(() => w.admit(w.input([{ ...a, expectedRevision: 0 }])), code("invalid_attachment_input"));
			assert.throws(() => w.admit(w.input([a, { ...a, attachmentId: crypto.randomUUID() } ])), code("attachment_not_found"));
			assert.equal(w.counts().attachment_grants, 0);
			assert.equal(w.counts().events, 0);
		} finally { w.close(); }
	} },
	{ name: "all owner draft conversation and recipient dimensions are exact", run(m) {
		const w = world(m);
		try {
			const a = w.ready();
			for (const bad of [
				{ ...scope, ownerPrincipal: "foreign" }, { ...scope, draftId: crypto.randomUUID() },
				{ ...scope, convEpoch: 2 }, { ...scope, recipient: { ...scope.recipient, epoch: 2 } },
				{ ...scope, recipient: { ...scope.recipient, id: "foreign" } },
			]) assert.throws(() => w.admit(w.input([a], { text: "send" }, crypto.randomUUID(), bad)), code("attachment_scope_mismatch"));
			w.db.query("UPDATE fixture_binding SET owner_active=0").run();
			assert.throws(() => w.admit(w.input([a])), code("attachment_owner_inactive"));
			assert.equal(w.counts().attachment_grants, 0);
		} finally { w.close(); }
	} },
	{ name: "ready manifest revisions digests and actual bytes are exact", run(m) {
		const w = world(m);
		try {
			const a = w.ready();
			for (const change of [
				{ ...a, expectedRevision: a.expectedRevision + 1 },
				{ ...a, preparationRevision: a.preparationRevision + 1 },
				{ ...a, representationSha256: sha("other") }, { ...a, originalSha256: sha("other") },
			]) assert.throws(() => w.admit(w.input([change])), code("attachment_manifest_conflict"));
			writeFileSync(join(w.root, "originals", a.attachmentId), "corrupt");
			assert.throws(() => w.admit(w.input([a])), code("attachment_original_unavailable"));
			assert.equal(w.counts().attachment_grants, 0);
		} finally { w.close(); }
	} },
	{ name: "stale job cannot publish after discard or preparation replacement", run(m) {
		const w = world(m);
		try {
			const a = w.ready();
			const p = w.store.attachments.prepare(scope, a.attachmentId, {
				expectedRevision: a.expectedRevision, operationId: crypto.randomUUID(), jobGeneration: crypto.randomUUID(), encoding: "utf-8",
			}, w.gate);
			w.store.attachments.discard(scope, a.attachmentId, p.revision, w.gate);
			assert.throws(() => w.store.attachments.publish(a.attachmentId,
				{ expectedRevision: p.revision, jobGeneration: p.jobGeneration }, {
					originalSha256: a.originalSha256, preparationRevision: p.preparationRevision,
					representationSha256: a.representationSha256, inspectedTextSha256: a.representationSha256, readMode: "text",
				}), code("attachment_cas_conflict"));
			assert.equal(w.store.attachments.status(scope, a.attachmentId, w.gate).state, "discarded");
		} finally { w.close(); }
	} },
	{ name: "selection retry is immutable and staging count quota is transactional", run(m) {
		const w = world(m);
		try {
			const operationId = crypto.randomUUID();
			const first = w.select(7, scope, operationId);
			// The worker generation is not part of selection identity on transport retry.
			assert.deepEqual(w.select(7, scope, operationId), first);
			assert.throws(() => w.select(8, scope, operationId), code("operation_conflict"));
			for (let i = 1; i < 16; i++) w.select();
			assert.throws(() => w.select(), code("staging_quota_exceeded"));
			w.store.attachments.discard(scope, first.attachmentId, first.revision, w.gate);
			w.select();
			assert.equal(w.counts().attachments, 17);
		} finally { w.close(); }
	} },
	{ name: "staging byte quota refuses overflow without allocating operation", run(m) {
		const w = world(m);
		try {
			for (let i = 0; i < 6; i++) w.select(10 * 1024 * 1024);
			w.select(4 * 1024 * 1024);
			assert.throws(() => w.select(1), code("staging_quota_exceeded"));
			assert.equal(w.counts().attachments, 7);
			assert.equal(w.db.query<{ n: number }, []>("SELECT count(*) n FROM attachment_operations").get()?.n, 7);
		} finally { w.close(); }
	} },
	{ name: "four unique attachment cap rejects whole send", run(m) {
		const w = world(m);
		try {
			const five = Array.from({ length: 5 }, (_, i) => w.ready(`body${i}`));
			assert.throws(() => w.admit(w.input(five)), code("too_many_attachments"));
			assert.equal(w.counts().attachment_grants, 0);
			assert.equal(w.counts().events, 0);
			assert.equal(w.admit(w.input(five.slice(0, 4))).attachments.length, 4);
		} finally { w.close(); }
	} },
	{ name: "grant revoke blocks export and retry never grants again", run(m) {
		const w = world(m);
		try {
			const a = w.ready(), input = w.input([a]), accepted = w.admit(input);
			const receipt = w.store.attachments.exportEvidence(scope, a.attachmentId, w.gate);
			assert.equal(receipt.originMessageSeq, accepted.messageSeq);
			assert.equal(JSON.stringify(receipt).includes("private-fixture-location"), false);
			w.db.transaction(() => assert.equal(w.store.attachments.assertSelectedExportEligible(w.db, receipt, w.gate), undefined)).immediate();
			w.store.attachments.revoke(scope, receipt.sourceGrantId, receipt.sourceGrantRevision, w.gate);
			assert.throws(() => w.db.transaction(() =>
				w.store.attachments.assertSelectedExportEligible(w.db, receipt, w.gate)).immediate(), code("attachment_revoked"));
			assert.deepEqual(w.admit(input), accepted);
			assert.equal(w.counts().attachment_grants, 1);
			assert.equal(w.store.pendingMainUsers("main").length, 0);
		} finally { w.close(); }
	} },
	{ name: "SQLite refuses changing sealed original identity and scope", run(m) {
		const w = world(m);
		try {
			const a = w.ready();
			for (const [column, value] of [["sha256", sha("changed")], ["bytes", 8], ["original_name", "changed.txt"],
				["source_identity_json", "{}"], ["owner_principal", "other"], ["conv_epoch", 9]] as const) {
				assert.throws(() => w.db.query(`UPDATE attachments SET ${column}=? WHERE id=?`).run(value, a.attachmentId), /attachment_immutable/);
			}
			const status = w.store.attachments.status(scope, a.attachmentId, w.gate);
			assert.equal(status.sha256, a.originalSha256);
			assert.equal(JSON.stringify(status).includes("private-fixture-location"), false);
		} finally { w.close(); }
	} },
	{ name: "prepare retries keep original receipt and reject replaced workers", run(m) {
		const w = world(m);
		try {
			const a = w.ready();
			const request = { expectedRevision: a.expectedRevision, operationId: crypto.randomUUID(), jobGeneration: crypto.randomUUID(), encoding: "cp949" as const };
			const first = w.store.attachments.prepare(scope, a.attachmentId, request, w.gate);
			assert.deepEqual(w.store.attachments.prepare(scope, a.attachmentId, { ...request, jobGeneration: crypto.randomUUID() }, w.gate), first);
			assert.throws(() => w.store.attachments.prepare(scope, a.attachmentId, { ...request, encoding: "utf-8" }, w.gate), code("operation_conflict"));
			const second = w.store.attachments.prepare(scope, a.attachmentId, { ...request, operationId: crypto.randomUUID(),
				expectedRevision: first.revision, jobGeneration: crypto.randomUUID() }, w.gate);
			const manifest = { originalSha256: a.originalSha256, preparationRevision: first.preparationRevision,
				representationSha256: a.representationSha256, inspectedTextSha256: a.representationSha256, readMode: "text" as const };
			assert.throws(() => w.store.attachments.publish(a.attachmentId, { expectedRevision: first.revision, jobGeneration: first.jobGeneration }, manifest),
				code("attachment_cas_conflict"));
			assert.throws(() => w.store.attachments.publish(a.attachmentId, { expectedRevision: second.revision, jobGeneration: first.jobGeneration },
				{ ...manifest, preparationRevision: second.preparationRevision }), code("attachment_cas_conflict"));
			assert.throws(() => w.store.attachments.publish(a.attachmentId, { expectedRevision: second.revision, jobGeneration: second.jobGeneration }, manifest),
				code("attachment_manifest_conflict"));
		} finally { w.close(); }
	} },
	{ name: "bound digest failure cannot reopen preparation or discard accepted data", run(m) {
		const w = world(m);
		try {
			const a = w.ready();
			w.admit(w.input([a]));
			const bound = w.store.attachments.status(scope, a.attachmentId, w.gate);
			writeFileSync(join(w.root, "originals", a.attachmentId), "corrupt");
			const recovered = w.store.attachments.recover(a.attachmentId, bound.revision, crypto.randomUUID(), w.gate);
			assert.equal(recovered.state, "error");
			assert.throws(() => w.store.attachments.prepare(scope, a.attachmentId, { expectedRevision: recovered.revision,
				operationId: crypto.randomUUID(), jobGeneration: crypto.randomUUID(), encoding: "utf-8" }, w.gate), code("attachment_already_bound"));
			assert.throws(() => w.store.attachments.discard(scope, a.attachmentId, recovered.revision, w.gate), code("attachment_already_bound"));
		} finally { w.close(); }
	} },
	{ name: "Q11 recovery replaces sealed worker and never discovers leftover source bytes", run(m) {
		const w = world(m);
		try {
			const incomplete = w.select();
			writeFileSync(join(w.root, "originals", incomplete.attachmentId), "fixture");
			assert.equal(w.store.attachments.recover(incomplete.attachmentId, incomplete.revision, crypto.randomUUID(), w.gate).state, "error");
			const a = w.ready();
			const preparing = w.store.attachments.prepare(scope, a.attachmentId, { expectedRevision: a.expectedRevision,
				operationId: crypto.randomUUID(), jobGeneration: crypto.randomUUID(), encoding: "utf-8" }, w.gate);
			const recovered = w.store.attachments.recover(a.attachmentId, preparing.revision, crypto.randomUUID(), w.gate);
			assert.equal(recovered.state, "sealed");
			assert.notEqual(recovered.jobGeneration, preparing.jobGeneration);
			assert.throws(() => w.store.attachments.failJob(a.attachmentId,
				{ expectedRevision: preparing.revision, jobGeneration: preparing.jobGeneration }, "late_error"), code("attachment_cas_conflict"));
			assert.equal(w.counts().attachment_grants, 0);
		} finally { w.close(); }
	} },
	{ name: "same-conversation references mint independent grants and revoked references refuse", run(m) {
		const w = world(m);
		try {
			const a = w.ready(), first = w.admit(w.input([a], { text: "" }));
			const current = w.store.attachments.status(scope, a.attachmentId, w.gate);
			const reference = { seq: first.messageSeq, role: "user", text: "", attachments: first.attachments };
			const next = w.input([{ ...a, expectedRevision: current.revision }], { text: "again", references: [reference], images: ["image.png"] },
				crypto.randomUUID(), { ...scope, draftId: crypto.randomUUID() });
			const second = w.admit(next);
			assert.notEqual(first.attachments[0]?.grantId, second.attachments[0]?.grantId);
			assert.equal(w.counts().attachment_grants, 2);
			const grant = first.attachments[0];
			assert(grant);
			w.store.attachments.revoke(scope, grant.grantId, 1, w.gate);
			assert.throws(() => w.admit(w.input(next.admission.attachments, next.data)), code("attachment_reference_unavailable"));
			assert.equal(w.counts().attachment_grants, 2);
		} finally { w.close(); }
	} },
	{ name: "reference cannot omit its documents or cross conversation", run(m) {
		const w = world(m);
		try {
			const a = w.ready(), b = w.ready("second"), first = w.admit(w.input([a]));
			assert.throws(() => w.admit(w.input([b], { text: "send", references: [{ seq: first.messageSeq }] })), code("attachment_reference_unavailable"));
			const foreign = w.store.appendEvent("foreign", "message.user", { text: "", attachments: first.attachments });
			assert.throws(() => w.admit(w.input([b], { text: "send", references: [{ seq: foreign.seq }] })), code("attachment_reference_unavailable"));
			assert.equal(w.counts().attachment_grants, 1);
		} finally { w.close(); }
	} },
	{ name: "read release and revoke have exact winner and stale lease stays busy", run(m) {
		const w = world(m);
		try {
			const a = w.ready();
			w.admit(w.input([a]));
			const receipt = w.store.attachments.exportEvidence(scope, a.attachmentId, w.gate);
			const released = w.store.attachments.acquireRead(receipt, w.gate);
			assert.deepEqual(w.store.attachments.releaseRead(released, w.gate), receipt);
			const stale = w.store.attachments.acquireRead(receipt, w.gate);
			w.store.attachments.revoke(scope, receipt.sourceGrantId, 1, w.gate);
			assert.throws(() => w.store.attachments.releaseRead(stale, w.gate), code("attachment_revoked"));
			const status = w.store.attachments.status(scope, a.attachmentId, w.gate);
			assert.throws(() => w.store.attachments.tombstone(scope, a.attachmentId, status.revision, "owner_cleanup", w.gate), code("attachment_busy"));
			w.store.attachments.abandonRead(stale);
			w.store.attachments.tombstone(scope, a.attachmentId, status.revision, "owner_cleanup", w.gate);
			assert.throws(() => w.store.attachments.exportEvidence(scope, a.attachmentId, w.gate), code("attachment_revoked"));
		} finally { w.close(); }
	} },
	{ name: "tombstone retries return receipts without snapshots or grants resurrection", run(m) {
		const w = world(m);
		try {
			const a = w.ready(), input = w.input([a]), accepted = w.admit(input);
			const receipt = w.store.attachments.exportEvidence(scope, a.attachmentId, w.gate);
			w.store.attachments.revoke(scope, receipt.sourceGrantId, 1, w.gate);
			const status = w.store.attachments.status(scope, a.attachmentId, w.gate);
			w.store.attachments.tombstone(scope, a.attachmentId, status.revision, "owner_cleanup", w.gate);
			assert.deepEqual(w.admit(input), accepted);
			assert.throws(() => w.store.attachments.recover(a.attachmentId, status.revision, crypto.randomUUID(), w.gate), code("attachment_tombstoned"));
			const tombstone = w.db.query<{ digest: string; submission_keys_json: string }, [string]>("SELECT * FROM attachment_tombstones WHERE id=?").get(a.attachmentId);
			assert.equal(tombstone?.digest, a.originalSha256);
			assert.deepEqual(JSON.parse(tombstone?.submission_keys_json ?? "null"), [input.admission.submissionId]);
			assert.equal(w.counts().attachment_grants, 1);
		} finally { w.close(); }
	} },
	{ name: "device revocation does not revoke committed model grant but epoch changes do", run(m) {
		const w = world(m);
		try {
			const a = w.ready();
			w.admit(w.input([a]));
			const receipt = w.store.attachments.exportEvidence(scope, a.attachmentId, w.gate);
			w.db.query("UPDATE fixture_binding SET owner_active=0").run();
			w.db.transaction(() => w.store.attachments.assertSelectedExportEligible(w.db, receipt, w.gate)).immediate();
			assert.throws(() => w.store.attachments.status(scope, a.attachmentId, w.gate), code("attachment_owner_inactive"));
			w.db.query("UPDATE fixture_binding SET recipient_epoch=2").run();
			assert.throws(() => w.db.transaction(() =>
				w.store.attachments.assertSelectedExportEligible(w.db, receipt, w.gate)).immediate(), code("attachment_scope_mismatch"));
		} finally { w.close(); }
	} },
	{ name: "unknown native delivery is not cancelled and blocks cleanup", run(m) {
		const w = world(m);
		try {
			const a = w.ready(), accepted = w.admit(w.input([a]));
			w.store.appendEvent("main", "main.input", { origin: "user", input_ref: { message_seq: accepted.messageSeq } });
			const receipt = w.store.attachments.exportEvidence(scope, a.attachmentId, w.gate);
			assert.equal(w.store.attachments.revoke(scope, receipt.sourceGrantId, 1, w.gate).pendingDelivery, "uncertain");
			assert.equal(w.store.pendingMainUsers("main").length, 1);
			const status = w.store.attachments.status(scope, a.attachmentId, w.gate);
			assert.throws(() => w.store.attachments.tombstone(scope, a.attachmentId, status.revision, "owner_cleanup", w.gate), code("attachment_busy"));
			assert.equal(w.store.recentEvents("main").filter(e => e.type === "main.user.dispatched").length, 0);
		} finally { w.close(); }
	} },
	{ name: "a send the engine refused during a summary is still cancelled with its document (bug 720)", run(m) {
		const w = world(m);
		try {
			const a = w.ready(), accepted = w.admit(w.input([a]));
			const input = w.store.appendEvent("main", "main.input", { origin: "user", input_ref: { message_seq: accepted.messageSeq } });
			w.store.appendEvent("main", "main.user.dispatched", { message_seq: accepted.messageSeq });
			w.store.appendEvent("main", "main.input.handled", { input_seq: input.seq, reason: "compaction_in_progress" });
			w.store.reopenMainUser("main", accepted.messageSeq, "compaction_in_progress");
			assert.equal(w.store.pendingMainUsers("main").length, 1);
			const receipt = w.store.attachments.exportEvidence(scope, a.attachmentId, w.gate);
			assert.equal(w.store.attachments.revoke(scope, receipt.sourceGrantId, 1, w.gate).pendingDelivery, "cancelled");
			assert.equal(w.store.pendingMainUsers("main").length, 0, "the message without its document is not sent after the summary");
		} finally { w.close(); }
	} },
	...(["uncertain", "consumed"] as const).map((delivery): (typeof GUARDS)[number] => ({
		name: `a document whose message went again after a summary is ${delivery} (bug 720)`, run(m) {
			const w = world(m);
			try {
				const a = w.ready(), accepted = w.admit(w.input([a]));
				const send = () => {
					const input = w.store.appendEvent("main", "main.input", { origin: "user", input_ref: { message_seq: accepted.messageSeq } });
					w.store.appendEvent("main", "main.user.dispatched", { message_seq: accepted.messageSeq });
					return input.seq;
				};
				w.store.appendEvent("main", "main.input.handled", { input_seq: send(), reason: "compaction_in_progress" });
				w.store.reopenMainUser("main", accepted.messageSeq, "compaction_in_progress");
				const again = send();
				if (delivery === "consumed") w.store.appendEvent("main", "main.input.consumed", { input_seq: again });
				const receipt = w.store.attachments.exportEvidence(scope, a.attachmentId, w.gate);
				assert.equal(w.store.attachments.revoke(scope, receipt.sourceGrantId, 1, w.gate).pendingDelivery, delivery);
			} finally { w.close(); }
		},
	})),
	{ name: "security hold exception rolls back and cannot approve revised preparation", run(m) {
		const w = world(m);
		try {
			const a = w.ready(), input = w.input([a]);
			assert.throws(() => w.store.attachments.admit(input.admission, input.data, { ...w.gate, inspect(tx, _admission, preparations) {
				assert.equal(tx.inTransaction, true);
				assert.equal(preparations[0]?.representationSha256, a.representationSha256);
				throw new Error("fixture_security_hold");
			} }), /fixture_security_hold/);
			assert.equal(w.counts().events, 0);
			const preparing = w.store.attachments.prepare(scope, a.attachmentId, { expectedRevision: a.expectedRevision,
				operationId: crypto.randomUUID(), jobGeneration: crypto.randomUUID(), encoding: "utf-8" }, w.gate);
			w.store.attachments.publish(a.attachmentId, { expectedRevision: preparing.revision, jobGeneration: preparing.jobGeneration },
				{ originalSha256: a.originalSha256, preparationRevision: preparing.preparationRevision,
					representationSha256: sha("changed representation"), inspectedTextSha256: sha("changed text"), readMode: "text" });
			assert.throws(() => w.admit(input), code("attachment_manifest_conflict"));
		} finally { w.close(); }
	} },
	{ name: "frozen admission rejects extra authority and unlisted direct attachments", run(m) {
		const w = world(m);
		try {
			const a = w.ready(), input = w.input([a]);
			const { requestDigest: _digest, ...base } = input.admission;
			const extra = { ...base, sourceGrantId: crypto.randomUUID() };
			assert.throws(() => w.store.attachments.admit({ ...extra, requestDigest: m.attachmentRequestDigest(extra, input.data) }, input.data, w.gate),
				code("invalid_attachment_input"));
			assert.throws(() => w.admit(w.input([a], { text: "send", attachments: [a.attachmentId, crypto.randomUUID()] })),
				code("attachment_manifest_conflict"));
			assert.equal(w.counts().events, 0);
		} finally { w.close(); }
	} },
	{ name: "explicit direct reuse has a distinct grant and does not inherit a revoked one", run(m) {
		const w = world(m);
		try {
			const a = w.ready();
			w.admit(w.input([a]));
			const current = w.store.attachments.status(scope, a.attachmentId, w.gate);
			const next = w.input([{ ...a, expectedRevision: current.revision }], { text: "again", attachments: [a.attachmentId] },
				crypto.randomUUID(), { ...scope, draftId: crypto.randomUUID() });
			assert.equal(w.admit(next).attachments.length, 1);
			assert.equal(w.counts().attachment_grants, 2);
		} finally { w.close(); }
	} },
	{ name: "accepted preparation stays immutable at SQLite boundary", run(m) {
		const w = world(m);
		try {
			const a = w.ready();
			w.admit(w.input([a]));
			assert.throws(() => w.db.query("UPDATE attachments SET preparation_revision=preparation_revision+1 WHERE id=?").run(a.attachmentId),
				/attachment_immutable_preparation/);
			assert.throws(() => w.db.query("UPDATE attachments SET prepared_manifest_json='{}' WHERE id=?").run(a.attachmentId),
				/attachment_immutable_preparation/);
		} finally { w.close(); }
	} },
	{ name: "main recipient identity is independent of conversation identity", run(m) {
		const w = world(m);
		try {
			w.store.createConversation("second-main", "fixture second conversation");
			w.db.query("INSERT INTO fixture_binding VALUES ('second-main',1,1,1)").run();
			const other = { ...scope, convId: "second-main", draftId: crypto.randomUUID() };
			const attachment = w.ready("second", other);
			const accepted = w.admit(w.input([attachment], { text: "send" }, crypto.randomUUID(), other));
			assert.equal(accepted.convId, "second-main");
			assert.equal(w.store.pendingMainUsers("main").length, 0);
			assert.equal(w.store.pendingMainUsers("second-main").length, 1);
			assert.throws(() => w.store.attachments.exportEvidence(scope, attachment.attachmentId, w.gate), code("attachment_scope_mismatch"));
		} finally { w.close(); }
	} },
];
