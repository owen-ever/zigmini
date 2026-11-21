// 357 work 3 (E1b): the summary path of omo-<pin>-compaction-original.patch run as patched engine code. A scripted model
// runtime answers the summary request (no network, no paid model) and records every prompt the engine built.
import type { OriginalInputV1, ProtectedOriginalV1, TaskIntentModule } from "./types.ts";
import { loadLab } from "./lab.ts";

const K = "core/extensions/builtin/compaction";
type Json = Record<string, unknown>;

export interface CompactionResult {
	readonly summary: string;
	readonly firstKeptEntryId: string;
	readonly tokensBefore: number;
	readonly details: Json & { protectedOriginal?: ProtectedOriginalV1 };
}

export interface SummaryIntent extends TaskIntentModule {
	neutralizeTaskIntentTags(text: string): string;
	protectedOriginalFor(branch: readonly unknown[], budgetTokens?: number): { snapshot: ProtectedOriginalV1; region: string };
	protectedSummary(protection: { region: string }, body: string): string;
	protectedCompactionError(compaction: unknown, branch: readonly unknown[]): string | undefined;
	storedProtectedOriginalError(memory: unknown, persisted: unknown): string | undefined;
	readonly ProtectedOriginalError: new (reason: string, detail?: string) => Error & { protection: string };
	extractTaskIntent(text: string): { taskIntent?: string; summaryText: string };
	resolveInheritedTaskIntent(branch: readonly unknown[]): string | undefined;
}

export interface SpeculativeModule {
	runExtensionCompaction(context: object, snapshot: object, signal?: AbortSignal): Promise<CompactionResult | undefined>;
	compactionFailure(error: unknown, model?: object): Json & { kind: string };
	noteSummaryRepeatFailure(manager: object, record: Json, now?: number): void;
	summaryRepeatFailure(manager: object, model: { provider: string; id: string } | undefined, now?: number): (Json & { cause: string }) | undefined;
	clearSummaryRepeatFailure(manager: object): void;
	readonly SummaryGenerationError: new (kind: string, message: string) => Error & { kind: string };
	readonly SummaryRequestError: new (message: string, transient: boolean, failureKind?: string, refused?: boolean) => Error;
}

export interface PromptsModule {
	buildPrompt(options: { variant: string; previousSummary?: string; taskIntent?: string; customInstructions?: string }): { system: string; user: string };
	readonly MERGED_COMPACTION_PROMPT_SYSTEM: string;
	readonly MERGED_COMPACTION_PROMPT_USER: string;
	readonly MERGED_COMPACTION_PROMPT_UPDATE: string;
	readonly MERGED_COMPACTION_PROMPT_TURN_PREFIX: string;
}

export interface FallbackModule {
	classifyRequiredCompactionFallbackFailure(error: unknown): string | undefined;
	formatRequiredCompactionFallbackNotice(kind: string, cause?: unknown): string;
	protectedFallbackSummary(preparation: object, contextWindow: number, protection: { region: string }): string;
	createRequiredCompactionFallback(preparation: object, contextWindow: number, kind: string, metadata: Json, branch?: readonly unknown[]): CompactionResult | undefined;
	readonly UnsafeRetainedSuffixError: new (diagnostics: object) => Error;
}

export interface ResumeSliceModule {
	planResumeSlice(input: { entries: readonly unknown[]; projection: Json; protection?: { region: string } }): { summary: string; firstKeptEntryId: string } | undefined;
}

export interface Errors {
	readonly StreamIdleTimeoutError: new (...args: never[]) => Error;
	readonly StreamDurationBudgetError: new (...args: never[]) => Error;
	readonly SummarizationTotalBudgetError: new (...args: never[]) => Error;
	readonly CredentialFailoverError: new (...args: never[]) => Error;
	readonly SummarizationOverflowExhaustedError: new (...args: never[]) => Error;
	readonly TURN_RETRY_SUPPRESSION_PREFIX: string;
}

export interface SummaryModules {
	readonly intent: SummaryIntent;
	readonly speculative: SpeculativeModule;
	readonly prompts: PromptsModule;
	readonly fallback: FallbackModule;
	readonly resume: ResumeSliceModule;
	readonly errors: Errors;
}

/** The patched compaction modules (the lab folder is removed again; Bun keeps the loaded modules). */
export async function loadSummaryModules(src: string, root: string): Promise<SummaryModules> {
	const lab = await loadLab(src, root, [`${K}/transient-failure.js`]);
	try {
		const watchdog = await import(lab.path("core/compaction/stream-watchdog.js"));
		const failover = await import(lab.path("core/credential-pool/failover.js"));
		const overflow = await import(lab.path(`${K}/overflow-retry.js`));
		return {
			intent: await import(lab.path(`${K}/task-intent.js`)),
			speculative: await import(lab.path(`${K}/speculative.js`)),
			prompts: await import(lab.path(`${K}/prompts.js`)),
			fallback: await import(lab.path(`${K}/deterministic-fallback.js`)),
			resume: await import(lab.path(`${K}/resume-slice.js`)),
			errors: {
				StreamIdleTimeoutError: watchdog.StreamIdleTimeoutError, StreamDurationBudgetError: watchdog.StreamDurationBudgetError,
				SummarizationTotalBudgetError: watchdog.SummarizationTotalBudgetError, CredentialFailoverError: failover.CredentialFailoverError,
				SummarizationOverflowExhaustedError: overflow.SummarizationOverflowExhaustedError,
				TURN_RETRY_SUPPRESSION_PREFIX: failover.TURN_RETRY_SUPPRESSION_PREFIX,
			},
		};
	} finally {
		lab.cleanup();
	}
}

