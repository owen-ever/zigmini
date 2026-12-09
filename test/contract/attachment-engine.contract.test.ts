import { expect, test } from "bun:test";
import "../fixtures/attachments/engine/boundary-contracts.ts";
import { join } from "node:path";
import { secondOwnerExtensions } from "../fixtures/attachments/engine/resolver-paths.ts";
import { candidateRoot } from "../fixtures/attachments/engine/candidate-ready.ts";
import { withNativeEngine, document as runtimeDocument, attachment, inputId, representation, sha, publicModel } from "../fixtures/attachments/engine/runtime.ts";
import { AdapterPreparationError, captureAdapter } from "../fixtures/attachments/engine/payload.ts";
import { envelope, firstChunk, history } from "../fixtures/attachments/engine/boundary.ts";
import { documentParams, withRealRpcHost } from "../fixtures/attachments/engine/real-rpc.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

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

test("F16 real RPC host resolves documents through an extension-registered resolver at request time", async () => {
	await withRealRpcHost(async fixture => {
		const protocol = await fixture.command("get_protocol_info");
		expect(protocol.capabilities).toContain("document_content_v1");
		await fixture.prompt(documentParams);
		const native = JSON.stringify(fixture.payloads.at(-1));
		expect(native).toContain('"type":"input_file"');
		expect(native).toContain(runtimeDocument.data);
		expect(native).not.toContain("attachment_unavailable");
		expect(fixture.resolutions().at(-1)).toMatchObject({ mode: "native-document", originInputId: inputId });
		expect(fixture.transcript()).toContain('"origin":"owner-attachment"');
		expect(fixture.transcript()).not.toContain(runtimeDocument.data);

		await fixture.command("set_model", { provider: "local-pages", modelId: publicModel.id });
		await fixture.prompt({ message: "Read the granted reference on the page route." });
		const pages = JSON.stringify(fixture.payloads.at(-1));
		expect(pages).toContain('"type":"input_image"');
		expect(pages).not.toContain("image/pdf");
		expect(pages).not.toContain("application/pdf");
		expect(fixture.resolutions().at(-1)).toMatchObject({ mode: "pages", originInputId: inputId });

		fixture.setStatus("attachment_revoked");
		await fixture.prompt({ message: "Check the revoked reference." });
		const revoked = JSON.stringify(fixture.payloads.at(-1));
		expect(revoked).toContain("attachment_revoked");
		expect(revoked).not.toContain(runtimeDocument.data);
		expect(fixture.transcript()).not.toContain(runtimeDocument.data);
	});
}, 90_000);

test("F16 a host without a registered resolver labels the document unavailable and sends no bytes", async () => {
	await withRealRpcHost(async fixture => {
		await fixture.prompt(documentParams);
		const sent = JSON.stringify(fixture.payloads.at(-1));
		expect(sent).toContain("attachment_unavailable");
		expect(sent).not.toContain(runtimeDocument.data);
	}, { extensions: [] });
}, 90_000);

test("F16 a second extension cannot replace the registered document resolver", async () => {
	await withRealRpcHost(async fixture => {
		expect(fixture.second()).toBe("document_resolver_already_registered");
		await fixture.prompt(documentParams);
		expect(JSON.stringify(fixture.payloads.at(-1))).toContain(runtimeDocument.data);
	}, { extensions: secondOwnerExtensions });
}, 90_000);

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


import { mkdirSync, writeFileSync as writeContractFile } from "node:fs";
import { startHarness } from "./harness.ts";
import { definition as agentDefinition } from "../fixtures/agent-control.ts";
import { load as loadApiModules, world as apiWorld } from "../fixtures/attachments/api/world.ts";

