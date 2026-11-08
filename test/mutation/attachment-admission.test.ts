import { test } from "bun:test";
import { runMutation, type Rule } from "../fixtures/attachments/api/mutation-run.ts";

const SERVICE = "src/attachments/service.ts", STORE = "src/attachments/store.ts";
const rules: readonly Rule[] = [
	{ file: STORE, anchor: 'if (old.request_digest !== stableDigest) return fail("submission_conflict")', token: "old.request_digest !== stableDigest", guard: "Q07 an exact retry after binding returns the original receipt and changed content conflicts", changes: ["false", 'old.request_digest === ""'] },
	{ file: SERVICE, anchor: "if (!derived || sha(derived.prepared.text) !== row.preparation.inspectedTextSha256)", token: "sha(derived.prepared.text) !== row.preparation.inspectedTextSha256", guard: "Q15 a tampered inspected text refuses before the guard can approve it", changes: ["false", 'row.preparation.inspectedTextSha256 === ""'] },
	{ file: SERVICE, anchor: "if (ids.length === 0 || ids.length + request.images.length > 4)", token: "ids.length + request.images.length > 4", guard: "Q12 images and documents share the combined cap of four", changes: ["ids.length > 4", "ids.length + request.images.length > 5"] },
	{ file: SERVICE, anchor: "return { retry: null, findings: this.o.guard?.check([body, ...texts]) ?? null", token: "this.o.guard?.check([body, ...texts]) ?? null", guard: "Q15 a guard hit in the document holds with its digest and sends nothing", changes: ["null", "this.o.guard?.check([body]) ?? null"] },
];

test("fresh seeded admission mutants are detected by the named guards", () => runMutation("ATTACHMENT_ADMISSION", rules), 600_000);
