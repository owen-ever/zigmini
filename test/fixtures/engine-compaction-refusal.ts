import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { applyPatch } from "../../src/engine/apply-patch.ts";

export const PATCH = "host/omo-check/patches/omo-5.1.35-compaction-refusal.patch";
export const FIXTURES = "test/fixtures/engine/compaction-refusal";
const SUB = "@code-yeongyu/senpi/dist/core/extensions/builtin/anthropic-subscription/";
const COMPACTION = "@code-yeongyu/senpi/dist/core/extensions/builtin/compaction/";
const PI = "@earendil-works/pi-ai/dist/utils/";
const REQUEST_PATCH = "host/omo-check/patches/omo-5.1.35-request-rules.patch";

interface Source {
	readonly path: string;
	readonly file: string;
	readonly originalSha256: string;
	readonly baselineSha256: string;
}
export interface Scenario {
	readonly lane: "ambient" | "oauth-slots";
	readonly output?: boolean;
	readonly wire?: "system" | "assistant" | "throw";
	readonly explanation?: string;
	readonly wrappers?: number;
	readonly prefix?: boolean;
	readonly normal?: boolean;
}
interface Assistant {
	readonly role: string;
	readonly stopReason: string;
	readonly errorMessage?: string;
	readonly stopDetails?: { readonly type: string; readonly explanation?: string };
	readonly content: readonly { readonly type: string; readonly text?: string }[];
	readonly usage: { readonly input: number; readonly output: number; readonly cacheRead: number; readonly cacheWrite: number; readonly totalTokens: number };
}
export interface SummaryFailure extends Error {
	readonly transient: boolean;
	readonly refused: boolean;
	readonly failureKind?: string;
}
export interface Observation {
	readonly response: Assistant;
	readonly summaryError?: SummaryFailure;
	readonly summary?: { readonly summary: string };
	readonly events: readonly string[];
	readonly counts: { dispatch: number; retry: number; spent: number; failover: number; fallback: number; closed: number; payload: number };
}
export interface Modules {
	run(scenario: Scenario): Promise<Observation>;
	classify(explanation: string, wrappers: number): { readonly kind: string; readonly retryable: boolean };
	classifyOther(error: unknown): { readonly kind: string; readonly retryable: boolean };
	fallback(refused: boolean, prefix: boolean, transient?: boolean, failureKind?: string): string | undefined;
	readonly hashes: readonly Source[];
}

/** Evaluate complete shipped modules, replacing imports only at explicit dependency boundaries. */
function evaluate<M>(source: string, names: readonly string[], dependencies: Record<string, unknown> = {}): M {
	const body = source
		.replace(/^import [\s\S]*? from "[^"]+";\n/gm, "")
		.replace(/^export \{[\s\S]*?\} from "[^"]+";\n/gm, "")
		.replace(/^export default [^;]+;\n/gm, "")
		.replace(/^export /gm, "");
	return new Function(...Object.keys(dependencies), `${body}\nreturn { ${names.join(", ")} };`)(...Object.values(dependencies));
}

function loadSources(root: string, apply: typeof applyPatch, patched: boolean): Map<string, string> {
	const sources: Source[] = JSON.parse(readFileSync(join(root, FIXTURES, "sources.json"), "utf8"));
	const text = new Map(sources.map((source) => {
		// Upstream dist files have no trailing newline; text fixtures add exactly one.
		const value = readFileSync(join(root, FIXTURES, source.file), "utf8").slice(0, -1);
		if (createHash("sha256").update(value).digest("hex") !== source.originalSha256) throw new Error(`fixture_hash_mismatch:${source.file}`);
		return [source.path, value];
	}));
	const requestFixtures = join(root, "test/fixtures/engine/request-rules");
	const requestSources: { path: string; file: string; line: number }[] = JSON.parse(readFileSync(join(requestFixtures, "sources.json"), "utf8"));
	const requestChanges = apply(readFileSync(join(root, REQUEST_PATCH), "utf8"), (path) => {
		const full = text.get(path);
		if (full !== undefined) return full;
		const source = requestSources.find((item) => item.path === path);
		if (!source) throw new Error(`request_source_missing:${path}`);
		return "\n".repeat(source.line - 1) + readFileSync(join(requestFixtures, source.file), "utf8");
	});
	for (const source of sources) {
		const value = requestChanges.get(source.path) ?? text.get(source.path);
		if (value === undefined || createHash("sha256").update(value).digest("hex") !== source.baselineSha256) {
			throw new Error(`baseline_hash_mismatch:${source.file}`);
		}
		text.set(source.path, value);
	}
	if (patched) {
		for (const [path, value] of apply(readFileSync(join(root, PATCH), "utf8"), (path) => {
			const value = text.get(path);
			if (value === undefined) throw new Error(`refusal_source_missing:${path}`);
			return value;
		})) text.set(path, value);
	}
	return text;
}

