import { attachment, document, inputId, sha } from "./runtime.ts";

// The original and metadata both describe two pages, as in the independent E2 reproducer.
const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n" +
	"2 0 obj<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>endobj\n" +
	"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\n" +
	"4 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\n" +
	"trailer<</Root 1 0 R>>\n%%EOF\n");
export const originalSha256 = sha(pdf);
export const twoPageInput = { clientInputId: inputId,
	documents: [{ ...document, data: pdf.toString("base64"), provenance: { ...document.provenance, originalSha256 } }],
	attachments: [{ ...attachment, bytes: pdf.length, sha256: originalSha256, pageCount: 2, readMode: "ocr" }] };
export const preparedPages = ["PAGE_ONE\n" + "가".repeat(10000), "PAGE_TWO\n" + "나".repeat(10000)];
export const preparedSha256 = sha(preparedPages.join(""));
export const nextCursor = "opaque-grant-bound-page-two";
export const firstChunk = {
	status: "ready", originalSha256, representationSha256: preparedSha256, grantRevision: 1, estimatedTokens: 11000,
	content: [{ type: "text", text: preparedPages[0] ?? "" }],
	coverage: { totalPages: 2, pages: [{ page: 1, representation: "ocr-text" }] }, nextCursor,
};
export function envelope<T extends { content: unknown; coverage: unknown; nextCursor?: string }>(value: T) {
	return { ...value, payloadSha256: sha(JSON.stringify({ content: value.content, coverage: value.coverage,
		...(value.nextCursor === undefined ? {} : { nextCursor: value.nextCursor }) })) };
}
export interface BoundaryModule {
	normalizeDocumentInput(input: unknown): { documents: unknown[]; attachments: unknown[] };
	resolveDocumentMessages(messages: unknown[], model: unknown, boundary: {
		sessionId: string; inputId: string; resolve: (request: unknown) => Promise<unknown>;
	}): Promise<{ content: { type: string; text?: string; documentSource?: unknown }[] }[]>;
}
export function history(module: BoundaryModule) {
	const normalized = module.normalizeDocumentInput(twoPageInput);
	return [{ role: "user", origin: "owner-attachment", clientInputId: inputId,
		content: normalized.documents, attachments: normalized.attachments, timestamp: 1 }];
}
