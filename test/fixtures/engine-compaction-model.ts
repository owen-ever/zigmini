import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applyPatch } from "../../src/engine/apply-patch.ts";

export const PATCH = "host/omo-check/patches/omo-5.1.35-compaction-model.patch";
export const FIXTURES = "test/fixtures/engine/compaction-model";
const CORE = "@code-yeongyu/senpi/dist/core/";
const K = "extensions/builtin/compaction/";
export type Model = { provider: string; id: string; name: string; api: string; baseUrl: string; input: string[]; cost: object; contextWindow: number; maxTokens: number; reasoning: boolean; type?: "chat" | "image" };
export type Message = { role: string; content: string | object[]; timestamp?: number };
export type Settings = { compaction?: { model?: unknown; reserveTokens?: number }; defaultModel?: string };
export type Scenario = {
	model: Model; catalog: Model[]; available?: Model[]; global?: Settings; project?: Settings; runtime?: Settings;
	trusted?: boolean; spent?: string[]; disabled?: string[]; authFailure?: string; authReady?: Promise<void>;
	dispatchFailure?: string; observed?: { provider: string; model: string }; input?: Message[];
	systemPrompt?: string; tools?: object[]; transform?: (messages: Message[]) => Message[];
	owner?: string; resumeMode?: string;
};
export type Dispatch = { model: Model; context: { messages: Message[]; systemPrompt?: string; tools?: object[] }; options: { maxTokens: number; streamKind?: string; env?: object } };
export type Result = { summary: string; details: { selectionMode?: string; requestedProvider?: string; requestedModel?: string; observedProvider?: string; observedModel?: string } };
export type Harness = {
	select: (inputTokens?: number) => Model; run: () => Promise<Result>; setModel: (model: Model) => void;
	owns: (reason: string) => boolean; sent: Dispatch[]; authCalls: string[]; writes: string[];
	input: Message[]; settings: Settings; estimate: (messages: Message[]) => number; coreAuth: () => Promise<{ model: Model }>;
};
export type Modules = { create: (scenario: Scenario) => Harness };
type Source = { path: string; windows: { line: number; file: string; sha256: string }[] };
const digest = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");