test("real engine lets the bound recipient read its grant while foreign grants and generic external read stay denied", async () => {
	// Given: the real gateway attachment routes behind a recorded HTTP boundary and the real bridge extensions.
	const w = apiWorld(await loadApiModules(join(import.meta.dir, "../../src")));
	const agentId = "fixture", convId = "agent-conv";
	w.store.createConversation(convId, "agent", agentId);
	const own = await w.select("own.txt", "CONTRACT_SENTINEL_OWN", "11111111-1111-4111-8111-111111111112", convId);
	const foreign = await w.select("foreign.txt", "CONTRACT_SENTINEL_FOREIGN");
	await w.send({ convId, attachments: [own.attachmentId], submissionId: "aaaaaaaa-0000-4000-8000-00000000c001" });
	await w.send({ attachments: [foreign.attachmentId], submissionId: "aaaaaaaa-0000-4000-8000-00000000c002" });
	let bridgeToken = "";
	const reads: number[] = [];
	const gateway = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/api/profile") return Response.json({ nickname: "N", agentName: "A" });
		if (request.headers.get("authorization") !== `Bearer ${bridgeToken}`) return new Response("unauthorized", { status: 401 });
		if (path === "/internal/attachment-read") {
			const headers = new Headers(request.headers);
			headers.set("authorization", "Bearer bridge-token");
			const response = await w.api.internalRead(new Request(request.url, { method: "POST", headers, body: await request.arrayBuffer() }), true);
			reads.push(response.status);
			return response;
		}
		return Response.json(agentDefinition());
	} });
	const h = await startHarness({ workUrl: `http://127.0.0.1:${gateway.port}`, modelFixture: new URL("../fixtures/attachments/api/read-model.ts", import.meta.url).pathname });
	try {
		bridgeToken = h.token;
		const knowledge = join(h.home, "agents", agentId, "knowledge");
		mkdirSync(join(knowledge, "source"), { recursive: true });
		const outside = join(h.home, "outside-secret.txt");
		writeContractFile(outside, "CONTRACT_OUTSIDE_SECRET");
		const sessionPath = join(h.sessionDir, "attachment-contract.jsonl");
		const opened = await h.omo.command<{ sessionId: string; state: { sessionId: string } }>("open_session", { sessionPath, cwd: knowledge, kind: "interactive", promptSurface: "app", permissionPreset: "full-access", retain_on_disconnect: true,
			context: { zgw_conv: convId, zgw_role: "agent", zgw_agent: agentId } });
		const issued = w.bindings.bind({ role: "agent", agentId, convId, convEpoch: 1, lifecycleEpoch: 1, sessionPath, durableSessionId: opened.state.sessionId }, () => true);
		const event = w.store.appendEvent(convId, "main.input", { origin: "user", input_ref: { message_seq: 0 }, input_id: "contract-input" });
		w.store.consumeMainInput(event);
		w.bindings.setInput(convId, issued.identity.sessionIncarnation, "contract-input", event.seq);
		await h.omo.command("extension_request", { sessionId: opened.sessionId, name: "zgw.attachment_bind", data: { secret: issued.secret, identity: issued.identity, inputId: "contract-input" } });
		const nativeState = await h.omo.command<{ model?: { input?: unknown } }>("get_state", { sessionId: opened.sessionId });
		expect(Array.isArray(nativeState.model?.input)).toBe(true);
		const settled = h.waitForEvent("attachment turn settled", e => e.sessionId === opened.sessionId && e.type === "agent_settled", 60_000);
		// When: the scripted model asks the real engine for its grant, another conversation's grant and an outside path.
		await h.omo.command("prompt", { sessionId: opened.sessionId, message: `OWN=${own.attachmentId} FOREIGN=${foreign.attachmentId} OUTSIDE=${outside}` });
		await settled;
		const ends = h.events.filter(e => e.sessionId === opened.sessionId && e.type === "tool_execution_end");
		const order = ["own-read", "foreign-read", "outside-read"];
		const result = (name: string) => JSON.stringify(ends[order.indexOf(name)]);
		expect(ends.length).toBe(3);
		// Then: only the recipient's own grant yields bytes.
		expect(result("own-read")).toContain("CONTRACT_SENTINEL_OWN");
		expect(result("own-read")).toContain('"isError":false');
		expect(result("foreign-read")).toContain('"isError":true');
		expect(result("foreign-read")).not.toContain("CONTRACT_SENTINEL_FOREIGN");
		expect(result("outside-read")).toContain('"isError":true');
		expect(result("outside-read")).not.toContain("CONTRACT_OUTSIDE_SECRET");
		expect(reads).toEqual([200, 410]);
		// And: a work session has no bind handler, so it can never hold a read secret.
		const workPath = join(h.sessionDir, "attachment-work.jsonl");
		const work = await h.omo.command<{ sessionId: string }>("open_session", { sessionPath: workPath, cwd: h.workDir, kind: "interactive", promptSurface: "app", context: { zgw_conv: "work-conv", zgw_role: "work" } });
		await expect(h.omo.command("extension_request", { sessionId: work.sessionId, name: "zgw.attachment_bind", data: { secret: issued.secret, identity: issued.identity, inputId: null } })).rejects.toThrow();
	} finally {
		await h.stop();
		await gateway.stop(true);
		w.close();
	}
}, 120_000);

import { mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { build as buildDocumentHelper, cleanup as cleanDocumentHelper, fixture as documentFixture, nativeBuild } from "../fixtures/attachments/documents/native-harness.ts";

const realHostScenario = async (name: string, run: (scene: {
	w: ReturnType<typeof apiWorld>; fixture: Parameters<Parameters<typeof withRealRpcHost>[0]>[0]; statuses: { mode: string; status: string }[];
	send(fixtureName: string, text: string): Promise<{ bytes: Uint8Array; attachmentId: string; grantId: string; prompt(message: string): Promise<void> }>;
	turn(message: string): Promise<void>;
	setModel(provider: string): Promise<void>;
	transcript(): string;
}) => Promise<void>) => {
	await buildDocumentHelper();
	const w = apiWorld(await loadApiModules(join(import.meta.dir, "../../src")), { helper: await nativeBuild() });
	const home = realpathSync(mkdtempSync(join(tmpdir(), "attachment-native-route-")));
	mkdirSync(join(home, "secrets"));
	writeContractFile(join(home, "secrets/omo-ws-token"), "bridge-token");
	const statuses: { mode: string; status: string }[] = [];
	const gateway = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		if (new URL(request.url).pathname !== "/internal/attachment-document") return new Response("not found", { status: 404 });
		const body = await request.clone().json() as { mode: string };
		const response = await w.api.internalDocument(request, true);
		statuses.push({ mode: body.mode, status: String((await response.clone().json() as { status?: string }).status) });
		return response;
	} });
	try {
		await withRealRpcHost(async fixture => {
			const sessionPath = join(home, `${name}.jsonl`);
			const opened = await fixture.command("open_session", { sessionId: undefined, sessionPath, cwd: home, kind: "interactive", promptSurface: "app", permissionPreset: "full-access", retain_on_disconnect: true, context: { zgw_conv: "main", zgw_role: "main" } });
			const sessionId = String(opened.sessionId), durable = String((opened.state as { sessionId: string }).sessionId);
			await fixture.command("set_model", { sessionId, provider: "openai", modelId: publicModel.id });
			const state = await fixture.command("get_state", { sessionId });
			expect(state.model).toMatchObject({ provider: "openai", api: "openai-responses" });
			const issued = w.bindings.bind({ role: "main", agentId: null, convId: "main", convEpoch: 1, lifecycleEpoch: 1, sessionPath, durableSessionId: durable }, () => true);
			const bound = await fixture.command("extension_request", { sessionId, name: "zgw.attachment_bind", data: { secret: issued.secret, identity: issued.identity, inputId: null } });
			expect(bound.documentResolver).toBe(true);
			const mark = async (id: string) => {
				const event = w.store.appendEvent("main", "main.input", { origin: "user", input_ref: { message_seq: 0 }, input_id: id });
				w.bindings.setInput("main", issued.identity.sessionIncarnation, id, event.seq);
				await fixture.command("extension_request", { sessionId, name: "zgw.attachment_input", data: { sessionIncarnation: issued.identity.sessionIncarnation, inputId: id } });
			};
			const transcript = () => readFileSync(sessionPath, "utf8");
			await run({ w, fixture, statuses, transcript,
				async setModel(provider) { await fixture.command("set_model", { sessionId, provider, modelId: publicModel.id }); },
				async send(fixtureName, text) {
					const bytes = await documentFixture(fixtureName);
					const { attachmentId } = await w.select(`${fixtureName}.pdf`, bytes);
					const accepted = await w.send({ attachments: [attachmentId], text });
					const grantId = accepted.attachments[0].grantId;
					return { bytes, attachmentId, grantId, async prompt(message) {
						const id = crypto.randomUUID();
						await mark(id);
						await fixture.prompt({ sessionId, message, clientInputId: id, ...w.service.dispatchDocuments("main", accepted.attachments) });
					} };
				},
				async turn(message) {
					const id = crypto.randomUUID();
					await mark(id);
					await fixture.prompt({ sessionId, message, clientInputId: id });
				},
			});
		}, { extensions: [join(import.meta.dir, "../../host/omo-bridge/agent-control.ts")], env: { ZIGMINI_HOME: home, ZGW_WORK_URL: `http://127.0.0.1:${gateway.port}` } });
	} finally {
		await gateway.stop(true);
		w.close();
		cleanDocumentHelper();
		removeOwnedTemp(home);
	}
};

