import { join } from "node:path";
import { engineRoot } from "../../../../../test/fixtures/attachments/engine/candidate.ts";
import { document, attachment, inputId, publicModel, sha } from "../../../../../test/fixtures/attachments/engine/runtime.ts";

// A separate two-page synthetic PDF identity removes the original probe's
// one-page metadata mismatch. This tests engine continuation, not PDF parsing.
const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n" +
	"2 0 obj<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>endobj\n" +
	"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\n" +
	"4 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\n" +
	"trailer<</Root 1 0 R>>\n%%EOF\n");
const originalSha256 = sha(pdf);
const input = { clientInputId: inputId,
	documents: [{ ...document, data: pdf.toString("base64"), provenance: { ...document.provenance, originalSha256 } }],
	attachments: [{ ...attachment, bytes: pdf.length, sha256: originalSha256, pageCount: 2, readMode: "ocr" }] };
const module = await import(join(engineRoot, "node_modules/@earendil-works/pi-ai/dist/types.js"));
const normalized = module.normalizeDocumentInput(input);
const content = [{ type: "text", text: "SYNTHETIC_PAGE_ONE\n" }];
const coverage = { totalPages: 2, pages: [{ page: 1, representation: "ocr-text" }] };
const nextCursor = "opaque-grant-bound-page-two";
const reply = { status: "ready", originalSha256, representationSha256: sha("SYNTHETIC_PAGE_ONE\nSYNTHETIC_PAGE_TWO\n"),
	payloadSha256: sha(JSON.stringify({ content, coverage, nextCursor })), grantRevision: 1,
	estimatedTokens: 1000, content, coverage, nextCursor };
try {
	const output = await module.resolveDocumentMessages([{ role: "user", origin: "owner-attachment", clientInputId: inputId,
		content: normalized.documents, attachments: normalized.attachments, timestamp: 1 }],
		{ ...publicModel, input: ["text"] }, { sessionId: "independent-two-page", inputId, resolve: async () => reply });
	console.log("ENGINE_CONTINUATION", JSON.stringify({ input, reply, output, accepted: true }));
} catch (error) {
	if (!(error instanceof Error)) throw error;
	console.log("ENGINE_CONTINUATION", JSON.stringify({ input, reply, accepted: false, error: error.message }));
	process.exitCode = 1;
}
