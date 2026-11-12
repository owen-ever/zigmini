import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { gunzipSync, zstdDecompressSync } from "node:zlib";
import { engineRoot } from "./candidate-ready.ts";

export function object(value: unknown): Record<string, unknown> {
	if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("fixture_object_required");
	return Object.fromEntries(Object.entries(value));
}
export const sha = (value: string | Uint8Array) => new Bun.CryptoHasher("sha256").update(value).digest("hex");
export const attachmentId = "00000000-0000-4000-8000-000000000001";
export const grantId = "00000000-0000-4000-8000-000000000002";
export const inputId = "00000000-0000-4000-8000-000000000003";
export const pdf = Buffer.from("JVBERi0xLjQKMSAwIG9iajw8L1R5cGUvQ2F0YWxvZy9QYWdlcyAyIDAgUj4+ZW5kb2JqCjIgMCBvYmo8PC9UeXBlL1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PmVuZG9iagozIDAgb2JqPDwvVHlwZS9QYWdlL1BhcmVudCAyIDAgUi9NZWRpYUJveFswIDAgMjAwIDIwMF0+PmVuZG9iagp0cmFpbGVyPDwvUm9vdCAxIDAgUj4+CiUlRU9GCg==", "base64");
export const document = { type: "document", mimeType: "application/pdf", name: "fixture.pdf",
	data: pdf.toString("base64"), provenance: { attachmentId, grantId, originalSha256: sha(pdf) } };
export const attachment = { id: attachmentId, grantId, name: document.name, format: "pdf",
	bytes: pdf.length, sha256: sha(pdf), readMode: "native-document", pageCount: 1 };
export const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZcAAAAASUVORK5CYII=", "base64");
export const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
export const publicModel = { id: "fixture-vision", provider: "openai", api: "openai-responses",
	input: ["text", "image"], contextWindow: 200000, maxTokens: 1024, reasoning: false, cost };

export function representation(mode: string, bytes = pdf) {
	const content = mode === "native-document"
		? [{ ...document, data: bytes.toString("base64") }]
		: mode === "pages"
			? [{ type: "text", text: "Page 1 native text" }, { type: "image", mimeType: "image/png", data: png.toString("base64") }]
			: [{ type: "text", text: "Page 1 OCR: SYNTHETIC_OCR" }];
	const coverage = { totalPages: 1, pages: [{ page: 1, representation: mode === "ocr" ? "ocr-text" : "rendered-image" }] };
	return { status: "ready", originalSha256: sha(bytes),
		representationSha256: mode === "ocr" ? sha("Page 1 OCR: SYNTHETIC_OCR") : sha(bytes),
		payloadSha256: sha(JSON.stringify({ content, coverage })), grantRevision: 1,
		estimatedTokens: 1000, content, coverage };
}

export function responseEvents(api: string): Response {
	if (api === "anthropic-messages") {
		const events = [
			{ type: "message_start", message: { id: "msg_fixture", type: "message", role: "assistant", model: "fixture-vision",
				content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } },
			{ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
			{ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "ACK" } },
			{ type: "content_block_stop", index: 0 },
			{ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } },
			{ type: "message_stop" },
		];
		return new Response(events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""),
			{ headers: { "content-type": "text/event-stream" } });
	}
	const item = { type: "message", id: "msg_fixture", role: "assistant", status: "completed",
		content: [{ type: "output_text", text: "ACK", annotations: [] }] };
	const events = [
		{ type: "response.output_item.added", output_index: 0, item: { ...item, content: [] } },
		{ type: "response.output_item.done", output_index: 0, item },
		{ type: "response.completed", response: { id: "resp_fixture", status: "completed", output: [item],
			usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } },
	];
	return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(""),
		{ headers: { "content-type": "text/event-stream" } });
}

