import { expect, test } from "bun:test";
import "../fixtures/attachments/engine/boundary-contracts.ts";
import { join } from "node:path";
import { candidateRoot } from "../fixtures/attachments/engine/candidate.ts";
import { withNativeEngine, document as runtimeDocument, attachment, inputId, representation, sha, publicModel } from "../fixtures/attachments/engine/runtime.ts";
import { AdapterPreparationError, captureAdapter } from "../fixtures/attachments/engine/payload.ts";
import { envelope, firstChunk, history } from "../fixtures/attachments/engine/boundary.ts";

const engine = process.env.ATTACHMENT_ENGINE_ROOT ?? join(candidateRoot, "omo", "5.1.51-zgw.4");
const modules = join(engine, "node_modules");
const native = join(modules, "@code-yeongyu/senpi/dist");
const ai = join(modules, "@earendil-works/pi-ai/dist");
const pdf = Buffer.from("%PDF-1.4\nT5 synthetic transport fixture\n%%EOF\n");
const digest = new Bun.CryptoHasher("sha256").update(pdf).digest("hex");
const attachmentId = "00000000-0000-4000-8000-000000000001";
const grantId = "00000000-0000-4000-8000-000000000002";
const document = {
	type: "document", mimeType: "application/pdf", name: "fixture.pdf", data: pdf.toString("base64"),
	provenance: { attachmentId, grantId, originalSha256: digest },
};
const model = {
	id: "fixture-vision", provider: "openai", api: "openai-responses", input: ["text", "image"],
	contextWindow: 200000, maxTokens: 1024, reasoning: false,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
};

test("document RPC rejects a PDF with forged MIME before native admission", async () => {
	// Given: the native validator and a syntactically valid existing prompt.
	const { rpcCommandPayloadError } = await import(`${native}/modes/rpc/rpc-input-validation.js`);
	const command = { type: "prompt", message: "", streamingBehavior: "steer",
		clientInputId: "00000000-0000-4000-8000-000000000003", sessionTitlePrompt: "",
		documents: [{ ...document, mimeType: "image/png" }],
		attachments: [{ id: attachmentId, grantId, name: document.name, format: "pdf",
			bytes: pdf.length, sha256: digest, readMode: "native-document", pageCount: 1 }] };
	// When: native RPC validates before any turn can start.
	const error = rpcCommandPayloadError(command);
	// Then: an unsupported document is refused, never silently ignored.
	expect(error).toBeDefined();
});

test("public Responses emits a native top-level file rather than a PDF image", async () => {
	// Given: actual candidate adapter and normalized document input.
	const { convertResponsesMessages } = await import(`${ai}/api/openai-responses-shared.js`);
	// When: native adapter builds the user payload.
	const payload = convertResponsesMessages(model, { messages: [
		{ role: "user", content: [document], timestamp: 1 },
	] }, new Set());
	// Then: inline bytes have the file schema, not image MIME.
	expect(payload[0].content[0]).toEqual({
		type: "input_file", filename: "fixture.pdf", file_data: `data:application/pdf;base64,${document.data}`,
	});
});

test("durable document identity contains references and rejects changed grants", async () => {
	const { normalizeDocumentInput } = await import(`${ai}/types.js`);
	const input = { clientInputId: inputId, documents: [runtimeDocument], attachments: [attachment] };
	const normalized = normalizeDocumentInput(input);
	expect(normalized.documents[0]).toEqual({ type: "document", mimeType: "application/pdf",
		name: "fixture.pdf", source: { kind: "attachment", ...runtimeDocument.provenance } });
	expect(JSON.stringify(normalized)).not.toContain(runtimeDocument.data);
	expect(() => normalizeDocumentInput({ ...input, attachments: [{ ...attachment, grantId: crypto.randomUUID() }] })).toThrow("attachment_document_identity");
});