export async function load(src: string, root: string, patched = true): Promise<Modules> {
	const { applyPatch: apply } = await import(join(src, "engine/apply-patch.ts"));
	const sources = loadSources(root, apply, patched);
	const source = (path: string) => {
		const text = sources.get(path);
		if (text === undefined) throw new Error(`source_missing:${path}`);
		return text;
	};
	const unexpected = () => { throw new Error("unexpected_external_boundary"); };
	const noop = () => {};
	const identity = <T>(value: T): T => value;
	const refusal = evaluate<{
		ClaudeSdkRefusalError: new (content: string, category?: string) => Error;
	} & Record<string, unknown>>(source(`${SUB}refusal.js`),
		[...source(`${SUB}refusal.js`).matchAll(/^export (?:function|class) (\w+)/gm)].map((match) => match[1] ?? ""));
	const errors = evaluate<Record<string, unknown> & {
		classifySdkError(error: unknown): { kind: string; retryable: boolean };
	}>(source(`${SUB}errors.js`), ["classifySdkError", "sdkAssistantFailure", "sdkResultFailure", "sdkResultFailureUsage"],
		{ ...refusal, rateLimitModelFamily: () => undefined });
	const failover = evaluate<Record<string, unknown> & {
		ClassifiedSdkError: new (classification: object, original: unknown, suppress: boolean) => Error;
		TURN_RETRY_SUPPRESSION_PREFIX: string;
		runFailover(options: object): AsyncIterable<unknown>;
	}>(source(`${SUB}failover.js`), ["ClassifiedSdkError", "runFailover", "TURN_RETRY_SUPPRESSION_PREFIX"], {
		clearExpiredBlocks: identity, AUTH_BLOCK_REPROBE_MS: 1, activeModelBlockUntil: () => undefined,
		mergeModelBlocks: identity, modelBlockKey: () => "synthetic", withModelBlock: () => ({}), usageLimitResetMs: () => undefined,
	});
	const pi = evaluate<Record<string, unknown> & {
		retryTransientCall(produce: () => Promise<unknown>, retry: (error: unknown) => boolean, policy: object, signal: AbortSignal | undefined, callbacks: object): Promise<unknown>;
	}>(source(`${PI}retry.js`), ["isRetryableAssistantError", "isRetryableErrorMessage", "retryTransientCall"],
		{ FORWARDED_EMPTY_RESPONSE_ERROR: "synthetic_empty", FORWARDED_EMPTY_TOOL_USE_ERROR: "synthetic_tool_empty" });
	const eventStream = evaluate<Record<string, unknown>>(source(`${PI}event-stream.js`), ["createAssistantMessageEventStream"]);
	const protocol = evaluate<Record<string, unknown>>(source(`${SUB}stream-protocol.js`),
		["emptyOutput", "errorMessage", "mapStopReason", "updateUsage", "asRecord", "mapToolArguments"], {
			calculateCost: noop, BUILTIN_SDK_TOOLS: [], TOOL_EXECUTION_DENIED_MESSAGE: "synthetic_denied",
			mapSdkToolNameToPi: identity, mapToolArgs: (_name: string, args: object) => args,
		});
	const streamEvents = evaluate<Record<string, unknown>>(source(`${SUB}stream-events.js`), ["applyStreamEvent"],
		{ ...protocol, parseStreamingJson: JSON.parse, mapSdkToolNameToPi: identity });
	class CredentialFailoverError extends Error {}
	class StreamDurationBudgetError extends Error {}
	class StreamIdleTimeoutError extends Error {}
	class SummarizationTotalBudgetError extends Error {}
	class SummarizationOverflowExhaustedError extends Error {}
	const failureTypes = { CredentialFailoverError, StreamDurationBudgetError, StreamIdleTimeoutError, SummarizationTotalBudgetError, SummarizationOverflowExhaustedError };
	const summaryClasses = evaluate<{
		SummaryRequestError: new (message: string, transient: boolean, failureKind: string | undefined, refused: boolean) => SummaryFailure;
	} & Record<string, unknown>>(source(`${COMPACTION}speculative.js`), ["SummaryRequestError", "SummaryGenerationError"], { ...failureTypes });
	const fallback = evaluate<{
		classifyRequiredCompactionFallbackFailure(error: unknown): string | undefined;
	}>(source(`${COMPACTION}deterministic-fallback.js`), ["classifyRequiredCompactionFallbackFailure"], {
		...failureTypes, ...summaryClasses, TURN_RETRY_SUPPRESSION_PREFIX: failover.TURN_RETRY_SUPPRESSION_PREFIX,
		stripTurnRetrySuppressionPrefix: identity,
	});
	const wrap = (error: Error, count: number, prefix: boolean): Error => {
		for (let index = 0; index < count; index++) error = new failover.ClassifiedSdkError({ kind: "other", retryable: false }, error, prefix);
		return error;
	};
	return {
		hashes: JSON.parse(readFileSync(join(root, FIXTURES, "sources.json"), "utf8")),
		classify: (explanation, wrappers) => errors.classifySdkError(wrap(new refusal.ClaudeSdkRefusalError(explanation), wrappers, true)),
		classifyOther: (error) => errors.classifySdkError(error),
		fallback: (refused, prefix, transient = false, failureKind) => fallback.classifyRequiredCompactionFallbackFailure(
			new summaryClasses.SummaryRequestError(`${prefix ? failover.TURN_RETRY_SUPPRESSION_PREFIX : ""}synthetic_failure`, transient, failureKind, refused)),
		run: async (scenario) => {
			// All counters are per scenario; boundaries never read a real credential, setting or executable.
			const counts = { dispatch: 0, retry: 0, spent: 0, failover: 0, fallback: 0, closed: 0, payload: 0 };
			const rejectRetry = () => { counts.retry++; throw new Error("unexpected_retry"); };
			const sdk = evaluate<{
				overrideSdkBoundary(override: object): void;
				resetSdkBoundary(): void;
			} & Record<string, unknown>>(source(`${SUB}sdk-boundary.js`), ["overrideSdkBoundary", "resetSdkBoundary", "getSdkBoundary"],
				{ loadedClaudeAgentSdk: unexpected, loadClaudeAgentSdk: unexpected });
			const store = {
				read: async () => ({ type: "oauth", accounts: [{ name: "synthetic-a", source: "env" }, { name: "synthetic-b", source: "env" }] }),
				modify: async () => { counts.spent++; return undefined; },
			};
			const attempt = evaluate<Record<string, unknown>>(source(`${SUB}auth-attempt.js`), ["createAttemptMessages"],
				{ subscriptionLimits: { record: unexpected }, claudeWindowsFromSdkEvent: unexpected, ANTHROPIC_SUBSCRIPTION_PROVIDER_ID: "synthetic-provider" });
			const lane = evaluate<{
				overrideAuthLaneBoundary(override: object): void;
				resetAuthLaneBoundary(): void;
			} & Record<string, unknown>>(source(`${SUB}auth-lane.js`), ["queryWithAuthLane", "overrideAuthLaneBoundary", "resetAuthLaneBoundary"], {
				...attempt, ...errors, ...refusal, createHash,
				AuthStorage: { create: unexpected }, getAgentDir: unexpected, loadAnthropicOAuth: unexpected,
				CredentialStoreBusyError: class extends Error {}, ANTHROPIC_SUBSCRIPTION_PROVIDER_ID: "synthetic-provider",
				emptyCredential: () => ({}), listAccounts: (credential: { accounts?: object[] }) => credential.accounts ?? [],
				envSlotToken: () => String(7), refreshSlot: unexpected, isBlockedFor: () => false,
				selectAccount: (accounts: object[]) => accounts[0], recoverAuthBlockedSlots: async ({ accounts }: { accounts: object[] }) => accounts,
				hasRequestOauthToken: () => false, mergeRequestAuthEnvironment: () => ({}), stripManagedAuthEnvironment: () => ({}),
				writeConfigDirCredential: unexpected, isGrantRejected: () => false, refreshFailure: identity,
				markLongContextRefused: rejectRetry, emitProviderAccountsChanged: () => { counts.failover++; },
				emitProviderAccountFailover: noop,
				runFailover: (options: object) => failover.runFailover({ ...options, sleep: rejectRetry }),
			});
			lane.overrideAuthLaneBoundary({ createStore: () => store, env: () => ({}), now: () => 0 });
			const settings = { tokenInjection: scenario.lane, resumeMode: "off" };
			const model = { id: "synthetic-model", api: "anthropic-subscription", provider: "anthropic-subscription", contextWindow: 200_000, maxTokens: 8192 };
			const explanation = scenario.explanation ?? "synthetic_refusal";
			sdk.overrideSdkBoundary({
				query: () => {
					counts.dispatch++;
					return {
						close: () => { counts.closed++; },
						interrupt: async () => {},
						async *[Symbol.asyncIterator]() {
							if (scenario.output) {
								yield { type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } };
								yield { type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "SYNTHETIC_PARTIAL" } } };
							}
							if (scenario.normal) {
								yield { type: "result", subtype: "success", result: "SYNTHETIC_SUMMARY", stop_reason: "end_turn",
									usage: { input_tokens: 11, output_tokens: 7, cache_read_input_tokens: 3, cache_creation_input_tokens: 2 } };
							} else if (scenario.wire === "throw") {
								throw wrap(new refusal.ClaudeSdkRefusalError(explanation, "synthetic_category"), scenario.wrappers ?? 1, scenario.prefix ?? false);
							} else if (scenario.wire === "assistant") {
								yield { type: "assistant", message: { stop_reason: "refusal", stop_details: { explanation, category: "synthetic_category" }, content: [] } };
							} else {
								yield { type: "system", subtype: "model_refusal_no_fallback", content: explanation, api_refusal_explanation: explanation, api_refusal_category: "synthetic_category" };
							}
						},
					};
				},
			});
			const adapter = evaluate<{
				streamAnthropicSubscription(model: object, context: object, options: object): AsyncIterable<{ type: string }> & { result(): Promise<Assistant> };
			}>(source(`${SUB}stream.js`), ["streamAnthropicSubscription"], {
				...eventStream, ...lane, ...errors, ...refusal, ...sdk, ...protocol, ...streamEvents,
				createAssistantMessageDiagnostic: unexpected, getSessionClaudeAccountPin: () => undefined,
				markColdSeedOverflow: noop, buildCustomToolServers: async () => undefined,
				defaultExecutableDeps: () => ({}), resolveClaudeCodeRun: () => ({ executable: "synthetic-cli" }),
				buildAnthropicSubscriptionQueryOptions: () => ({ env: {} }), buildDeferredPromptStream: identity,
				buildPromptBlocks: () => ({ blocks: [] }), dedupeUltraworkBlocks: identity, pinOneShotPromptCacheTtl: () => undefined,
				loadClaudeAgentSdk: async () => {}, emitContinuityObservation: unexpected, forgetBinding: unexpected,
				residentSessionMessages: unexpected, loadAnthropicSubscriptionProviderSettingsFromDisk: () => settings,
				resolveCompactionOwner: () => "senpi", resumeModeSource: () => "synthetic",
				withAuthGuidance: (_error: unknown, message: string) => message,
				toolWatch: { buildPromptNote: () => undefined }, resolveSdkTools: () => ({ sdkTools: [], customTools: [], customToolNameToSdk: {}, customToolNameToPi: {} }),
			});
			let response: Assistant | undefined;
			const events: string[] = [];
			const summary = evaluate<{
				runExtensionCompaction(context: object, snapshot: object): Promise<{ summary: string }>;
				SummaryRequestError: new (...args: never[]) => SummaryFailure;
			} & Record<string, unknown>>(source(`${COMPACTION}speculative.js`), ["runExtensionCompaction", "SummaryRequestError", "SummaryGenerationError"], {
				...failureTypes, ...pi, TURN_RETRY_SUPPRESSION_PREFIX: failover.TURN_RETRY_SUPPRESSION_PREFIX,
				hasCredentialHeaders: () => false, isContextOverflow: () => false, estimateTokens: () => 1,
				buildPrompt: () => ({ user: "SYNTHETIC_SUMMARIZE", system: "SYNTHETIC_SYSTEM" }), resolveInheritedTaskIntent: () => undefined,
				boundSummarizationInput: identity, pruneToolResults: identity, SUMMARIZATION_INPUT_BUDGET_RATIO: 0.8,
				createSummarizationDeadline: () => ({ attemptBudgetMs: () => 1000, remainingMs: () => 1000 }),
				summarizationTotalBudgetMs: () => 1000, summarizationMaxDurationMs: () => 1000,
				hasSummarizationReasoningOverride: () => false, allowSummarizationRetry: () => true,
				DEFAULT_SUMMARIZATION_RETRY_POLICY: { enabled: true, maxRetries: 1, baseDelayMs: 0, maxDelayMs: 0 },
				retryTransientCall: (produce: () => Promise<unknown>, retry: (error: unknown) => boolean, policy: object, signal: AbortSignal | undefined) =>
					pi.retryTransientCall(produce, retry, policy, signal, { onRetryScheduled: rejectRetry }),
				generateSummaryMessage: async () => {
					const stream = adapter.streamAnthropicSubscription(model, { messages: [] }, {
						streamKind: "auxiliary", toolChoice: "none", onPayload: async (payload: object) => {
							await Promise.resolve();
							counts.payload++;
							return payload;
						},
					});
					for await (const event of stream) events.push(event.type);
					response = await stream.result();
					return response;
				},
				isAssistantMessage: (message: Assistant) => message.role === "assistant",
				getSummaryText: (message: Assistant) => message.content.map((block) => block.text ?? "").join("").trim(),
				estimateContextTokens: () => ({ tokens: 1 }), convertToLlm: identity,
				extractTaskIntent: (text: string) => ({ summaryText: text }), computeStructuralYield: () => 1,
			});
			const recovery = evaluate<{
				classifyRequiredCompactionFallbackFailure(error: unknown): string | undefined;
			}>(source(`${COMPACTION}deterministic-fallback.js`), ["classifyRequiredCompactionFallbackFailure"], {
				...failureTypes, ...summary, TURN_RETRY_SUPPRESSION_PREFIX: failover.TURN_RETRY_SUPPRESSION_PREFIX,
				stripTurnRetrySuppressionPrefix: identity,
			});
			let summaryError: SummaryFailure | undefined;
			let result: { summary: string } | undefined;
			try {
				try {
					result = await summary.runExtensionCompaction({
						modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, ambient: true }) },
					}, { model, contextWindow: model.contextWindow, origin: "blocking", preparation: { messagesToSummarize: [], turnPrefixMessages: [], settings: {} } });
				} catch (error) {
					if (!(error instanceof summary.SummaryRequestError)) throw error;
					summaryError = error;
					if (recovery.classifyRequiredCompactionFallbackFailure(error) !== undefined) counts.fallback++;
				}
				if (!response) throw new Error("adapter_response_missing");
				return { response, summaryError, summary: result, events, counts };
			} finally {
				sdk.resetSdkBoundary();
				lane.resetAuthLaneBoundary();
			}
		},
	};
}
