import { expect, test } from "bun:test";
import { join } from "node:path";
import { engineRoot } from "./candidate-ready.ts";
import { captureAdapter, AdapterPreparationError } from "./payload.ts";
import { document, attachment, inputId, object, publicModel, representation } from "./runtime.ts";
import { envelope, firstChunk, history, nextCursor, preparedPages, preparedSha256, originalSha256 } from "./boundary.ts";

const types = join(process.env.ATTACHMENT_ENGINE_ROOT ?? engineRoot, "node_modules/@earendil-works/pi-ai/dist/types.js");
test("E2 missing rendered images fail before actual subscription HTTP dispatch", async () => {
	const module = await import(types);
	const normalized = module.normalizeDocumentInput({ clientInputId: inputId, documents: [document], attachments: [attachment] });
	const messages = [{ role: "user", origin: "owner-attachment", clientInputId: inputId,
		content: normalized.documents, attachments: normalized.attachments, timestamp: 1 }];
	const reply = envelope({ ...representation("pages"), content: [{ type: "text", text: "" }] });
	let failure: unknown;
	try {
		await captureAdapter("openai-codex-responses", () => module.resolveDocumentMessages(messages,
			{ ...publicModel, provider: "chatgpt-subscription", api: "openai-codex-responses" },
			{ sessionId: "boundary-fixture", inputId, resolve: async () => reply }));
	} catch (error) { failure = error; }
	expect(failure).toBeInstanceOf(AdapterPreparationError);
	if (!(failure instanceof AdapterPreparationError)) throw new Error("expected_pre_dispatch_failure");
	expect(failure.cause).toMatchObject({ code: "attachment_coverage_incomplete" });
	expect(failure.requests).toBe(0);
}, 20_000);

test("E2 bounded multi-page OCR preserves cursor and subsequent text-only tool delivery", async () => {
	const module = await import(types);
	const normalizedHistory = history(module);
	let calls = 0;
	const resolved = await module.resolveDocumentMessages(normalizedHistory, { ...publicModel, input: ["text"] },
		{ sessionId: "boundary-fixture", inputId, resolve: async () => { calls++; return envelope(firstChunk); } });
	expect(calls).toBe(1); // No automatic unbounded cursor collection.
	const coverage = JSON.parse(resolved[0].content[0].text);
	expect(coverage.nextCursor).toBe(nextCursor);
	expect(coverage.source).toEqual({ kind: "attachment", ...document.provenance, originalSha256 });
	expect(coverage.representationSha256).toBe(preparedSha256);
	expect(coverage.coverage.pages).toEqual([{ page: 1, representation: "ocr-text" }]);
	expect(Buffer.byteLength(JSON.stringify(firstChunk.content))).toBeLessThan(49152);
	const initial = await captureAdapter("openai-responses", resolved);
	expect(initial.result.stopReason).toBe("stop");
	expect(initial.bodies[0]?.input).toMatchObject([{ role: "user", content: [
		{ type: "input_text" }, { type: "input_text", text: preparedPages[0] },
	] }]);
	expect(JSON.stringify(initial.bodies)).not.toContain(JSON.stringify(preparedPages[1]));

	// The trusted reader owns cursor authorization. This fixture supplies its exact
	// grant/digest-bound reply, not a second HMAC implementation or T6 authorization proof.
	const continuation = { attachmentId: document.provenance.attachmentId, originalSha256,
		representationSha256: preparedSha256, view: "text",
		coverage: { totalPages: 2, pages: [{ page: 2, representation: "ocr-text" }] },
		content: [{ type: "text", text: preparedPages[1] }], truncated: false };
	const resultContent = [{ type: "text", text: JSON.stringify({
		...coverage, coverage: continuation.coverage, nextCursor: undefined,
	}) }, ...continuation.content];
	const toolCallId = "call_bounded_continuation";
	const messages = [...resolved, { role: "assistant", content: [{ type: "toolCall", id: toolCallId,
		name: "zgw_attachment_read", arguments: { attachmentId: continuation.attachmentId, view: "text", cursor: coverage.nextCursor } }],
		api: "openai-responses", provider: "openai", model: publicModel.id, stopReason: "toolUse", timestamp: 2,
		usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } },
		{ role: "toolResult", toolCallId, toolName: "zgw_attachment_read", content: resultContent,
			isError: false, timestamp: 3 }];
	const subsequent = await captureAdapter("openai-responses", messages);
	expect(subsequent.result.stopReason).toBe("stop");
	const body = subsequent.bodies[0];
	if (!body || !Array.isArray(body.input)) throw new Error("captured_input_missing");
	const output = body.input.map(object).find(item => item.type === "function_call_output");
	expect(output).toBeDefined();
	expect(output?.output).toContain(preparedPages[1]);
	expect(output?.output).toContain(document.provenance.grantId);
	expect(output?.output).toContain(preparedSha256);
	expect(Buffer.byteLength(JSON.stringify(resultContent))).toBeLessThan(49152);
	expect(JSON.stringify(subsequent.bodies)).not.toContain('"type":"input_image"');
	console.log("T5_E2_CONTINUATION", JSON.stringify({ resolverCalls: calls, coverage,
		continuation, proof: "actual candidate HTTP adapter; reader authorization remains T6-owned" }));
}, 20_000);

test("E2 partial OCR without continuation and invalid modes or digests remain rejected", async () => {
	const module = await import(types);
	const { nextCursor: _, ...withoutCursor } = firstChunk;
	for (const [reply, error] of [
		[envelope(withoutCursor), "attachment_coverage_incomplete"],
		[envelope({ ...firstChunk, coverage: { totalPages: 2, pages: [{ page: 1, representation: "native-text" }] } }), "attachment_ocr_incomplete"],
		[{ ...envelope(firstChunk), payloadSha256: "0".repeat(64) }, "attachment_representation_integrity"],
		[envelope({ ...firstChunk, content: [{ type: "text", text: "가".repeat(17000) }] }), "attachment_text_limit"],
	] as const) {
		await expect(module.resolveDocumentMessages(history(module), { ...publicModel, input: ["text"] },
			{ sessionId: "boundary-fixture", inputId, resolve: async () => reply })).rejects.toThrow(error);
	}
});