test("request-boundary resolution reselects pages and OCR without putting PDF bytes in images", async () => {
	const { normalizeDocumentInput, resolveDocumentMessages, documentReadMode } = await import(`${ai}/types.js`);
	const normalized = normalizeDocumentInput({ clientInputId: inputId, documents: [runtimeDocument], attachments: [attachment] });
	const history = [{ role: "user", content: normalized.documents, attachments: normalized.attachments,
		origin: "owner-attachment", clientInputId: inputId, timestamp: 1 }];
	const before = JSON.stringify(history);
	for (const [provider, apiName, vision, expected] of [
		["openai", "openai-responses", true, "native-document"],
		["anthropic", "anthropic-messages", true, "native-document"],
		["chatgpt-subscription", "openai-codex-responses", true, "pages"],
		["anthropic-subscription", "anthropic-messages", true, "pages"],
		["openai", "openai-responses", false, "ocr"],
	] as const) {
		const selected = { ...publicModel, provider, api: apiName, input: vision ? ["text", "image"] : ["text"] };
		expect(documentReadMode(selected)).toBe(expected);
		const resolved = await resolveDocumentMessages(history, selected, {
			sessionId: "isolated-fixture-session", inputId, resolve: async (request: { mode: string }) => representation(request.mode),
		});
		const content = resolved[0].content;
		expect(content.some((block: { type: string }) => block.type === "document")).toBe(expected === "native-document");
		expect(content.some((block: { type: string }) => block.type === "image")).toBe(expected === "pages");
		expect(content.filter((block: { type: string }) => block.type === "image").every((block: { mimeType: string }) => block.mimeType.startsWith("image/"))).toBe(true);
	}
	expect(JSON.stringify(history)).toBe(before);
});

test("revoked and unavailable references are typed and never trigger an implicit host read", async () => {
	const { normalizeDocumentInput, resolveDocumentMessages } = await import(`${ai}/types.js`);
	const normalized = normalizeDocumentInput({ clientInputId: inputId, documents: [runtimeDocument], attachments: [attachment] });
	const history = [{ role: "user", content: normalized.documents, attachments: normalized.attachments,
		origin: "owner-attachment", clientInputId: inputId, timestamp: 1 }];
	const unavailable = await resolveDocumentMessages(history, publicModel, { sessionId: "fixture", inputId });
	expect(JSON.parse(unavailable[0].content[0].text).type).toBe("attachment_unavailable");
	const revoked = await resolveDocumentMessages(history, publicModel, { sessionId: "fixture", inputId,
		resolve: async () => ({ status: "attachment_revoked" }) });
	expect(JSON.parse(revoked[0].content[0].text).type).toBe("attachment_revoked");
	expect(JSON.stringify(revoked)).not.toContain(runtimeDocument.data);
});

test("document request budgets include serialized history and base64 before dispatch", async () => {
	const { assertDocumentRequestBudget, normalizeDocumentInput, resolveDocumentMessages } = await import(`${ai}/types.js`);
	const normalized = normalizeDocumentInput({ clientInputId: inputId, documents: [runtimeDocument], attachments: [attachment] });
	const history = [{ role: "user", content: normalized.documents, attachments: normalized.attachments,
		origin: "owner-attachment", clientInputId: inputId, timestamp: 1 }];
	const selected = { ...publicModel, provider: "anthropic-subscription" };
	expect(() => assertDocumentRequestBudget({ history: "x".repeat(24 * 1024 * 1024) }, selected, history)).toThrow("attachment_request_limit");
	const bad = representation("pages");
	const coverage = { totalPages: 2, pages: bad.coverage.pages };
	await expect(resolveDocumentMessages(history, selected, { sessionId: "fixture", inputId,
		resolve: async () => ({ ...bad, coverage, payloadSha256: sha(JSON.stringify({ content: bad.content, coverage })) }),
	})).rejects.toThrow("attachment_coverage_incomplete");
});

test("cold-seed replay preserves all reauthorized document page images beyond the old eight-image cap", async () => {
	const { replayHistoryImages } = await import(`${native}/core/extensions/builtin/anthropic-subscription/cold-seed-images.js`);
	const { appendSdkContentBlocks } = await import(`${native}/core/extensions/builtin/anthropic-subscription/content-blocks.js`);
	const page = representation("pages").content.find(block => block.type === "image");
	if (!page) throw new Error("fixture_image_missing");
	const source = { kind: "attachment", ...runtimeDocument.provenance };
	const history = Array.from({ length: 10 }, (_, index) => ({ role: "user", content: [{ ...page, documentSource: source }], timestamp: index }));
	const replacements = replayHistoryImages(history, (name: string) => name);
	const blocks: unknown[] = [];
	for (const [index, message] of history.entries()) appendSdkContentBlocks(blocks, replacements.get(index) ?? message.content);
	expect(blocks.filter(block => typeof block === "object" && block !== null && "type" in block && block.type === "image")).toHaveLength(10);
	expect(JSON.stringify(blocks)).not.toContain("omitted");
});

