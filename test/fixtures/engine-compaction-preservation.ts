import { readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import * as nodePath from "node:path";
import * as crypto from "node:crypto";
import * as os from "node:os";
import { applyPatch } from "../../src/engine/apply-patch.ts";
import { load as loadRefusal } from "./engine-compaction-refusal.ts";
import { readSources } from "./engine/compaction-intent/sources.ts";

export const PATCH = "host/omo-check/patches/omo-5.1.35-compaction-preservation.patch";
export const FIXTURES = "test/fixtures/engine/compaction-preservation";
const CORE = "@code-yeongyu/senpi/dist/core/";
const K = `${CORE}extensions/builtin/compaction/`;
type Block = { readonly type: string; readonly text?: string; readonly thinking?: string; readonly raw?: object; readonly id?: string; readonly name?: string; readonly arguments?: object };
export type Message = { readonly role: string; readonly content: string | readonly Block[]; readonly timestamp: number; readonly stopReason?: string; readonly stopDetails?: { readonly type: string }; readonly errorMessage?: string; readonly failure?: Failure; readonly api?: string; readonly provider?: string; readonly model?: string; readonly usage?: object };
export type Failure = { readonly kind: string; readonly provider?: string; readonly model?: string; readonly error?: string;
	readonly inputTokens?: number; readonly inputTokensSource?: string; readonly requestSent?: boolean; readonly retryAt?: number };
type Entry = { readonly id: string; readonly parentId: string | null; readonly type: string; readonly timestamp: string; readonly message?: Message; readonly summary?: string; readonly firstKeptEntryId?: string; readonly tokensBefore?: number; readonly details?: object };
type Model = { readonly id: string; readonly provider: string; readonly api: string; readonly contextWindow: number; readonly maxTokens: number; readonly baseUrl: string; readonly reasoning: boolean; readonly compat?: object };
type Compaction = { readonly summary: string; readonly firstKeptEntryId: string; readonly tokensBefore: number; readonly details?: { readonly schema?: string; readonly origin?: object; readonly replacementInput?: readonly object[] } };
type Event = { readonly type: string; readonly accepted?: boolean; readonly aborted?: boolean; readonly failure?: Failure; readonly result?: Compaction; readonly reason?: string; readonly requestId?: string; readonly blocking?: boolean; readonly messages?: readonly Message[]; readonly source?: string };
type Execution = { readonly accepted: boolean; readonly failure?: Failure; readonly aborted?: boolean };
export type Scenario = {
	readonly autoEnabled?: boolean;
	readonly turnStart?: boolean;
	readonly contextTokens?: number;
	readonly blockedSummary?: boolean;
	readonly endWhileOff?: boolean;
	readonly contextOnly?: boolean;
	readonly pendingContext?: boolean;
	readonly accountRouting?: "pooled" | "pinned";
	readonly reason?: "manual" | "threshold" | "overflow" | "extension";
	readonly response?: Partial<Message>;
	readonly authFailure?: string;
	readonly providerFailure?: string;
	readonly providerResponded?: boolean;
	readonly remote?: "endpoint" | "v2" | "websocket" | "ineligible";
	readonly remoteFailure?: "quota" | "timeout" | "malformed";
	readonly concurrent?: "pending" | "pending-duplicate" | "persisted" | "replacement";
	readonly oversized?: boolean;
	readonly abort?: boolean;
	readonly warm?: boolean;
	readonly blocking?: boolean;
	readonly fitModelWindow?: number;
	readonly pendingRepeats?: number;
	readonly pendingDuringFit?: boolean;
	readonly routedModelWindow?: number;
	readonly routeDuringFit?: boolean;
	readonly revisionDuringFit?: boolean;
	readonly busyProvider?: "cursor" | "cursor-cli-oauth";
	readonly idle?: boolean;
	readonly coreDefault?: boolean;
	readonly sdkRefusal?: { readonly output: boolean; readonly prefix: boolean };
	readonly precomputedEmpty?: boolean;
	readonly idleApply?: boolean;
	readonly applyError?: boolean;
	readonly summaryProvider?: string;
	readonly summaryWindow?: number;
	readonly repeatSummaryAttempts?: number;
};
export type Observation = {
	readonly accepted: boolean;
	readonly events: readonly Event[];
	readonly before: readonly Message[];
	readonly after: readonly Message[];
	readonly sourceBefore: readonly Entry[];
	readonly sourceAfter: readonly Entry[];
	readonly pending: readonly Message[];
	readonly pendingAfter: readonly Message[];
	readonly dispatches: readonly { readonly model: string; readonly messages: readonly Message[]; readonly purpose?: string }[];
	readonly counts: { readonly remote: number; readonly text: number; readonly auth: number; readonly retries: number; readonly checkpoint: number; readonly invalidate: number; readonly continuation: number; readonly aborted: number };
	readonly failure?: Failure;
	readonly aborted?: boolean;
	readonly manualFailureKind?: string;
	readonly afterTokens: number;
	readonly accountAttempts: readonly string[];
	readonly forwardedKeys: readonly boolean[];
};
export type Modules = {
	run(scenario: Scenario): Promise<Observation>;
	context(breaker: boolean): Promise<{ readonly before: readonly Message[]; readonly after: readonly Message[]; readonly compact: number; readonly aborted: number; readonly continued: number }>;
};
export const observations: object[] = [];
export const sourceIdentity: object[] = [];

const digest = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");
const identity = <T>(value: T): T => value;
const unexpected = (name: string) => () => { throw new Error(`unexpected_external_boundary:${name}`); };

/** Imports are lazy bindings. Shipped function bodies, including their internal calls, are not rewritten. */
export function evaluator(sources: ReadonlyMap<string, string>, boundaries: Readonly<Record<string, unknown>>, candidate?: string) {
	const cache = new Map<string, Record<string, unknown>>();
	const missing = new Set<string>();
	const load = (specifier: string): Record<string, unknown> => {
		const path = candidate && !specifier.endsWith(".js")
			? posix.relative(join(candidate, "node_modules"), Bun.resolveSync(specifier, candidate))
			: specifier;
		const cached = cache.get(path);
		if (cached) return cached;
		if (path === `${CORE}compaction/index.js`) return load(`${CORE}compaction/compaction.js`);
		if (path === "@earendil-works/pi-ai/utils/estimate") return load("@earendil-works/pi-ai/dist/utils/estimate.js");
		if (path === "@earendil-works/pi-ai/auth/pool/select") return load("@earendil-works/pi-ai/dist/auth/pool/select.js");
		if (path.startsWith("@earendil-works/pi-ai/api/")) return load(`${path.replace("/api/", "/dist/api/")}.js`);
		const original = sources.get(path) ?? (candidate
			? readFileSync(join(candidate, "node_modules", path), "utf8")
			: undefined);
		if (original === undefined) {
			missing.add(path);
			throw new Error(`fixture_module_missing:${path}`);
		}
		if (candidate) sourceIdentity.push({ path, kind: "candidate module input", sha256: digest(original) });
		const bindings: Record<string, unknown> = path === `${K}openai-remote-timeout.js` && typeof boundaries.remoteClock === "object"
			? { ...boundaries.remoteClock }
			: path === "@earendil-works/pi-ai/dist/utils/retry.js" && typeof boundaries.retryClock === "object"
				? { ...boundaries.retryClock } : {};
		const reexports: { binding: string; name: string; path: string }[] = [];
		const bind = (names: string, from: string, exported: boolean) => {
			const target = from.startsWith(".") ? posix.normalize(posix.join(posix.dirname(path), from)) : from;
			const get = (name: string): unknown => {
				if (Object.hasOwn(boundaries, name)) return boundaries[name];
				if (target === "node:crypto" || target === "crypto") return Reflect.get(crypto, name);
				if (target === "node:os") return Reflect.get(os, name);
				if (target === "node:path" || target === "path") return Reflect.get(nodePath, name);
				if (target === "@earendil-works/pi-ai" && name === "contentText") return load("@earendil-works/pi-ai/dist/utils/text.js")[name];
				if (target === "@earendil-works/pi-ai" && name === "estimateContextTokens") return load("@earendil-works/pi-ai/dist/utils/estimate.js")[name];
				if (target === "@earendil-works/pi-ai" && ["retryTransientCall", "retryAssistantCall", "isRetryableAssistantError", "isRetryableErrorMessage"].includes(name)) return load("@earendil-works/pi-ai/dist/utils/retry.js")[name];
				return load(target)[name];
			};
			if (names.startsWith("* as ")) {
				const local = names.slice(5).trim();
				Object.defineProperty(bindings, local, { get: () => Object.hasOwn(boundaries, local) ? boundaries[local] : load(target) });
			} else {
				for (const part of names.replace(/[{}]/g, "").split(",").map((s) => s.trim()).filter(Boolean)) {
					const [name, local = name] = part.split(/\s+as\s+/);
					if (!name || !local) throw new Error("fixture_import_invalid");
					Object.defineProperty(bindings, local, { configurable: true, get: () => get(name) });
					if (exported) reexports.push({ binding: local, name, path: target });
				}
			}
		};
		let body = original.replace(/^(import|export) (\{[^}]*\}|\* as \w+) from "([^"]+)";\n/gm, (_all, kind: string, names: string, from: string) => {
			bind(names.trim(), from, kind === "export");
			return "";
		});
		const names = [...body.matchAll(/^export (?:async )?(?:function\*?|class|const|let) (\w+)/gm)].map((match) => match[1]).filter((name) => name !== undefined);
		if (body.includes("export default function")) names.push("compactionExtension");
		body = body.replace(/^export default function /gm, "function ").replace(/^export /gm, "");
		const scope = new Proxy(bindings, { has: (target, name) => Object.hasOwn(target, name) });
		const result: Record<string, unknown> = new Function("scope", `with(scope) { ${body}\nreturn {${names.join(",")}}; }`)(scope);
		cache.set(path, result);
		for (const entry of reexports) Object.defineProperty(result, entry.binding, { get: () => bindings[entry.binding] });
		return result;
	};
	return {
		check: () => { if (missing.size) throw new Error(`fixture_modules_missing:${[...missing].join(",")}`); },
		module: <T>(path: string): T => new Function("value", "return value;")(load(path)),
		methods: <T>(names: readonly string[], dependencies: object): T => {
			const source = sources.get(`${CORE}agent-session.js`);
			if (!source) throw new Error("fixture_agent_missing");
			const methods = names.map((name) => {
				const start = source.search(new RegExp(`^    (?:async )?${name}\\(`, "m"));
				const end = source.indexOf("\n    }\n", start);
				if (start < 0 || end < 0) throw new Error(`fixture_method_missing:${name}`);
				return source.slice(start, end + 7);
			});
			const helpers = source.slice(source.indexOf("function describeCompactionRejection"), source.indexOf("/** A turn cannot start:"));
			return new Function(...Object.keys(dependencies), `${helpers}\nreturn {${methods.join(",")}};`)(...Object.values(dependencies));
		},
	};
}

