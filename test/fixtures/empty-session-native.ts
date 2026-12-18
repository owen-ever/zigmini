import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { OmoEvent } from "../../src/omo/client.ts";
import type { OmoRpc } from "../../src/omo/generations.ts";
import { bounded, object, type Json } from "./agent-tool-engine.ts";

export const A = "fixture-412-a";
export const B = "fixture-412-b";
export const provider = "openai";
export const markers = { [A]: "MODEL_A_412", [B]: "MODEL_B_412" } as const;

export function modelEndpoint() {
	const posts: string[] = [];
	// The reasoning effort each turn asked the model for (null when the request carried none).
	const efforts: (string | null)[] = [];
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		if (request.method !== "POST" || new URL(request.url).pathname !== "/v1/chat/completions") {
			return new Response(null, { status: 404 });
		}
		const { model, reasoning_effort } = object(await request.json());
		if (model !== A && model !== B) return new Response(null, { status: 400 });
		posts.push(model);
		efforts.push(typeof reasoning_effort === "string" ? reasoning_effort : null);
		const frame = (delta: Json, finish_reason: string | null) => `data: ${JSON.stringify({
			id: "fixture-412", object: "chat.completion.chunk", created: 1, model,
			choices: [{ index: 0, delta, finish_reason }],
		})}\n\n`;
		return new Response(frame({ role: "assistant", content: markers[model] }, null)
			+ frame({}, "stop") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
	} });
	return { server, posts, efforts };
}

interface Binding {
	readonly ready: Promise<void>;
	handleInputLine(line: string): Promise<void>;
	pendingPrompts(): readonly Promise<unknown>[];
	dispose(): Promise<void>;
}

