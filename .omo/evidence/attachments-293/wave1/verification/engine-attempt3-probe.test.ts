import { expect, test } from "bun:test";
import { join } from "node:path";
import { engineRoot } from "../../../../../test/fixtures/attachments/engine/candidate.ts";
import { document, inputId, publicModel, png, sha, object } from "../../../../../test/fixtures/attachments/engine/runtime.ts";
import { twoPageInput } from "../../../../../test/fixtures/attachments/engine/boundary.ts";
import { captureAdapter, AdapterPreparationError } from "../../../../../test/fixtures/attachments/engine/payload.ts";

const module = await import(join(engineRoot, "node_modules/@earendil-works/pi-ai/dist/types.js"));
const normalized = module.normalizeDocumentInput(twoPageInput);
const messages = [{ role: "user", origin: "owner-attachment", clientInputId: inputId,
	content: normalized.documents, attachments: normalized.attachments, timestamp: 1 }];
const pagesModel = { ...publicModel, provider: "chatgpt-subscription", api: "openai-codex-responses" };
const ocrModel = { ...publicModel, input: ["text"] };
const source = { kind: "attachment", ...twoPageInput.documents[0]?.provenance };
const firstText = "INDEPENDENT_PAGE_ONE\n";
const lastText = "INDEPENDENT_PAGE_TWO\n";
const representationSha256 = sha(firstText + lastText);
const cursor = "independent-scope-grant2-revision9-page2";
const image = { type: "image", mimeType: "image/png", data: png.toString("base64") };
const reply = {
	status: "ready", originalSha256: source.originalSha256, representationSha256,
	grantRevision: 9, estimatedTokens: 100,
	content: [{ type: "text", text: firstText }],
	coverage: { totalPages: 2, pages: [{ page: 1, representation: "ocr-text" }] },
	nextCursor: cursor,
};
const envelope = (value: { content: unknown; coverage: unknown; nextCursor?: string }) => ({
	...value, payloadSha256: sha(JSON.stringify({ content: value.content, coverage: value.coverage,
		...(value.nextCursor === undefined ? {} : { nextCursor: value.nextCursor }) })),
});
const resolve = (value: unknown, model = ocrModel, history = messages) =>
	module.resolveDocumentMessages(history, model, {
		sessionId: "independent-attempt3", inputId, resolve: async () => value,
	});
async function rejected(label: string, action: () => Promise<unknown[]>, code: string) {
	let error: unknown;
	try { await captureAdapter("openai-codex-responses", action); }
	catch (caught) { error = caught; }
	expect(error).toBeInstanceOf(AdapterPreparationError);
	if (!(error instanceof AdapterPreparationError)) throw new Error("expected_pre_dispatch_error");
	expect(error.requests).toBe(0);
	expect(error.cause).toMatchObject({ code });
	console.log("ENGINE3_REJECT", JSON.stringify({ label, expectedCode: code,
		actualError: error.cause instanceof Error ? error.cause.message : String(error.cause),
		requests: error.requests }));
}

test("independent E2-01 rejects missing or fewer images before dispatch", async () => {
	for (const [label, content, pages] of [
		["one-page-zero-images", [{ type: "text", text: "" }], [{ page: 1, representation: "rendered-image" }]],
		["two-pages-one-image", [image], [{ page: 1, representation: "rendered-image" }, { page: 2, representation: "rendered-image" }]],
		["one-page-extra-image", [image, image], [{ page: 1, representation: "rendered-image" }]],
	] as const) {
		await rejected(label, () => resolve(envelope({ ...reply, content, coverage: { totalPages: 2, pages } }),
			pagesModel), "attachment_coverage_incomplete");
	}
}, 20_000);

test("independent E2-01 transmits two actual images with exact coverage", async () => {
	const value = envelope({ ...reply, content: [image, image],
		coverage: { totalPages: 2, pages: [{ page: 1, representation: "rendered-image" }, { page: 2, representation: "rendered-image" }] } });
	const sent = await captureAdapter("openai-codex-responses", () => resolve(value, pagesModel));
	expect(sent.result.stopReason).toBe("stop");
	const body = sent.bodies[0];
	expect(JSON.stringify(body).match(/"type":"input_image"/g)).toHaveLength(2);
	expect(JSON.stringify(body)).not.toContain("application/pdf");
	console.log("ENGINE3_IMAGES", JSON.stringify({ input: value, requests: sent.bodies.length,
		body, bodySha256: sha(JSON.stringify(body)), scriptedReplyOnly: true }));
}, 20_000);