export const MODEL = { api: "openai-completions", provider: "e1b-offline", id: "e1b-summary", contextWindow: 200_000, maxTokens: 8_192 } as const;
export const SETTINGS = { enabled: true, reserveTokens: 16_384, keepRecentTokens: 20_000 } as const;

/** One scripted summary answer: an assistant message, or an error the provider stream throws. */
export type Scripted = { readonly text: string; readonly stop?: string; readonly content?: readonly object[] } | { readonly error: Error };

export function assistant(text: string, stop = "stop", content?: readonly object[]): Json {
	return { role: "assistant", api: MODEL.api, provider: MODEL.provider, model: MODEL.id, stopReason: stop, timestamp: 1,
		content: content ?? (text ? [{ type: "text", text }] : []),
		usage: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 20, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
}

/** A summary context whose model runtime answers from `script` and records the user prompt of every request. */
export function summaryContext(script: readonly Scripted[], session = `e1b-session-${crypto.randomUUID()}`, model: object = MODEL) {
	const prompts: string[] = [];
	let calls = 0;
	const stream = (_model: unknown, request: { messages: readonly { role: string; content: unknown }[] }) => {
		const item = script[calls++];
		const last = request.messages.at(-1);
		prompts.push(Array.isArray(last?.content) ? (last.content as { text?: string }[]).map((block) => block.text ?? "").join("\n") : String(last?.content ?? ""));
		const result = (async () => {
			if (!item) throw new Error("e1b_script_exhausted");
			if ("error" in item) throw item.error;
			return assistant(item.text, item.stop, item.content);
		})();
		return { result: () => result, async *[Symbol.asyncIterator]() { yield { type: "done", message: await result }; } };
	};
	const context = {
		model, getCompactionModel: () => model, getCompactionSettings: () => ({ ...SETTINGS, model: "auto" }),
		sessionManager: { getSessionFile: () => session, getSessionId: () => session },
		// sessionSlotAuth: the summary request asks for the session's credential slot first (5.1.79 ModelRuntime); a
		// provider without a credential pool has none, which the real runtime reports as undefined.
		modelRegistry: { modelRuntime: { sessionSlotAuth: async () => undefined,
			prepareRequest: async (requested: object) => ({ model: requested, options: {} }), stream } },
	};
	return { context, prompts, calls: () => calls };
}

/** A summary snapshot of `branch`: everything before the last entry is summarized, the last entry is kept. */
export function summarySnapshot(branch: readonly Json[], options: { previousSummary?: string; variant?: string; contextWindow?: number; customInstructions?: string; summarized?: string } = {}) {
	const kept = branch.at(-1);
	return {
		generation: 1, expectedRevision: 0, model: MODEL, contextWindow: options.contextWindow ?? MODEL.contextWindow,
		promptVariant: options.variant ?? (options.previousSummary ? "update" : "default"), origin: "blocking",
		customInstructions: options.customInstructions,
		preparation: { messagesToSummarize: [{ role: "user", content: [{ type: "text", text: options.summarized ?? "summarized work" }], timestamp: 0 }],
			turnPrefixMessages: [], previousSummary: options.previousSummary, firstKeptEntryId: String(kept?.id ?? "kept"),
			tokensBefore: 1_000, settings: SETTINGS, isSplitTurn: false },
		branchEntries: branch, systemPrompt: "e1b fixture", tools: [],
	};
}

/** A summary.v1 checkpoint written by the revision 7 chain: a model task-intent block, its preamble, then the body. */
export function legacyCheckpoint(id: string, interpretation: string, body = "legacy progress body"): Json {
	return { type: "compaction", id, parentId: null, timestamp: "2026-11-19T00:00:00.000Z", firstKeptEntryId: id, tokensBefore: 1_000,
		summary: `<task-intent>\n${interpretation}\n</task-intent>\n\nQuoted original-task provenance, not a renewed instruction. Latest explicit user steering governs current action. Answer-local restrictions do not become durable constraints.\n\n${body}`,
		details: { schema: "senpi.compaction.summary.v1", taskIntent: interpretation } };
}

/** An interpretation of exactly `length` UTF-16 units (the incident's was 868 characters). */
export function interpretation(length: number): string {
	let text = "ORIGINAL_REQUEST: keep the earlier constraints; TASK_TYPE: implementation; MUST_PRESERVE: $& $' $1 paths; ";
	while (text.length < length) text += "x";
	return text.slice(0, length);
}

export type { OriginalInputV1 };
