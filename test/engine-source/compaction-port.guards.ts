import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { assistant as replied, compactRemotely, CUT_OFF, remoteStreamReply, summarize, user as said } from "./compaction-recovery.guards.ts";

// The compaction-port patch (engine 5.1.188 source port of omo-5.1.79-compaction-port): a compaction that cannot apply
// keeps the previous context and says why (a typed `failure`), nothing rewrites what the model reads to make it fit, the
// summary model is chosen for the whole input (auto stays within the active provider, an explicit model never falls
// back), and the user's original intent and words survive a summary as quoted provenance.
const NAME = "compaction-port";
const DIR = "packages/coding-agent/src/core/extensions/builtin/compaction";
const AGENT_SESSION = "packages/coding-agent/src/core/agent-session.ts";
const PLACED = [
	"task-intent.ts",
	"prompts.ts",
	"emergency-prune.ts",
	"speculative.ts",
	"speculative-summary.ts",
	"deterministic-fallback.ts",
	"rejected-recovery.ts",
	"context-pipeline.ts",
	"context-reduction-handoff.ts",
	"extension-wiring.ts",
	"openai-remote.ts",
	"openai-remote-convert.ts",
	"openai-remote-schema.ts",
	"openai-remote-replay.ts",
	"openai-remote-responses-v2.ts",
	"openai-remote-timeout.ts",
].map((file) => `${DIR}/${file}`);
const TARGETS = [
	AGENT_SESSION,
	"packages/coding-agent/src/core/compaction/compaction.ts",
	...[
		"context-pipeline.ts",
		"context-reduction-handoff.ts",
		"context-reduction-lifecycle.ts",
		"deterministic-fallback.ts",
		"emergency-prune.ts",
		"extension-wiring.ts",
		"index.ts",
		"lane-policy.ts",
		"openai-remote-convert.ts",
		"openai-remote-replay.ts",
		"openai-remote-responses-v2.ts",
		"openai-remote-schema.ts",
		"openai-remote-timeout.ts",
		"openai-remote.ts",
		"prompts.ts",
		"rejected-recovery.ts",
		"speculative-summary.ts",
		"speculative.ts",
		"task-intent.ts",
	].map((file) => `${DIR}/${file}`),
	"packages/coding-agent/src/core/extensions/runner.ts",
	"packages/coding-agent/src/core/extensions/types.ts",
];

type Fields = Record<string, unknown>;
type Fn = (...args: never[]) => unknown;
type Failure = { kind: string; provider?: string; model?: string };
type Settled = { value: unknown; error?: undefined } | { value?: undefined; error: unknown };

export interface Modules {
	/** Placed builtin compaction modules, by file name. */
	readonly builtin: Readonly<Record<string, Fields>>;
	/** `AgentSession.prototype._resolveCompactionModel` of this source, run against a fake session. */
	readonly resolve: (host: unknown, sessionModel: unknown, inputTokens?: number) => unknown;
	readonly targets: readonly string[];
}

