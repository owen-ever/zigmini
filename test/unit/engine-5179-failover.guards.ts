import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { engineRoots } from "../fixtures/engine/compaction-original/lab.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// OMO 5.1.79 counterpart of engine-5151-failover (which stays as the 5.1.51 rollback guard). The pin comes from
// src/engine/compat.json, so the fixture, manifest and patch names follow it.
type Compat = { readonly omo: string; readonly senpi: string };
const PIN: Compat = JSON.parse(readFileSync(join(import.meta.dir, "../../src/engine/compat.json"), "utf8"));
const CORE = "@code-yeongyu/senpi/dist/core/";
const SUB = `${CORE}extensions/builtin/anthropic-subscription/`;
const POOL = `${CORE}credential-pool/`;
const SUMMARY = `${CORE}extensions/builtin/compaction/speculative-summary.js`;
export const FIXTURE = `test/fixtures/engine-${PIN.omo.replaceAll(".", "")}-pristine.json`;
const PREFIX = `host/omo-check/patches/omo-${PIN.omo}-`;
export const PATCHES = [`${PREFIX}rpc-port.patch`, `${PREFIX}compaction-port.patch`, `${PREFIX}provider-port.patch`,
	`${PREFIX}runtime-compat.patch`, `${PREFIX}compaction-recovery.patch`, `${PREFIX}provider-failover.patch`,
	`${PREFIX}compaction-long-context.patch`] as const;
export const MANIFEST = `${PREFIX}gateway-port.manifest.json`;
const FAILOVER_PATCH = PATCHES[5];
const LONG_CONTEXT_PATCH = PATCHES[6];
const SESSION = `${CORE}agent-session.js`;
const WINDOW = `${SUB}context-window.js`;
const SPECULATIVE = `${CORE}extensions/builtin/compaction/speculative.js`;
// 5.1.79 dropped the 5.1.51 failover.js hunk: upstream ClassifiedSdkError already keeps the provider error as .original.
// The stock file is a dependency of this fixture, so its hash binds it and no manifest patch may touch it.
const FAILOVER = `${SUB}failover.js`;
/**
 * Bug 678 (revision 23): the extra-usage-release patch changes this dependency of the failover engine, which evaluates it from the
 * replay; its manifest hashes bind it. Every other dependency stays byte-for-byte stock.
 */
const PATCHED_DEPENDENCIES: ReadonlySet<string> = new Set([`${CORE}subscription-limits/usage-capacity.js`]);
// The memory token estimate target (one 1.5 MB minified line) has its own guards in engine-5179-memory-receipts.
const RECEIPTS_PATCH = `omo-${PIN.omo}-memory-receipts.patch`;
// The guards replay PATCHES by position (stage 6 = before long context), so the manifest must start with them; the
// patches after them (memory receipts, then the later gateway patches with their own guards) follow the manifest.

type Manifest = {
	readonly upstream: Compat;
	readonly patches: readonly string[];
	readonly files: readonly { readonly path: string; readonly originalSha256: string; readonly patchedSha256: string }[];
};
type Classification = { readonly kind: string; readonly retryable: boolean; readonly modelFamily?: string };
type Account = { readonly name: string; readonly blockedUntil?: number; readonly blockReason?: string; readonly source?: string };
type FailoverEvent = { readonly nextAccount?: Account };
type Store = { read(id: string): Promise<unknown>; modify(id: string, fn: (value: unknown) => Promise<unknown>): Promise<void> };
type Model = { readonly provider: string; readonly id: string; readonly contextWindow: number; readonly maxTokens: number };
// `catalog` is the full model registry in registry order (default: session, then available); a catalog model outside
// the available snapshot is not usable. `blocked` models carry a recorded summary block (quota) in the real block store.
type Selection = { readonly session: Model; readonly available: readonly Model[]; readonly inputTokens: number; readonly override?: string;
	readonly catalog?: readonly Model[]; readonly blocked?: readonly Model[] };
type Resolver = (selection: Selection) => Model;
type Failure = { readonly kind: string; readonly provider?: string; readonly model?: string };
type Blocks = { summaryUnavailable(manager: object, model: Model): Failure | undefined; noteSummaryUnavailable(manager: object, model: Model, failure: Failure): void };
// `failures` maps a model id to the failure kind its summary request returns; other models answer.
// `unrecorded` keeps a failed model selectable, as if its block were never stored.
type SummaryRun = Selection & { readonly failures: Readonly<Record<string, string>>; readonly unrecorded?: boolean };
type SummaryOutcome = { readonly requests: readonly string[]; readonly summary?: string; readonly error?: Error & { readonly failure?: Failure } };
type Engine = {
	classify(error: unknown): Classification;
	classifyForRequest(error: unknown, legacy: boolean): Classification;
	stockClassify(error: unknown): Classification;
	runFailover(options: object): AsyncIterable<unknown>;
	selectAccount(accounts: readonly Account[], options: object): Account;
	AllAccountsBlockedError: new (...args: never[]) => Error;
	ClassifiedSdkError: new (...args: never[]) => Error & { readonly original: unknown; readonly classification: Classification; readonly poolState?: unknown };
	generateSummaryMessage(options: object): Promise<unknown>;
	affinityKey(options: object | undefined): string | undefined;
	laneSessionKey(input: { readonly sessionId?: string }): { readonly sessionKey?: string };
	resolveSummaryModel: Resolver;
	stockResolveSummaryModel: Resolver;
	runSummary(run: SummaryRun): Promise<SummaryOutcome>;
	sdkModelId(model: Model): string;
};
export interface Modules {
	readonly integrity: () => void;
	readonly engine: () => Engine;
}