test("F16 real RPC host delivers grant-bound native bytes at request time, keeps references and labels revocation", async () => {
	await realHostScenario("native", async ({ w, fixture, statuses, send, turn, setModel, transcript }) => {
		// Given: the live model routes natively and the real gateway resolver is registered.
		w.routes.mode = "native-document";
		const sent = await send("text", "read this");
		const base64 = Buffer.from(sent.bytes).toString("base64");
		// When: the admitted document reaches the provider through the real RPC host.
		await sent.prompt("read it");
		// Then: inline bytes appear only in the provider request, and history keeps a reference.
		const native = JSON.stringify(fixture.payloads.at(-1));
		expect(native).toContain('"type":"input_file"');
		expect(native).toContain(base64);
		expect(statuses.at(-1)).toEqual({ mode: "native-document", status: "ready" });
		expect(transcript()).toContain('"origin":"owner-attachment"');
		expect(transcript()).not.toContain(base64);
		// When: the provider changes, the same reference reselects the page route.
		await setModel("local-pages");
		await turn("read on the page route");
		const pages = JSON.stringify(fixture.payloads.at(-1));
		expect(pages).toContain('"type":"input_image"');
		expect(pages).not.toContain('"type":"input_file"');
		expect(pages).not.toContain(base64);
		expect(statuses.at(-1)).toEqual({ mode: "pages", status: "ready" });
		// Then: revocation becomes a labelled unavailable attachment with no bytes.
		const revoked = await w.web(`/api/attachments/${sent.attachmentId}/revoke`, { body: { grantId: sent.grantId, expectedRevision: 1 } });
		expect(revoked.status).toBe(200);
		await turn("check after revoke");
		const after = JSON.stringify(fixture.payloads.at(-1));
		expect(after).toContain("attachment_revoked");
		expect(after).not.toContain(base64);
		expect(statuses.at(-1)?.status).toBe("attachment_revoked");
		expect(transcript()).not.toContain(base64);
	});
}, 180_000);

test("F16 real RPC host falls back to the page reader before dispatch when the native document does not fit", async () => {
	await realHostScenario("fallback", async ({ w, fixture, statuses, send }) => {
		// Given: 300 pages estimate above the fixture model's context window.
		w.routes.mode = "native-document";
		const sent = await send("limit300", "read this");
		const requestsBefore = fixture.payloads.length;
		await sent.prompt("read it");
		// Then: one provider request carries page images, never the native file.
		expect(fixture.payloads.length).toBe(requestsBefore + 1);
		const sentBody = JSON.stringify(fixture.payloads.at(-1));
		expect(sentBody).toContain('"type":"input_image"');
		expect(sentBody).not.toContain('"type":"input_file"');
		expect(statuses.map(row => row.mode)).toEqual(["native-document", "pages"]);
	});
}, 240_000);