/** The resolver alone: it reads only `this`, so its text is transpiled into a class of its own and imported. */
async function loadResolver(text: string): Promise<Modules["resolve"]> {
	const start = text.indexOf("\tprivate _resolveCompactionModel(");
	ok(start >= 0, "agent-session.ts has no _resolveCompactionModel");
	const end = text.indexOf("\n\t}\n", start);
	const code = new Bun.Transpiler({ loader: "ts" }).transformSync(
		`export class Resolver {\n${text.slice(start, end + 3)}\n}\n`,
	);
	// A folder of its own: Bun does not see a file that was added to a folder it has listed before.
	const folder = mkdtempSync(join(tmpdir(), "zgw-compaction-resolver-"));
	const file = join(folder, "resolver.mjs");
	writeFileSync(file, code);
	try {
		const { Resolver } = (await import(file)) as { Resolver: { prototype: Fields } };
		const method = Resolver.prototype._resolveCompactionModel as (this: unknown, ...args: unknown[]) => unknown;
		return (host, sessionModel, inputTokens) => method.call(host, sessionModel, inputTokens);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const placed = await importPlaced(source, PLACED);
	const builtin = Object.fromEntries(PLACED.map((path) => [path.slice(DIR.length + 1), placed[path] as Fields]));
	return { builtin, resolve: await loadResolver(source.read(AGENT_SESSION)), targets: source.targets };
}

/** A named export, asserted present so an engine without the patch fails by assertion, not by a TypeError. */
function need<T extends Fn>(module: Fields | undefined, name: string): T {
	const value = module?.[name];
	ok(typeof value === "function", `missing export ${name}`);
	return value as T;
}

function settle(run: () => unknown): Settled {
	try {
		return { value: run() };
	} catch (error) {
		return { error };
	}
}

async function settleAsync(run: () => Promise<unknown>): Promise<Settled> {
	try {
		return { value: await run() };
	} catch (error) {
		return { error };
	}
}

function failureOf(outcome: Settled): Failure | undefined {
	if (outcome.error === undefined) return undefined;
	const failure = (outcome.error as { failure?: unknown }).failure;
	return typeof failure === "object" && failure !== null ? (failure as Failure) : undefined;
}

interface TestModel {
	provider: string;
	id: string;
	name: string;
	api: string;
	baseUrl: string;
	reasoning: boolean;
	input: string[];
	cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
	contextWindow: number;
	maxTokens: number;
}

function model(provider: string, id: string, contextWindow = 200_000): TestModel {
	return {
		provider,
		id,
		name: id,
		api: "openai-completions",
		baseUrl: "",
		reasoning: false,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow,
		maxTokens: 8192,
	};
}

const usage = {
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 0,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

function assistant(text: string, stopReason = "stop", provider = "openai", modelId = "gpt-x"): Fields {
	return {
		role: "assistant",
		content: [{ type: "text", text }],
		api: "openai-completions",
		provider,
		model: modelId,
		usage,
		stopReason,
		timestamp: 0,
	};
}

function user(text: string): Fields {
	return { role: "user", content: text, timestamp: 0 };
}

function messageEntry(id: string, message: Fields, parentId: string | null = null): Fields {
	return { type: "message", id, parentId, timestamp: "2026-01-01T00:00:00.000Z", message };
}

interface ResolverOptions {
	override?: string;
	chat: TestModel[];
	available?: TestModel[];
	authProviders?: string[];
	spentProviders?: string[];
}

/** The fields `_resolveCompactionModel` reads, old and new, with an availability snapshot already published. */
function resolverHost(options: ResolverOptions): unknown {
	const auth = new Set(options.authProviders ?? options.chat.map((entry) => entry.provider));
	const available = options.available ?? options.chat.filter((entry) => auth.has(entry.provider));
	const spent = (target: { provider: string }) => options.spentProviders?.includes(target.provider) === true;
	return {
		_getCompactionSettings: () => ({ model: options.override, reserveTokens: 16_384, keepRecentTokens: 20_000 }),
		_modelRuntime: {
			getModels: () => options.chat,
			getAvailableSnapshot: () => available,
			getModel: (provider: string, id: string) =>
				options.chat.find((entry) => entry.provider === provider && entry.id === id),
			hasFreshAvailabilitySnapshot: () => true,
			hasConfiguredAuth: (provider: string) => auth.has(provider),
			isFallbackEligible: () => true,
		},
		_retryFallback: {
			isSpent: spent,
			isProviderSpent: (provider: string) => spent({ provider }),
			compactionFallbackCandidates: () => [],
			spentError: () => undefined,
			accountResetAt: () => undefined,
			widenedFamiliesOf: () => [],
		},
		settingsManager: { getRetryFallbackSettings: () => ({}) },
		thinkingLevel: "off",
		_pendingModelSwitch: undefined,
		_runtimeMessages: () => [],
		_compactionModelFallbackNotice: undefined,
		_logCompactionModelFallback: () => {},
		_sessionLogger: { warn: () => {} },
	};
}

const OPUS = model("anthropic-subscription", "claude-opus-5-5");
const SONNET = model("anthropic-subscription", "claude-sonnet-5-6");
const GPT = model("openai", "gpt-x");
const ELSEWHERE = model("moonshotai", "kimi-k3", 1_000_000);

/** A summary stream that answers `reply` and records what each request carried. */
function summaryContext(options: {
	reply: Fields;
	selected: TestModel;
	session: TestModel;
	override?: string;
	calls: { provider: string; options: Fields }[];
}): Fields {
	return {
		cwd: tmpdir(),
		model: options.session,
		sessionManager: { getSessionId: () => "session-1", getBranch: async () => [] },
		modelRegistry: {
			// Only the session's provider has a login or key.
			getApiKeyAndHeaders: async (target: TestModel) =>
				target.provider === options.session.provider ? { ok: true, apiKey: "test-key" } : { ok: false, error: "no credentials" },
			modelRuntime: {
				stream: (target: TestModel, _context: unknown, requestOptions: Fields) => {
					options.calls.push({ provider: target.provider, options: requestOptions });
					return {
						async *[Symbol.asyncIterator]() {},
						result: async () => options.reply,
					};
				},
			},
		},
		getContextUsage: () => undefined,
		getCompactionSettings: () => ({ reserveTokens: 16_384, keepRecentTokens: 20_000, enabled: true, model: options.override }),
		getCompactionModel: () => options.selected,
		getMessageRevision: () => 0,
		applyCompaction: async () => ({ applied: true, reason: "ok" }),
	};
}

function summarySnapshot(session: TestModel): Fields {
	return {
		generation: 1,
		expectedRevision: 0,
		model: session,
		contextWindow: session.contextWindow,
		preparation: {
			messagesToSummarize: [user("Please port the patch and keep every test.")],
			turnPrefixMessages: [],
			firstKeptEntryId: "entry-2",
			tokensBefore: 100,
			isSplitTurn: false,
			settings: { reserveTokens: 16_384, keepRecentTokens: 20_000, enabled: true },
		},
		branchEntries: [],
		promptVariant: "default",
		origin: "core-route",
	};
}

/** The placed modules by their path, as the shared runners of compaction-recovery.guards.ts read them. */
const byPath = ({ builtin }: Modules) => ({ at: (path: string): Fields => builtin[path.slice(path.lastIndexOf("/") + 1)] ?? {} });

const LONG_INTENT = `ORIGINAL_REQUEST: ${"keep the exact words ".repeat(300)}`.trim();
const RETRYABLE_MESSAGE = "overloaded_error: Overloaded";

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the full task intent is kept as provenance and only the details copy is capped",
		run({ builtin }) {
			const intent = builtin["task-intent.ts"];
			const extract = need<(text: string) => { taskIntent?: string; summaryText: string }>(intent, "extractTaskIntent");
			const metadata = need<(text: string | undefined) => string | undefined>(intent, "taskIntentMetadata");
			const summary = need<(body: string, taskIntent: string | undefined) => string>(intent, "taskIntentSummary");
			const parsed = extract(`<task-intent>\n${LONG_INTENT}\n</task-intent>\n<summary>\nBODY\n</summary>`);
			strictEqual(parsed.taskIntent, LONG_INTENT);
			strictEqual(parsed.summaryText, "BODY");
			ok(Buffer.byteLength(metadata(LONG_INTENT) ?? "") <= 4096);
			ok(LONG_INTENT.startsWith(metadata(LONG_INTENT) ?? "-"));
			const stored = summary("BODY", "INTENT");
			deepStrictEqual(extract(stored).taskIntent, "INTENT");
			ok(stored.endsWith("BODY"));
			strictEqual(summary("BODY", undefined), "BODY");
		},
	},
	{
		name: "an inherited intent is read from remote checkpoints and from the stored summary text, uncapped",
		run({ builtin }) {
			const intent = builtin["task-intent.ts"];
			const inherit = need<(entries: unknown[]) => string | undefined>(intent, "resolveInheritedTaskIntent");
			const summary = need<(body: string, taskIntent: string | undefined) => string>(intent, "taskIntentSummary");
			const remote = {
				type: "compaction",
				summary: "remote checkpoint",
				details: { schema: "senpi.compaction.openai-remote.v1", intentProtection: { taskIntent: "REMOTE INTENT", sources: [] } },
			};
			strictEqual(inherit([remote]), "REMOTE INTENT");
			const local = {
				type: "compaction",
				summary: summary("BODY", LONG_INTENT),
				details: { schema: "senpi.compaction.summary.v1", taskIntent: LONG_INTENT.slice(0, 100) },
			};
			strictEqual(inherit([remote, local]), LONG_INTENT);
		},
	},
	{
		name: "remote input quotes the user's words once: the own copy is dropped by its hidden id, a look-alike stays",
		run({ builtin }) {
			const intent = builtin["task-intent.ts"];
			const collect = need<(entries: unknown[]) => { taskIntent?: string; sources: { id: string; text: string }[] }>(
				intent,
				"collectIntentProtection",
			);
			const protect = need<(input: Fields[], protection: unknown) => Fields[]>(intent, "protectedRemoteInput");
			const protection = collect([messageEntry("u1", user("fix the build")), messageEntry("a1", assistant("ok"), "u1")]);
			deepStrictEqual(protection.sources, [{ id: "u1", text: "fix the build" }]);
			const own: Fields = { role: "user", content: [{ type: "input_text", text: "fix the build" }] };
			Object.defineProperty(own, "__senpiCompactionSourceId", { value: "u1" });
			const lookAlike: Fields = { role: "user", content: [{ type: "input_text", text: "fix the build" }] };
			const native: Fields = { type: "compaction", encrypted_content: "opaque" };
			const once = protect([own, lookAlike, native], protection);
			strictEqual(once.length, 3);
			strictEqual(once[0], lookAlike);
			strictEqual(once[1], native);
			const quoted = JSON.stringify(once[2]);
			ok(quoted.includes("source-user-text") && quoted.includes("fix the build"));
			// Replaying a protected input again replaces its quoting item instead of stacking a second one.
			strictEqual(protect(once, protection).length, 3);
		},
	},
	{
		name: "the update prompt quotes the intent alone inside its block, and a split turn is summarized like an update",
		run({ builtin }) {
			const build = need<(options: Fields) => { system: string; user: string }>(builtin["prompts.ts"], "buildPrompt");
			const update = build({ variant: "update", previousSummary: "PREVIOUS", taskIntent: "ORIGINAL TASK" }).user;
			ok(update.includes("<task-intent>\nORIGINAL TASK\n</task-intent>"));
			strictEqual(
				build({ variant: "turn_prefix", previousSummary: "PREVIOUS", taskIntent: "ORIGINAL TASK" }).user,
				update,
			);
			strictEqual(build({ variant: "turn_prefix" }).user, build({ variant: "default" }).user);
		},
	},
	{
		name: "an oversized context is sent whole: the emergency prune only reports that compaction is needed",
		run({ builtin }) {
			const prune = need<(messages: Fields[], contextWindow: number) => { messages: Fields[]; needsAggressiveCompaction: boolean }>(
				builtin["emergency-prune.ts"],
				"hardLimitEmergencyPrune",
			);
			const messages = [user("start"), toolResult("x ".repeat(20_000))];
			const result = prune(messages, 1000);
			strictEqual(result.messages, messages);
			strictEqual(result.needsAggressiveCompaction, true);
		},
	},
	{
		name: "the context hook never shortens a tool result; over the ceiling it marks compaction as required",
		run({ builtin }) {
			const build = need<(input: Fields) => Fields[]>(builtin["context-pipeline.ts"], "buildCompactionContext");
			const big = "line of tool output\n".repeat(4000);
			const state: Fields = {};
			const outgoing = build({
				event: { messages: [user("read the log"), toolCall("call-1"), toolResult(big, "call-1")] },
				ctx: { model: GPT },
				branchEntries: [],
				contextWindow: 8000,
				promptContextWindow: 6000,
				toolAdmissionEnabled: true,
				breakerFallback: true,
				laneOwnsCompaction: false,
				contextReductionState: Object.assign(state, freshReductionState(builtin)),
				reductionCeilingTokens: 5000,
				emergencyPruneLatch: { engaged: false },
			});
			ok(JSON.stringify(outgoing).includes(JSON.stringify(big).slice(1, -1)));
			strictEqual(state.compactionRequired, true);
		},
	},
	{
		name: "a refused summary is never rebuilt without the model, even when it looks like a truncated stream",
		run({ builtin }) {
			const classify = need<(error: unknown) => string | undefined>(
				builtin["deterministic-fallback.ts"],
				"classifyRequiredCompactionFallbackFailure",
			);
			const SummaryRequestError = builtin["speculative.ts"]?.SummaryRequestError as new (
				message: string,
				transient: boolean,
				failureKind?: string,
				refused?: boolean,
			) => Error;
			strictEqual(classify(new SummaryRequestError("refused", true, "upstream-stream-truncated", true)), undefined);
			strictEqual(
				classify(new SummaryRequestError("cut", true, "upstream-stream-truncated", false)),
				"upstream-stream-truncated",
			);
		},
	},
	{
		name: "every compaction error maps to a typed failure, and only an untyped provider failure may retry",
		run({ builtin }) {
			const speculative = builtin["speculative.ts"];
			const failureOfError = need<(error: unknown, model?: { provider: string; id: string }) => Failure>(
				speculative,
				"compactionFailure",
			);
			const retryable = need<(error: unknown) => boolean>(speculative, "isRetryableSummaryAttempt");
			const SummaryRequestError = speculative?.SummaryRequestError as new (
				message: string,
				transient: boolean,
				failureKind?: string,
				refused?: boolean,
			) => Error;
			const SummaryGenerationError = speculative?.SummaryGenerationError as new (kind: string, message: string) => Error;
			deepStrictEqual(failureOfError(new Error("boom"), GPT), { kind: "provider", provider: "openai", model: "gpt-x" });
			deepStrictEqual(
				failureOfError(Object.assign(new Error("x"), { failure: { kind: "quota", provider: "p", model: "m" } }), GPT),
				{ kind: "quota", provider: "p", model: "m" },
			);
			strictEqual(failureOfError(new SummaryRequestError("no", false, undefined, true)).kind, "refused");
			strictEqual(failureOfError(new SummaryGenerationError("empty", "empty")).kind, "empty");
			strictEqual(failureOfError(Object.assign(new Error("x"), { kind: "not-a-kind" })).kind, "provider");
			strictEqual(retryable(Object.assign(new Error(RETRYABLE_MESSAGE), { failure: { kind: "quota" } })), false);
			strictEqual(retryable(new SummaryRequestError(RETRYABLE_MESSAGE, true, undefined, true)), false);
			strictEqual(retryable(new SummaryRequestError(RETRYABLE_MESSAGE, true)), true);
		},
	},
	{
		name: "a summary counts only after a normal stop with text and no tool call",
		run({ builtin }) {
			const validate = need<(response: unknown) => { summaryText: string; taskIntent?: string }>(
				builtin["speculative.ts"],
				"validateSummaryResponse",
			);
			deepStrictEqual(validate(assistant("<summary>\nBODY\n</summary>")), { summaryText: "BODY" });
			const kinds = [
				assistant("cut off", "length"),
				assistant("  ", "stop"),
				{ ...assistant("calling"), content: [{ type: "toolCall", id: "c", name: "read", arguments: {} }] },
				{ ...assistant("no"), stopDetails: { type: "refusal" } },
				undefined,
			].map((response) => failureOf(settle(() => validate(response)))?.kind);
			deepStrictEqual(kinds, ["incomplete", "empty", "incomplete", "refused", "incomplete"]);
		},
	},
	...(["v2", "websocket"] as const).map((route): Guard<Modules> => ({
		name: `a provider-side summary (${route}) that was cut off is refused and the records stay; a complete one is used`,
		async run(m) {
			// Without the patch the call answers with the bare result, or nothing, instead of a status.
			const status = async (stopReason: string) => {
				const run = await compactRemotely(byPath(m), route, said("Only words."), [remoteStreamReply(route, stopReason)]);
				return run.status as { status?: string; failure?: Failure } | undefined;
			};
			for (const stopReason of ["length", "aborted"]) {
				const cut = await status(stopReason);
				strictEqual(cut?.status, "failed", stopReason);
				strictEqual(cut?.failure?.kind, "incomplete", stopReason);
			}
			strictEqual((await status("stop"))?.status, "accepted");
		},
	})),
	{
		name: "a corrected append-only summary replaces the first answer only when it was not cut off",
		async run(m) {
			const first = replied("not the JSON that was asked for");
			const stored = async (corrected: Fields) => {
				const run = await summarize(byPath(m), { variant: "append-only", replies: [first, corrected] });
				strictEqual(run.requests.length, 2);
				return JSON.stringify(run.outcome.value ?? "");
			};
			strictEqual((await stored(replied(CUT_OFF, "length"))).includes("CUT OFF"), false);
			ok((await stored(replied("the corrected answer"))).includes("the corrected answer"));
		},
	},
	{
		name: "an explicit summary model without a login or key fails typed; nothing is sent to any provider",
		async run({ builtin }) {
			const run = need<(context: unknown, snapshot: unknown) => Promise<unknown>>(
				builtin["speculative.ts"],
				"runExtensionCompaction",
			);
			const calls: { provider: string; options: Fields }[] = [];
			const outcome = await settleAsync(() =>
				run(
					summaryContext({ reply: assistant("<summary>S</summary>"), selected: ELSEWHERE, session: GPT, override: "moonshotai/kimi-k3", calls }),
					summarySnapshot(GPT),
				),
			);
			deepStrictEqual(failureOf(outcome), { kind: "auth_missing", provider: "moonshotai", model: "kimi-k3" });
			strictEqual(calls.length, 0);
		},
	},
	{
		name: "a summary is an auxiliary request and its stored text quotes the intent ahead of the body",
		async run({ builtin }) {
			const run = need<(context: unknown, snapshot: unknown) => Promise<unknown>>(
				builtin["speculative.ts"],
				"runExtensionCompaction",
			);
			const summary = need<(body: string, taskIntent: string | undefined) => string>(
				builtin["task-intent.ts"],
				"taskIntentSummary",
			);
			const calls: { provider: string; options: Fields }[] = [];
			const result = (await run(
				summaryContext({
					reply: assistant("<task-intent>\nORIGINAL\n</task-intent>\n<summary>\nBODY\n</summary>"),
					selected: GPT,
					session: GPT,
					calls,
				}),
				summarySnapshot(GPT),
			)) as { summary: string; details: Fields };
			strictEqual(calls.length, 1);
			strictEqual(calls[0]?.options.streamKind, "auxiliary");
			strictEqual(result.summary, summary("BODY", "ORIGINAL"));
			strictEqual(result.details.requestedProvider, "openai");
			strictEqual(result.details.requestedModel, "gpt-x");
			strictEqual(result.details.selectionMode, "auto");
		},
	},
	{
		name: "the next request's size counts the input that arrived during the compaction",
		run({ builtin }) {
			const project = need<(entries: unknown[], result: unknown, fromExtension: boolean, model: unknown, pending?: unknown[]) => number>(
				builtin["rejected-recovery.ts"],
				"projectCompactedContextTokens",
			);
			const entries = [messageEntry("e1", user("hello"))];
			const result = { summary: "SUMMARY", firstKeptEntryId: "e1", tokensBefore: 10 };
			const without = project(entries, result, true, GPT);
			ok(project(entries, result, true, GPT, [user("x".repeat(4000))]) >= without + 900);
		},
	},
	{
		name: "a failed context handoff stops the turn instead of sending the oversized prompt",
		run({ builtin }) {
			const create = need<(pi: unknown, instructions: string) => { request(ctx: unknown): void; isPending(): boolean }>(
				builtin["context-reduction-handoff.ts"],
				"createReductionHandoff",
			);
			const aborts: string[] = [];
			let compactOptions: { onError?: () => void } | undefined;
			const ctx = {
				sessionManager: { getSessionId: () => "session-1", getLeafId: () => "leaf-1" },
				abort: (source: string) => aborts.push(source),
				compact: (options: { onError?: () => void }) => {
					compactOptions = options;
				},
				hasPendingMessages: () => false,
			};
			const handoff = create({ sendMessage: () => {} }, "compact now");
			handoff.request(ctx);
			compactOptions?.onError?.();
			deepStrictEqual(aborts, ["system"]);
			strictEqual(handoff.isPending(), true);
		},
	},
	{
		name: "a compaction feedback that did not apply carries its failure kind (stale or provider)",
		run({ builtin }) {
			const end = need<(ctx: unknown, signal: AbortSignal | undefined, result: Fields) => void>(
				builtin["extension-wiring.ts"],
				"endCompactionFeedback",
			);
			const ended: Fields[] = [];
			const ctx = { endCompaction: (options: Fields) => ended.push(options) };
			const signal = new AbortController().signal;
			end(ctx, signal, { applied: false, reason: "stale" });
			end(ctx, signal, { applied: false, reason: "failed" });
			deepStrictEqual(
				ended.map((options) => options.failure),
				[{ kind: "stale" }, { kind: "provider" }],
			);
		},
	},
	{
		name: "an explicit summary model that is malformed, unknown or without credentials fails typed, never the session model",
		run({ resolve }) {
			const chat = [GPT, ELSEWHERE];
			const kinds = ["nonsense", "openai/unknown-model", "moonshotai/kimi-k3"].map(
				(override) =>
					failureOf(settle(() => resolve(resolverHost({ override, chat, authProviders: ["openai"] }), GPT, 1000)))?.kind,
			);
			deepStrictEqual(kinds, ["invalid_model", "invalid_model", "model_unavailable"]);
			strictEqual(resolve(resolverHost({ override: "openai/gpt-x", chat }), GPT, 1000), GPT);
		},
	},
	{
		name: "auto picks the light family model of the active provider and fails typed when no model of it fits",
		run({ resolve }) {
			const chat = [OPUS, SONNET, ELSEWHERE];
			strictEqual(resolve(resolverHost({ chat }), OPUS, 1000), SONNET);
			strictEqual(resolve(resolverHost({ override: "auto", chat }), OPUS, 1000), SONNET);
			// Far above Claude's window but inside the other provider's: auto never leaves the active provider.
			deepStrictEqual(failureOf(settle(() => resolve(resolverHost({ chat }), OPUS, 500_000))), {
				kind: "context_budget",
				provider: "anthropic-subscription",
				model: "claude-opus-5-5",
			});
			strictEqual(
				failureOf(settle(() => resolve(resolverHost({ chat, spentProviders: ["anthropic-subscription"] }), OPUS, 1000)))
					?.kind,
				"quota",
			);
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a summary model whose provider has no login or key is never sent a request",
		async run({ builtin, resolve }) {
			const run = need<(context: unknown, snapshot: unknown) => Promise<unknown>>(
				builtin["speculative.ts"],
				"runExtensionCompaction",
			);
			const calls: { provider: string; options: Fields }[] = [];
			await settleAsync(() =>
				run(
					summaryContext({ reply: assistant("<summary>S</summary>"), selected: ELSEWHERE, session: GPT, override: "moonshotai/kimi-k3", calls }),
					summarySnapshot(GPT),
				),
			);
			ok(calls.every((call) => call.provider === GPT.provider));
			const chosen = settle(() =>
				resolve(resolverHost({ override: "moonshotai/kimi-k3", chat: [GPT, ELSEWHERE], authProviders: ["openai"] }), GPT, 1000),
			);
			ok(chosen.value !== ELSEWHERE);
		},
	},
	{
		name: "a session without a light family model and without an override summarizes on its own model",
		run({ resolve }) {
			strictEqual(resolve(resolverHost({ chat: [GPT, ELSEWHERE] }), ELSEWHERE, 1000), ELSEWHERE);
		},
	},
	{
		name: "an untyped transient provider error may still retry the same model",
		run({ builtin }) {
			const retryable = need<(error: unknown) => boolean>(builtin["speculative.ts"], "isRetryableSummaryAttempt");
			strictEqual(retryable(new Error(RETRYABLE_MESSAGE)), true);
		},
	},
	{
		name: "a context below the emergency budget is left as it is",
		run({ builtin }) {
			const prune = need<(messages: Fields[], contextWindow: number) => { messages: Fields[]; needsAggressiveCompaction: boolean }>(
				builtin["emergency-prune.ts"],
				"hardLimitEmergencyPrune",
			);
			const messages = [user("short")];
			const result = prune(messages, 200_000);
			strictEqual(result.messages, messages);
			strictEqual(result.needsAggressiveCompaction, false);
		},
	},
];

function toolCall(id: string): Fields {
	return { ...assistant(""), content: [{ type: "toolCall", id, name: "read", arguments: { path: "log.txt" } }], stopReason: "toolUse" };
}

function toolResult(text: string, toolCallId = "call-0"): Fields {
	return { role: "toolResult", toolCallId, toolName: "read", content: [{ type: "text", text }], isError: false, timestamp: 0 };
}

function freshReductionState(builtin: Modules["builtin"]): Fields {
	const create = need<() => Fields>(builtin["context-pipeline.ts"], "createContextReductionState");
	return create();
}

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes exactly the compaction files of the old patch",
		run({ targets }) {
			deepStrictEqual([...targets].sort(), [...TARGETS].sort());
		},
	},
];

