import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { applyRequestRules, loadRequestRules } from "../../src/agent-request-rules.ts";
import type { Cli } from "../../scripts/check-agent-request-rules.ts";
import { BASE, OVERRIDE, SYNTHETIC_TEXT, SESSION, MARKER, ProbeFailure, requireProbe, object, slot, summarize, checkCapture, initial, toolContext, safeText, createMockQuery, createCaptureFetch, runMockCases } from "./request-rules-provider-mock.ts";
import type { Kind, ObjectValue, Model, Context, Reply, Stream, StreamOptions, Capture, Query, QueryHandle } from "./request-rules-provider-mock.ts";

interface Runtime {
	getModels(provider?: string): readonly Model[];
	getAvailable(provider?: string): Promise<readonly Model[]>;
	registerProvider(id: string, config: ObjectValue, options: { refresh: boolean }): Promise<unknown>;
	streamSimple(model: Model, context: Context, options: StreamOptions): Stream;
}
interface Store { read(provider: string): Promise<unknown>; }
interface SdkModule {
	loadClaudeAgentSdk(): Promise<unknown>;
	getSdkBoundary(): { query: Query };
	overrideSdkBoundary(boundary: { query: Query }): void;
}
interface RegistryModule { overrideSessionRegistryBoundary(boundary: { queryFactory: Query }): void; closeSession(id: string, reason: string): void;
}
interface AuthModule {
	AuthStorage: { inMemory(data?: ObjectValue): Store }; ReadOnlyAuthStorage: new (path: string) => Store;
}
const PROMPTS = {
	ko: "상태: 백업 저장 위치는 정했습니다. 백업은 아직 실행하지 않았습니다. 필요한 선행 조건, 다음 행동 3개, 아직 확인하지 않은 사항을 한국어로 설명해 주세요. 180단어 이내로 답하고 도구는 사용하지 마세요.",
	en: "Status: The backup destination has been chosen. The backup has not been run. Explain the prerequisites, the next 3 actions, and what is still unverified in English. Use at most 180 words. Do not use tools.",
} as const;