const T21_OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" } as const;
type T21Calls = readonly { id: string; name: string; args: unknown }[];
/** Todo 21 rig: the real gateway attachment routes behind a recorded HTTP boundary, the real bridge extensions and the real engine. */
async function t21Rig(run: (rig: {
	w: ReturnType<typeof apiWorld>; reads: { status: number; body: string }[];
	session(agentId: string): Promise<string>;
	turn(sessionId: string, calls: T21Calls): Promise<string[]>;
	revokeAll(agentId: string): void;
	reopen(agentId: string): void;
}) => Promise<void>): Promise<void> {
	const w = apiWorld(await loadApiModules(join(import.meta.dir, "../../src")));
	let bridgeToken = "";
	const reads: { status: number; body: string }[] = [];
	const gateway = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/api/profile") return Response.json({ nickname: "N", agentName: "A" });
		if (request.headers.get("authorization") !== `Bearer ${bridgeToken}`) return new Response("unauthorized", { status: 401 });
		if (path === "/internal/attachment-read") {
			const headers = new Headers(request.headers);
			headers.set("authorization", "Bearer bridge-token");
			const response = await w.api.internalRead(new Request(request.url, { method: "POST", headers, body: await request.arrayBuffer() }), true);
			reads.push({ status: response.status, body: await response.clone().text() });
			return response;
		}
		return Response.json(agentDefinition());
	} });
	const h = await startHarness({ workUrl: `http://127.0.0.1:${gateway.port}`, modelFixture: new URL("../fixtures/attachments/api/t21-model.ts", import.meta.url).pathname });
	try {
		bridgeToken = h.token;
		await run({ w, reads,
			async session(agentId) {
				const convId = `conv-${agentId}`, knowledge = join(h.home, "agents", agentId, "knowledge");
				mkdirSync(join(knowledge, "source"), { recursive: true });
				const sessionPath = join(h.sessionDir, `${agentId}.jsonl`);
				const opened = await h.omo.command<{ sessionId: string; state: { sessionId: string } }>("open_session", { sessionPath, cwd: knowledge, kind: "interactive", promptSurface: "app",
					permissionPreset: "full-access", retain_on_disconnect: true, context: { zgw_conv: convId, zgw_role: "agent", zgw_agent: agentId } });
				const issued = w.bindings.bind({ role: "agent", agentId, convId, convEpoch: 1, lifecycleEpoch: 1, sessionPath, durableSessionId: opened.state.sessionId }, () => true);
				const event = w.store.appendEvent(convId, "main.input", { origin: "user", input_ref: { message_seq: 0 }, input_id: `input-${agentId}` });
				w.store.consumeMainInput(event);
				w.bindings.setInput(convId, issued.identity.sessionIncarnation, `input-${agentId}`, event.seq);
				await h.omo.command("extension_request", { sessionId: opened.sessionId, name: "zgw.attachment_bind", data: { secret: issued.secret, identity: issued.identity, inputId: `input-${agentId}` } });
				return opened.sessionId;
			},
			async turn(sessionId, calls) {
				const mark = h.events.length;
				const settled = h.waitForEvent("t21 turn settled", e => e.sessionId === sessionId && e.type === "agent_settled", 60_000);
				await h.omo.command("prompt", { sessionId, message: `T21_SCRIPT ${JSON.stringify(calls)}` });
				await settled;
				return h.events.slice(mark).filter(e => e.sessionId === sessionId && e.type === "tool_execution_end").map(e => JSON.stringify(e));
			},
			revokeAll: agentId => { w.store.toolPermissions.revokeAll(agentId, { operationId: crypto.randomUUID(), expectedPolicyRevision: w.store.toolPermissions.policyGrants(agentId).view.policyRevision }, T21_OWNER); },
			reopen(agentId) {
				const read = w.store.toolPermissions.catalog(agentId).tools.find((tool: { toolName: string }) => tool.toolName === "read");
				w.store.toolPermissions.ownerGrant(agentId, { operationId: crypto.randomUUID(), toolName: "read", operations: read.operations }, T21_OWNER);
			} });
	} finally {
		await h.stop();
		await gateway.stop(true);
		w.close();
	}
}
async function t21Sent(w: ReturnType<typeof apiWorld>, agentId: string, name: string, text: string, draft: string) {
	if (!w.store.getConversation(`conv-${agentId}`)) w.store.createConversation(`conv-${agentId}`, "agent", agentId);
	const selected = await w.select(name, text, draft, `conv-${agentId}`);
	const accepted = await w.send({ convId: `conv-${agentId}`, attachments: [selected.attachmentId] });
	return { id: selected.attachmentId as string, grantId: accepted.attachments[0].grantId as string };
}