const PATCH = patchFile("senpi", NAME);
// apply-patch checks hunk line counts, so every region is one added line that the built-in operators rewrite in place.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+\tif (error instanceof SummaryRequestError && error.refused) return undefined;", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\t\t\tif (active === request) ctx.abort(\"system\");", lines: 1 },
	{ file: PATCH, anchor: "+\tif (failureKind !== undefined && failureKind !== \"provider\") return false;", lines: 1 },
	{ file: PATCH, anchor: "+\treturn { messages, needsAggressiveCompaction: true };", lines: 1 },
	{ file: PATCH, anchor: "+\t\tif (protection.sources.some((source) => source.id === sourceId && source.text === text)) return false;", lines: 1 },
	{ file: PATCH, anchor: "+\t\tresponse.stopReason !== \"stop\" ||", lines: 1 },
	{ file: PATCH, anchor: "+\tif (assistant.stopReason !== \"stop\" || assistant.stopDetails?.type === \"refusal\") {", lines: 1 },
	{ file: PATCH, anchor: "+\tif (response.stopReason !== \"stop\" || response.stopDetails?.type === \"refusal\") {", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\t\t\tif (retryAttempt.stopReason === \"stop\") {", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\t...(signal?.aborted ? {} : { failure: { kind: !result.applied && result.reason === \"stale\"", lines: 1 },
	{ file: PATCH, anchor: "+\t\tconst explicit = override !== undefined && override !== \"auto\";", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\tif (candidate.provider === sessionModel.provider && usable(candidate) && fits(candidate)) return candidate;", lines: 1 },
];
// The built-in operators (equality, logical, negation and boolean flips) cover these lines; no extra operator is needed.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [];