test("native managed RPC persists queued provenance across reopen, compaction, replay and revoke", async () => {
	await withNativeEngine(async fixture => {
		const protocol = await fixture.command("get_protocol_info");
		expect(protocol.capabilities).toContain("document_content_v1");
		await fixture.prompt("Initialize the synthetic fixture.");
		const queued = await fixture.command("steer", { message: "", clientInputId: inputId,
			documents: [runtimeDocument], attachments: [attachment] });
		expect(queued.disposition).toBe("queued");
		expect(fixture.transcript()).toContain('"documents"');
		expect(fixture.transcript()).not.toContain(runtimeDocument.data);
		await fixture.restart();
		await fixture.prompt("Consume the queued synthetic attachment.");
		expect(fixture.payloads.some(payload => JSON.stringify(payload).includes('"type":"input_file"'))).toBe(true);
		expect(fixture.transcript()).toContain(inputId);
		expect(fixture.transcript()).toContain('"origin":"owner-attachment"');
		expect(fixture.transcript()).not.toContain(runtimeDocument.data);
		const count = fixture.payloads.length;
		await fixture.command("steer", { message: "", clientInputId: inputId, documents: [runtimeDocument], attachments: [attachment] });
		expect(fixture.payloads).toHaveLength(count);
		await fixture.prompt("Synthetic bounded compaction input. ".repeat(256));
		await fixture.command("compact");
		await fixture.restart();
		await fixture.prompt("Read the same granted attachment after compaction.");
		expect(JSON.stringify(fixture.payloads.at(-1)).includes(runtimeDocument.data)).toBe(true);
		const replay = fixture.messages().find(value => typeof value === "object" && value !== null &&
			"origin" in value && value.origin === "owner-attachment");
		expect(replay).toBeDefined();
		await fixture.rotate(replay);
		await fixture.prompt("Read the reference in the replacement native session.");
		expect(JSON.stringify(fixture.payloads.at(-1)).includes(runtimeDocument.data)).toBe(true);
		expect(new Set(fixture.resolutions.map(value => value.sessionId)).size).toBe(2);
		fixture.revoke();
		await fixture.prompt("Check the revoked attachment.");
		expect(JSON.stringify(fixture.payloads.at(-1)).includes("attachment_revoked")).toBe(true);
		expect(JSON.stringify(fixture.payloads.at(-1)).includes(runtimeDocument.data)).toBe(false);
		expect(fixture.resolutions.some(value => value.originInputId === inputId)).toBe(true);
	});
}, 120_000);

test("real public HTTP adapters transmit PDF documents with the documented wire schema", async () => {
	const messages = [{ role: "user", content: [runtimeDocument], timestamp: 1 }];
	const anthropic = await captureAdapter("anthropic-messages", messages);
	expect(anthropic.result.stopReason).toBe("stop");
	expect(JSON.stringify(anthropic.bodies)).toContain('"media_type":"application/pdf"');
	expect(JSON.stringify(anthropic.bodies)).toContain('"type":"document"');
	expect(JSON.stringify(anthropic.bodies)).not.toContain('"type":"image"');
	const openai = await captureAdapter("openai-responses", messages);
	expect(openai.result.stopReason).toBe("stop");
	expect(JSON.stringify(openai.bodies)).toContain('"type":"input_file"');
	expect(JSON.stringify(openai.bodies)).not.toContain('"type":"input_image"');
}, 20_000);

