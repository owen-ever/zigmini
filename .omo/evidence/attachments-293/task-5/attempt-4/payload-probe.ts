import { strict as assert } from "node:assert";
import { join } from "node:path";
import { engineRoot } from "../../../../../test/fixtures/attachments/engine/candidate.ts";
import { captureAdapter, AdapterPreparationError } from "../../../../../test/fixtures/attachments/engine/payload.ts";
import { envelope, history, originalSha256 } from "../../../../../test/fixtures/attachments/engine/boundary.ts";
import { document, inputId, png, publicModel, sha } from "../../../../../test/fixtures/attachments/engine/runtime.ts";

// New, bounded capture inputs: two declared image pages with one/two actual blocks,
// then two short OCR pages. The earlier successful large-text run is not repeated.
const module = await import(join(engineRoot, "node_modules/@earendil-works/pi-ai/dist/types.js"));
const messages = history(module);
const pageModel = { ...publicModel, provider: "chatgpt-subscription", api: "openai-codex-responses" };
const coverage = { totalPages: 2, pages: [
	{ page: 1, representation: "rendered-image" }, { page: 2, representation: "rendered-image" },
] };
const image = { type: "image", mimeType: "image/png", data: png.toString("base64") };
const base = { status: "ready", originalSha256, representationSha256: sha("synthetic-two-page-images"),
	grantRevision: 1, estimatedTokens: 1000, coverage };
const resolve = (reply: unknown, model: unknown) => module.resolveDocumentMessages(messages, model,
	{ sessionId: "attempt-four-payload", inputId, resolve: async () => reply });
await assert.rejects(() => captureAdapter("openai-codex-responses",
	() => resolve(envelope({ ...base, content: [image] }), pageModel)), error =>
	error instanceof AdapterPreparationError && error.requests === 0 &&
	error.cause instanceof Error && error.cause.message === "attachment_coverage_incomplete");
const completePages = await captureAdapter("openai-codex-responses",
	() => resolve(envelope({ ...base, content: [image, image] }), pageModel));
assert.equal(completePages.result.stopReason, "stop");
assert.equal(JSON.stringify(completePages.bodies).match(/"type":"input_image"/g)?.length, 2);

const firstText = "SYNTHETIC_PAGE_ONE\n";
const secondText = "SYNTHETIC_PAGE_TWO\n";
const representationSha256 = sha(firstText + secondText);
const nextCursor = "opaque-bound-to-fixture-grant-two";
const first = envelope({ ...base, representationSha256, content: [{ type: "text", text: firstText }],
	coverage: { totalPages: 2, pages: [{ page: 1, representation: "ocr-text" }] }, nextCursor });
let reads = 0;
const resolved = await module.resolveDocumentMessages(messages, { ...publicModel, input: ["text"] },
	{ sessionId: "attempt-four-payload", inputId, resolve: async () => { reads++; return first; } });
assert.equal(reads, 1);
const label = JSON.parse(resolved[0].content[0].text);
assert.equal(label.nextCursor, nextCursor);
assert.equal(label.source.grantId, document.provenance.grantId);
assert.equal(label.source.originalSha256, originalSha256);
assert.equal(label.representationSha256, representationSha256);
const firstDelivery = await captureAdapter("openai-responses", resolved);
assert.equal(firstDelivery.result.stopReason, "stop");
assert.equal(JSON.stringify(firstDelivery.bodies).includes(secondText.trim()), false);

// Reader authorization is outside T5. Feed the exact scoped text-only tool reply
// to the real candidate adapter, not an invented managed-call implementation.
const toolCallId = "call_attempt_four_continuation";
const finalLabel = { ...label, nextCursor: undefined,
	coverage: { totalPages: 2, pages: [{ page: 2, representation: "ocr-text" }] } };
const continuation = { role: "toolResult", toolCallId, toolName: "zgw_attachment_read", isError: false, timestamp: 3,
	content: [{ type: "text", text: JSON.stringify(finalLabel) }, { type: "text", text: secondText }] };
const secondDelivery = await captureAdapter("openai-responses", [...resolved,
	{ role: "assistant", api: "openai-responses", provider: "openai", model: publicModel.id, timestamp: 2,
		stopReason: "toolUse", content: [{ type: "toolCall", id: toolCallId, name: "zgw_attachment_read",
			arguments: { attachmentId: document.provenance.attachmentId, view: "text", cursor: label.nextCursor } }],
		usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } }, continuation]);
assert.equal(secondDelivery.result.stopReason, "stop");
assert.equal(JSON.stringify(secondDelivery.bodies).includes(secondText.trim()), true);
assert.equal(JSON.stringify(secondDelivery.bodies).includes(document.provenance.grantId), true);
assert.equal(JSON.stringify(secondDelivery.bodies).includes('"type":"input_image"'), false);
console.log("T5_E2_CAPTURE", JSON.stringify({ reads, first, finalLabel, continuation,
	missingOneOfTwoImagesRejectedBeforeDispatch: true, actualCompleteImageBlocks: 2,
	configuredProviderCalls: 0, proof: "actual candidate adapters; T6 cursor authorization not exercised" }));