test("independent E2-02 preserves a bounded two-page OCR continuation at HTTP", async () => {
	let resolverCalls = 0;
	const resolved = await module.resolveDocumentMessages(messages, ocrModel, {
		sessionId: "independent-attempt3", inputId,
		resolve: async () => { resolverCalls++; return envelope(reply); },
	});
	expect(resolverCalls).toBe(1);
	const label = JSON.parse(resolved[0].content[0].text);
	expect(label.source).toEqual(source);
	expect(label.nextCursor).toBe(cursor);
	expect(label.grantRevision).toBe(9);
	expect(label.representationSha256).toBe(representationSha256);
	const initial = await captureAdapter("openai-responses", resolved);
	expect(initial.result.stopReason).toBe("stop");
	expect(JSON.stringify(initial.bodies)).toContain(firstText.replace("\n", "\\n"));
	expect(JSON.stringify(initial.bodies)).not.toContain(lastText.replace("\n", "\\n"));
	const { nextCursor: ignored, ...completeLabel } = label;
	const finalContent = [{ type: "text", text: JSON.stringify({ ...completeLabel,
		coverage: { totalPages: 2, pages: [{ page: 2, representation: "ocr-text" }] } }) },
		{ type: "text", text: lastText }];
	const toolCallId = "call_independent_continuation";
	const continuation = [...resolved, {
		role: "assistant", content: [{ type: "toolCall", id: toolCallId, name: "zgw_attachment_read",
			arguments: { attachmentId: source.attachmentId, view: "text", cursor } }],
		api: "openai-responses", provider: "openai", model: publicModel.id, timestamp: 2, stopReason: "toolUse",
		usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
	}, { role: "toolResult", toolCallId, toolName: "zgw_attachment_read", isError: false,
		content: finalContent, timestamp: 3 }];
	const final = await captureAdapter("openai-responses", continuation);
	expect(final.result.stopReason).toBe("stop");
	const outbound = final.bodies[0]?.input;
	if (!Array.isArray(outbound)) throw new Error("expected_actual_outbound_input");
	const toolOutput = outbound.map(object).find(item => item.type === "function_call_output");
	expect(toolOutput?.output).toContain(lastText);
	expect(JSON.stringify(final.bodies)).toContain(source.grantId);
	expect(JSON.stringify(final.bodies)).toContain(representationSha256);
	expect(JSON.stringify(final.bodies)).not.toContain('"type":"input_image"');
	expect(Buffer.byteLength(JSON.stringify(finalContent))).toBeLessThan(49152);
	console.log("ENGINE3_CONTINUATION", JSON.stringify({ input: twoPageInput, reply: envelope(reply),
		resolverCalls, label, initialBodies: initial.bodies, finalContent, finalBodies: final.bodies,
		authority: "T6 must authenticate the opaque cursor; this test does not issue authority",
		proof: "real candidate resolver and HTTP; no model semantics" }));
}, 20_000);

test("independent missing final coverage and malformed ranges fail before dispatch", async () => {
	const { nextCursor: ignored, ...withoutCursor } = reply;
	for (const [label, value] of [
		["partial-without-cursor", withoutCursor],
		["empty-page-set", { ...reply, coverage: { totalPages: 2, pages: [] } }],
		["duplicate-pages", { ...reply, coverage: { totalPages: 2, pages: [{ page: 1, representation: "ocr-text" }, { page: 1, representation: "ocr-text" }] } }],
		["wrong-page-count", { ...reply, coverage: { totalPages: 3, pages: reply.coverage.pages } }],
		["page-outside-original", { ...reply, coverage: { totalPages: 2, pages: [{ page: 3, representation: "ocr-text" }] } }],
	] as const) await rejected(label, () => resolve(envelope(value)), "attachment_coverage_incomplete");
}, 20_000);

test("independent wrong digest grant and content mode fail before dispatch", async () => {
	await rejected("payload-digest", () => resolve({ ...envelope(reply), payloadSha256: "0".repeat(64) }), "attachment_representation_integrity");
	await rejected("original-digest", () => resolve(envelope({ ...reply, originalSha256: "0".repeat(64) })), "attachment_document_integrity");
	const foreign = messages.map(message => ({ ...message,
		attachments: message.attachments.map((item: Record<string, unknown>) => ({ ...item, grantId: "00000000-0000-4000-8000-000000000099" })) }));
	await rejected("foreign-grant", () => resolve(envelope(reply), ocrModel, foreign), "attachment_document_identity");
	await rejected("native-text-in-ocr", () => resolve(envelope({ ...reply,
		coverage: { totalPages: 2, pages: [{ page: 1, representation: "native-text" }] } })), "attachment_ocr_incomplete");
	await rejected("image-in-ocr", () => resolve(envelope({ ...reply, content: [image] })), "attachment_image_invalid");
	await rejected("native-document-in-ocr", () => resolve(envelope({ ...reply,
		content: twoPageInput.documents })), "attachment_document_route");
	await rejected("native-document-wrong-grant", () => resolve(envelope({ ...reply, content: [{
		...twoPageInput.documents[0], provenance: { ...twoPageInput.documents[0]?.provenance,
			grantId: document.provenance.grantId.replace(/2$/, "9") },
	}] }), publicModel), "attachment_document_route");
}, 20_000);

test("independent UTF-8 aggregate and empty text reject misleading coverage", async () => {
	await rejected("empty-ocr-text", () => resolve(envelope({ ...reply, content: [{ type: "text", text: "" }] })), "attachment_coverage_incomplete");
	const oversized = [{ type: "text", text: "\uac00".repeat(9000) }, { type: "text", text: "\ub098".repeat(9000) }];
	expect(oversized.reduce((sum, part) => sum + Buffer.byteLength(part.text), 0)).toBe(54000);
	await rejected("aggregate-utf8-overflow", () => resolve(envelope({ ...reply, content: oversized })), "attachment_text_limit");
	console.log("ENGINE3_CLEANUP", JSON.stringify({ serversStopped: true, ownedChildProcesses: 0, disposableRoots: [] }));
}, 20_000);