test("actual subscription HTTP adapter receives page images and text-only HTTP receives OCR", async () => {
	const { normalizeDocumentInput, resolveDocumentMessages } = await import(`${ai}/types.js`);
	const normalized = normalizeDocumentInput({ clientInputId: inputId, documents: [runtimeDocument], attachments: [attachment] });
	const history = [{ role: "user", content: normalized.documents, attachments: normalized.attachments,
		origin: "owner-attachment", clientInputId: inputId, timestamp: 1 }];
	const boundary = { sessionId: "fixture", inputId, resolve: async (request: { mode: string }) => representation(request.mode) };
	const pages = await resolveDocumentMessages(history, { ...publicModel, provider: "chatgpt-subscription", api: "openai-codex-responses" }, boundary);
	const subscription = await captureAdapter("openai-codex-responses", pages);
	expect(subscription.result.stopReason).toBe("stop");
	expect(JSON.stringify(subscription.bodies)).toContain('"type":"input_image"');
	expect(JSON.stringify(subscription.bodies)).not.toContain("application/pdf");
	const text = await resolveDocumentMessages(history, { ...publicModel, input: ["text"] }, boundary);
	const ocr = await captureAdapter("openai-responses", text);
	expect(ocr.result.stopReason).toBe("stop");
	expect(JSON.stringify(ocr.bodies)).toContain("SYNTHETIC_OCR");
	expect(JSON.stringify(ocr.bodies)).not.toContain('"type":"input_image"');
}, 20_000);

test("an uncertain document HTTP failure is dispatched once despite configured retries", async () => {
	for (const apiName of ["openai-responses", "anthropic-messages"] as const) {
		const result = await captureAdapter(apiName, [{ role: "user", content: [runtimeDocument], timestamp: 1 }], true);
		expect(result.bodies).toHaveLength(1);
		expect(result.result.stopReason).toBe("error");
		expect(result.result.errorMessage.startsWith("senpi:no-turn-retry:")).toBe(true);
	}
}, 20_000);

test("actual Claude subscription adapter emits document pages through its SDK prompt boundary", async () => {
	await withNativeEngine(async () => {
		const { normalizeDocumentInput, resolveDocumentMessages } = await import(`${ai}/types.js`);
		const boundary = await import(`${native}/core/extensions/builtin/anthropic-subscription/sdk-boundary.js`);
		const { streamAnthropicSubscription } = await import(`${native}/core/extensions/builtin/anthropic-subscription/stream.js`);
		const normalized = normalizeDocumentInput({ clientInputId: inputId, documents: [runtimeDocument], attachments: [attachment] });
		const model = { ...publicModel, name: "Local SDK fixture", provider: "anthropic-subscription", api: "anthropic-messages" };
		const messages = await resolveDocumentMessages([{ role: "user", content: normalized.documents,
			attachments: normalized.attachments, origin: "owner-attachment", clientInputId: inputId, timestamp: 1 }],
			model, { sessionId: "fixture", inputId, resolve: async (request: { mode: string }) => representation(request.mode) });
		const prompts: unknown[] = [];
		let calls = 0, closed = 0;
		process.env.CLAUDE_CODE_EXECUTABLE = Bun.resolveSync("@anthropic-ai/claude-agent-sdk-darwin-arm64/claude", native);
		boundary.overrideSdkBoundary({ query(request: { prompt: AsyncIterable<unknown> }) {
			calls++;
			let queryClosed = false;
			return { close() { if (!queryClosed) { queryClosed = true; closed++; } }, async interrupt() {}, async *[Symbol.asyncIterator]() {
				for await (const prompt of request.prompt) prompts.push(prompt);
				yield { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "ACK" }],
					usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: "end_turn" } };
				yield { type: "result", subtype: "success", result: "ACK", is_error: false,
					session_id: ["synthetic", "sdk", "session"].join("-"), num_turns: 1, total_cost_usd: 0,
					usage: { input_tokens: 1, output_tokens: 1 } };
			} };
		} });
		try {
			const result = await streamAnthropicSubscription(model, { messages }, {
				cwd: process.cwd(), toolChoice: "none", streamKind: "auxiliary",
				env: { ANTHROPIC_API_KEY: "fixture-local-only" }, signal: AbortSignal.timeout(15_000),
			}).result();
			console.log("T5_CLAUDE_SDK_PROMPT", JSON.stringify({ prompts, calls, closed, stopReason: result.stopReason,
				error: result.errorMessage, proof: "SDK prompt boundary; provider replies scripted; no SDK HTTP or model semantics" }));
			expect(result.stopReason).toBe("stop");
			expect(calls).toBe(1);
			expect(closed).toBe(1);
			expect(JSON.stringify(prompts)).toContain('"type":"image"');
			expect(JSON.stringify(prompts)).not.toContain("application/pdf");
			expect(JSON.stringify(prompts)).not.toContain("omitted");
		} finally { boundary.resetSdkBoundary(); }
	});
}, 30_000);