test("T21-F: an authority, digest, binding or selection change at the release barrier, or a failed read, releases no attachment bytes", async () => {
	await t21Rig(async ({ w, reads, session, turn, revokeAll, reopen }) => {
		// Given: one agent per case, each with its own Send-bound attachment and a bound real engine session.
		const cases: { name: string; prepare?: (sent: { id: string; grantId: string }) => void; barrier?: (sent: { id: string; grantId: string }, agentId: string) => void }[] = [
			{ name: "control" },
			{ name: "revoke_all", barrier: (_sent, agentId) => revokeAll(agentId) },
			{ name: "epoch", barrier: (_sent, agentId) => { revokeAll(agentId); reopen(agentId); } },
			{ name: "digest", barrier: sent => writeContractFile(join(w.root, "attachments", sent.id, "original"), "T21_SWAPPED_ORIGINAL") },
			{ name: "binding", barrier: (_sent, agentId) => { w.bindings.bind({ role: "agent", agentId, convId: `conv-${agentId}`, convEpoch: 1, lifecycleEpoch: 1, sessionPath: "/replaced", durableSessionId: "replaced" }, () => true); } },
			{ name: "selection", barrier: sent => { w.service.revoke(w.principal(), sent.id, { grantId: sent.grantId, expectedRevision: 1 }); } },
			{ name: "read_failure", prepare: sent => w.tamper(sent.id, "T21_TAMPERED_REPRESENTATION") },
		];
		const outcomes: Record<string, { isError: boolean; error: string; status: number; released: boolean }> = {};
		for (const [index, item] of cases.entries()) {
			const agentId = `t21f${index}`, sentinel = `T21_F_${item.name.toUpperCase()}`;
			const sent = await t21Sent(w, agentId, `${item.name}.txt`, sentinel, `21f00000-0000-4000-8000-00000000000${index}`);
			const sessionId = await session(agentId);
			item.prepare?.(sent);
			// When: the real engine asks for the attachment and the case changes the world at the release barrier.
			w.barrier.before = item.barrier ? () => { w.barrier.before = undefined; item.barrier!(sent, agentId); } : undefined;
			const before = reads.length;
			const [tool = ""] = await turn(sessionId, [{ id: `read-${item.name}`, name: "zgw_attachment_read", args: { attachmentId: sent.id, view: "text" } }]);
			w.barrier.before = undefined;
			const read = reads.slice(before);
			const end = JSON.parse(tool || "{}") as { isError?: boolean; result?: { content?: { text?: string }[] } };
			outcomes[item.name] = { isError: end.isError === true, error: end.isError ? String(end.result?.content?.[0]?.text ?? "").slice(0, 120) : "",
				status: read[0]?.status ?? 0, released: read.some(row => row.body.includes(sentinel)) || tool.includes(sentinel) };
		}
		console.log(`T21_F_OUTCOMES ${JSON.stringify(outcomes)}`);
		// Then: the control reads its bytes; every injected case is an error with zero released bytes.
		expect(outcomes.control).toMatchObject({ isError: false, status: 200, released: true });
		for (const name of ["revoke_all", "epoch", "digest", "binding", "selection", "read_failure"]) {
			expect({ name, isError: outcomes[name]!.isError, released: outcomes[name]!.released, ok: outcomes[name]!.status === 200 }).toEqual({ name, isError: true, released: false, ok: false });
		}
		expect(outcomes.revoke_all!.error).toBe("agent_access_blocked");
		expect(outcomes.epoch!.error).toBe("authority_epoch_mismatch");
	});
}, 240_000);

test("T21-A: an agent cannot read another copy, the stored original, its folder, the host source or another recipient's attachment", async () => {
	await t21Rig(async ({ w, reads, session, turn }) => {
		// Given: agent A's attachment, the same bytes sent to main (another copy), and agent B's attachment.
		const own = await t21Sent(w, "t21a", "t21a-own.txt", "T21_A_OWN", "21a00000-0000-4000-8000-000000000001");
		const other = await t21Sent(w, "t21b", "t21b-own.txt", "T21_A_OTHER", "21a00000-0000-4000-8000-000000000002");
		const copy = await w.select("t21a-copy.txt", "T21_A_COPY", "21a00000-0000-4000-8000-000000000003");
		await w.send({ attachments: [copy.attachmentId] });
		const sessionId = await session("t21a");
		// When: the real engine runs agent A's reads by attachment ID and by host path.
		const results = await turn(sessionId, [
			{ id: "own", name: "zgw_attachment_read", args: { attachmentId: own.id, view: "text" } },
			{ id: "other-recipient", name: "zgw_attachment_read", args: { attachmentId: other.id, view: "text" } },
			{ id: "other-copy", name: "zgw_attachment_read", args: { attachmentId: copy.attachmentId, view: "text" } },
			{ id: "stored-original", name: "read", args: { path: join(w.root, "attachments", own.id, "original") } },
			{ id: "stored-folder", name: "read", args: { path: join(w.root, "attachments") } },
			{ id: "host-source", name: "read", args: { path: join(w.selector.host, "t21a-own.txt") } },
		]);
		console.log(`T21_A_RESULTS ${JSON.stringify(results.map(text => text.slice(0, 300)))}`);
		// Then: only the own Send-bound grant yields bytes.
		expect(results.length).toBe(6);
		expect(results[0]).toContain("T21_A_OWN");
		expect(results[0]).toContain('"isError":false');
		for (const text of results.slice(1)) {
			expect(text).toContain('"isError":true');
			for (const sentinel of ["T21_A_OWN", "T21_A_OTHER", "T21_A_COPY"]) expect(text).not.toContain(sentinel);
		}
		expect(reads.map(row => row.status)).toEqual([200, 410, 410]);
	});
}, 180_000);