/** Evaluate shipped function bodies, replacing only imported boundaries, never the body under test. */
function evaluate<T>(text: string, dependencies: object, names: string): T {
	const body = text.replace(/^import [\s\S]*?;\n/gm, "").replace(/^export \{[\s\S]*?;\n/gm, "").replace(/\bexport (?=(?:async |const |let |class |function ))/g, "");
	return new Function(...Object.keys(dependencies), `${body}\nreturn {${names}};`)(...Object.values(dependencies));
}
function method(text: string, name: string): string {
	const start = text.search(new RegExp(`^    (?:async |static )?${name}\\(`, "m"));
	const end = text.indexOf("\n    }\n", start);
	if (start < 0 || end < 0) throw new Error(`fixture_method_missing:${name}`);
	return text.slice(start, end + 7).replace("    static ", "    ");
}
function section(text: string, start: string, end: string): string {
	const a = text.indexOf(start);
	const b = text.indexOf(end, a);
	if (a < 0 || b < 0) throw new Error(`fixture_section_missing:${start}`);
	return text.slice(a, b);
}

export async function load(_src: string, root: string, baseline = false): Promise<Modules> {
	const directory = join(root, FIXTURES);
	const manifest: { sources: Source[] } = JSON.parse(readFileSync(join(directory, "sources.json"), "utf8"));
	const sources = new Map<string, string>();
	for (const source of manifest.sources) {
		const lines: string[] = [];
		for (const window of source.windows) {
			const text = readFileSync(join(directory, window.file), "utf8");
			if (digest(text) !== window.sha256) throw new Error(`fixture_hash_mismatch:${window.file}`);
			while (lines.length < window.line - 1) lines.push("");
			lines.push(...text.split("\n").slice(0, -1));
		}
		sources.set(source.path, `${lines.join("\n")}\n`);
	}
	const source = (path: string) => {
		const value = sources.get(CORE + path);
		if (value === undefined) throw new Error(`fixture_source_missing:${path}`);
		return value;
	};
	if (!baseline) {
		for (const [path, text] of applyPatch(readFileSync(join(root, PATCH), "utf8"), (path) => source(path.slice(CORE.length)))) sources.set(path, text);
	}
	const cache = evaluate<object>(source("compaction/estimate-cache-key.js"), {}, "serializeForEstimate, estimateCacheKey, isTransientMessage");
	const estimates = evaluate<{ estimateTokens: (message: Message) => number }>(source("compaction/compaction.js"), cache, "estimateTokens");
	const overflow = evaluate<{ estimateTotalTokens: (messages: Message[]) => number }>(source(K + "overflow-retry.js"), { ...cache, ...estimates }, "estimateTotalTokens, SummarizationOverflowExhaustedError, boundSummarizationInput, allowOverflowRetry, shrinkSummarizationInputForOverflowRetry, SUMMARIZATION_INPUT_BUDGET_RATIO");
	const watchdog = evaluate<object>(source("compaction/stream-watchdog.js"), {}, "consumeStreamWithIdleTimeout, DEFAULT_SUMMARIZATION_IDLE_TIMEOUT_MS, summarizationMaxDurationMs, summarizationTotalBudgetMs, createSummarizationDeadline, StreamDurationBudgetError, StreamIdleTimeoutError, SummarizationTotalBudgetError");
	const prompts = evaluate<object>(source(K + "prompts.js"), {}, "buildPrompt");
	const intent = evaluate<object>(source(K + "task-intent.js"), {}, "extractTaskIntent, resolveInheritedTaskIntent");
	const repair = evaluate<object>(source(K + "repair-tool-pairs.js"), {}, "repairOrphanedToolResults");
	const order = evaluate<object>(source(K + "summarization-turn-order.js"), {}, "normalizeSummarizationTurnOrder");
	const retry = evaluate<object>(source(K + "summarization-retry.js"), {}, "allowSummarizationRetry, DEFAULT_SUMMARIZATION_RETRY_POLICY");
	const yields = evaluate<object>(source(K + "yield.js"), estimates, "computeStructuralYield");
	const identity = <T>(value: T): T => value;
	const messages = evaluate<object>(source("messages.js"), {
		copyContextProvenance: (_source: object, target: object) => target,
		dropFailedAssistantTurns: identity, foldEnvironmentContextIntoNextUserMessage: identity,
		replaceElidedImages: identity, omitProviderRejectedImages: identity, appendToolResultUserWords: identity,
	}, "convertToLlm");
	const summary = evaluate<object>(source(K + "speculative-summary.js"), {
		...estimates, ...overflow, ...watchdog, ...messages, ...repair, ...order, sanitizeAnthropicPayload: identity,
	}, "generateSummaryMessage, getSummaryText, hasSummarizationReasoningOverride, isAssistantMessage");
	const generate = evaluate<{ runExtensionCompaction: (context: object, snapshot: object, signal: AbortSignal) => Promise<Result> }>(source(K + "speculative.js"), {
		...estimates, ...overflow, ...watchdog, ...messages, ...summary, ...prompts, ...intent, ...retry, ...yields,
		hasCredentialHeaders: () => false, isContextOverflow: () => false,
		isRetryableErrorMessage: () => false, isRetryableAssistantError: () => false,
		retryTransientCall: async (produce: () => Promise<unknown>) => produce(),
		CredentialFailoverError: class extends Error {}, TURN_RETRY_SUPPRESSION_PREFIX: "fixture-no-retry:",
		estimateContextTokens: (messages: Message[]) => ({ tokens: overflow.estimateTotalTokens(messages) }),
		pruneToolResults: identity,
	}, "runExtensionCompaction");
	const runtimeText = source("model-runtime.js");
	const runtimeFunctions = evaluate<{ withPayloadRequestMetadata: (options: object, model: Model) => object }>(
		section(runtimeText, "function mergeHeaders", "export class ModelRuntime"), {}, "mergeHeaders, withPayloadRequestMetadata");
	const request = new Function("deps", `const { mergeHeaders, ModelsError, isModelType, providerNotConfiguredMessage } = deps;
		return {${method(runtimeText, "prepareRequest")}};`)({
		...runtimeFunctions, ModelsError: class extends Error { constructor(public kind: string, message: string) { super(message); } },
		isModelType: () => true, providerNotConfiguredMessage: () => "fixture_auth_missing",
	});
	const session = new Function(`return {${method(source("agent-session.js"), "_resolveCompactionModel")}};`)();
	const coreAuth = new Function("retryTransientCall", "isOAuthRefreshUnavailableError",
		`return {${method(source("agent-session.js"), "_getCompactionRequestAuth")}};`)((produce: () => Promise<unknown>) => produce(), () => false);
	const settingsText = source("settings-manager.js");
	const merge = evaluate<{ deepMergeSettings: (base: Settings, override: Settings) => Settings }>(
		section(settingsText, "function isMergeableObject", "function resolveAskUserTimeoutMinutes"), {}, "deepMergeSettings");
	const settingsMethods = new Function("deepMergeSettings", `return {${method(settingsText, "mergedSettings")}};`)(merge.deepMergeSettings);
	const projectLoader = new Function("parseSettingsJson", "removeRetiredSettingsKeys", "SettingsManager",
		`return {${method(settingsText, "loadFromStorage")}};`)(JSON.parse, () => false, { migrateSettings: identity });
	const lane = evaluate<{ createCompactionLanePolicy: (options: object) => { ownsCompaction: (context: object, reason: string) => boolean } }>(
		source(K + "lane-policy.js"), { ANTHROPIC_SUBSCRIPTION_PROVIDER_ID: "anthropic-subscription",
			isColdSeedOverflowMessage: () => false, resolveCompactionOwner: (settings: { compactionOwner: string }) => settings.compactionOwner }, "createCompactionLanePolicy");
	return { create(scenario) {
		const sent: Dispatch[] = [], authCalls: string[] = [], writes: string[] = [];
		const storage = { withLock: (scope: string, update: (value: string) => unknown) => {
			const result = update(JSON.stringify(scope === "global" ? scenario.global ?? {} : scenario.project ?? {}));
			if (result !== undefined) writes.push(scope);
		} };
		const settings: Settings = settingsMethods.mergedSettings.call({
			globalSettings: projectLoader.loadFromStorage(storage, "global"),
			projectSettings: projectLoader.loadFromStorage(storage, "project", scenario.trusted ?? true),
			runtimeOverrides: scenario.runtime ?? {},
		});
		let current = scenario.model;
		const input = scenario.input ?? [{ role: "user", content: [{ type: "text", text: "PUBLIC_REQUEST_41" }], timestamp: 1 }];
		const resolvedSettings = () => ({ reserveTokens: 16384, ...settings.compaction });
		const provider = { auth: {}, stream: async (model: Model, context: Dispatch["context"], options: Dispatch["options"]) => {
			sent.push({ model, context, options });
			if (scenario.dispatchFailure) throw Object.assign(new Error("fixture_provider_failure"), { failure: { kind: scenario.dispatchFailure } });
			return { role: "assistant", content: [{ type: "text", text: "<summary>PUBLIC_SUMMARY_42</summary>" }], stopReason: "stop", timestamp: 4, api: model.api,
				usage: { input: 40, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 50, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
				provider: model.provider, model: model.id, ...(scenario.observed ? { responseModel: scenario.observed.model } : {}) };
		} };
		const runtime = {
			getModels: () => scenario.catalog.filter((model) => model.type !== "image"), getAvailableSnapshot: () => scenario.available ?? scenario.catalog,
			getModel: (provider: string, id: string) => scenario.catalog.find((model) => model.provider === provider && model.id === id),
			isFallbackEligible: (provider: string) => !scenario.disabled?.includes(provider),
			models: { getProvider: () => provider },
			getAuth: async (model: Model) => {
				authCalls.push(model.provider);
				await scenario.authReady;
				if (scenario.authFailure === "auth_missing") return undefined;
				if (scenario.authFailure) throw Object.assign(new Error("fixture_auth_failure"), { kind: scenario.authFailure });
				return { auth: {}, ambient: true, env: { FIXTURE_PROVIDER: model.provider } };
			},
			getCompatibilityRequestConfig: () => ({}),
			prepareRequest: (model: Model, options: object) => request.prepareRequest.call(runtime, model, options),
			stream: (model: Model, context: Dispatch["context"], options: Dispatch["options"]) => {
				const result = (async () => {
					const prepared = await runtime.prepareRequest(model, options);
					runtimeFunctions.withPayloadRequestMetadata(prepared.options, prepared.model);
					return provider.stream(prepared.model, context, prepared.options);
				})();
				return { result: () => result, async *[Symbol.asyncIterator]() { yield { type: "done", message: await result }; } };
			},
		};
		const holder = { _modelRuntime: runtime, _getCompactionSettings: resolvedSettings,
			_retryFallback: { isProviderSpent: (provider: string) => scenario.spent?.includes(provider) ?? false },
			_resolveCompactionModel: session._resolveCompactionModel, _limitsModel: () => current,
			_runtimeMessages: () => input, get model() { return current; } };
		const wiring = section(source("agent-session.js"), "            getCompactionModel:", "            getPromptCacheSafeWaitSeconds:");
		const getModel = new Function(`return {${wiring}};`).call(holder).getCompactionModel;
		const runner = { assertActive: () => {}, getCompactionModelFn: getModel };
		const contextModel = new Function("runner", `return {${section(source("extensions/runner.js"), "            get getCompactionModel()", "            getPromptCacheSafeWaitSeconds:")}};`)(runner);
		const context = { get model() { return current; }, getCompactionSettings: resolvedSettings, getCompactionModel: contextModel.getCompactionModel,
			modelRegistry: { modelRuntime: runtime, getApiKeyAndHeaders: async (model: Model) => ({ ok: true, ambient: true, ...await runtime.getAuth(model) }) },
			prepareProviderRequest: async (messages: Message[]) => ({ messages: scenario.transform?.(messages) ?? messages,
				transformHeaders: identity, transformPayload: async (payload: object) => payload }),
		};
		const policy = lane.createCompactionLanePolicy({ loadProviderSettings: () => ({ compactionOwner: scenario.owner ?? "senpi", resumeMode: scenario.resumeMode ?? "on" }) });
		return { select: context.getCompactionModel, setModel: (model) => { current = model; }, owns: (reason) => policy.ownsCompaction(context, reason),
			sent, authCalls, writes, input, settings, estimate: overflow.estimateTotalTokens,
			coreAuth: () => coreAuth._getCompactionRequestAuth.call({ _modelRuntime: runtime, thinkingLevel: "off",
				settingsManager: { getRetrySettings: () => ({}) }, _summarizationRetryCallbacks: () => ({}) }, context.getCompactionModel()),
			run: () => generate.runExtensionCompaction(context, { model: current, contextWindow: current.contextWindow,
				systemPrompt: scenario.systemPrompt, tools: scenario.tools, promptVariant: "default", branchEntries: [], origin: "core-route",
				preparation: { messagesToSummarize: input, turnPrefixMessages: [], settings: resolvedSettings(), tokensBefore: 1000, firstKeptEntryId: "public-entry-2" },
			}, new AbortController().signal),
		};
	} };
}
