import { strict as assert } from "node:assert";
import { fixture } from "../fixtures/attachments/documents/native-harness.ts";
import type { world } from "../fixtures/attachments/api/world.ts";

type W = ReturnType<typeof world>;
type Read = { content: { type: string; text?: string }[]; coverage: { pages: { representation: string }[] }; representationSha256: string };
const OCR_WORD = "ORCHID";
const sha = (value: string) => new Bun.CryptoHasher("sha256").update(value).digest("hex");
const status = async (w: W, id: string) => await (await w.web(`/api/attachments/${id}`, { method: "GET" })).json() as { readMode: string };
const plan = (w: W, id: string) => w.service.plan({ convId: "main", principal: w.principal(), text: "send", images: [], references: [], src: {}, trust: "owner", submissionId: crypto.randomUUID(), attachments: [id] });

export const GUARDS: readonly { readonly name: string; readonly run: (w: W) => Promise<void> }[] = [
	{ name: "B1 text-only route prepares OCR before Send and the guard inspects it before release", async run(w) {
		// Given: the active model cannot take images.
		w.routes.textOnly = true;
		w.held.add(OCR_WORD);
		// When: a scanned PDF is prepared and planned for Send.
		const { attachmentId } = await w.select("scan.pdf", await fixture("scan"));
		// Then: OCR is ready before Send, and the guard saw the OCR text with nothing admitted.
		assert.equal((await status(w, attachmentId)).readMode, "ocr");
		const planned = await plan(w, attachmentId);
		assert.ok(planned.findings, "guard must see OCR text before release");
		assert.equal(w.store.pendingMainUsers("main").length, 0);
	} },
	{ name: "B1 vision route renders pages and runs no OCR before Send", async run(w) {
		w.routes.textOnly = false;
		w.held.add(OCR_WORD);
		const { attachmentId } = await w.select("scan.pdf", await fixture("scan"));
		assert.equal((await status(w, attachmentId)).readMode, "pages");
		assert.equal((await plan(w, attachmentId)).findings, null);
	} },
	{ name: "B1 a model change to text-only before Send prepares OCR again", async run(w) {
		w.routes.textOnly = false;
		w.held.add(OCR_WORD);
		const { attachmentId } = await w.select("scan.pdf", await fixture("scan"));
		w.routes.textOnly = true;
		const planned = await plan(w, attachmentId);
		assert.equal((await status(w, attachmentId)).readMode, "ocr");
		assert.ok(planned.findings, "new OCR must be inspected");
	} },
	{ name: "B1 an unknown model capability prepares OCR rather than guessing vision", async run(w) {
		w.routes.textOnly = new Error("model_capability_unknown");
		const { attachmentId } = await w.select("scan.pdf", await fixture("scan"));
		assert.equal((await status(w, attachmentId)).readMode, "ocr");
	} },
	{ name: "late OCR is bound to the ledger digest and a swapped file is refused", async run(w) {
		const { attachmentId } = await w.select("scan.pdf", await fixture("scan"));
		await w.send({ attachments: [attachmentId] });
		const b = w.bind();
		const read = await (await w.read(b, { attachmentId, view: "text" })).response.json() as Read;
		assert.match(read.content[0]?.text ?? "", new RegExp(OCR_WORD));
		w.tamperLateOcr(attachmentId, "FORGED OCR");
		const { response } = await w.read(b, { attachmentId, view: "text" });
		assert.equal(response.status, 409);
		const body = await response.text();
		assert.match(body, /representation_mismatch/);
		assert.ok(!body.includes("FORGED"));
	} },
	{ name: "R5-T6-03 a scanned page reads as a rendered image and is never claimed as read text", async run(w) {
		const { attachmentId } = await w.select("scan.pdf", await fixture("scan"));
		assert.equal((await status(w, attachmentId)).readMode, "pages");
		await w.send({ attachments: [attachmentId] });
		const pages = await (await w.read(w.bind(), { attachmentId, view: "pages", limit: 1 })).response.json() as Read;
		assert.ok(pages.content.some(item => item.type === "image"));
		assert.deepEqual(pages.coverage.pages, [{ page: 1, representation: "rendered-image" }]);
	} },
	{ name: "R5-T6-04 explicit text view runs OCR with its own digest and labels the page honestly", async run(w) {
		const { attachmentId } = await w.select("scan.pdf", await fixture("scan"));
		await w.send({ attachments: [attachmentId] });
		const read = await (await w.read(w.bind(), { attachmentId, view: "text" })).response.json() as Read;
		assert.ok(read.coverage.pages.some(page => page.representation === "ocr-text"));
		assert.notEqual(read.representationSha256, w.store.attachments.preparationOf(attachmentId).representationSha256);
	} },
	{ name: "Q15 new OCR text that hits the guard is held with no content", async run(w) {
		const { attachmentId } = await w.select("scan.pdf", await fixture("scan"));
		await w.send({ attachments: [attachmentId] });
		w.held.add(OCR_WORD);
		const { response } = await w.read(w.bind(), { attachmentId, view: "text" });
		assert.equal(response.status, 409);
		assert.deepEqual(await response.json(), { error: "attachment_text_held" });
	} },
	{ name: "F16 a native route records native-document and reselects when the provider changes before Send", async run(w) {
		w.routes.mode = "native-document";
		const { attachmentId } = await w.select("text.pdf", await fixture("text"));
		assert.equal((await status(w, attachmentId)).readMode, "native-document");
		w.routes.mode = "pages";
		await plan(w, attachmentId);
		assert.equal((await status(w, attachmentId)).readMode, "pages");
	} },
	{ name: "F16 the resolver gives inline bytes only to the exact active grant", async run(w) {
		w.routes.mode = "native-document";
		const bytes = await fixture("text");
		const { attachmentId } = await w.select("text.pdf", bytes);
		const accepted = await w.send({ attachments: [attachmentId] });
		const meta = accepted.attachments[0];
		const request = { attachmentId, grantId: meta.grantId, originalSha256: meta.sha256, mode: "native-document" };
		const b = w.bind();
		const ready = await (await w.document(b, request)).json() as { status: string; content: { type: string; data?: string; provenance?: { grantId: string } }[]; payloadSha256: string; coverage: unknown };
		assert.equal(ready.status, "ready");
		assert.equal(ready.content[0]?.data, Buffer.from(bytes).toString("base64"));
		assert.equal(ready.content[0]?.provenance?.grantId, meta.grantId);
		assert.equal(ready.payloadSha256, sha(JSON.stringify({ content: ready.content, coverage: ready.coverage })));
		for (const [patch, label] of [[{ grantId: crypto.randomUUID() }, "attachment_unavailable"], [{ originalSha256: "0".repeat(64) }, "attachment_unavailable"]] as const) {
			const refused = await (await w.document(b, { ...request, ...patch })).json() as { status: string; content?: unknown };
			assert.equal(refused.status, label);
			assert.equal(refused.content, undefined);
		}
		w.store.createConversation("other", "other");
		assert.equal((await (await w.document(w.bind("main", "other"), request)).json() as { status: string }).status, "attachment_unavailable");
		const revoked = await w.web(`/api/attachments/${attachmentId}/revoke`, { body: { grantId: meta.grantId, expectedRevision: 1 } });
		assert.equal(revoked.status, 200);
		const afterRevoke = await (await w.document(w.bind(), request)).json() as { status: string; content?: unknown };
		assert.equal(afterRevoke.status, "attachment_revoked");
		assert.equal(afterRevoke.content, undefined);
	} },
	{ name: "F16 the resolver rechecks epochs and the representation digest on every read", async run(w) {
		w.routes.mode = "native-document";
		const { attachmentId } = await w.select("text.pdf", await fixture("text"));
		const meta = (await w.send({ attachments: [attachmentId] })).attachments[0];
		const request = { attachmentId, grantId: meta.grantId, originalSha256: meta.sha256, mode: "native-document" };
		const first = await (await w.document(w.bind(), request)).json() as { status: string };
		assert.equal(first.status, "ready");
		const staleEpoch = await (await w.document(w.bind("main", "main", null, { lifecycleEpoch: 2 }), request)).json() as { status: string; content?: unknown };
		assert.equal(staleEpoch.status, "attachment_unavailable");
		assert.equal(staleEpoch.content, undefined);
		w.tamper(attachmentId, "FORGED REPRESENTATION");
		const swapped = await (await w.document(w.bind(), request)).json() as { status: string; content?: unknown };
		assert.equal(swapped.status, "attachment_unavailable");
		assert.equal(swapped.content, undefined);
	} },
	{ name: "F16 a resolver call needs no consumed input but a read tool still does", async run(w) {
		w.routes.mode = "native-document";
		const { attachmentId } = await w.select("text.pdf", await fixture("text"));
		const meta = (await w.send({ attachments: [attachmentId] })).attachments[0];
		const b = w.bind("main", "main", null, { consumed: false });
		const ready = await (await w.document(b, { attachmentId, grantId: meta.grantId, originalSha256: meta.sha256, mode: "native-document" })).json() as { status: string };
		assert.equal(ready.status, "ready");
		assert.equal((await w.read(b, { attachmentId, view: "text" })).response.status, 403);
	} },
	{ name: "F16 the page mode reselection returns images with a continuation", async run(w) {
		w.routes.mode = "native-document";
		const { attachmentId } = await w.select("all.pdf", await fixture("all"));
		const meta = (await w.send({ attachments: [attachmentId] })).attachments[0];
		const pages = await (await w.document(w.bind(), { attachmentId, grantId: meta.grantId, originalSha256: meta.sha256, mode: "pages" })).json() as { status: string; content: { type: string }[]; coverage: { totalPages: number; pages: unknown[] }; nextCursor?: string };
		assert.equal(pages.status, "ready");
		assert.equal(pages.content.filter(item => item.type === "image").length, 2);
		assert.equal(pages.coverage.pages.length, 2);
		assert.ok(pages.nextCursor);
		assert.equal(pages.content.some(item => item.type === "document"), false);
	} },
	{ name: "F16 dispatch gives the engine verified bytes for the admitted grant only", async run(w) {
		w.routes.mode = "native-document";
		const bytes = await fixture("text");
		const { attachmentId } = await w.select("text.pdf", bytes);
		const accepted = await w.send({ attachments: [attachmentId] });
		const input = w.service.dispatchDocuments("main", accepted.attachments);
		assert.equal(input.documents[0].data, Buffer.from(bytes).toString("base64"));
		assert.deepEqual(input.attachments, accepted.attachments);
		assert.throws(() => w.service.dispatchDocuments("main", [{ ...accepted.attachments[0], grantId: crypto.randomUUID() }]), (e: Error & { code?: string }) => e.code === "attachment_reference_unavailable");
	} },
	{ name: "Q03 a text PDF keeps native text and page coverage", async run(w) {
		const { attachmentId } = await w.select("text.pdf", await fixture("text"));
		await w.send({ attachments: [attachmentId] });
		const read = await (await w.read(w.bind(), { attachmentId, view: "text" })).response.json() as Read;
		assert.ok(read.coverage.pages.every(page => page.representation === "native-text"));
		assert.match(read.content[0]?.text ?? "", /NATIVE ORCHID 742/);
	} },
];
