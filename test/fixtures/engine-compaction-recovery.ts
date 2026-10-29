import { readFileSync } from "node:fs";
import { join } from "node:path";
import { evaluator } from "./engine-compaction-preservation.ts";
import { load as replay } from "../unit/engine-5148-provenance.guards.ts";

const CORE = "@code-yeongyu/senpi/dist/core/";
const COMPACT = `${CORE}extensions/builtin/compaction/`;
type Model = { provider: string; id: string; contextWindow: number; maxTokens: number; api: string };
type Message = { role: string; content: string; timestamp: number };
type Entry = { id: string; parentId: string | null; type: string; timestamp: string; message?: Message; details?: object };
type Projection = { usable: boolean; liveContextTokens: number; shortfallTokens: number };
type Plan = { summary: string; firstKeptEntryId: string; tokensBefore: number; tokensAfter: number };
export type Failure = { kind: string; provider?: string; model?: string; error?: string; inputTokens?: number;
	inputTokensSource?: string; requestSent?: boolean; retryAt?: number };
export type Event = { type: string; aborted?: boolean; accepted?: boolean; failure?: Failure; errorMessage?: string; model?: Model };
type Speculative = {
	summaryFailureDetails(value: object, model: Model, tokens?: number): Failure;
	compactionFailure(error: object, model?: Model): Failure;
	noteSummaryUnavailable(manager: object, model: Model, failure: Failure, now?: number): void;
	summaryUnavailable(manager: object, model: Model, now?: number): Failure | undefined;
	sanitizeSummaryDiagnostic(value: string): string;
	canStartSummary(context: object, snapshot: object): boolean;
};
type Methods = {
	_applyPendingModelSwitch(assistant?: object, skipAbortedCheck?: boolean): Promise<boolean>;
	_projectSwitchFit(model: Model): Projection;
	_emit(event: Event): void;
};