test("reader representation digest is preserved separately from the delivery envelope digest", async () => {
	const { normalizeDocumentInput, resolveDocumentMessages } = await import(`${ai}/types.js`);
	const normalized = normalizeDocumentInput({ clientInputId: inputId, documents: [runtimeDocument], attachments: [attachment] });
	const prepared = representation("ocr");
	const readerDigest = sha("Page 1 OCR: SYNTHETIC_OCR");
	const result = await resolveDocumentMessages([{ role: "user", content: normalized.documents,
		attachments: normalized.attachments, origin: "owner-attachment", clientInputId: inputId, timestamp: 1 }],
		{ ...publicModel, input: ["text"] }, { sessionId: "fixture", inputId,
			resolve: async () => ({ ...prepared, representationSha256: readerDigest }) });
	expect(JSON.parse(result[0].content[0].text).representationSha256).toBe(readerDigest);
});

test("V5-01 whitespace-only text labelled as read is refused before any HTTP dispatch", async () => {
	const module = await import(`${ai}/types.js`);
	const messages = history(module);
	const routes = [
		{ api: "openai-responses" as const, model: { ...publicModel, input: ["text"] }, representation: "ocr-text" },
		{ api: "openai-codex-responses" as const, model: { ...publicModel, provider: "chatgpt-subscription", api: "openai-codex-responses" }, representation: "native-text" },
	];
	for (const route of routes) for (const text of [" \n\t ", "\u3000\u00a0\ufeff"]) {
		const reply = envelope({ ...firstChunk, content: [{ type: "text", text }],
			coverage: { totalPages: 2, pages: [{ page: 1, representation: route.representation }] } });
		let failure: unknown;
		try {
			await captureAdapter(route.api, () => module.resolveDocumentMessages(messages, route.model,
				{ sessionId: "v5-fixture", inputId, resolve: async () => reply }));
		} catch (error) { failure = error; }
		if (!(failure instanceof AdapterPreparationError)) throw new Error("expected_pre_dispatch_failure");
		expect(failure.cause).toMatchObject({ code: "attachment_coverage_incomplete" });
		expect(failure.requests).toBe(0);
	}
}, 20_000);

test("V5-01 a verified blank page and surrounding whitespace around real text still reach HTTP", async () => {
	const module = await import(`${ai}/types.js`);
	const messages = history(module);
	const model = { ...publicModel, input: ["text"] };
	const replies = [
		envelope({ ...firstChunk, content: [{ type: "text", text: " " }], coverage: { totalPages: 2, pages: [{ page: 1, representation: "verified-blank" }] } }),
		envelope({ ...firstChunk, content: [{ type: "text", text: "  V5_VISIBLE \n" }] }),
	];
	for (const reply of replies) {
		const sent = await captureAdapter("openai-responses", () => module.resolveDocumentMessages(messages, model,
			{ sessionId: "v5-fixture", inputId, resolve: async () => reply }));
		expect(sent.bodies).toHaveLength(1);
	}
}, 20_000);

test("a native document exceeding the context budget selects pages before any provider dispatch", async () => {
	const { normalizeDocumentInput, resolveDocumentMessages } = await import(`${ai}/types.js`);
	const normalized = normalizeDocumentInput({ clientInputId: inputId, documents: [runtimeDocument], attachments: [attachment] });
	const modes: string[] = [];
	const result = await resolveDocumentMessages([{ role: "user", content: normalized.documents,
		attachments: normalized.attachments, origin: "owner-attachment", clientInputId: inputId, timestamp: 1 }],
		publicModel, { sessionId: "fixture", inputId, resolve: async (request: { mode: string }) => {
			modes.push(request.mode);
			return { ...representation(request.mode), estimatedTokens: request.mode === "native-document" ? 500000 : 1000 };
		} });
	expect(modes).toEqual(["native-document", "pages"]);
	expect(result[0].content.some((block: { type: string }) => block.type === "image")).toBe(true);
	expect(result[0].content.some((block: { type: string }) => block.type === "document")).toBe(false);
});
