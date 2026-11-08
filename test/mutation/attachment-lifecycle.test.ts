import { test } from "bun:test";
import { runLifecycleMutation, type Rule } from "../fixtures/attachments/lifecycle/mutation-run.ts";

const S = "src/attachments/service.ts", ST = "src/attachments/store.ts";
const BUSY_LINE = 'if (!["discarded", "revoked", "error"].includes(r.state) || busy.grants > 0';
const rules: readonly Rule[] = [
	{ file: ST, anchor: BUSY_LINE, token: "busy.readers > 0", guard: "Q16 an active reader answers busy until it has gone", changes: ["false", "busy.readers < 0"] },
	{ file: ST, anchor: BUSY_LINE, token: "busy.uncertain > 0", guard: "Q16 uncertain delivery answers busy until the input is settled", changes: ["false", "busy.uncertain < 0"] },
	{ file: ST, anchor: "AND NOT EXISTS (SELECT 1 FROM events settled WHERE settled.conv=e.conv AND settled.type IN", token: "'main.input.handled'", guard: "Q16 a handled input no longer counts as uncertain delivery", changes: ["'main.input.x'", "'main.input.y'"] },
	{ file: S, anchor: 'if (this.running.has(id)) throw new AttachmentStoreError("attachment_busy");', token: "this.running.has(id)", guard: "Q16 a running worker answers busy and the discarded record cleans up after it stops", changes: ["false", "this.running.has('')"] },
	{ file: S, anchor: 'if (!moved.ok || moved.method !== "trash") throw', token: "!moved.ok", guard: "Q16 a refused Trash move keeps every byte and the tombstone retries", changes: ["false", "moved.ok === null"] },
	{ file: ST, anchor: "discard(scope: AttachmentScope", span: 6, token: "this.live(id);", guard: "Q16 an old tombstone retry repeats the receipt and cannot resurrect anything", changes: ["void id;", "void 0;"] },
	{ file: S, anchor: "attachments.clearReadLeases();", token: "attachments.clearReadLeases()", guard: "Q11 read leases of the previous process do not block cleanup forever", changes: ["void 0", "void attachments"] },
	{ file: S, anchor: "attachments.markUnavailable(row.id);", token: "original.sha256 !== row.sha256", guard: "Q11 a corrupt ready blob fails closed at startup", changes: ["false", "original.sha256 === ''"] },
	{ file: S, anchor: "await this.prepareBody(job, job.encoding ?? undefined", token: "await this.prepareBody(job, job.encoding ?? undefined, job.convId, signal)", guard: "Q11 a crash after sealing resumes preparation from the sealed bytes only", changes: ["void signal", "void job"] },
	{ file: S, anchor: "this.assertOwner(request.principal);", token: "this.assertOwner(request.principal)", guard: "Q10 a revoked device is blocked everywhere while its committed grant stays readable", changes: ["void 0", "void request"] },
	{ file: S, anchor: "s.recipient.epoch === this.lifecycleEpoch(s.convId)", token: "s.recipient.epoch === this.lifecycleEpoch(s.convId)", guard: "Q10 a restored agent has a new epoch and cannot use old picker handles or grants", changes: ["true", "s.recipient.epoch > 0"] },
	{ file: ST, anchor: "\t\t\thide();", token: "hide()", guard: "Q10 agent deletion retires grants only after its exact session closed", changes: ["void hide", "void 0"] },
	{ file: "src/hub.ts", anchor: "if (this.options.documents) this.options.documents.retireRecipient", token: "this.options.documents.retireRecipient(convId, conv.agentId, hide)", guard: "Q10 agent deletion retires grants only after its exact session closed", changes: ["hide()", "void hide()"] },
	{ file: S, anchor: "let prepared: AttachmentJob;", span: 9, token: "if (!(error instanceof AttachmentStoreError)) throw error;", guard: "Q05 a worker that finished sealing after a discard cannot resurrect the record", changes: ["throw error;", "if (error) throw error;"] },
	{ file: ST, anchor: 'return consumed ? "consumed" : "uncertain";', token: 'consumed ? "consumed" : "uncertain"', guard: "Q10 a revoke after consumption reports consumed and cancels no newer activation", changes: ['"uncertain"', '!consumed ? "consumed" : "uncertain"'] },
	{ file: "src/housekeeping/collectors/attachment-cleanup.ts", anchor: 'confirmation: "operator",', token: '"operator"', guard: "Q16 housekeeping lists busy counts, never acts on a scan and cleans only selected ids", changes: ['"auto"', '"operator_via_main"'] },
	{ file: ST, anchor: "SELECT count(*) count,coalesce(sum(bytes),0) bytes FROM attachments", token: "WHERE trashed_at IS NOT NULL", guard: "Q16 a cleaned error record leaves the staging quota only once it is in the Trash", changes: ["WHERE trashed_at IS NULL", "WHERE 0"] },
	{ file: ST, anchor: "if (!quota || quota.count >= 16", token: "quota.count >= 16", guard: "Q05 the staging count quota refuses without deleting and a discard frees it at once", changes: ["quota.count >= 17", "quota.count >= 99"] },
	{ file: ST, anchor: "if (!quota || quota.count >= 16", token: "quota.bytes + input.bytes > 64 * 1024 * 1024", guard: "Q05 the staging byte quota counts 64 MiB of originals per principal", changes: ["false", "quota.bytes + input.bytes > 65 * 1024 * 1024"] },
];

test("fresh seeded lifecycle mutants are detected by the named guards", () => runLifecycleMutation(rules), 900_000);