/** Complete shipped bodies; only UI, model hooks, and provider transport are external seams. */
export async function load(src: string, root: string) {
	const patched = await replay(src, root);
	const actual = process.env.ZGW_RECOVERY_SOURCE_ROOT;
	const sources = new Map(patched.paths.map((path) => [path, actual
		? readFileSync(join(actual, "node_modules", path), "utf8") : patched.source(path)]));
	const identity = <T>(value: T): T => value;
	const engine = evaluator(sources, {
		isVirtualModel: () => false, normalizeContext: identity, normalizeProviderId: identity, dropFailedAssistantTurns: identity,
		foldEnvironmentContextIntoNextUserMessage: identity, appendToolResultUserWords: identity,
		omitProviderRejectedImages: identity, copyContextProvenance: (_from: object, to: object) => to,
		ENVIRONMENT_CONTEXT_MESSAGE_TYPE: "public-environment",
	});
	const spec = engine.module<Speculative>(`${COMPACT}speculative.js`);
	const sessions = engine.module<{ buildSessionContext(entries: readonly Entry[]): { messages: Message[] } }>(`${CORE}session-manager.js`);
	const tokens = engine.module<{ estimateTokens(message: Message): number }>(`${CORE}compaction/compaction.js`);
	const estimate = engine.module<object>("@earendil-works/pi-ai/dist/utils/estimate.js");
	// The budget imports pi-ai's context estimator, not compaction's message-array estimator.
	const budgetEngine = evaluator(sources, { normalizeContext: identity, ...estimate });
	const budget = budgetEngine.module<{
		projectModelUsabilityBudget(input: object): Projection;
		ModelUsabilityBudgetError: new (projection: Projection) => Error;
	}>(`${COMPACT}model-usability-budget.js`);
	const slice = engine.module<object>(`${COMPACT}resume-slice.js`);
	const admission = engine.module<object>(`${COMPACT}switch-admission.js`);
	const methodNames = [
		"_applyPendingModelSwitch", "_summaryUnavailableForSwitch", "_projectSwitchFit", "applyResumeSlice",
		"_switchActiveModel", "_resolveCompactionModel", "_emit",
	];
	const agentSource = sources.get(`${CORE}agent-session.js`);
	if (!agentSource) throw new Error("fixture_agent_source_missing");
	const methods = engine.methods<Methods>(methodNames.filter((name) =>
		new RegExp(`^    (?:async )?${name}\\(`, "m").test(agentSource)), {
		...spec, ...slice, ...admission, ...budget, ...tokens,
		filterContextExcludedMessages: identity, heldSwitchOrigin: identity, modelChangeLogFields: identity,
		modelsAreEqual: (a: Model, b: Model) => a.provider === b.provider && a.id === b.id,
		supportsConfigurationUpdate: () => false,
	});
	return {
		source: patched.source,
		spec,
		startParked(autoEnabled?: boolean) {
			const model = { provider: "fake", id: "parked", api: "fake", contextWindow: 100000, maxTokens: 4096 };
			const manager = { getBranch: () => [] };
			if (autoEnabled === undefined) spec.noteSummaryUnavailable(manager, model, { kind: "quota", retryAt: Date.now() + 3600000 });
			const source = sources.get(`${COMPACT}index.js`);
			if (!source) throw new Error("fixture_start_source_missing");
			const start = source.indexOf("    function startSpeculativeCompaction(");
			const end = source.indexOf("\n    }\n", start);
			if (start < 0 || end < 0) throw new Error("fixture_start_method_missing");
			const ctx = { model, sessionManager: manager, getCompactionSettings: () => ({ enabled: autoEnabled }),
				getCompactionModel: () => model, getContextUsage: () => ({ tokens: 50000 }) };
			const snapshot = { model, branchEntries: [], promptVariant: "default", preparation: {
				messagesToSummarize: [{ role: "user", content: "public source" }], turnPrefixMessages: [],
			} };
			const dependencies = { canStartSummary: spec.canStartSummary, ctx,
				isAutomaticCompactionBlocked: () => false, createSpeculativeCompactionSnapshot: () => snapshot,
				getSummarizationTools: () => [], getLogger: () => ({ debug() {} }),
				generateCompaction: async () => undefined, trackSpeculativeJob: (job: object) => job,
				remoteCompactionDependencies: {} };
			return new Function(...Object.keys(dependencies), `let speculativeGeneration = 12, speculativeJob;
				${source.slice(start, end + 7)}
				startSpeculativeCompaction(ctx);
				startSpeculativeCompaction(ctx);
				return { generation: speculativeGeneration, job: speculativeJob !== undefined };`)(...Object.values(dependencies));
		},
		terminal(event: Event) {
			const events: Event[] = [];
			methods._emit.call({
				model: { provider: "fake", id: "fake-main" },
				_modelRuntime: { getModels: () => [{ provider: "fake", id: "fake-main" }, { provider: "chatgpt-subscription", id: "gpt-public-luna" }] },
				refreshLifecycle() {}, _logSessionEvent() {}, _eventListeners: [(value: Event) => events.push(value)],
			}, event);
			return events[0];
		},
		async pending(options: { blocked?: boolean; impossible?: boolean; aborted?: boolean; cancelled?: boolean; superseded?: boolean } = {}) {
			const model: Model = { provider: "fake", id: "fake-main", api: "openai-completions", contextWindow: 262144, maxTokens: 4096 };
			const target = { ...model, id: "fake-small", contextWindow: options.impossible ? 1024 : 131072 };
			const entries: Entry[] = Array.from({ length: 40 }, (_, index) => ({
				id: `public-${index}`, parentId: index ? `public-${index - 1}` : null,
				type: "message", timestamp: new Date(index).toISOString(),
				message: { role: index % 2 ? "assistant" : "user", content: "public ".repeat(3200), timestamp: index },
			}));
			const before = structuredClone(entries);
			const events: { event: Event; leaf: string | undefined; durable: string | undefined }[] = [];
			let summaryCalls = 0, fallbackClears = 0, durable: string | undefined;
			const manager = {
				getBranch: () => entries.slice(), getLeafId: () => entries.at(-1)?.id,
				buildSessionContext: () => sessions.buildSessionContext(entries),
				appendCompaction(summary: string, firstKeptEntryId: string, tokensBefore: number, details: object) {
					entries.push({ id: "public-checkpoint", parentId: entries.at(-1)?.id ?? null,
						type: "compaction", timestamp: new Date(100).toISOString(), details,
						...{ summary, firstKeptEntryId, tokensBefore } });
				},
				appendModelChange(provider: string, id: string) { durable = `${provider}/${id}`; },
			};
			const settings = { enabled: true, reserveTokens: 16384, keepRecentTokens: 20000, speculativeEnabled: false };
			const holder = {
				...methods,
				agent: { state: { model, messages: manager.buildSessionContext().messages, systemPrompt: "", tools: [],
					reasoningBaseline: undefined, thinkingLevel: "off", thinkingSelection: undefined }, abortServerSideFallback: false },
				get model(): Model { return this.agent.state.model; },
				sessionManager: manager, _userAbortGeneration: 0, _lastPrePromptCompactionAborted: false,
				_pendingModelSwitch: { model: target, persistDefault: false, origin: { source: "extension" }, projection: {} },
				_retryFallback: { activeState: {}, isProviderSpent: () => options.blocked ?? false, hasConfiguredChain: () => false,
					clearForManualModelChange() { fallbackClears++; } },
				_probeBackScheduler: { cancel() {} }, _scopedModels: [],
				_getCompactionSettings: () => settings,
				_modelRuntime: { getModels: () => [model, target], getAvailableSnapshot: () => [model, target], isFallbackEligible: () => true },
				_runPrePromptCompaction: async () => {
					summaryCalls++;
					holder._lastPrePromptCompactionAborted = options.cancelled ?? false;
					if (options.superseded) holder._pendingModelSwitch = { ...holder._pendingModelSwitch };
					return false;
				},
				_setThinkingLevel() {}, _getThinkingForModelSwitch: () => ({ level: "off", source: "default" }),
				_getDownswitchLiveContextTokens: () => holder._projectSwitchFit(target).liveContextTokens,
				_modelSelectionChangesContext: () => false, _invalidateCompactionForModelSelection() {},
				isFastModeActive: () => false, _resolveServiceTier() {}, _emitHighReasoningWarningIfNeeded() {},
				_emitModelSelect: async () => undefined, _emitServiceTierChangeIfNeeded() {},
				_assertModelUsableForSwitch: (next: Model) => {
					const projection = holder._projectSwitchFit(next);
					if (!projection.usable) throw new budget.ModelUsabilityBudgetError(projection);
				},
				settingsManager: { getAbortServerSideFallback: () => false },
				_sessionLogger: { info() {} }, _resumeSliceEvent: (plan: Plan) => ({ type: "resume_context_reduced", ...plan }),
				_clearPendingModelSwitch() {}, _recordRejectedModelChange() {},
				_emit: (event: Event) => events.push({ event, leaf: manager.getLeafId(), durable }),
			};
			holder._pendingModelSwitch.projection = holder._projectSwitchFit(target);
			if (options.blocked) spec.noteSummaryUnavailable?.(manager, model, { kind: "account_blocked", retryAt: Date.now() + 3600000 });
			let error: string | undefined;
			let applied = false;
			try { applied = await holder._applyPendingModelSwitch(options.aborted ? { stopReason: "aborted" } : undefined, true); }
			catch (value) { if (!(value instanceof Error)) throw value; error = value.message; }
			return { applied, error, model: holder.model, before, entries, events, summaryCalls, fallbackClears,
				projection: holder._projectSwitchFit(target), pending: holder._pendingModelSwitch };
		},
	};
}
export type Modules = Awaited<ReturnType<typeof load>>;