export async function runWorker(cli: Cli): Promise<void> {
	const home = process.env.HOME;
	const agentDir = process.env.SENPI_CODING_AGENT_DIR;
	requireProbe(home && agentDir && process.cwd() === join(home, "work") && agentDir === join(home, "agent") && home.includes("/request-rules-provider-"), "worker_requires_isolation");
	const emit = (report: ObjectValue) => process.stdout.write(`${MARKER}${JSON.stringify(report)}\n`);
	// No engine logger may accidentally emit credentials through console methods.
	console.log = console.info = console.warn = console.error = console.debug = () => {};
	const nativeFetch = globalThis.fetch;
	if (!cli.live) {
		globalThis.fetch = Object.assign(async () => { throw new ProbeFailure("unexpected_mock_network"); }, { preconnect: nativeFetch.preconnect });
		globalThis.WebSocket = class extends WebSocket {
			constructor() { throw new ProbeFailure("unexpected_mock_websocket"); super("ws://invalid.invalid"); }
		};
	}
	const engineModule = (path: string) => pathToFileURL(join(cli.engine, "node_modules", path)).href;
	const sen = "@code-yeongyu/senpi/dist";
	const ai = "@earendil-works/pi-ai/dist";
	const subscription = `${sen}/core/extensions/builtin/anthropic-subscription`;
	const auth: AuthModule = await import(engineModule(`${sen}/core/auth-storage.js`));
	const runtimeModule: { ModelRuntime: { create(options: ObjectValue): Promise<Runtime> } } = await import(engineModule(`${sen}/core/model-runtime.js`));
	const sdk: SdkModule = await import(engineModule(`${subscription}/sdk-boundary.js`));
	const registry: RegistryModule = await import(engineModule(`${subscription}/session-registry.js`));
	const lane: { overrideAuthLaneBoundary(boundary: { createStore: () => Store; env: () => NodeJS.ProcessEnv; getAgentDir: () => string }): void } = await import(engineModule(`${subscription}/auth-lane.js`));
	const claude: { streamAnthropicSubscription(model: Model, context: Context, options: StreamOptions): Stream } = await import(engineModule(`${subscription}/stream.js`));
	const providerContext: { toBuiltinProviderContext(context: ObjectValue): Context } = await import(engineModule(`${sen}/core/extensions/builtin/provider-context.js`));
	const catalog: { anthropicSubscriptionModels(): ObjectValue[] } = await import(engineModule(`${subscription}/index.js`));
	const oauth: { createOAuthConfig(deps: {
			readCurrent: () => Promise<unknown>;
			readAmbientAuthStatus: () => Promise<boolean>;
			readSettings: () => { enabled: boolean; tokenInjection: "oauth-slots" | "ambient" };
	}): unknown } = await import(engineModule(`${subscription}/oauth-login.js`));
	const codex: { closeChatGptSubscriptionWebSocketSessions(): void } = await import(engineModule(`${ai}/api/openai-codex-responses.js`));
	const rules = loadRequestRules();
	requireProbe(rules.length > 0, "empty_request_rules");
	// Deliberately invalid, synthetic OAuth material; mock mode can never refresh.
	const jwt = `e30.${Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "synthetic-probe" } })).toString("base64url")}.synthetic`;
	const shared = cli.live || cli.listModels;
	requireProbe(!shared || cli.sharedAuth, "shared_auth_required");
	const credentials = shared && cli.sharedAuth
		? new auth.ReadOnlyAuthStorage(cli.sharedAuth)
		: auth.AuthStorage.inMemory({
			"chatgpt-subscription": { type: "oauth", access: jwt, refresh: "synthetic-refresh", expires: 4102444800000 },
			"anthropic-subscription": {
				type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed", expires: 4102444800000,
				accounts: [{ name: "synthetic", source: "login", access: "synthetic-access", refresh: "synthetic-refresh", expires: 4102444800000 }],
			},
		});
	lane.overrideAuthLaneBoundary({ createStore: () => credentials, env: () => process.env, getAgentDir: () => agentDir });
	const runtime = await runtimeModule.ModelRuntime.create({
		credentials, agentDir, modelsPath: null, allowModelNetwork: false, refreshOnCreate: false,
		signal: AbortSignal.timeout(8_000),
	});
	// Use the candidate's actual stream and catalog, not a handwritten adapter.
	// Auth for Claude stays in auth-lane; this registration supplies runtime metadata.
	await runtime.registerProvider("anthropic-subscription", {
		api: "claude-sdk-oauth", baseUrl: "claude-sdk-oauth",
		models: catalog.anthropicSubscriptionModels(),
		streamSimple: (model: Model, context: ObjectValue, options: StreamOptions) =>
			claude.streamAnthropicSubscription(model, providerContext.toBuiltinProviderContext(context), options),
		oauth: oauth.createOAuthConfig({
			readCurrent: () => credentials.read("anthropic-subscription"),
			readAmbientAuthStatus: async () => !shared,
			readSettings: () => ({ enabled: true, tokenInjection: shared ? "oauth-slots" : "ambient" }),
		}),
	}, { refresh: false });
	if (cli.listModels) {
		for (const provider of ["chatgpt-subscription", "anthropic-subscription"]) {
			const models = await runtime.getAvailable(provider);
			emit({ case: "subscription-model-catalog", provider, models: models.map(({ id, api }) => ({ id, api })), modelCalls: 0 });
		}
		return;
	}
	const getModel = async (provider: "gpt" | "claude"): Promise<Model> => {
		const id = provider === "gpt" ? cli.gptModel : cli.claudeModel;
		const providerId = provider === "gpt" ? "chatgpt-subscription" : "anthropic-subscription";
		if (cli.live && provider === "claude") {
			const stored = object(await credentials.read(providerId));
			requireProbe(stored.type === "oauth", "claude_requires_shared_subscription");
		}
		const available = cli.live && provider === "gpt" ? await runtime.getAvailable(providerId) : runtime.getModels(providerId);
		const model = available.find((entry) => !id || entry.id === id);
		requireProbe(model && model.api === (provider === "gpt" ? "openai-codex-responses" : "claude-sdk-oauth"), "subscription_model_unavailable");
		return model;
	};
	let active: AbortController | undefined;
	const handles = new Set<QueryHandle>();
	const close = () => {
		active?.abort();
		registry.closeSession(SESSION, "probe_cleanup");
		for (const handle of handles) handle.close();
		codex.closeChatGptSubscriptionWebSocketSessions();
	};
	const stop = () => { close(); process.exitCode = 1; };
	process.once("SIGINT", stop);
	process.once("SIGTERM", stop);
	let undecorated: unknown;
	const boundaryCaptures: Capture[] = [];
	let hookCalls = 0;
	let boundaryCalls = 0;
	let expectedKind: Kind | undefined = "main";
	let currentModel: Model | undefined;
	const instructionPrefixes = new Map<string, string>();
	const sdkInputs: { first: boolean; next: boolean; toolResult: boolean; count: number }[] = [];
	const captureBoundary = (payload: unknown, model: Model) => {
		requireProbe(!cli.live || boundaryCalls === 0, "live_retry_blocked");
		requireProbe(undecorated !== undefined, "final_payload_hook_not_called");
		const capture = summarize(payload, undecorated, model, expectedKind, rules);
		checkCapture(capture, model.api, expectedKind);
		const prefix = slot(undecorated, model.api).text;
		const mode = process.env.SENPI_CLAUDE_SDK_OAUTH_SYSTEM_PROMPT_MODE;
		const expectedBase = model.api !== "claude-sdk-oauth" || mode === "full" ? BASE : mode === "override" ? OVERRIDE : "";
		requireProbe(prefix === expectedBase, "unexpected_base_instruction");
		const key = `${model.api}:${process.env.SENPI_CLAUDE_SDK_OAUTH_SYSTEM_PROMPT_MODE}`;
		const previous = instructionPrefixes.get(key);
		requireProbe(previous === undefined || previous === prefix, "unstable_base_instruction");
		instructionPrefixes.set(key, prefix);
		boundaryCaptures.push(capture);
		boundaryCalls++;
	};
	const fakeQuery = createMockQuery(captureBoundary, () => currentModel, handles, sdkInputs);
	if (!cli.live) {
		sdk.overrideSdkBoundary({ query: fakeQuery });
		registry.overrideSessionRegistryBoundary({ queryFactory: fakeQuery });
	} else {
		await sdk.loadClaudeAgentSdk();
		const realQuery = sdk.getSdkBoundary().query;
		sdk.overrideSdkBoundary({ query: (input) => {
			requireProbe(currentModel, "missing_current_model");
			captureBoundary(input.options, currentModel);
			const handle = realQuery(input);
			handles.add(handle);
			return handle;
		} });
	}
	const captureFetch = createCaptureFetch(captureBoundary, () => currentModel, nativeFetch, cli.live);
	const run = async (name: string, model: Model, context: Context, kind: Kind | "unspecified" = "main", resident = false): Promise<Reply> => {
		currentModel = model;
		const beforeContext = JSON.stringify(context);
		const streamKind = kind === "unspecified" ? undefined : kind;
		expectedKind = streamKind;
		undecorated = undefined;
		const hooksBefore = hookCalls;
		const boundariesBefore = boundaryCalls;
		const inputsBefore = sdkInputs.length;
		active = new AbortController();
		const timeout = setTimeout(() => active?.abort(), cli.live ? 85_000 : 8_000);
		let abort: (() => void) | undefined;
		try {
			const options: StreamOptions = {
				signal: active.signal, streamKind, transport: "sse", maxRetries: 0,
				maxTokens: cli.live ? 1200 : 64, timeoutMs: cli.live ? 85_000 : 8_000,
				toolChoice: "none", sessionId: resident ? SESSION : undefined,
				fetch: captureFetch,
				onPayload: async (payload, providerModel, request) => {
					hookCalls++;
					requireProbe(request?.model && request.streamKind === streamKind, "runtime_stream_kind_not_forwarded");
					// SDK options also contain callbacks. Snapshot only the instruction
					// slot there; cloning callback functions would reject before query.
					undecorated = providerModel.api === "claude-sdk-oauth"
						? { systemPrompt: structuredClone(object(payload).systemPrompt) }
						: structuredClone(payload);
					const once = applyRequestRules({ payload, model: request.model, streamKind: request.streamKind }, rules);
					const twice = applyRequestRules({ payload: once, model: request.model, streamKind: request.streamKind }, rules);
					requireProbe(JSON.stringify(once) === JSON.stringify(twice), "retry_hook_not_idempotent");
					// Make the callback genuinely asynchronous; the SDK boundary must await it.
					await Promise.resolve();
					if (cli.live && providerModel.api === "claude-sdk-oauth") {
						// SDK maxTokens is not an option; its child environment is the
						// supported output-token cap. No credentials are copied here.
						const p = object(twice);
						p.env = { ...object(p.env ?? {}), CLAUDE_CODE_MAX_OUTPUT_TOKENS: "1200" };
					}
					return twice;
				},
			};
			const stream = runtime.streamSimple(model, context, options);
			const aborted = new Promise<never>((_, reject) => {
				abort = () => reject(new ProbeFailure("stream_deadline"));
				active?.signal.addEventListener("abort", abort, { once: true });
			});
			const result = await Promise.race([stream.result(), aborted]);
			if (result.stopReason === "error" || result.stopReason === "aborted") {
				const message = typeof result.errorMessage === "string" ? result.errorMessage : "";
				const known = ["runtime_stream_kind_not_forwarded", "final_payload_hook_not_called", "instruction_count", "base_prefix_changed", "unexpected_base_instruction", "sdk_snapshot_not_false", "unexpected_mock_network", "unexpected_mock_websocket"];
				const code = known.find((item) => message.includes(item));
				emit({ case: name, ok: false, code: code ?? (/not configured/i.test(message) ? "subscription_not_configured" : "provider_stream_failed"), hookCalls: hookCalls - hooksBefore, boundaryCalls: boundaryCalls - boundariesBefore });
				throw new ProbeFailure(code ?? "provider_stream_failed");
			}
			requireProbe(hookCalls > hooksBefore, "payload_hook_missing");
			const originalContextEqual = JSON.stringify(context) === beforeContext;
			requireProbe(originalContextEqual, "original_context_changed");
			if (resident && name.endsWith("delta")) {
				requireProbe(boundaryCalls === boundariesBefore, "resident_query_not_reused");
				requireProbe(sdkInputs.length === inputsBefore + 1 && sdkInputs.at(-1)?.next && !sdkInputs.at(-1)?.first, "resident_delta_history_not_incremental");
				const reused = summarize(applyRequestRules({ payload: undecorated, model, streamKind }, rules), undecorated, model, streamKind, rules);
				checkCapture(reused, model.api, streamKind);
				emit({ case: name, boundary: "resident-existing-query", queryReused: true, originalContextEqual, hookCalls: hookCalls - hooksBefore, ...reused, sdkInputCount: sdkInputs.length - inputsBefore, sdkHistoryRuleCount: sdkInputs.at(-1)?.count });
			} else {
				const capture = boundaryCaptures.at(-1);
				requireProbe(boundaryCalls === boundariesBefore + 1 && capture, "missing_or_duplicate_provider_boundary");
				const observedOutput = result.content.flatMap((part) => part.type === "text" && typeof part.text === "string" ? [part.text] : []).join("\n");
				if (!cli.live) requireProbe(observedOutput === SYNTHETIC_TEXT, "synthetic_response_missing");
				if (name === "gpt-tool-continuation") requireProbe(capture.historyShape.includes("function_call_output"), "codex_tool_result_not_serialized");
				if (!cli.live && model.api === "claude-sdk-oauth") {
					requireProbe(sdkInputs.length === inputsBefore + 1, "sdk_prompt_not_consumed");
					if (name.endsWith("tool-continuation")) requireProbe(sdkInputs.at(-1)?.toolResult, "sdk_tool_result_not_serialized");
				}
				emit({ case: name, boundary: model.api === "claude-sdk-oauth" ? "sdk-query" : "codex-fetch", originalContextEqual, hookCalls: hookCalls - hooksBefore, ...capture, sdkInputCount: sdkInputs.length - inputsBefore, sdkHistoryRuleCount: sdkInputs.at(-1)?.count, observedOutput: safeText(observedOutput), complianceCertified: false });
			}
			return result;
		} finally {
			clearTimeout(timeout);
			if (abort) active.signal.removeEventListener("abort", abort);
			active.abort();
			active = undefined;
		}
	};
	try {
		if (cli.live) {
			const provider = cli.worker?.startsWith("gpt-") ? "gpt" : "claude";
			const language = cli.worker?.endsWith("-ko") ? "ko" : "en";
			await run(`live-${provider}-${language}`, await getModel(provider), initial(PROMPTS[language]));
			return;
		}
		await runMockCases(await getModel("gpt"), await getModel("claude"), run, home);
		emit({ case: "mock-summary", ok: true, hookCalls, boundaryCalls, gaps: ["ExtensionRunner and gateway registration are verified by parent", "No live model or provider compliance assertion", "Resident delta reuses prior query options; no new SDK query is expected"] });
	} finally {
		close();
		process.removeListener("SIGINT", stop);
		process.removeListener("SIGTERM", stop);
	}
}
