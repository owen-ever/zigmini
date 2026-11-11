import { expect } from "bun:test";
import { attachment, document, inputId, publicModel, representation } from "../fixtures/attachments/engine/runtime.ts";
import { envelope, firstChunk, history, nextCursor, type BoundaryModule } from "../fixtures/attachments/engine/boundary.ts";

export interface DocumentModule extends BoundaryModule {
	readonly checkedDocument: (input: unknown) => unknown;
	readonly documentReadMode: (model: unknown) => string;
	readonly assertDocumentRequestBudget: (payload: unknown, model: unknown, messages: unknown[]) => void;
}
const input = { clientInputId: inputId, documents: [document], attachments: [attachment] };
const ocrModel = { ...publicModel, input: ["text"] };
const pagesModel = { ...publicModel, provider: "chatgpt-subscription" };
const blankTexts = [" \n\t ", "\u3000\u00a0\ufeff"];
function resolveChunk(module: DocumentModule, model: unknown, text: string, pages: readonly { page: number; representation: string }[]) {
	return module.resolveDocumentMessages(history(module), model, { sessionId: "watcher", inputId, resolve: async () => envelope({
		...firstChunk, content: [{ type: "text", text }], coverage: { totalPages: 2, pages: [...pages] },
	}) });
}
const ocrPage = [{ page: 1, representation: "ocr-text" }];
export const GUARDS = [
	{ name: "grant_identity", run(module: DocumentModule) {
		expect(() => module.normalizeDocumentInput({ ...input, attachments: [{ ...attachment,
			grantId: "00000000-0000-4000-8000-000000000099" }] })).toThrow("attachment_document_identity");
	} },
	{ name: "sealed_digest", run(module: DocumentModule) {
		expect(() => module.checkedDocument({ ...document,
			provenance: { ...document.provenance, originalSha256: "0".repeat(64) } })).toThrow("attachment_document_integrity");
	} },
	{ name: "provider_capability", run(module: DocumentModule) {
		expect(module.documentReadMode({ ...publicModel, provider: "chatgpt-subscription" })).toBe("pages");
		expect(module.documentReadMode(publicModel)).toBe("native-document");
	} },
	{ name: "serialized_budget", run(module: DocumentModule) {
		expect(() => module.assertDocumentRequestBudget({ text: "x".repeat(24 * 1024 * 1024) },
			{ ...publicModel, provider: "anthropic-subscription" }, [{ role: "user", content: [document] }]))
			.toThrow("attachment_request_limit");
	} },
	{ name: "delivered_images", async run(module: DocumentModule) {
		const normalized = module.normalizeDocumentInput(input);
		await expect(module.resolveDocumentMessages([{ role: "user", origin: "owner-attachment",
			clientInputId: inputId, content: normalized.documents, attachments: normalized.attachments }],
			{ ...publicModel, provider: "chatgpt-subscription" }, { sessionId: "watcher", inputId,
				resolve: async () => envelope({ ...representation("pages"), content: [{ type: "text", text: "" }] }),
			})).rejects.toThrow("attachment_coverage_incomplete");
	} },
	{ name: "bounded_ocr", async run(module: DocumentModule) {
		const result = await module.resolveDocumentMessages(history(module), { ...publicModel, input: ["text"] },
			{ sessionId: "watcher", inputId, resolve: async () => envelope(firstChunk) });
		const label = result[0]?.content[0]?.text;
		if (!label) throw new Error("coverage_missing");
		expect(JSON.parse(label).nextCursor).toBe(nextCursor);
	} },
	{ name: "text_bytes", async run(module: DocumentModule) {
		await expect(module.resolveDocumentMessages(history(module), { ...publicModel, input: ["text"] },
			{ sessionId: "watcher", inputId, resolve: async () => envelope({
				...firstChunk, content: [{ type: "text", text: "가".repeat(17000) }],
			}) })).rejects.toThrow("attachment_text_limit");
	} },
	{ name: "visible_text", async run(module: DocumentModule) {
		for (const blank of blankTexts) {
			await expect(resolveChunk(module, ocrModel, blank, ocrPage)).rejects.toThrow("attachment_coverage_incomplete");
		}
		await expect(resolveChunk(module, ocrModel, " visible ", ocrPage)).resolves.toHaveLength(1);
		await expect(resolveChunk(module, ocrModel, " ", [{ page: 1, representation: "verified-blank" }])).resolves.toHaveLength(1);
	} },
	{ name: "text_page_kinds", async run(module: DocumentModule) {
		await expect(resolveChunk(module, pagesModel, " \n", [{ page: 1, representation: "native-text" }]))
			.rejects.toThrow("attachment_coverage_incomplete");
		await expect(resolveChunk(module, ocrModel, " \n", ocrPage)).rejects.toThrow("attachment_coverage_incomplete");
		await expect(resolveChunk(module, ocrModel, " \n", [{ page: 1, representation: "verified-blank" }, { page: 2, representation: "ocr-text" }]))
			.rejects.toThrow("attachment_coverage_incomplete");
	} },
] as const;