function evaluate<T>(text: string, names: string, dependencies: object = {}): T {
	const body = text.replace(/^import [\s\S]*?;\n/gm, "")
		.replace(/^export \{[\s\S]*?;\n/gm, "")
		.replace(/\bexport (?=(?:async |const |let |class |function ))/g, "");
	return new Function(...Object.keys(dependencies), `${body}\nreturn {${names}};`)(...Object.values(dependencies));
}
function method(text: string, name: string, dependencies: object): (...args: never[]) => never {
	const start = text.search(new RegExp(`^    ${name}\\(`, "m"));
	const end = text.indexOf("\n    }\n", start);
	if (start < 0 || end < 0) throw new Error(`engine_5179_method_missing:${name}`);
	return new Function(...Object.keys(dependencies), `return {${text.slice(start, end + 7)}};`)(...Object.values(dependencies))[name];
}
function resolver(text: string, window: { CLAUDE_CODE_DEFAULT_CONTEXT_WINDOW: number; LEGACY_LONG_CONTEXT_MODEL_IDS: Set<string> }, blocks: Blocks,
	managers: WeakMap<Selection, object> = new WeakMap()): Resolver {
	const resolve = method(text, "_resolveCompactionModel", { ...window, ANTHROPIC_SUBSCRIPTION_PROVIDER_ID: "anthropic-subscription",
		summaryUnavailable: blocks.summaryUnavailable });
	return (selection) => {
		const { session, available, inputTokens, override, catalog = [session, ...available], blocked = [] } = selection;
		let sessionManager = managers.get(selection);
		if (!sessionManager) {
			sessionManager = {};
			for (const model of blocked) blocks.noteSummaryUnavailable(sessionManager, model, { kind: "quota", provider: model.provider, model: model.id });
		}
		const host = {
			_getCompactionSettings: () => ({ reserveTokens: 16384, ...(override === undefined ? {} : { model: override }) }),
			sessionManager,
			_modelRuntime: { getModels: () => catalog, getAvailableSnapshot: () => available, isFallbackEligible: () => true,
				getModel: (provider: string, id: string) => catalog.find((model) => model.provider === provider && model.id === id) },
			_retryFallback: { isProviderSpent: () => false },
		};
		return (resolve as unknown as (this: object, model: Model, tokens: number) => Model).call(host, session, inputTokens);
	};
}
// The shipped retry wrapper runs against the real resolver and block store; only one summary request is faked.
function summaryRunner(text: string, resolve: Resolver, blocks: Blocks, managers: WeakMap<Selection, object>): Engine["runSummary"] {
	const start = text.indexOf("export async function runExtensionCompaction(");
	const end = text.indexOf("\n}\n", start);
	if (start < 0 || end < 0) throw new Error("engine_5179_summary_wrapper_missing");
	const body = text.slice(start, end + 3).replace(/^export /, "");
	return async (run) => {
		const sessionManager = {};
		for (const model of run.blocked ?? []) blocks.noteSummaryUnavailable(sessionManager, model, { kind: "quota", provider: model.provider, model: model.id });
		managers.set(run, sessionManager);
		const requests: string[] = [];
		const select = () => resolve(run);
		const once = async () => {
			const model = select();
			if (requests.length >= 8) throw new Error("summary_loop");
			requests.push(model.id);
			const kind = run.failures[model.id];
			if (kind === undefined) return { summary: model.id };
			const failure = { kind, provider: model.provider, model: model.id };
			if (!run.unrecorded) blocks.noteSummaryUnavailable(sessionManager, model, failure);
			throw Object.assign(new Error(`summary_failed:${model.id}`), { failure });
		};
		const wrapper = new Function("selectSummaryModel", "runExtensionCompactionOnce", `${body}\nreturn runExtensionCompaction;`)(
			() => ({ selectedModel: select() }), once) as (context: object, snapshot: object, signal: AbortSignal) => Promise<{ summary: string }>;
		try { return { requests, summary: (await wrapper({}, {}, new AbortController().signal)).summary }; }
		catch (error) { return { requests, error: error as SummaryOutcome["error"] }; }
	};
}
function expression(text: string, pattern: RegExp, parameter: string): (value: never) => never {
	const found = pattern.exec(text)?.[1];
	if (!found) throw new Error(`engine_5179_expression_missing:${pattern.source}`);
	return new Function(parameter, `return (${found});`) as (value: never) => never;
}

function build(source: (path: string) => string, original: (path: string) => string, stage6: (path: string) => string): Engine {
	// The limit store is a live process cache; an empty snapshot is its state before any SDK response.
	const subscriptionLimits = { snapshot: () => [] };
	const scope = evaluate<Record<string, never>>(source(`${POOL}model-scope.js`),
		"rateLimitModelFamily,activeModelBlockUntil,mergeModelBlocks,modelBlockKey,pruneModelBlocks,withModelBlock");
	const { AUTH_BLOCK_REPROBE_MS } = evaluate<{ AUTH_BLOCK_REPROBE_MS: number }>(source(`${POOL}auth-reprobe.js`), "AUTH_BLOCK_REPROBE_MS");
	const { clockResetMs } = evaluate<{ clockResetMs: never }>(source("@earendil-works/pi-ai/dist/utils/retry-hint.js"), "clockResetMs");
	const { usageLimitResetMs } = evaluate<{ usageLimitResetMs: never }>(source(`${POOL}reset-time.js`), "usageLimitResetMs", { clockResetMs });
	const { applyAccountOrder } = evaluate<{ applyAccountOrder: never }>(source("@earendil-works/pi-ai/dist/auth/pool/select.js"), "applyAccountOrder");
	const order = evaluate<{ orderAccounts: never; preferHeadroom: never }>(source(`${POOL}selection-order.js`), "orderAccounts,preferHeadroom", { applyAccountOrder });
	const { roundRobinState } = evaluate<{ roundRobinState: never }>(source(`${POOL}round-robin-state.js`), "roundRobinState");
	const { usageShowsCapacity } = evaluate<{ usageShowsCapacity: never }>(source(`${CORE}subscription-limits/usage-capacity.js`), "usageShowsCapacity");
	const affinity = evaluate<{ AllAccountsBlockedError: Engine["AllAccountsBlockedError"]; selectAccount: Engine["selectAccount"]; clearExpiredBlocks: never }>(
		source(`${SUB}affinity.js`), "AllAccountsBlockedError,selectAccount,clearExpiredBlocks",
		{ createHash, activeModelBlockUntil: scope.activeModelBlockUntil, pruneModelBlocks: scope.pruneModelBlocks, roundRobinState,
			...order, subscriptionLimits, usageShowsCapacity });
	const recheck = evaluate<{ recheckSelection: never; unverifiedLimitBlock: never }>(source(`${SUB}limit-recheck.js`),
		"recheckSelection,unverifiedLimitBlock", { subscriptionLimits, currentPersonTurn: () => undefined });
	const limits = evaluate<{ isConfirmedAccountUsageLimit: never; usageLimitBlockMs: never }>(source(`${SUB}usage-limit-block.js`),
		"isConfirmedAccountUsageLimit,usageLimitBlockMs", { usageLimitResetMs, subscriptionLimits });
	const refusal = evaluate<{ isClaudeSdkRefusal: never; refusalError: never }>(source(`${SUB}refusal.js`), "isClaudeSdkRefusal,refusalError");
	// Account context only labels errors for guidance; it never changes a classification.
	const errorDeps = { rateLimitModelFamily: scope.rateLimitModelFamily, inheritAccountContext: (_event: unknown, error: unknown) => error,
		isClaudeSdkRefusal: refusal.isClaudeSdkRefusal };
	const errors = evaluate<{ classifySdkError: Engine["classify"]; sdkAssistantFailure: never; sdkResultFailure: never }>(
		source(`${SUB}errors.js`), "classifySdkError,sdkAssistantFailure,sdkResultFailure", errorDeps);
	const stock = evaluate<{ classifySdkError: Engine["classify"] }>(original(`${SUB}errors.js`), "classifySdkError", errorDeps);
	const retry = evaluate<{ classifyForRequest: Engine["classifyForRequest"] }>(source(`${SUB}long-context-retry.js`), "classifyForRequest",
		{ ...errors, refusalError: refusal.refusalError });
	const failover = evaluate<{ runFailover: Engine["runFailover"]; ClassifiedSdkError: Engine["ClassifiedSdkError"] }>(
		source(FAILOVER), "runFailover,ClassifiedSdkError", {
			AUTH_BLOCK_REPROBE_MS, activeModelBlockUntil: scope.activeModelBlockUntil, mergeModelBlocks: scope.mergeModelBlocks,
			modelBlockKey: scope.modelBlockKey, pruneModelBlocks: scope.pruneModelBlocks, withModelBlock: scope.withModelBlock,
			usageLimitResetMs, logAccountBlocked: () => {}, AllAccountsBlockedError: affinity.AllAccountsBlockedError,
			clearExpiredBlocks: affinity.clearExpiredBlocks, ...recheck, ...limits,
		});
	let request = 0;
	const summary = evaluate<{ generateSummaryMessage: Engine["generateSummaryMessage"] }>(source(SUMMARY), "generateSummaryMessage", {
		dropFailedAssistantTurns: (messages: unknown) => messages, sanitizeAnthropicPayload: (payload: unknown) => payload,
		uuidv7: () => `request-${++request}`, stream: () => { throw new Error("compat_stream_unexpected"); },
		estimateContextTokens: () => ({ lastUsageIndex: null, usageTokens: 0, trailingTokens: 1 }), estimateTokens: () => 1,
		consumeStreamWithIdleTimeout: async (_stream: unknown, options: { settle(): Promise<unknown> }) => options.settle(),
		DEFAULT_SUMMARIZATION_IDLE_TIMEOUT_MS: 1, summarizationMaxDurationMs: () => 1000,
		convertToLlm: (messages: unknown) => messages, getSessionContextEntryId: () => undefined, estimateTotalTokens: () => 10,
		repairOrphanedToolResults: (messages: unknown) => messages, normalizeSummarizationTurnOrder: (messages: unknown) => messages,
	});
	const window = evaluate<{ CLAUDE_CODE_DEFAULT_CONTEXT_WINDOW: number; LEGACY_LONG_CONTEXT_MODEL_IDS: Set<string>; sdkModelId(model: Model): string }>(
		source(WINDOW), "CLAUDE_CODE_DEFAULT_CONTEXT_WINDOW,LEGACY_LONG_CONTEXT_MODEL_IDS,sdkModelId", { longContextAvailable: () => true });
	const speculative = source(SPECULATIVE);
	const storeStart = speculative.indexOf("const summaryAvailability = new Map();");
	const storeEnd = speculative.indexOf("\n}\n", speculative.indexOf("export function noteSummaryUnavailable("));
	if (storeStart < 0 || storeEnd < 0) throw new Error("engine_5179_summary_store_missing");
	const blocks = evaluate<Blocks>(speculative.slice(storeStart, storeEnd + 3), "summaryUnavailable,noteSummaryUnavailable");
	const managers = new WeakMap<Selection, object>();
	const resolveSummaryModel = resolver(source(SESSION), window, blocks, managers);
	return {
		resolveSummaryModel, stockResolveSummaryModel: resolver(stage6(SESSION), window, blocks),
		runSummary: summaryRunner(speculative, resolveSummaryModel, blocks, managers),
		sdkModelId: window.sdkModelId,
		classify: errors.classifySdkError, classifyForRequest: retry.classifyForRequest, stockClassify: stock.classifySdkError,
		runFailover: failover.runFailover, selectAccount: affinity.selectAccount,
		AllAccountsBlockedError: affinity.AllAccountsBlockedError, ClassifiedSdkError: failover.ClassifiedSdkError,
		generateSummaryMessage: summary.generateSummaryMessage,
		affinityKey: expression(source(`${SUB}stream.js`), /const affinityKey = ([^;\n]+);/, "options") as Engine["affinityKey"],
		laneSessionKey: expression(source(`${SUB}auth-lane.js`),
			/\.\.\.\((input\.sessionId === undefined \? \{\} : \{ sessionKey: input\.sessionId \})\),/, "input") as Engine["laneSessionKey"],
	};
}

const NOW = 1_800_000_000_000;
const ONE_M = "API Error: Usage credits required for 1M context \u00b7 turn on usage credits at claude.ai/settings/usage, or use /model to switch to standard context (rate_limit)";
const RATE = "API Error: Request rejected (429) \u00b7 rate limited, slow down (rate_limit)";

function memoryStore(accounts: readonly Account[]): Store & { readonly writes: number } {
	let credential: unknown = { type: "oauth", accounts };
	let writes = 0;
	return {
		get writes() { return writes; },
		read: async () => credential,
		modify: async (_id, fn) => { writes += 1; credential = await fn(credential); },
	};
}
async function drain(stream: AsyncIterable<unknown>): Promise<unknown> {
	try {
		for await (const _event of stream) continue;
		return undefined;
	} catch (error) {
		return error;
	}
}
async function failoverRun(engine: Engine, failure: string,
	options: { sessionKey?: string; legacy?: boolean; accounts?: Account[]; selectAfterFailure?: () => Account } = {}) {
	const accounts = options.accounts ?? [{ name: "alpha", source: "oauth" }, { name: "beta", source: "oauth" }];
	const store = memoryStore(accounts);
	const attempts: string[] = [];
	const events: FailoverEvent[] = [];
	const thrown = await drain(engine.runFailover({
		accounts, store, providerId: "anthropic-subscription", now: () => NOW, model: "claude-opus-5-5",
		// selectAfterFailure replaces the selection that follows the first failed attempt.
		selectFn: (current: readonly Account[]) => attempts.length > 0 && options.selectAfterFailure ? options.selectAfterFailure()
			: engine.selectAccount(current, { now: NOW, model: "claude-opus-5-5",
				...(options.sessionKey === undefined ? {} : { sessionId: options.sessionKey }), accountOrder: ["alpha", "beta"] }),
		classify: (error: unknown) => engine.classifyForRequest(error, options.legacy ?? false),
		...(options.sessionKey === undefined ? {} : { sessionKey: options.sessionKey }),
		onFailover: (event: FailoverEvent) => { events.push(event); },
		runAttempt: async (account: Account) => {
			attempts.push(account.name);
			const failing = attempts.length === 1;
			return (async function* () {
				if (failing) throw new Error(failure);
				yield { type: "done" };
			})();
		},
	}));
	return { attempts, writes: store.writes, thrown, events };
}
async function summaryOptions(engine: Engine, sessionId: string | undefined): Promise<Record<string, unknown>> {
	let captured: Record<string, unknown> | undefined;
	const reply = { role: "assistant", content: [{ type: "text", text: "summary" }], stopReason: "stop" };
	await engine.generateSummaryMessage({
		context: {
			cwd: "/workspace",
			sessionManager: sessionId === undefined ? undefined : { getSessionId: () => sessionId },
			modelRegistry: { modelRuntime: { stream: (_model: unknown, _request: unknown, options: Record<string, unknown>) => {
				captured = options;
				return { result: async () => reply, [Symbol.asyncIterator]: async function* () {} };
			} } },
		},
		messages: [{ role: "user", content: "history", timestamp: 1 }],
		prompt: { system: "system", user: "summarize" },
		snapshot: { model: { provider: "anthropic-subscription", id: "claude-opus-5-5", api: "anthropic-messages", reasoning: false, maxTokens: 64000 },
			contextWindow: 200000 },
		auth: { apiKey: "fixture", headers: {} },
	});
	if (!captured) throw new Error("summary_options_missing");
	return captured;
}
function laneKey(engine: Engine, options: Record<string, unknown>): string | undefined {
	return engine.laneSessionKey({ sessionId: engine.affinityKey(options) }).sessionKey;
}

const OPUS: Model = { provider: "anthropic-subscription", id: "claude-opus-5-5", contextWindow: 1_000_000, maxTokens: 128_000 };
const SONNET_LEGACY: Model = { provider: "anthropic-subscription", id: "claude-sonnet-4-6", contextWindow: 1_000_000, maxTokens: 128_000 };
const SONNET_NATIVE: Model = { provider: "anthropic-subscription", id: "claude-sonnet-5-5", contextWindow: 1_000_000, maxTokens: 128_000 };
const HAIKU: Model = { provider: "anthropic-subscription", id: "claude-haiku-4-5", contextWindow: 200_000, maxTokens: 64_000 };
const SONNET_45: Model = { provider: "anthropic-subscription", id: "claude-sonnet-4-5", contextWindow: 200_000, maxTokens: 64_000 };
const SONNET_45_DATED: Model = { provider: "anthropic-subscription", id: "claude-sonnet-4-5-20250929", contextWindow: 200_000, maxTokens: 64_000 };
const SONNET_5: Model = { provider: "anthropic-subscription", id: "claude-sonnet-5", contextWindow: 1_000_000, maxTokens: 128_000 };
// Registry order of the pi-ai anthropic catalog: older Sonnets come first.
const SONNETS: readonly Model[] = [SONNET_45, SONNET_45_DATED, SONNET_LEGACY, SONNET_5, SONNET_NATIVE];
const api = (model: Model): Model => ({ ...model, provider: "anthropic" });
const LUNA: Model = { provider: "chatgpt-subscription", id: "gpt-6-luna", contextWindow: 400_000, maxTokens: 64_000 };
const ASTRA: Model = { provider: "chatgpt-subscription", id: "gpt-6-astra", contextWindow: 1_000_000, maxTokens: 64_000 };
const LARGE = 437_522;
function summarize(engine: Engine, model: Model): string {
	if (engine.sdkModelId(model).endsWith("[1m]")) throw new Error(ONE_M);
	return model.id;
}
function refusal(engine: Engine, model: Model): string | undefined {
	try {
		summarize(engine, model);
		return undefined;
	} catch (error) {
		return engine.classify(error).kind;
	}
}

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{ name: "5179 a summary over the standard window goes to the credit-free 1M main model", run: ({ engine }) => {
		const e = engine();
		const selection = { session: OPUS, available: [SONNET_LEGACY, OPUS], inputTokens: LARGE };
		const before = e.stockResolveSummaryModel(selection);
		strictEqual(before.id, "claude-sonnet-4-6");
		strictEqual(refusal(e, before), "long_context_unavailable");
		const after = e.resolveSummaryModel(selection);
		strictEqual(after.id, "claude-opus-5-5");
		strictEqual(refusal(e, after), undefined);
	} },
	{ name: "5179 a summary over the standard window goes to the credit-free 1M newest Sonnet", run: ({ engine }) => {
		const e = engine();
		for (const inputTokens of [LARGE, 450_000]) {
			const selection = { session: OPUS, available: [HAIKU, ...SONNETS, OPUS], inputTokens };
			strictEqual(e.stockResolveSummaryModel(selection).id, "claude-sonnet-4-6", String(inputTokens));
			const after = e.resolveSummaryModel(selection);
			strictEqual(after.id, "claude-sonnet-5-5", String(inputTokens));
			strictEqual(refusal(e, after), undefined);
		}
	} },
	{ name: "5179 a small summary also goes to the newest Sonnet", run: ({ engine }) => {
		const e = engine();
		for (const inputTokens of [0, 50_000, 150_000]) {
			const selection = { session: OPUS, available: [HAIKU, ...SONNETS, OPUS], inputTokens };
			strictEqual(e.stockResolveSummaryModel(selection).id, "claude-sonnet-4-5", String(inputTokens));
			strictEqual(e.resolveSummaryModel(selection).id, "claude-sonnet-5-5", String(inputTokens));
		}
		strictEqual(e.resolveSummaryModel({ session: OPUS, available: [SONNET_NATIVE, SONNET_5, OPUS], inputTokens: 0 }).id, "claude-sonnet-5-5");
	} },
	{ name: "5179 an unusable newest Sonnet hands the summary to the main model before older Sonnets", run: ({ engine }) => {
		const e = engine();
		const available = [HAIKU, SONNET_45, SONNET_LEGACY, SONNET_5, OPUS];
		for (const inputTokens of [0, 150_000, LARGE]) {
			strictEqual(e.resolveSummaryModel({ session: OPUS, available, inputTokens, catalog: [...available, SONNET_NATIVE] }).id, "claude-opus-5-5",
				String(inputTokens));
		}
	} },
	{ name: "5179 remaining Sonnets follow the main model newest first within their credit-free window", run: ({ engine }) => {
		const e = engine();
		const available = [OPUS, HAIKU, SONNET_45, SONNET_LEGACY, SONNET_5];
		const catalog = [...available, SONNET_NATIVE];
		strictEqual(e.resolveSummaryModel({ session: SONNET_45, available, inputTokens: LARGE, catalog }).id, "claude-sonnet-5");
		strictEqual(e.resolveSummaryModel({ session: SONNET_45, available, inputTokens: 100_000, catalog }).id, "claude-sonnet-4-5");
		// Without a Sonnet the main model comes first, even when another model precedes it in the registry.
		strictEqual(e.resolveSummaryModel({ session: OPUS, available: [HAIKU, OPUS], inputTokens: 50_000, catalog: [HAIKU, OPUS] }).id, "claude-opus-5-5");
	} },
	{ name: "5179 a legacy Sonnet never gets its credit-gated 1M window", run: ({ engine }) => {
		const e = engine();
		throws(() => e.resolveSummaryModel({ session: SONNET_LEGACY, available: [HAIKU, SONNET_45, SONNET_LEGACY], inputTokens: LARGE }),
			/No usable compaction model/);
		const after = e.resolveSummaryModel({ session: SONNET_LEGACY, available: [SONNET_LEGACY, SONNET_45, OPUS], inputTokens: LARGE });
		strictEqual(after.id, "claude-opus-5-5");
		strictEqual(refusal(e, after), undefined);
	} },
	{ name: "5179 an explicit compaction model wins over the newest Sonnet", run: ({ engine }) => {
		const e = engine();
		for (const inputTokens of [50_000, LARGE]) {
			const selection = { session: OPUS, available: [...SONNETS, OPUS], inputTokens, override: "anthropic-subscription/claude-opus-5-5" };
			strictEqual(e.resolveSummaryModel(selection).id, "claude-opus-5-5", String(inputTokens));
		}
	} },
	{ name: "5179 the Anthropic API provider keeps its summary model choice", run: ({ engine }) => {
		const e = engine();
		for (const inputTokens of [50_000, 150_000, LARGE]) {
			const selection = { session: api(OPUS), available: [...SONNETS.map(api), api(OPUS)], inputTokens };
			const stock = e.stockResolveSummaryModel(selection);
			strictEqual(e.resolveSummaryModel(selection).id, stock.id, String(inputTokens));
			strictEqual(stock.provider, "anthropic");
		}
		strictEqual(e.resolveSummaryModel({ session: api(OPUS), available: [...SONNETS.map(api), api(OPUS)], inputTokens: 50_000 }).id, "claude-sonnet-4-5");
	} },
	{ name: "5179 a blocked newest Sonnet hands the summary to the main model", run: ({ engine }) => {
		const e = engine();
		for (const inputTokens of [0, 50_000, LARGE]) {
			const selection = { session: OPUS, available: [...SONNETS, OPUS], inputTokens, blocked: [SONNET_NATIVE] };
			strictEqual(e.resolveSummaryModel(selection).id, "claude-opus-5-5", String(inputTokens));
		}
		strictEqual(e.resolveSummaryModel({ session: OPUS, available: [...SONNETS, OPUS], inputTokens: LARGE, blocked: [SONNET_NATIVE, OPUS] }).id,
			"claude-sonnet-5");
	} },
	{ name: "5179 every blocked candidate fails with the first candidate's block", run: ({ engine }) => {
		const e = engine();
		const selection = { session: OPUS, available: [SONNET_LEGACY, SONNET_5, SONNET_NATIVE, OPUS], inputTokens: LARGE,
			blocked: [OPUS, SONNET_5, SONNET_NATIVE] };
		const error = (() => { try { e.resolveSummaryModel(selection); } catch (value) { return value as Error & { failure?: Failure }; } })();
		strictEqual(error?.message, "Compaction summary provider unavailable");
		strictEqual(error?.failure?.kind, "quota");
		strictEqual(error?.failure?.model, "claude-sonnet-5-5");
	} },
	{ name: "5179 a blocked explicit compaction model still fails without a fallback", run: ({ engine }) => {
		const e = engine();
		const selection = { session: OPUS, available: [...SONNETS, OPUS], inputTokens: 50_000, override: "anthropic-subscription/claude-sonnet-5-5",
			blocked: [SONNET_NATIVE] };
		throws(() => e.resolveSummaryModel(selection), /Compaction summary provider unavailable/);
		throws(() => e.resolveSummaryModel({ session: ASTRA, available: [LUNA, ASTRA], inputTokens: 100_000, blocked: [LUNA] }),
			/Compaction summary provider unavailable/);
	} },
	{ name: "5179 a summary request blocked at runtime moves once to the next candidate", run: async ({ engine }) => {
		const e = engine();
		for (const kind of ["quota", "account_blocked"]) {
			const outcome = await e.runSummary({ session: OPUS, available: [...SONNETS, OPUS], inputTokens: LARGE, failures: { "claude-sonnet-5-5": kind } });
			deepStrictEqual(outcome.requests, ["claude-sonnet-5-5", "claude-opus-5-5"], kind);
			strictEqual(outcome.summary, "claude-opus-5-5");
		}
	} },
	{ name: "5179 runtime blocks on every candidate try each once and keep the first cause", run: async ({ engine }) => {
		const failures = { "claude-sonnet-5-5": "quota", "claude-opus-5-5": "account_blocked", "claude-sonnet-5": "quota" };
		const outcome = await engine().runSummary({ session: OPUS, available: [SONNET_LEGACY, SONNET_5, SONNET_NATIVE, OPUS], inputTokens: LARGE, failures });
		deepStrictEqual(outcome.requests, ["claude-sonnet-5-5", "claude-opus-5-5", "claude-sonnet-5"]);
		strictEqual(outcome.error?.message, "summary_failed:claude-sonnet-5-5");
		deepStrictEqual(outcome.error?.failure, { kind: "quota", provider: "anthropic-subscription", model: "claude-sonnet-5-5" });
	} },
	{ name: "5179 an explicit model or another failure is not retried", run: async ({ engine }) => {
		const e = engine();
		const explicit = await e.runSummary({ session: OPUS, available: [...SONNETS, OPUS], inputTokens: 50_000,
			override: "anthropic-subscription/claude-sonnet-5-5", failures: { "claude-sonnet-5-5": "quota" } });
		deepStrictEqual(explicit.requests, ["claude-sonnet-5-5"]);
		strictEqual(explicit.error?.message, "summary_failed:claude-sonnet-5-5");
		const timeout = await e.runSummary({ session: OPUS, available: [...SONNETS, OPUS], inputTokens: 50_000, failures: { "claude-sonnet-5-5": "timeout" } });
		deepStrictEqual(timeout.requests, ["claude-sonnet-5-5"]);
		strictEqual(timeout.error?.failure?.kind, "timeout");
		const luna = await e.runSummary({ session: ASTRA, available: [LUNA, ASTRA], inputTokens: 100_000, failures: { "gpt-6-luna": "quota" } });
		deepStrictEqual(luna.requests, ["gpt-6-luna"]);
		const later = await e.runSummary({ session: OPUS, available: [...SONNETS, OPUS], inputTokens: 50_000,
			failures: { "claude-sonnet-5-5": "quota", "claude-opus-5-5": "timeout" } });
		deepStrictEqual(later.requests, ["claude-sonnet-5-5", "claude-opus-5-5"]);
		strictEqual(later.error?.failure?.kind, "timeout");
	} },
	{ name: "5179 a model offered again after its block is not requested twice", run: async ({ engine }) => {
		const outcome = await engine().runSummary({ session: OPUS, available: [...SONNETS, OPUS], inputTokens: 50_000, unrecorded: true,
			failures: { "claude-sonnet-5-5": "quota" } });
		deepStrictEqual(outcome.requests, ["claude-sonnet-5-5"]);
		strictEqual(outcome.error?.message, "summary_failed:claude-sonnet-5-5");
	} },
	{ name: "5179 a summary inside the standard window keeps the light model", run: ({ engine }) => {
		const e = engine();
		for (const inputTokens of [0, 150_000, 200_000 - 32_768]) {
			const selection = { session: OPUS, available: [SONNET_LEGACY, OPUS], inputTokens };
			strictEqual(e.resolveSummaryModel(selection).id, "claude-sonnet-4-6", String(inputTokens));
			strictEqual(e.stockResolveSummaryModel(selection).id, "claude-sonnet-4-6", String(inputTokens));
		}
		strictEqual(e.resolveSummaryModel({ session: OPUS, available: [SONNET_LEGACY, OPUS], inputTokens: 200_000 - 32_767 }).id, "claude-opus-5-5");
	} },
	{ name: "5179 a legacy main model hands a large summary to another credit-free 1M model", run: ({ engine }) => {
		const e = engine();
		const selection = { session: SONNET_LEGACY, available: [HAIKU, SONNET_LEGACY, OPUS], inputTokens: LARGE };
		strictEqual(e.stockResolveSummaryModel(selection).id, "claude-sonnet-4-6");
		const after = e.resolveSummaryModel(selection);
		strictEqual(after.id, "claude-opus-5-5");
		strictEqual(refusal(e, after), undefined);
	} },
	{ name: "5179 an explicit compaction model still wins over the 1M choice", run: ({ engine }) => {
		const e = engine();
		const selection = { session: OPUS, available: [SONNET_LEGACY, OPUS], inputTokens: LARGE, override: "anthropic-subscription/claude-sonnet-4-6" };
		strictEqual(e.resolveSummaryModel(selection).id, "claude-sonnet-4-6");
		strictEqual(e.stockResolveSummaryModel(selection).id, "claude-sonnet-4-6");
	} },
	{ name: "5179 other providers keep their summary model choice", run: ({ engine }) => {
		const e = engine();
		for (const inputTokens of [100_000, 300_000, 700_000]) {
			const selection = { session: ASTRA, available: [LUNA, ASTRA], inputTokens };
			strictEqual(e.resolveSummaryModel(selection).id, e.stockResolveSummaryModel(selection).id, String(inputTokens));
		}
		throws(() => e.resolveSummaryModel({ session: LUNA, available: [LUNA, ASTRA], inputTokens: 700_000 }), /No usable compaction model/);
	} },
	{ name: "5179 one-m credits refusal is a long-context refusal only on a legacy request", run: ({ engine }) => {
		const e = engine();
		deepStrictEqual(e.stockClassify(new Error(ONE_M)), { kind: "rate_limit", retryable: true });
		deepStrictEqual(e.classify(new Error(ONE_M)), { kind: "long_context_unavailable", retryable: true });
		deepStrictEqual(e.classifyForRequest(new Error(ONE_M), true), { kind: "long_context_unavailable", retryable: true });
		deepStrictEqual(e.classifyForRequest(new Error(ONE_M), false), { kind: "other", retryable: false });
	} },
	{ name: "5179 existing phrases and real limits classify exactly as stock", run: ({ engine }) => {
		const e = engine();
		const texts = [
			"Extra usage is required for long context requests (rate_limit)",
			"Usage credits are required for long context (rate_limit)",
			"You've hit your session limit \u00b7 resets 5am (Asia/Seoul) (rate_limit)",
			"You've hit your weekly limit \u00b7 resets Mon 9am",
			"You've hit your Opus limit \u00b7 resets 8pm (rate_limit)",
			"Fable 5.1 requires usage credits. Switch to another model to continue. (rate_limit)",
			"Fable 5.1 requires usage credits. Switch to another model to continue.",
			RATE, "HTTP 529 overloaded", "HTTP 401 unauthorized", "socket hang up",
		];
		for (const text of texts) deepStrictEqual(e.classify(new Error(text)), e.stockClassify(new Error(text)), text);
		strictEqual(e.classify(new Error(texts[2]!)).kind, "rate_limit");
		strictEqual(e.classify(new Error(texts[0]!)).kind, "long_context_unavailable");
	} },
	{ name: "5179 legacy one-m refusal retries the same account once and blocks nothing", run: async ({ engine }) => {
		const result = await failoverRun(engine(), ONE_M, { sessionKey: "session-a", legacy: true });
		strictEqual(result.thrown, undefined);
		deepStrictEqual(result.attempts, ["alpha", "alpha"]);
		strictEqual(result.writes, 0);
		strictEqual(result.events.length, 0);
	} },
	{ name: "5179 summary request keeps a fresh request id and the caller session affinity", run: async ({ engine }) => {
		const e = engine();
		const options = await summaryOptions(e, "session-a");
		strictEqual(options.affinitySessionId, "session-a");
		ok(typeof options.sessionId === "string" && options.sessionId !== "session-a");
		strictEqual(laneKey(e, options), "session-a");
		const second = await summaryOptions(e, "session-a");
		ok(second.sessionId !== options.sessionId);
		// Without a session there is no affinity to keep; the fresh request id still keys the request alone.
		const sessionless = await summaryOptions(e, undefined);
		strictEqual("affinitySessionId" in sessionless, false);
		ok(typeof sessionless.sessionId === "string");
	} },
	{ name: "5179 summary rate limit with a session writes no shared block and tries one other account", run: async ({ engine }) => {
		const e = engine();
		const key = laneKey(e, await summaryOptions(e, "session-a"));
		strictEqual(key, "session-a");
		const result = await failoverRun(e, RATE, { sessionKey: key });
		strictEqual(result.thrown, undefined);
		strictEqual(result.writes, 0);
		strictEqual(result.attempts.length, 2);
		ok(result.attempts[1] !== result.attempts[0]);
		strictEqual(result.events.length, 1);
	} },
	{ name: "5179 a sessionless pool request still shares its block", run: async ({ engine }) => {
		const result = await failoverRun(engine(), RATE);
		strictEqual(result.writes, 1);
		strictEqual(result.attempts.length, 2);
	} },
	// Upstream behavior that replaced the dropped 5.1.51 failover.js hunk: the caller still sees the provider's own reason.
	{ name: "5179 upstream all accounts blocked keeps the provider failure as original and the pool as poolState", run: async ({ engine }) => {
		const e = engine();
		const accounts: Account[] = [{ name: "alpha", source: "oauth" }, { name: "beta", source: "oauth", blockedUntil: NOW + 60_000, blockReason: "rate_limit" }];
		const result = await failoverRun(e, RATE, { sessionKey: "session-a", accounts });
		const thrown = result.thrown as InstanceType<Engine["ClassifiedSdkError"]> & { readonly cause?: unknown };
		ok(thrown instanceof e.ClassifiedSdkError);
		strictEqual(thrown.message, RATE);
		deepStrictEqual(thrown.classification, { kind: "rate_limit", retryable: true });
		ok(thrown.original instanceof Error);
		strictEqual((thrown.original as Error).message, RATE);
		ok(thrown.poolState instanceof e.AllAccountsBlockedError);
		strictEqual((thrown.poolState as Error).name, "AllAccountsBlockedError");
		strictEqual(thrown.cause, thrown.poolState);
		deepStrictEqual(result.attempts, ["alpha"]);
		strictEqual(result.events.length, 1);
	} },
	{ name: "5179 upstream rethrows any other selection error unchanged", run: async ({ engine }) => {
		const own = new Error("selection cause");
		const carried = Object.assign(new Error("selection failed"), { original: own });
		const first = await failoverRun(engine(), RATE, { sessionKey: "session-a", selectAfterFailure: () => { throw carried; } });
		strictEqual(first.thrown, carried);
		strictEqual(carried.original, own);
		deepStrictEqual(first.attempts, ["alpha"]);
		const bare = new Error("selection failed without original");
		const second = await failoverRun(engine(), RATE, { sessionKey: "session-a", selectAfterFailure: () => { throw bare; } });
		strictEqual(second.thrown, bare);
		strictEqual("original" in bare, false);
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "5179 full pristine replay binds every original and patched target", run: ({ integrity }) => integrity() },
	...BEHAVIOR_GUARDS,
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: FAILOVER_PATCH, anchor: "+        /\\busage credits required for 1m context\\b/.test(text)) {", lines: 1 },
	{ file: FAILOVER_PATCH, anchor: "+            sessionId: uuidv7(),", lines: 1 },
	{ file: FAILOVER_PATCH, anchor: "+            ...(affinitySessionId ? { affinitySessionId } : {}),", lines: 1 },
	{ file: LONG_CONTEXT_PATCH, anchor: "+        const subscription = sessionModel.provider === ANTHROPIC_SUBSCRIPTION_PROVIDER_ID;", lines: 1 },
	{ file: LONG_CONTEXT_PATCH, anchor: "+        const creditFreeWindow = (model) => subscription && LEGACY_LONG_CONTEXT_MODEL_IDS.has(model.id) ? Math.min(", lines: 1 },
	{ file: LONG_CONTEXT_PATCH, anchor: "+            return match ? Number(match[1]) * 1000 + Number(match[2] ?? 0) : 0;", lines: 1 },
	{ file: LONG_CONTEXT_PATCH, anchor: "+        const sonnets = subscription ? chat.filter(", lines: 1 },
	{ file: LONG_CONTEXT_PATCH, anchor: "+        const candidates = subscription ? [...sonnets.slice(0, 1), sessionModel, ...sonnets.slice(1), ...available]", lines: 1 },
	{ file: LONG_CONTEXT_PATCH, anchor: "+            if (candidate.provider === sessionModel.provider && usable(candidate) && fits(candidate, creditFreeWindow(candidate))) {", lines: 1 },
	{ file: LONG_CONTEXT_PATCH, anchor: "+                if (subscription && summaryUnavailable(this.sessionManager, candidate)) {", lines: 1 },
	{ file: LONG_CONTEXT_PATCH, anchor: "+                    blocked ??= candidate;", lines: 1 },
	{ file: LONG_CONTEXT_PATCH, anchor: "+            return admit(blocked);", lines: 1 },
	{ file: LONG_CONTEXT_PATCH, anchor: "+        catch (error) { throw first ?? error; }", lines: 1 },
	{ file: LONG_CONTEXT_PATCH, anchor: "+        if (tried.has(key))", lines: 1 },
	{ file: LONG_CONTEXT_PATCH, anchor: "+        tried.add(key);", lines: 1 },
	{ file: LONG_CONTEXT_PATCH, anchor: "+            if (signal?.aborted || (error?.failure?.kind !== \"quota\" && error?.failure?.kind !== \"account_blocked\"))", lines: 1 },
	{ file: LONG_CONTEXT_PATCH, anchor: "+            first ??= error;", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "failover-comparison-flip", pattern: /!==|===/g, replace: (value) => value === "!==" ? "===" : "!==" },
	{ name: "one-m-phrase-dropped", pattern: /\.test\(text\)\) \{/g, replace: () => ".test(\"\")) {" },
	{ name: "summary-request-id-reused", pattern: /sessionId: uuidv7\(\),/g, replace: () => "sessionId: affinitySessionId," },
	{ name: "summary-affinity-dropped", pattern: /\.\.\.\(affinitySessionId \? \{ affinitySessionId \} : \{\}\),/g, replace: () => "...({})," },
	{ name: "standard-window-ignored", pattern: /Math\.min\(model\.contextWindow, CLAUDE_CODE_DEFAULT_CONTEXT_WINDOW\)/g, replace: () => "model.contextWindow" },
	{ name: "legacy-check-negated", pattern: /subscription && LEGACY_LONG_CONTEXT_MODEL_IDS\.has\(model\.id\)/g, replace: () => "subscription && !LEGACY_LONG_CONTEXT_MODEL_IDS.has(model.id)" },
	{ name: "window-dropped", pattern: /fits\(candidate, creditFreeWindow\(candidate\)\)/g, replace: () => "fits(candidate)" },
	{ name: "sonnet-minor-ignored", pattern: / \+ Number\(match\[2\] \?\? 0\)/g, replace: () => "" },
	{ name: "sonnet-order-reversed", pattern: /version\(right\) - version\(left\)/g, replace: () => "version(left) - version(right)" },
	{ name: "sonnet-pool-available-only", pattern: /chat\.filter\(/g, replace: () => "available.filter(" },
	{ name: "main-before-newest-sonnet", pattern: /\[\.\.\.sonnets\.slice\(0, 1\), sessionModel,/g, replace: () => "[sessionModel, ...sonnets.slice(0, 1)," },
	{ name: "remaining-sonnets-dropped", pattern: /\.\.\.sonnets\.slice\(1\), /g, replace: () => "" },
	{ name: "block-skip-dropped", pattern: /if \(subscription && summaryUnavailable\(this\.sessionManager, candidate\)\) \{/g, replace: () => "if (false) {" },
	{ name: "first-block-overwritten", pattern: /blocked \?\?= candidate;/g, replace: () => "blocked = candidate;" },
	{ name: "blocked-cause-dropped", pattern: /return admit\(blocked\);/g, replace: () => "return fail(\"quota\");" },
	{ name: "first-cause-dropped", pattern: /throw first \?\? error;/g, replace: () => "throw error;" },
	{ name: "tried-ignored", pattern: /if \(tried\.has\(key\)\)/g, replace: () => "if (false)" },
	{ name: "tried-not-recorded", pattern: /tried\.add\(key\);/g, replace: () => "void key;" },
	{ name: "first-overwritten", pattern: /first \?\?= error;/g, replace: () => "first = error;" },
	{ name: "subscription-order-dropped", pattern: /const candidates = subscription \?/g, replace: () => "const candidates = false ?" },
];

export async function load(src: string, root: string): Promise<Modules> {
	const compat: Compat = JSON.parse(readFileSync(join(root, "src/engine/compat.json"), "utf8"));
	const fixture: { readonly upstream: Compat; readonly sources: Readonly<Record<string, string | readonly string[]>>;
		readonly dependencyHashes: Readonly<Record<string, string>> } = JSON.parse(readFileSync(join(root, FIXTURE), "utf8"));
	const manifest: Manifest = JSON.parse(readFileSync(join(root, MANIFEST), "utf8"));
	const { applyPatch } = await import(join(src, "engine/apply-patch.ts"));
	// Lossless chunks keep public documentation from resembling a credential assignment.
	const originals = new Map(Object.entries(fixture.sources).map(([path, value]) => [path, typeof value === "string" ? value : value.join("")]));
	// Use the pinned stock tree for the two review-policy files, not copies of the already patched candidate.
	const { stock } = engineRoots();
	for (const path of [`${CORE}extensions/builtin/permission-system/parsers.js`, "omo-ai/plugin/extensions/omo-task.js"]) {
		originals.set(path, readFileSync(join(stock, "node_modules", path), "utf8"));
	}
	// Todo 30: every other target of the manifest's patches outside this fixture (the plugin bundle, the agent isolation
	// patches since revision 15) comes from the same pinned stock tree, so the replay below covers every listed patch.
	for (const patch of manifest.patches) {
		for (const line of readFileSync(join(root, "host/omo-check/patches", patch), "utf8").split("\n")) {
			const path = line.startsWith("+++ b/") ? line.slice(6) : null;
			if (path !== null && !originals.has(path)) originals.set(path, readFileSync(join(stock, "node_modules", path), "utf8"));
		}
	}
	const replay = (patches: readonly string[]) => {
		const sources = new Map(originals);
		for (const patch of patches) {
			const diff = readFileSync(join(root, "host/omo-check/patches", patch), "utf8");
			for (const [path, text] of applyPatch(diff, (path: string) => {
				const value = sources.get(path);
				if (value === undefined) throw new Error(`engine_5179_pristine_missing:${path}`);
				return value;
			})) sources.set(path, text);
		}
		return sources;
	};
	// Every manifest patch is replayed in full.
	const sources = replay(manifest.patches);
	const beforeLongContext = replay(manifest.patches.slice(0, 6));
	const read = (map: Map<string, string>) => (path: string) => {
		const text = map.get(path);
		if (text === undefined) throw new Error(`engine_5179_source_missing:${path}`);
		return text;
	};
	const hash = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");
	return {
		engine: () => build(read(sources), read(originals), read(beforeLongContext)),
		integrity: () => {
			deepStrictEqual(fixture.upstream, { omo: compat.omo, senpi: compat.senpi });
			deepStrictEqual(manifest.upstream, fixture.upstream);
			deepStrictEqual(manifest.patches.slice(0, PATCHES.length), PATCHES.map((path) => path.split("/").at(-1)));
			strictEqual(manifest.patches.indexOf(RECEIPTS_PATCH), PATCHES.length);
			strictEqual(new Set(manifest.patches).size, manifest.patches.length);
			// Every listed patch exists and is replayed above; every file a patch touches is bound by the manifest.
			const touched = new Set(manifest.patches.flatMap((patch) => readFileSync(join(root, "host/omo-check/patches", patch), "utf8")
				.split("\n").filter((line) => line.startsWith("+++ b/")).map((line) => line.slice(6))));
			deepStrictEqual([...touched].sort(), manifest.files.map((file) => file.path.replace(/^node_modules\//, "")).sort());
			const outside = manifest.files.map((file) => file.path.replace(/^node_modules\//, "")).filter((path) => !originals.has(path));
			deepStrictEqual(outside, []);
			// The dropped failover.js hunk: no patch binds the file, and it stays byte-for-byte stock after the replay.
			strictEqual(manifest.files.some((file) => file.path === `node_modules/${FAILOVER}`), false);
			ok(FAILOVER in fixture.dependencyHashes);
			for (const [path, expected] of Object.entries(fixture.dependencyHashes)) {
				const original = originals.get(path);
				if (original === undefined) throw new Error(`engine_5179_dependency_missing:${path}`);
				strictEqual(hash(original), expected, path);
				const bound = manifest.files.find((file) => file.path === `node_modules/${path}`);
				strictEqual(bound !== undefined, PATCHED_DEPENDENCIES.has(path), path);
				if (bound === undefined) strictEqual(sources.get(path), original, path);
				else strictEqual(hash(sources.get(path) ?? ""), bound.patchedSha256, path);
			}
			let bound = 0;
			for (const file of manifest.files) {
				const path = file.path.replace(/^node_modules\//, "");
				const original = originals.get(path), patched = sources.get(path);
				if (original === undefined || patched === undefined) throw new Error(`engine_5179_binding_missing:${path}`);
				strictEqual(hash(original), file.originalSha256, path);
				strictEqual(hash(patched), file.patchedSha256, path);
				bound++;
			}
			strictEqual(bound, manifest.files.length);
		},
	};
}