/** `patchedSources` supplies complete, already-patched distribution files for a version-specific replay. */
export async function load(_src: string, root: string, baseline = false, patchedSources?: ReadonlyMap<string, string>): Promise<Modules> {
	const sources = readSources(root, baseline, ["model", "refusal", ...(baseline ? [] : ["preservation", "intent"])]);
	// Read-only actual candidate mode binds every evaluated body to its full dist file.
	const candidate = process.env.ZGW_COMPACTION_SOURCE_ROOT;
	if (candidate) for (const path of sources.keys())
		sources.set(path, readFileSync(join(candidate, "node_modules", path), "utf8"));
	if (candidate) sources.set(`${CORE}model-runtime.js`, readFileSync(join(candidate, "node_modules", CORE, "model-runtime.js"), "utf8"));
	if (patchedSources) for (const [path, text] of patchedSources) sources.set(path, text);
	const before = new Map(sources);
	if (!baseline && !patchedSources && process.env.ZGW_COMPACTION_IDLE_BASELINE !== "1") {
		const patch = readFileSync(join(root, "host/omo-check/patches/omo-5.1.35-compaction-idle.patch"), "utf8");
		for (const [path, text] of applyPatch(patch, (path) => {
			const source = sources.get(path);
			if (source === undefined) throw new Error(`fixture_idle_patch_input_missing:${path}`);
			return source;
		})) sources.set(path, text);
	}
	for (const [path, text] of sources) if (before.get(path) !== text) {
		const original = before.get(path);
		if (original === undefined) throw new Error(`fixture_original_missing:${path}`);
		sourceIdentity.push({ path, kind: candidate ? "full actual .6 projected source" : "sparse fixture projected source",
			before: digest(original), after: digest(text) });
	}
	return {
		async run(scenario) {
			const baseModel: Model = scenario.remote && scenario.remote !== "ineligible"
				? { id: "gpt-5.6-luna", provider: scenario.remote === "v2" ? "chatgpt-subscription" : "openai", api: scenario.remote === "v2" ? "openai-codex-responses" : "openai-responses", contextWindow: 400000, maxTokens: 32768, baseUrl: scenario.remote === "v2" ? "https://chatgpt.com/backend-api" : "https://api.example.com/v1", reasoning: false, compat: { supportsRemoteCompactionV2: scenario.remote === "v2", supportsWebSocket: scenario.remote === "websocket" } }
				: { id: "claude-sonnet-4-6", provider: "anthropic-subscription", api: "anthropic-messages", contextWindow: 200000, maxTokens: 32768, baseUrl: "https://api.example.com", reasoning: false };
			const selectedModel = scenario.turnStart ? { ...baseModel, contextWindow: 100000, maxTokens: 4096 } : baseModel;
			const model: Model = scenario.busyProvider ? { ...selectedModel, provider: scenario.busyProvider } : selectedModel;
			const summaryModel = scenario.summaryProvider || scenario.summaryWindow
				? { ...model, provider: scenario.summaryProvider ?? model.provider, contextWindow: scenario.summaryWindow ?? model.contextWindow } : model;
			const counts = { remote: 0, text: 0, auth: 0, retries: 0, checkpoint: 0, invalidate: 0, continuation: 0, aborted: 0 };
			const dispatches: { model: string; messages: readonly Message[]; purpose?: string }[] = [];
			const accountAttempts: string[] = [];
			const forwardedKeys: boolean[] = [];
			const events: Event[] = [];
			const handlers = new Map<string, ((event: object, context: object) => unknown)[]>();
			const warmSettled = Promise.withResolvers<void>();
			const applySettled = Promise.withResolvers<void>();
			let fireRemoteTimeout: () => void = unexpected("unarmed_remote_timeout");
			const assistantFields = { api: model.api, provider: model.provider, model: model.id, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
			const originalMessages: Message[] = [
				{ role: "user", content: [{ type: "text", text: "PUBLIC_SOURCE_11 " + "public source ".repeat(scenario.contextOnly ? 26000 : scenario.turnStart ? 16000 : 7000) }], timestamp: 1 },
				{ ...assistantFields, role: "assistant", content: [{ type: "text", text: "PUBLIC_WORK_12" }], timestamp: 2, stopReason: "stop" },
				{ role: "user", content: [{ type: "text", text: "PUBLIC_TAIL_13 " + "public tail ".repeat(6000) }], timestamp: 3 },
				{ ...assistantFields, role: "assistant", content: [{ type: "text", text: "PUBLIC_TAIL_14" }], timestamp: 4, stopReason: "stop" },
			];
			const entries: Entry[] = originalMessages.map((message, index) => ({ id: `public-${index + 1}`, parentId: index ? `public-${index}` : null, type: "message", message, timestamp: new Date(index + 1).toISOString() }));
			const pending: Message[] = [];
			const boundaries: Record<string, unknown> = {
				isVirtualModel: () => false,
				dropFailedAssistantTurns: identity, normalizeContext: identity, normalizeProviderId: identity,
				getCurrentSystemMessage: () => undefined, copyContextProvenance: (_source: object, target: object) => target,
				foldEnvironmentContextIntoNextUserMessage: identity, appendToolResultUserWords: identity, omitProviderRejectedImages: identity,
				ENVIRONMENT_CONTEXT_MESSAGE_TYPE: "public-environment", sanitizeAnthropicToolPairs: identity,
				withoutServerSearch: identity, hasCredentialHeaders: () => false,
				isContextOverflow: (message: Message) => message.failure?.kind === "context_budget",
				FORWARDED_EMPTY_RESPONSE_ERROR: "public-empty-response", FORWARDED_EMPTY_TOOL_USE_ERROR: "public-empty-tool",
				retryClock: { setTimeout: (callback: () => void) => { counts.retries++; queueMicrotask(callback); return 0; }, clearTimeout: () => {} },
				remoteClock: { setTimeout: (callback: () => void) => { fireRemoteTimeout = callback; return { unref: () => {} }; },
					clearTimeout: () => { fireRemoteTimeout = unexpected("cleared_remote_timeout"); } },
				uuidv7: crypto.randomUUID,
				TURN_RETRY_SUPPRESSION_PREFIX: "fixture-no-retry:", CredentialFailoverError: class extends Error {},
				AccountUsageLimitError: class extends Error {}, ANTHROPIC_SUBSCRIPTION_PROVIDER_ID: "anthropic-subscription",
				loadAnthropicSubscriptionProviderSettingsFromDisk: () => ({ compactionOwner: "senpi" }), resolveCompactionOwner: () => "senpi",
				createCompactionLogger: () => ({ debug: () => {} }),
				checkpointState: { createRestorationDirectiveState: () => ({}), captureAgentCheckpoint: () => undefined, persistCheckpoint: () => { counts.checkpoint++; }, attachRestorationDirective: () => undefined, getLatestCheckpoint: () => undefined },
				todoBridge: { createTodoSnapshot: () => undefined, persistTodoSnapshot: () => {}, restoreTodosIfMissing: () => {} },
				restoration: { createRestorationTrackerState: () => ({}), preparePendingPayload: () => {}, consumePendingPayload: () => undefined },
				createDegradationMonitorState: () => ({}), resetOnSessionCompact: () => {},
				createInitialReminderState: () => ({}), computeTokenBudgetReminder: () => ({ nextState: {} }),
				extractChatGptSubscriptionAccountId: () => "public-account",
				convertResponsesMessages: (_model: object, context: { messages: readonly Message[] }) => context.messages.map((message) => ({ role: message.role, content: message.content })),
				getContextProvenance: () => undefined,
			};
			const engine = evaluator(sources, boundaries, candidate);
			const session = engine.module<{ buildSessionContext(entries: readonly Entry[]): { messages: Message[] } }>(`${CORE}session-manager.js`);
			const compaction = engine.module<{ prepareCompaction(entries: readonly Entry[], settings: object, overflow?: boolean): object; estimateTokens(message: Message): number; compact: unknown }>(`${CORE}compaction/compaction.js`);
			const lifecycle = engine.module<{ CompactionLifecycleCoordinator: new () => object }>(`${CORE}compaction/lifecycle.js`);
			const speculative = engine.module<Record<string, unknown>>(`${K}speculative.js`);
			const rejected = engine.module<Record<string, unknown>>(`${K}rejected-recovery.js`);
			const settings = { reserveTokens: 16384, keepRecentTokens: 4096, enabled: scenario.autoEnabled ?? true, restorationEnabled: false,
				...(scenario.summaryProvider ? { model: `${summaryModel.provider}/${summaryModel.id}` } : {}) };
			const store = {
				getBranch: () => entries.slice(), getLeafId: () => entries.at(-1)?.id, getSessionId: () => "public-session",
				buildSessionContext: () => session.buildSessionContext(entries),
				getEntry: (id: string) => entries.find((entry) => entry.id === id),
				appendCompaction: (summary: string, firstKeptEntryId: string, tokensBefore: number, details: object) => {
					const entry = { id: "public-compaction", parentId: entries.at(-1)?.id ?? null, type: "compaction", timestamp: new Date(5).toISOString(), summary, firstKeptEntryId, tokensBefore, details };
					entries.push(entry);
					return entry.id;
				},
			};
			const emit = async (event: Event): Promise<unknown> => {
				for (const handler of handlers.get(event.type) ?? []) {
					const result = await handler(event, context);
					if (result !== undefined) return result;
				}
				return undefined;
			};
			const methods = engine.methods<{
				_executeCompaction(this: object, request: object): Promise<Execution>;
				compact(this: object): Promise<Compaction>;
				_runAutoCompaction(this: object, reason: string, retry: boolean): Promise<boolean>;
				_endExtensionCompactionFeedback(this: object, options: object): void;
				_beginExtensionCompactionFeedback(this: object, reason: string): AbortSignal;
				applyCompaction(this: object, result: Compaction, options: object): Promise<object>;
				_wouldCompactionOverflow(this: object, entries: readonly Entry[], result: Compaction, fromExtension: boolean, model: Model): Promise<boolean>;
			}>(["_executeCompaction", "_rejectCompaction", "_wouldCompactionOverflow", "compact", "_runAutoCompaction", "_beginExtensionCompactionFeedback", "_endExtensionCompactionFeedback", "applyCompaction", "_stripTrailingFailedAssistants", "_runDefaultCompaction", "_resolveCompactionModel", "_getCompactionRequestAuth"], {
				...speculative, ...rejected, randomUUID: () => `public-request-${events.length}`,
				prepareCompaction: compaction.prepareCompaction, cursorOverflowCompactionSettings: identity,
				estimateMessagesTokens: (messages: readonly Message[]) => messages.reduce((total, message) => total + compaction.estimateTokens(message), 0),
				supportsConfigurationUpdate: () => false, isCompactionOwnedPreCompactDiagnostic: () => false,
				compact: compaction.compact, areExperimentalFeaturesEnabled: () => false,
				retryTransientCall: (produce: () => Promise<unknown>) => produce(), isOAuthRefreshUnavailableError: () => false,
			});
			let compactionController: AbortController | undefined;
			let autoController: AbortController | undefined;
			let routedModel: { readonly model: Model } | undefined;
			const holder = {
				...methods, model, agent: { state: { messages: session.buildSessionContext(entries).messages, systemPrompt: "PUBLIC_SYSTEM", tools: [] }, hasQueuedMessages: () => false,
					streamFunction: (requestModel: Model, request: { messages: readonly Message[] }, options: { streamKind?: string; onPayload?: (payload: object, model: Model) => Promise<object> }) => stream(requestModel, request, options) },
				sessionManager: store, _messageRevision: 0, _messageEndsAwaitingPersistence: new Set<Message>(), _assistantsPendingAtCompaction: new Set<Message>(),
				_compactionLifecycle: new lifecycle.CompactionLifecycleCoordinator(), _sessionWorkBarrier: { begin: () => () => {} },
				_getCompactionSettings: () => settings, _ownsCompactionController: () => true,
				_extensionRunner: { hasHandlers: () => !scenario.coreDefault, emit },
				_emit: (event: Event) => { events.push(event); },
				_modelRuntime: { getAuth: async () => ({}), getModels: () => [holder.model, summaryModel],
					getModel: (provider: string, id: string) => [holder.model, summaryModel].find((item) => item.provider === provider && item.id === id),
					getAvailableSnapshot: () => [holder.model, summaryModel], isFallbackEligible: () => true,
					prepareRequest: async (selected: Model) => {
						counts.auth++;
						if (scenario.authFailure) throw Object.assign(new Error("public-auth-failure"), { kind: scenario.authFailure });
						return { model: selected, options: {} };
					} },
				_retryFallback: { isProviderSpent: () => false },
				settingsManager: { getRetrySettings: () => ({ enabled: false }) }, _summarizationRetryCallbacks: () => ({}),
				_onCompactionContextChanged: async () => { counts.invalidate++; },
				_incrementMessageRevision: () => { holder._messageRevision++; },
				get _compactionAbortController() { return compactionController; },
				set _compactionAbortController(value: AbortController | undefined) { compactionController = value; },
				get _autoCompactionAbortController() { return autoController; },
				set _autoCompactionAbortController(value: AbortController | undefined) { autoController = value; },
				_claimCompactionController: (controller: AbortController, owner: string) => { if (owner === "auto") holder._autoCompactionAbortController = controller; else holder._compactionAbortController = controller; },
				_releaseCompactionController: () => { holder._compactionAbortController = undefined; },
				_claimPendingCompactionAdmission: () => { const controller = new AbortController(); holder._compactionAbortController = controller; return { controller }; },
				_releasePendingCompactionAdmission: () => {}, _releaseBlockedPostCompactionAdmission: () => {},
				_abortActiveAgentAndRetry: async () => {}, _disconnectFromAgent: () => {}, _reconnectToAgent: () => {},
				_clearResumeCompactionRequirementIfFits: () => {}, _isCompactionDelegated: () => false,
				_resumeQueuedMessagesAfterCompaction: () => { counts.continuation++; },
				_scheduleContinuationAfterCurrentEvent: () => { counts.continuation++; },
				_emitSessionCompactFailed: async () => {}, pendingMessageCount: 0,
				get routedModel() { return routedModel; },
				_limitsModel: () => routedModel?.model ?? holder.model,
			};
			const before = structuredClone(holder.agent.state.messages);
			const sourceBefore = structuredClone(entries);
			const append = (duringFit = false) => {
				if (Boolean(scenario.pendingDuringFit) !== duringFit) return;
				if (scenario.concurrent === "replacement") { holder.agent.state.messages = holder.agent.state.messages.slice(1); holder._messageRevision++; }
				if (scenario.concurrent === "pending" || scenario.concurrent === "pending-duplicate" || scenario.concurrent === "persisted") {
					const message: Message = { role: "user", content: scenario.pendingRepeats
						? "PUBLIC_CONCURRENT_15 " + "public pending ".repeat(scenario.pendingRepeats) : "PUBLIC_CONCURRENT_15", timestamp: 15 };
					holder.agent.state.messages.push(message);
					pending.push(message);
					if (scenario.concurrent === "pending" || scenario.concurrent === "pending-duplicate") {
						holder._messageEndsAwaitingPersistence.add(message);
						if (scenario.concurrent === "pending-duplicate") holder.agent.state.messages.push(message);
					}
					else { entries.push({ id: "public-15", parentId: entries.at(-1)?.id ?? null, type: "message", message, timestamp: new Date(15).toISOString() }); holder._messageRevision++; }
				}
				if (scenario.fitModelWindow) holder.model = { ...model, contextWindow: scenario.fitModelWindow };
				if (scenario.routedModelWindow && !scenario.routeDuringFit) routedModel = { model: { ...model, contextWindow: scenario.routedModelWindow } };
				if (scenario.abort) (holder._autoCompactionAbortController ?? holder._compactionAbortController)?.abort();
			};
			holder._wouldCompactionOverflow = async (entries, result, fromExtension, fitModel) => {
				if (scenario.idleApply && scenario.abort) holder._compactionAbortController?.abort();
				if (scenario.applyError) throw new Error("public-apply-boundary-failure");
				const overflow = await methods._wouldCompactionOverflow.call(holder, entries, result, fromExtension, fitModel);
				if (scenario.revisionDuringFit) holder._messageRevision++;
				if (scenario.pendingDuringFit) append(true);
				if (scenario.routeDuringFit && scenario.routedModelWindow) routedModel = { model: { ...model, contextWindow: scenario.routedModelWindow } };
				return overflow;
			};
			const normalResponse = (): Message => ({ ...assistantFields, role: "assistant", timestamp: 6, stopReason: "stop", content: [{ type: "text", text: scenario.oversized ? "public ".repeat(200000) : "<summary>PUBLIC_SUMMARY_16</summary>" }], ...scenario.response });
			const stream = (requestModel: Model, request: { messages: readonly Message[] }, options: { streamKind?: string; onPayload?: (payload: object, model: Model) => Promise<object>; onResponse?: () => void }, remote = false) => {
				const result = (async () => {
					if (remote) counts.remote++; else counts.text++;
					if (!remote) dispatches.push({ model: requestModel.id, messages: structuredClone(request.messages), purpose: options.streamKind });
					await options.onPayload?.({ input: [], messages: request.messages }, requestModel);
					if (scenario.providerResponded) options.onResponse?.();
					append();
					if (scenario.providerFailure) throw Object.assign(new Error("public-provider-failure"), { failure: { kind: scenario.providerFailure } });
					if (scenario.sdkRefusal) {
						const adapter = await loadRefusal(join(root, "src"), root);
						const result = await adapter.run({ lane: "oauth-slots", output: scenario.sdkRefusal.output, prefix: scenario.sdkRefusal.prefix,
							wire: "throw", wrappers: 1, explanation: "HTTP 429 connection reset by peer" });
						if (result.counts.dispatch !== 1 || result.counts.retry || result.counts.failover || result.counts.fallback)
							throw new Error("fixture_adapter_retried");
						return { ...normalResponse(), ...result.response };
					}
					if (remote) {
						if (scenario.remoteFailure === "timeout") { fireRemoteTimeout(); throw new DOMException("public-timeout", "AbortError"); }
						if (scenario.remoteFailure === "quota") return { ...normalResponse(), stopReason: "error", failure: { kind: "quota" } };
						return { ...normalResponse(), content: scenario.remoteFailure === "malformed" ? [] : [{ type: "providerNative", raw: { type: scenario.remote === "websocket" ? "context_compaction" : "compaction", encrypted_content: "PUBLIC_OPAQUE_ENVELOPE" } }] };
					}
					return normalResponse();
				})();
				return { result: () => result, async *[Symbol.asyncIterator]() { yield { type: "done", message: await result }; } };
			};
			type Request = { messages: readonly Message[] };
			type StreamOptions = { apiKey?: string; streamKind?: string; onPayload?: (payload: object, model: Model) => Promise<object> };
			type Runtime = {
				couldRotateCredentials(model: Model, options?: StreamOptions): boolean;
				stream(model: Model, request: Request, options: StreamOptions): ReturnType<typeof stream>;
				prepareRequest(model: Model, options: object): Promise<{ model: Model; options: StreamOptions }>;
			};
			let accountRuntime: Runtime | undefined;
			if (scenario.accountRouting) {
				const runtimeSource = sources.get(`${CORE}model-runtime.js`);
				if (!runtimeSource) throw new Error("fixture_runtime_source_missing");
				const bodies = ["couldRotateCredentials", "stream"].map((name) => {
					const start = runtimeSource.indexOf(`    ${name}(`);
					const end = runtimeSource.indexOf("\n    }\n", start);
					if (start < 0 || end < 0) throw new Error(`fixture_runtime_method_missing:${name}`);
					return runtimeSource.slice(start, end + 7);
				});
				const lazy = engine.module<{ lazyStream: unknown }>("@earendil-works/pi-ai/dist/api/lazy.js");
				const runtimeMethods: Runtime = new Function("normalizeContext", "lazyStream", "assertChatModel",
					`return {${bodies.join(",")}};`)(identity, lazy.lazyStream, () => {});
				const rotationEngine = evaluator(sources, {
					...boundaries,
					listRotationSlots: async () => [
						{ name: "spent", lane: "stored", blockedUntil: Date.now() + 3600000, blockReason: "rate_limit" },
						{ name: "usable", lane: "stored" },
					],
					writeHealthUnlessStoreBusy: (_label: string, update: () => Promise<unknown>) => update(),
				}, candidate);
				const rotation = rotationEngine.module<object>(`${CORE}credential-pool/rotation-stream.js`);
				const pinned = scenario.accountRouting === "pinned";
				const sourcesForRotation = { providerId: summaryModel.provider,
					repository: { mutateSlotState: async () => {} } };
				accountRuntime = Object.assign(runtimeMethods, {
					credentials: { hasRuntimeApiKey: () => pinned },
					config: { getProvider: () => undefined },
					snapshot: { storedProviders: new Set([summaryModel.provider]) },
					ownsAccountSelection: () => false,
					credentialRotationSources: async () => sourcesForRotation,
					loadCredentialPool: async () => ({ rotation }),
					getCompatibilityRequestConfig: () => ({}),
					prepareRequest: async () => ({ model: summaryModel, options: { apiKey: "public-" + (pinned ? "pinned" : "spent") } }),
					attemptWithTokenRecovery: (selected: Model, options: StreamOptions, slot?: { slotName: string }) => {
						forwardedKeys.push(options.apiKey !== undefined);
						const name = slot?.slotName ?? (pinned ? "pinned" : "spent");
						accountAttempts.push(name);
						if (name === "spent") {
							const message: Message = { ...normalResponse(), stopReason: "error", content: [],
								errorMessage: "You have hit your ChatGPT usage limit." };
							counts.text++;
							return { result: async () => message, async *[Symbol.asyncIterator]() { yield { type: "done", message }; } };
						}
						return stream(selected, requestForAccount, options);
					},
				});
				const requestForAccount: Request = { messages: [] };
				const actualStream = accountRuntime.stream.bind(accountRuntime);
				accountRuntime.stream = (selected, request, options) => {
					requestForAccount.messages = request.messages;
					return actualStream(selected, request, options);
				};
				if (scenario.coreDefault) {
					Object.assign(holder._modelRuntime, accountRuntime);
					holder.agent.streamFunction = (selected, request, options) => runtimeMethods.stream(selected, request, options);
				}
			}
			const context = {
				get model() { return holder.model; }, cwd: "/public/project", mode: "rpc", serviceTier: undefined, sessionManager: store,
				getCompactionModel: () => summaryModel, getCompactionSettings: () => settings, getMessageRevision: () => holder._messageRevision,
				getSystemPrompt: () => "PUBLIC_SYSTEM", getContextUsage: () => ({ tokens: scenario.contextTokens ?? Math.floor(model.contextWindow * 0.9), contextWindow: model.contextWindow }),
				isIdle: () => scenario.idle ?? !scenario.busyProvider, hasPendingMessages: () => false,
				abort: () => { counts.aborted++; },
				ui: { notify: () => {} },
				modelRegistry: {
					getApiKeyAndHeaders: async () => ({ ok: true, ambient: true, headers: { ["author" + "ization"]: ["Bearer", "public"].join(" "), "chatgpt-account-id": "public-account" } }),
					modelRuntime: accountRuntime ?? { prepareRequest: async () => {
						if (scenario.authFailure) throw Object.assign(new Error("public-auth-failure"), { kind: scenario.authFailure });
						return { model: holder.model, options: {} };
					}, stream },
				},
				prepareProviderRequest: async (messages: readonly Message[]) => ({ messages, transformPayload: async (payload: object) => payload, transformHeaders: identity }),
				beginCompaction: ({ reason }: { reason: string }) => methods._beginExtensionCompactionFeedback.call(holder, reason),
				endCompaction: (options: object) => methods._endExtensionCompactionFeedback.call(holder, options),
				updateCompaction: () => {},
				applyCompaction: async (result: Compaction, options: object) => {
					try { return await methods.applyCompaction.call(holder, result, options); }
					finally { applySettled.resolve(); }
				},
				compact: ({ onError }: { onError: () => void }) => { counts.aborted++; onError(); },
			};
			if (scenario.blockedSummary) {
				const availability = engine.module<{ noteSummaryUnavailable(manager: object, model: Model, failure: Failure): void }>(`${K}speculative.js`);
				availability.noteSummaryUnavailable?.(store, summaryModel, { kind: "account_blocked", retryAt: Date.now() + 3600000 });
			}
			const pi = {
				on: (name: string, handler: (event: object, context: object) => unknown) => { handlers.set(name, [...handlers.get(name) ?? [], handler]); },
				events: { emit: () => {} }, getAllTools: () => [], getActiveTools: () => [],
				appendEntry: () => {}, sendMessage: () => { counts.continuation++; },
			};
			const extension = engine.module<{ compactionExtension(pi: object, deps: object): void }>(`${K}index.js`);
			extension.compactionExtension(pi, {
				onSpeculativeJobSettled: () => warmSettled.resolve(),
				streamRunner: (model: Model, request: { messages: readonly Message[] }, options: { onPayload?: (payload: object, model: Model) => Promise<object> }) => stream(model, request, options, true),
				fetch: async () => {
					counts.remote++;
					append();
					if (scenario.remoteFailure === "timeout") { fireRemoteTimeout(); throw new DOMException("public-timeout", "AbortError"); }
					return new Response(JSON.stringify(scenario.remoteFailure === "malformed" ? {} : { object: "response.compaction", id: "public-response", created_at: 1, output: [{ type: "compaction", encrypted_content: "PUBLIC_OPAQUE_ENVELOPE" }] }), { status: scenario.remoteFailure === "quota" ? 429 : 200 });
				},
			});
			let manualFailureKind: string | undefined;
			try {
				if (scenario.idleApply) {
					let timer: ReturnType<typeof setTimeout> | undefined;
					const bounded = Promise.race([applySettled.promise, new Promise<never>((_resolve, reject) => {
						timer = setTimeout(() => reject(new Error("idle_apply_timeout")), 2000);
					})]);
					try {
						await emit({ type: "agent_end" });
						await bounded;
					} finally { if (timer !== undefined) clearTimeout(timer); }
				} else if (scenario.warm) {
					await emit({ type: "agent_end" });
					await warmSettled.promise;
				}
				if (scenario.turnStart) {
					if (!scenario.contextOnly) await emit({ type: "before_agent_start" });
					const pendingInput: Message = { role: "user", content: "PUBLIC_UNPERSISTED_INPUT", timestamp: 99 };
					const requestMessages = scenario.pendingContext ? [...holder.agent.state.messages, pendingInput] : holder.agent.state.messages;
					const outgoing = await emit({ type: "context", messages: requestMessages, source: "provider" });
					if (scenario.pendingContext) {
						if (!outgoing || typeof outgoing !== "object" || !("messages" in outgoing) || !Array.isArray(outgoing.messages))
							throw new Error("fixture_context_projection_missing");
						if (!outgoing.messages.some((message: Message) => message.content === pendingInput.content))
							throw new Error("fixture_pending_context_lost");
					}
					if (scenario.endWhileOff) await emit({ type: "agent_end" });
				}
				else if (scenario.precomputedEmpty) await methods.applyCompaction.call(holder, { summary: "", firstKeptEntryId: "public-3", tokensBefore: 42517 }, { reason: "extension" });
				else if (scenario.blocking) await emit({ type: "before_agent_start" });
				else if (!scenario.idleApply && (scenario.reason ?? "manual") === "manual") {
					try { await methods.compact.call(holder); } catch (error) {
						if (!(error instanceof Error)) throw error;
						if ("failure" in error && error.failure !== null && typeof error.failure === "object" &&
							"kind" in error.failure && typeof error.failure.kind === "string") manualFailureKind = error.failure.kind;
					}
				} else if (!scenario.idleApply) await methods._runAutoCompaction.call(holder, scenario.reason ?? "threshold", true);
				for (let attempt = 0; attempt < (scenario.repeatSummaryAttempts ?? 0); attempt++) {
					try { await methods.compact.call(holder); } catch (error) { if (!(error instanceof Error)) throw error; }
					await emit({ type: "agent_end" });
				}
				const terminal = events.slice().reverse().find((event) => event.type === "compaction_end");
				engine.check();
				observations.push({
					scenario, accepted: terminal?.accepted === true, aborted: terminal?.aborted, failure: terminal?.failure, manualFailureKind,
					counts, sourceRecordsUnchanged: sourceBefore.every((entry) => JSON.stringify(entries.find((current) => current.id === entry.id)) === JSON.stringify(entry)),
					oldProjectionUnchanged: JSON.stringify(before) === JSON.stringify(holder.agent.state.messages.slice(0, before.length)),
					pendingIdentityCounts: pending.map((message) => holder.agent.state.messages.filter((current) => current === message).length),
					storedCompactions: entries.filter((entry) => entry.type === "compaction").length,
					successEvents: events.filter((event) => event.type === "compaction_end" && event.accepted).length,
					requests: dispatches.map((request) => ({ model: request.model, purpose: request.purpose, messageCount: request.messages.length })),
				});
				return { accepted: terminal?.accepted === true, events, before, after: structuredClone(holder.agent.state.messages),
					sourceBefore, sourceAfter: structuredClone(entries), pending: structuredClone(pending),
					pendingAfter: structuredClone(holder.agent.state.messages.filter((message) => pending.includes(message))),
					dispatches, counts, failure: terminal?.failure, aborted: terminal?.aborted, manualFailureKind,
					afterTokens: holder.agent.state.messages.reduce((total, message) => total + compaction.estimateTokens(message), 0),
					accountAttempts, forwardedKeys };
			} finally {
				await emit({ type: "session_shutdown" });
			}
		},
		async context(breaker) {
			const boundaries = {
				dropFailedAssistantTurns: identity, copyContextProvenance: (_source: object, target: object) => target,
				foldEnvironmentContextIntoNextUserMessage: identity, appendToolResultUserWords: identity, omitProviderRejectedImages: identity,
				ENVIRONMENT_CONTEXT_MESSAGE_TYPE: "public-environment",
			};
			const engine = evaluator(sources, boundaries);
			const handlers = new Map<string, (event: object, ctx: object) => Promise<{ messages: readonly Message[] }>>();
			let compact = 0, aborted = 0, continued = 0;
			const lifecycle = engine.module<{ registerContextReductionLifecycle(pi: object, options: object): object }>(`${K}context-reduction-lifecycle.js`);
			lifecycle.registerContextReductionLifecycle({
				on: (name: string, handler: (event: object, ctx: object) => Promise<{ messages: readonly Message[] }>) => handlers.set(name, handler),
				appendEntry: () => {}, sendMessage: () => { continued++; },
			}, { emergencyPruneLatch: { engaged: false }, emergencyInstructions: "PUBLIC", getTools: () => [],
				getPolicy: () => ({ breakerTripped: breaker, laneOwnsCompaction: false, appendOnlyTranscript: false }),
				logEmergencyPrune: () => {}, logBreakerFallback: () => {} });
			const messages: Message[] = [{ role: "user", content: "PUBLIC_OLD " + "public ".repeat(120000), timestamp: 1 }, { role: "user", content: "PUBLIC_NEW", timestamp: 2 }];
			const ctx = {
				model: { provider: "anthropic-subscription", id: "public", contextWindow: 200000, maxTokens: 32768 },
				sessionManager: { getSessionId: () => "public", getBranch: () => [], getLeafId: () => undefined },
				getSystemPrompt: () => "", getContextUsage: () => ({ tokens: 210000, contextWindow: 200000 }),
				getCompactionSettings: () => ({ reserveTokens: 16384, keepRecentTokens: 4096 }),
				abort: () => { aborted++; }, compact: ({ onError }: { onError: () => void }) => { compact++; onError(); },
			};
			const handler = handlers.get("context");
			if (!handler) throw new Error("fixture_context_handler_missing");
			const before = structuredClone(messages);
			const result = await handler({ messages, source: "provider" }, ctx);
			await handler({ messages, source: "provider" }, ctx);
			engine.check();
			return { before, after: result.messages, compact, aborted, continued };
		},
	};
}
