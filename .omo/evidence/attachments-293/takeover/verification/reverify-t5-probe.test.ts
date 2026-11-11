// Scratch verifier probe: observes V5-01 boundaries the producer's tests do not name.
import { test } from "bun:test";
import { join } from "node:path";
import { engineRoot } from "../../../../../test/fixtures/attachments/engine/candidate.ts";
import { inputId, publicModel, png, sha } from "../../../../../test/fixtures/attachments/engine/runtime.ts";
import { twoPageInput } from "../../../../../test/fixtures/attachments/engine/boundary.ts";
import { captureAdapter, AdapterPreparationError } from "../../../../../test/fixtures/attachments/engine/payload.ts";

const ai = await import(join(engineRoot, "node_modules/@earendil-works/pi-ai/dist/types.js"));
const normalized = ai.normalizeDocumentInput(twoPageInput);
const messages = [{ role: "user", origin: "owner-attachment", clientInputId: inputId,
	content: normalized.documents, attachments: normalized.attachments, timestamp: 1 }];
const ocrModel = { ...publicModel, input: ["text"] };
const pagesModel = { ...publicModel, provider: "chatgpt-subscription", api: "openai-codex-responses" };
const source = twoPageInput.documents[0]?.provenance;
type Page = { page: number; representation: string };
const reply = (content: unknown[], pages: Page[], nextCursor?: string) => {
	const coverage = { totalPages: 2, pages };
	const cursor = nextCursor === undefined ? {} : { nextCursor };
	return { status: "ready", originalSha256: source?.originalSha256, representationSha256: sha("r"),
		grantRevision: 9, estimatedTokens: 100, content, coverage, ...cursor,
		payloadSha256: sha(JSON.stringify({ content, coverage, ...cursor })) };
};
const text = (value: string) => ({ type: "text", text: value });
const image = { type: "image", mimeType: "image/png", data: png.toString("base64") };

async function observe(label: string, value: unknown, model: unknown, api: "openai-responses" | "openai-codex-responses") {
	let seen: Record<string, unknown>;
	try {
		const sent = await captureAdapter(api, () => ai.resolveDocumentMessages(messages, model, {
			sessionId: "reverify-t5", inputId, resolve: async () => value }));
		seen = { accepted: true, requests: sent.bodies.length };
	} catch (caught) {
		if (!(caught instanceof AdapterPreparationError)) throw caught;
		seen = { accepted: false, requests: caught.requests, code: (caught.cause as { code?: string }).code };
	}
	console.log("REVERIFY_T5_OBSERVED", JSON.stringify({ label, ...seen }));
}

test("reverify-t5 whitespace boundaries", async () => {
	const ocr = (page: number) => ({ page, representation: "ocr-text" });
	await observe("nbsp-only-ocr", reply([text("\u00a0\u3000")], [ocr(1)], "c"), ocrModel, "openai-responses");
	await observe("zero-width-only-ocr", reply([text("\u200b\u200b")], [ocr(1)], "c"), ocrModel, "openai-responses");
	await observe("one-blank-of-two-ocr-pages", reply([text("  "), text("REAL")], [ocr(1), ocr(2)]), ocrModel, "openai-responses");
	await observe("whitespace-ocr-beside-verified-blank", reply([text(" ")], [ocr(1), { page: 2, representation: "verified-blank" }]), ocrModel, "openai-responses");
	await observe("whitespace-native-text-with-rendered-page", reply([text(" "), image],
		[{ page: 1, representation: "native-text" }, { page: 2, representation: "rendered-image" }]), pagesModel, "openai-codex-responses");
	await observe("real-native-text-with-rendered-page", reply([text("REAL"), image],
		[{ page: 1, representation: "native-text" }, { page: 2, representation: "rendered-image" }]), pagesModel, "openai-codex-responses");
	await observe("verified-blank-only-empty", reply([text("")], [{ page: 1, representation: "verified-blank" }], "c"), ocrModel, "openai-responses");
}, 30_000);