/** The actual registry and RPC handlers own state and cold resume; only the outer transport is in-process. */
export async function nativeRpc(paths: { readonly temp: string; readonly engine: string; readonly extensions?: readonly string[];
	/** Makes both models reasoning models and sets the engine's default level, like the shared CLI default on a real Mac. */
	readonly defaultThinkingLevel?: string },
	port: number, onEvent: (event: OmoEvent) => Promise<void>) {
	const { temp, engine } = paths;
	const agentDir = join(temp, "agent");
	const cwd = join(temp, "work");
	for (const dir of [agentDir, cwd, join(temp, "sessions")]) mkdirSync(dir);
	const native = join(engine, "node_modules/@code-yeongyu/senpi/dist");
	const { ModelRuntime } = await import(`${native}/core/model-runtime.js`);
	const { AuthStorage } = await import(`${native}/core/auth-storage.js`);
	const { createCliRuntimeFactory } = await import(`${native}/main.js`);
	const { parseArgs } = await import(`${native}/cli/args.js`);
	const { RpcSessionRegistry } = await import(`${native}/modes/rpc/session-registry.js`);
	const { createRpcConnectionHandler } = await import(`${native}/modes/rpc/connection-handler.js`);
	const ai = join(engine, "node_modules/@earendil-works/pi-ai/dist");
	const catalog = await import(`${ai}/providers/all.js`);
	const adapter = await import(`${ai}/api/openai-completions.js`);
	const modelsPath = join(agentDir, "models.json");
	writeFileSync(modelsPath, JSON.stringify({ providers: {},
		disabledProviders: catalog.builtinProviders().map((item: { readonly id: string }) => item.id).filter((id: string) => id !== provider) }));
	writeFileSync(join(agentDir, "settings.json"), JSON.stringify({
		defaultProvider: provider, defaultModel: A, snapshot: false, disabledBuiltinExtensions: ["mcp"],
		...(paths.defaultThinkingLevel === undefined ? {} : { defaultThinkingLevel: paths.defaultThinkingLevel }),
		compaction: { speculativeEnabled: false, idleCompactionEnabled: false }, retry: { enabled: false },
	}));
	const key = "fixture-local-only";
	const modelRuntime = await ModelRuntime.create({ credentials: AuthStorage.inMemory({ [provider]: { type: "api_key", key } }),
		modelsPath, agentDir, allowModelNetwork: false, refreshOnCreate: false, signal: AbortSignal.timeout(25_000) });
	const stream = (model: object, context: object, options: object) =>
		adapter.streamSimple(model, context, { ...options, apiKey: key, maxRetries: 0 });
	await modelRuntime.registerNativeProvider({ id: provider, name: "Loopback model fixture",
		getModels: () => [A, B].map(id => ({ id, name: id, provider, api: "openai-completions",
			baseUrl: `http://127.0.0.1:${port}/v1`, input: ["text"], contextWindow: 200000, maxTokens: 1024,
			reasoning: paths.defaultThinkingLevel !== undefined, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } })),
		auth: { apiKey: { resolve: async () => ({ auth: {}, source: "fixture" }) } }, stream, streamSimple: stream });
	const extensions = ["model-control", ...(paths.extensions ?? [])].flatMap(name =>
		["-e", join(import.meta.dir, `../../host/omo-bridge/${name}.ts`)]);
	const parsed = parseArgs(["--mode", "rpc", "--no-extensions", ...extensions, "--no-skills", "--no-context-files",
		"--no-prompt-templates", "--no-themes", "--permission-preset=read-only"]);
	if (parsed.diagnostics.length) throw new Error("native_cli_arguments");
	const registry = new RpcSessionRegistry({
		agentDir, createRuntime: createCliRuntimeFactory({ parsed, cwd, agentDir, appMode: "rpc" }, { modelRuntime }),
	});
	const bindings = new Map<string, Binding>();
	const replies = new Map<string, ReturnType<typeof Promise.withResolvers<unknown>>>();
	const switches: string[] = [];
	let events = Promise.resolve();
	let sequence = 0;

	async function forward(handle: string, type: string, params: Json): Promise<unknown> {
		const binding = bindings.get(handle);
		if (!binding) throw new Error("fixture_unbound_native_handle");
		const id = `fixture-native-${++sequence}`;
		const response = Promise.withResolvers<unknown>();
		replies.set(id, response);
		try {
			await binding.handleInputLine(JSON.stringify({ ...params, id, type }));
			return await bounded(response.promise, type, 10_000);
		} finally { replies.delete(id); }
	}

	async function open(params: Json) {
		const { sessionPath, provider, modelId, thinkingLevel, context, permissionPreset } = params;
		if (typeof sessionPath !== "string") throw new Error("fixture_session_path_required");
		const opened = await registry.openSession({
			cwd: params.cwd ?? cwd, sessionPath, permissionPreset, sessionContext: context,
			sessionKind: params.kind ?? "interactive", promptSurface: params.promptSurface ?? "app", autoTitle: false,
			creationModel: typeof provider === "string" && typeof modelId === "string" ? { provider, modelId } : undefined,
			initialThinkingLevel: thinkingLevel,
			retryFallback: { modelFallback: false, fallbackChains: {} },
			// A supported caller ID flushes an otherwise unsaved, message-free session.
			...(existsSync(sessionPath) ? {} : { durableSessionId: crypto.randomUUID() }),
		}, { retainOnDisconnect: params.retain_on_disconnect === true });
		const handle: string = opened.sessionId;
		if (!bindings.has(handle)) {
			const entry = registry.peek(handle);
			if (!entry?.runtime) throw new Error("fixture_no_native_runtime");
			const binding: Binding = createRpcConnectionHandler(entry.runtime, {
				writeRaw(chunk: string) {
					for (const line of chunk.split("\n").filter(Boolean)) {
						const event = object(JSON.parse(line));
						if (event.type === "response" && typeof event.id === "string") {
							const reply = replies.get(event.id);
							if (event.success === true) reply?.resolve(event.data);
							else reply?.reject(new Error(`native_rpc:${String(event.command)}:${String(event.error)}`));
						} else if (typeof event.type === "string") {
							const type = event.type;
							events = events.then(() => onEvent({ ...event, type, sessionId: handle }));
						}
					}
				},
				waitForBackpressure: async () => {},
			}, { sessionId: handle, disposeRuntime: false });
			bindings.set(handle, binding);
			await binding.ready;
		}
		return { ...opened, state: await forward(handle, "get_state", {}) };
	}

	const rpc: OmoRpc = {
		currentStatus: "ready", protocolInfo: null,
		async command<T>(type: string, params: Json = {}): Promise<T> {
			let data: unknown;
			if (type === "open_session") data = await open(params);
			else if (type === "list_sessions") data = { sessions: registry.list() };
			else {
				const { sessionId, ...request } = params;
				if (typeof sessionId !== "string") throw new Error(`fixture_session_required:${type}`);
				if (type === "extension_request" && request.name === "zgw.set_model") switches.push(sessionId);
				data = await forward(sessionId, type, request);
			}
			return data as T; // Native JSONL is the wire boundary; the caller supplies its response type.
		},
		send() { throw new Error("fixture_unexpected_rpc_send"); },
		async resumeUi() {},
		start() {},
		stop() {},
	};
	async function close(handle: string) {
		const binding = bindings.get(handle);
		try {
			await Promise.all(binding?.pendingPrompts() ?? []);
			await events;
		} finally {
			try { await binding?.dispose(); }
			finally { await registry.close(handle); bindings.delete(handle); }
		}
		await onEvent({ type: "session_closed", sessionId: handle });
	}
	return { rpc, close, switches,
		list: () => registry.list() as readonly { sessionId: string; sessionPath: string; durableSessionId: string }[],
		async dispose() { for (const handle of bindings.keys()) await close(handle); },
	};
}