/** Real HTTP and provider adapters; only remote model responses are scripted. No managed-call authentication proof. */
export async function withNativeEngine(run: (fixture: {
	command(type: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>;
	prompt(text: string, params?: Record<string, unknown>): Promise<void>;
	restart(): Promise<void>;
	rotate(message: unknown): Promise<void>;
	compactReferences(): void;
	revoke(): void;
	readonly payloads: Record<string, unknown>[];
	readonly resolutions: Record<string, unknown>[];
	transcript(): string;
	messages(): unknown[];
}) => Promise<void>): Promise<void> {
	const temp = mkdtempSync(join(tmpdir(), "attachment-engine-"));
	const realHome = process.env.HOME;
	if (!realHome) throw new Error("fixture_home_missing");
	const savedEnv = { ...process.env };
	const cwd = process.cwd();
	const realFetch = globalThis.fetch;
	const payloads: Record<string, unknown>[] = [];
	const rpcDiagnostics: Record<string, unknown>[] = [];
	const resolutions: Record<string, unknown>[] = [];
	let status = "ready";
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const raw = Buffer.from(await request.arrayBuffer());
		const encoding = request.headers.get("content-encoding");
		const bytes = encoding === "gzip" ? gunzipSync(raw) : encoding === "zstd" ? zstdDecompressSync(raw) : raw;
		payloads.push(object(JSON.parse(bytes.toString("utf8"))));
		console.log("T5_HTTP", JSON.stringify({ path: new URL(request.url).pathname, bytes: bytes.length }));
		if (new URL(request.url).pathname.endsWith("/responses/compact")) {
			return Response.json({ id: "cmp_fixture", object: "response.compaction", created_at: 1,
				output: [{ type: "compaction", id: "cmp_fixture_item", encrypted_content: "synthetic-compaction-fixture" }],
				usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } });
		}
		return responseEvents(new URL(request.url).pathname.includes("messages") ? "anthropic-messages" : "openai-responses");
	} });
	const baseUrl = `http://127.0.0.1:${server.port}/v1`;
	const events = new EventEmitter();
	const signal = AbortSignal.timeout(90_000);
	let current: Awaited<ReturnType<typeof open>> | undefined;
	let sequence = 0;
	const wait = (predicate: (event: Record<string, unknown>) => boolean) => {
		const result = Promise.withResolvers<Record<string, unknown>>();
		const cleanup = () => { events.off("rpc", onEvent); signal.removeEventListener("abort", onAbort); };
		const onEvent = (event: Record<string, unknown>) => { if (predicate(event)) { cleanup(); result.resolve(event); } };
		const onAbort = () => { cleanup(); result.reject(signal.reason); };
		events.on("rpc", onEvent);
		signal.addEventListener("abort", onAbort, { once: true });
		if (signal.aborted) onAbort();
		void result.promise.catch(() => {});
		return { promise: result.promise, cleanup };
	};
	const native = join(process.env.ATTACHMENT_ENGINE_ROOT ?? engineRoot, "node_modules/@code-yeongyu/senpi/dist");
	const ai = join(process.env.ATTACHMENT_ENGINE_ROOT ?? engineRoot, "node_modules/@earendil-works/pi-ai/dist");
	async function open(sessionPath?: string) {
		const { ModelRuntime } = await import(`${native}/core/model-runtime.js`);
		const { AuthStorage } = await import(`${native}/core/auth-storage.js`);
		const { SessionManager } = await import(`${native}/core/session-manager.js`);
		const { createAgentSessionRuntime } = await import(`${native}/core/agent-session-runtime.js`);
		const { createCliRuntimeFactory } = await import(`${native}/main.js`);
		const { parseArgs } = await import(`${native}/cli/args.js`);
		const { createRpcConnectionHandler } = await import(`${native}/modes/rpc/connection-handler.js`);
		const catalog = await import(`${ai}/providers/all.js`);
		const agentDir = join(temp, "agent");
		writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: {},
			disabledProviders: catalog.builtinProviders().map((provider: { id: string }) => provider.id).filter((id: string) => id !== "openai") }));
		const credentials = AuthStorage.inMemory({ openai: { type: "api_key", key: "fixture-local-only" } });
		const modelRuntime = await ModelRuntime.create({ credentials, modelsPath: join(agentDir, "models.json"),
			agentDir, allowModelNetwork: false, refreshOnCreate: false, signal });
		const adapter = await import(`${ai}/api/openai-responses.js`);
		const stream = (model: object, context: object, options: object) =>
			adapter.streamSimple(model, context, { ...options, apiKey: "fixture-local-only", maxRetries: 0, transport: "sse" });
		await modelRuntime.registerNativeProvider({ id: "openai", name: "Local scripted HTTP fixture",
			getModels: () => [{ ...publicModel, baseUrl }],
			auth: { apiKey: { resolve: async () => ({ auth: {}, source: "fixture" }) } }, stream, streamSimple: stream });
		const parsed = parseArgs(["--mode", "rpc", "--no-extensions", "--no-skills", "--no-context-files",
			"--no-prompt-templates", "--no-themes", "--no-tools"]);
		if (parsed.diagnostics.length) throw new Error("native_cli_arguments");
		const factory = createCliRuntimeFactory({ parsed, cwd: temp, agentDir, appMode: "rpc" }, { modelRuntime });
		const manager = sessionPath ? SessionManager.open(sessionPath) : SessionManager.create(temp, join(temp, "sessions"));
		const runtime = await createAgentSessionRuntime(factory, { cwd: temp, agentDir, sessionManager: manager,
			launchProfile: { cwd: temp, promptSurface: "app", autoTitle: false, retryFallback: { modelFallback: false, fallbackChains: {} } } });
		if (typeof runtime.session.setDocumentResolver === "function") {
			runtime.session.setDocumentResolver(async (request: { mode: string; inputId?: string; originInputId: string; sessionId: string }) => {
				resolutions.push({ mode: request.mode, inputId: request.inputId, originInputId: request.originInputId,
					sessionId: request.sessionId });
				if (status !== "ready") return { status };
				// Real sealed-fixture I/O. This callback is NOT a substitute for 292 managed-call authorization.
				return representation(request.mode, readFileSync(join(temp, "sealed.pdf")));
			});
		}
		const handler = createRpcConnectionHandler(runtime, { writeRaw(chunk: string) {
			for (const line of chunk.split("\n").filter(Boolean)) {
				const event = object(JSON.parse(line));
				if (typeof event.type === "string" && event.type.startsWith("compaction")) rpcDiagnostics.push(event);
				events.emit("rpc", event);
			}
		}, waitForBackpressure: async () => {} });
		await handler.ready;
		return { manager, runtime, handler };
	}
	const command = async (type: string, params: Record<string, unknown> = {}) => {
		if (!current) throw new Error("native_runtime_missing");
		const id = `attachment-fixture-${++sequence}`;
		const response = wait(event => event.type === "response" && event.id === id);
		try {
			await current.handler.handleInputLine(JSON.stringify({ id, type, ...params }));
			const event = await response.promise;
			if (event.success !== true) {
				console.log("T5_RPC_DIAGNOSTICS", JSON.stringify(rpcDiagnostics));
				throw new Error(`native_rpc:${type}:${event.error}`);
			}
			return event.data === undefined ? {} : object(event.data);
		} finally { response.cleanup(); }
	};
	try {
		for (const dir of ["home", "agent", "sessions"]) mkdirSync(join(temp, dir));
		writeFileSync(join(temp, "sealed.pdf"), pdf, { flag: "wx", mode: 0o600 });
		writeFileSync(join(temp, "agent/settings.json"), JSON.stringify({ snapshot: false,
			defaultProvider: "openai", defaultModel: publicModel.id, disabledBuiltinExtensions: ["mcp"],
			compaction: { speculativeEnabled: false, idleCompactionEnabled: false, keepRecentTokens: 1000 }, retry: { enabled: false } }));
		process.chdir(temp);
		Object.assign(process.env, { HOME: join(temp, "home"), OMO_CODING_AGENT_DIR: join(temp, "agent"),
			SENPI_CODING_AGENT_DIR: join(temp, "agent"), OMO_OFFLINE: "1", SENPI_OFFLINE: "1" });
		globalThis.fetch = Object.assign(async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
			const url = new URL(input instanceof Request ? input.url : String(input));
			if (url.origin !== new URL(baseUrl).origin) throw new Error("fixture_external_network_forbidden");
			return realFetch(input, init);
		}, { preconnect: realFetch.preconnect });
		current = await open();
		await command("set_model", { provider: "openai", modelId: publicModel.id });
		await run({ command, payloads, resolutions,
			async prompt(text, params = {}) {
				const end = wait(event => event.type === "agent_end");
				try {
					await command("prompt", { message: text, ...params });
					await end.promise;
					await Promise.all(current?.handler.pendingPrompts() ?? []);
					const messages = current?.runtime.session.messages ?? [];
					const last = messages.findLast((message: { role: string }) => message.role === "assistant");
					if (last?.stopReason !== "stop") throw new Error(`native_turn:${last?.errorMessage ?? last?.stopReason}`);
				} finally { end.cleanup(); }
			},
			async restart() {
				const path = current?.manager.getSessionFile();
				if (typeof path !== "string") throw new Error("native_transcript_missing");
				await current?.handler.dispose();
				current = undefined;
				current = await open(path);
				await command("set_model", { provider: "openai", modelId: publicModel.id });
			},
			async rotate(message) {
				await current?.handler.dispose();
				current = undefined;
				current = await open();
				await command("set_model", { provider: "openai", modelId: publicModel.id });
				await command("append_session_entry", { entry: { type: "message", id: "document-rotation-fixture",
					parentId: null, timestamp: new Date().toISOString(), message } });
			},
			compactReferences() {
				const entry = current?.manager.getLeafId();
				current?.manager.appendCompaction("Fixture compaction checkpoint", entry, 1000);
			},
			revoke() { status = "attachment_revoked"; },
			transcript() { return readFileSync(current?.manager.getSessionFile(), "utf8"); },
			messages() { return current?.manager.buildSessionContext().messages ?? []; },
		});
		console.log("T5_NATIVE_PAYLOADS", JSON.stringify({ payloads: payloads.map(payload => ({
			sha256: sha(JSON.stringify(payload)), bytes: Buffer.byteLength(JSON.stringify(payload)),
			userContentProjection: Array.isArray(payload.input) ? payload.input.filter(value => object(value).role === "user")
				.map(value => {
					const message = object(value);
					return { ...message, content: Array.isArray(message.content) ? message.content.map(value => {
						const block = object(value);
						return typeof block.text === "string" && block.text.length > 1000
							? { type: block.type, textSha256: sha(block.text), textBytes: Buffer.byteLength(block.text) } : block;
					}) : message.content };
				}) : payload.input,
		})), resolutions, configuredProviderCalls: 0,
			managedAuthentication: "not_exercised_292_T4_owned" }));
	} finally {
		try { await current?.handler.dispose(); }
		finally {
			server.stop(true);
			events.removeAllListeners();
			globalThis.fetch = realFetch;
			process.chdir(cwd);
			for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
			Object.assign(process.env, savedEnv);
			const trash = join(realHome, ".Trash", `${basename(temp)}-${crypto.randomUUID()}`);
			console.log("T5_OWNED_CLEANUP", JSON.stringify({ source: basename(temp), destination: trash.replace(realHome, "~"), action: "move_to_trash" }));
			renameSync(temp, trash);
		}
	}
}
