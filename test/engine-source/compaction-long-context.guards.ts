import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { patchFile } from "../fixtures/engine-source.ts";
import { mirrorSource, type Module } from "../fixtures/engine-source-mirror.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// The compaction-long-context patch (engine 5.1.188 source port of omo-5.1.79-compaction-long-context): automatic summary
// model selection on the Claude subscription tries the newest Sonnet of the catalog, the session model, the other Sonnets
// newest first, then any other available model, each within the window it opens without usage credits (a legacy `[1m]`
// model counts only up to 200k). A resting candidate yields to the next one. The other providers keep upstream's choice. The step to
// the next model after a quota or account block is compaction-recovery's; the guards run it on this patch's order.
const NAME = "compaction-long-context";
const SPECULATIVE = "core/extensions/builtin/compaction/speculative.ts";
const WINDOW = "core/extensions/builtin/anthropic-subscription/context-window.ts";
const ACCOUNTS = "core/extensions/builtin/anthropic-subscription/account-management.ts";
const AGENT_SESSION = "core/agent-session.ts";
/** The names the resolver reads from its module besides `this`. */
const FREE = ["ANTHROPIC_SUBSCRIPTION_PROVIDER_ID", "CLAUDE_CODE_DEFAULT_CONTEXT_WINDOW", "LEGACY_LONG_CONTEXT_MODEL_IDS",
	"summaryUnavailable", "summaryUnavailableError"] as const;

type Fields = Record<string, unknown>;
type Failure = { readonly kind: string; readonly provider?: string; readonly model?: string };
type Failed = Error & { readonly failure?: Failure };
type Resolve = (host: unknown, sessionModel: TestModel, inputTokens: number) => TestModel;

export interface Modules {
	readonly speculative: Module;
	readonly resolve: Resolve;
	readonly targets: readonly string[];
}

/** `_resolveCompactionModel` of this source in a class of its own; the module names it reads come from the loaded engine. */
async function loadResolver(text: string, deps: Readonly<Record<(typeof FREE)[number], unknown>>): Promise<Resolve> {
	const start = text.indexOf("\tprivate _resolveCompactionModel(");
	ok(start >= 0, "agent-session.ts has no _resolveCompactionModel");
	const end = text.indexOf("\n\t}\n", start);
	const code = new Bun.Transpiler({ loader: "ts" }).transformSync(
		`export function make(deps) {\nconst { ${FREE.join(", ")} } = deps;\nreturn class Resolver {\n${text.slice(start, end + 3)}\n};\n}\n`,
	);
	// A folder of its own: Bun does not see a file that was added to a folder it has listed before.
	const folder = mkdtempSync(join(tmpdir(), "zgw-long-context-resolver-"));
	const file = join(folder, "resolver.mjs");
	writeFileSync(file, code);
	try {
		const { make } = (await import(file)) as { make: (d: unknown) => { prototype: Fields } };
		const method = make(deps).prototype._resolveCompactionModel as (this: unknown, ...args: unknown[]) => TestModel;
		return (host, sessionModel, inputTokens) => method.call(host, sessionModel, inputTokens);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const mirror = await mirrorSource(src, root, NAME, [SPECULATIVE, WINDOW, ACCOUNTS], options.without === true ? "without" : "patched");
	const speculative = mirror.at(SPECULATIVE);
	const window = mirror.at(WINDOW);
	const deps = {
		ANTHROPIC_SUBSCRIPTION_PROVIDER_ID: mirror.at(ACCOUNTS).ANTHROPIC_SUBSCRIPTION_PROVIDER_ID,
		CLAUDE_CODE_DEFAULT_CONTEXT_WINDOW: window.CLAUDE_CODE_DEFAULT_CONTEXT_WINDOW,
		LEGACY_LONG_CONTEXT_MODEL_IDS: window.LEGACY_LONG_CONTEXT_MODEL_IDS,
		summaryUnavailable: speculative.summaryUnavailable,
		summaryUnavailableError: speculative.summaryUnavailableError,
	};
	return { speculative, resolve: await loadResolver(mirror.read(AGENT_SESSION), deps), targets: mirror.targets };
}

interface TestModel {
	readonly provider: string;
	readonly id: string;
	readonly name: string;
	readonly api: string;
	readonly baseUrl: string;
	readonly reasoning: boolean;
	readonly input: readonly string[];
	readonly cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
	readonly contextWindow: number;
	readonly maxTokens: number;
}

const SUB = "anthropic-subscription";
function model(id: string, contextWindow: number, provider = SUB): TestModel {
	return { provider, id, name: id, api: "anthropic-messages", baseUrl: "", reasoning: false, input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow, maxTokens: contextWindow > 200_000 ? 128_000 : 64_000 };
}
const OPUS = model("claude-opus-5-5", 1_000_000);
const SONNET_LEGACY = model("claude-sonnet-4-6", 1_000_000);
const SONNET_NATIVE = model("claude-sonnet-5-5", 1_000_000);
const SONNET_5 = model("claude-sonnet-5", 1_000_000);
const SONNET_45 = model("claude-sonnet-4-5", 200_000);
const SONNET_45_DATED = model("claude-sonnet-4-5-20250929", 200_000);
const HAIKU = model("claude-haiku-4-5", 200_000);
// Registry order of the catalog: older Sonnets come first.
const SONNETS = [SONNET_45, SONNET_45_DATED, SONNET_LEGACY, SONNET_5, SONNET_NATIVE];
const api = (entry: TestModel): TestModel => ({ ...entry, provider: "anthropic" });
const LUNA = model("gpt-6-luna", 400_000, "chatgpt-subscription");
const ASTRA = model("gpt-6-astra", 1_000_000, "chatgpt-subscription");
const LARGE = 437_522;

interface Selection {
	readonly session: TestModel;
	readonly available: readonly TestModel[];
	readonly catalog?: readonly TestModel[];
	readonly inputTokens: number;
	readonly override?: string;
	/** Models whose summary rests after a recorded quota block. */
	readonly blocked?: readonly TestModel[];
}

/** The fields `_resolveCompactionModel` reads, with a published availability snapshot and a session of its own. */
function resolverHost(selection: Selection, sessionManager: Fields): Fields {
	const chat = selection.catalog ?? selection.available;
	return {
		sessionManager,
		_getCompactionSettings: () => ({ model: selection.override, reserveTokens: 16_384, keepRecentTokens: 20_000 }),
		_modelRuntime: {
			getModels: () => chat,
			getAvailableSnapshot: () => selection.available,
			getModel: (provider: string, id: string) => chat.find((entry) => entry.provider === provider && entry.id === id),
			hasFreshAvailabilitySnapshot: () => true,
			hasConfiguredAuth: () => true,
			isFallbackEligible: () => true,
		},
		_retryFallback: { isSpent: () => false, isProviderSpent: () => false, compactionFallbackCandidates: () => [] },
		settingsManager: { getRetryFallbackSettings: () => ({}) },
		thinkingLevel: "off",
	};
}

function sessionOf(): Fields {
	const id = `long-context-${crypto.randomUUID()}`;
	return { getSessionId: () => id, getSessionFile: () => undefined, getBranch: async () => [] };
}

function block(m: Modules, sessionManager: Fields, entry: TestModel, kind = "quota"): void {
	const note = m.speculative.noteSummaryUnavailable as (owner: unknown, target: TestModel, failure: Failure) => void;
	ok(typeof note === "function", "speculative.ts has no noteSummaryUnavailable");
	note(sessionManager, entry, { kind, provider: entry.provider, model: entry.id });
}

function resolveWith(m: Modules, selection: Selection): TestModel {
	const sessionManager = sessionOf();
	for (const entry of selection.blocked ?? []) block(m, sessionManager, entry);
	return m.resolve(resolverHost(selection, sessionManager), selection.session, selection.inputTokens);
}
const pick = (m: Modules, selection: Selection): string => resolveWith(m, selection).id;
function failureOf(run: () => unknown): Failed | undefined {
	try {
		run();
		return undefined;
	} catch (error) {
		return error as Failed;
	}
}

interface Run {
	readonly selection: Selection;
	/** The failure kind of the request of a model, by model id. */
	readonly failures: Readonly<Record<string, string>>;
	/** The selector offers its first choice again whatever was recorded. */
	readonly unrecorded?: boolean;
}

/** runExtensionCompaction of the engine with the real resolver behind getCompactionModel; answers what was asked for. */
async function runSummary(m: Modules, run: Run): Promise<{ requests: string[]; streamed: string[]; error?: Failed }> {
	const requests: string[] = [];
	const streamed: string[] = [];
	const sessionManager = sessionOf();
	const host = resolverHost(run.selection, sessionManager);
	const fixed = m.resolve(host, run.selection.session, run.selection.inputTokens);
	const context = {
		cwd: tmpdir(),
		model: run.selection.session,
		sessionManager,
		modelRegistry: {
			getApiKeyAndHeaders: async (target: TestModel) => {
				requests.push(target.id);
				const kind = run.failures[target.id];
				if (kind !== undefined) throw Object.assign(new Error(`summary_failed:${target.id}`), { failure: { kind, provider: target.provider, model: target.id } });
				return { ok: true, apiKey: "test-key" };
			},
			modelRuntime: {
				stream: (target: TestModel) => {
					streamed.push(target.id);
					const reply = { role: "assistant", content: [{ type: "text", text: "<summary>S</summary>" }], api: target.api, provider: target.provider,
						model: target.id, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
						stopReason: "stop", timestamp: 0 };
					return { async *[Symbol.asyncIterator]() {}, result: async () => reply };
				},
			},
		},
		getContextUsage: () => undefined,
		getCompactionSettings: () => ({ reserveTokens: 16_384, keepRecentTokens: 20_000, enabled: true, model: run.selection.override }),
		getCompactionModel: () => run.unrecorded === true ? fixed : m.resolve(host, run.selection.session, run.selection.inputTokens),
		getMessageRevision: () => 0,
		applyCompaction: async () => ({ applied: true, reason: "ok" }),
	};
	const snapshot = {
		generation: 1, expectedRevision: 0, model: run.selection.session, contextWindow: run.selection.session.contextWindow,
		preparation: {
			messagesToSummarize: [{ role: "user", content: "Please port the patch and keep every test.", timestamp: 0 }],
			turnPrefixMessages: [], firstKeptEntryId: "entry-2", tokensBefore: 100, isSplitTurn: false,
			settings: { reserveTokens: 16_384, keepRecentTokens: 20_000, enabled: true },
		},
		branchEntries: [], promptVariant: "default", origin: "core-route",
	};
	const runCompaction = m.speculative.runExtensionCompaction as (c: unknown, s: unknown) => Promise<unknown>;
	try {
		await runCompaction(context, snapshot);
		return { requests, streamed };
	} catch (error) {
		return { requests, streamed, error: error as Failed };
	}
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a summary over the standard window goes to the credit-free 1M main model, never to a legacy Sonnet's 1M window",
		run(m) {
			strictEqual(pick(m, { session: OPUS, available: [SONNET_LEGACY, OPUS], inputTokens: LARGE }), "claude-opus-5-5");
			strictEqual(pick(m, { session: SONNET_LEGACY, available: [HAIKU, SONNET_LEGACY, OPUS], inputTokens: LARGE }), "claude-opus-5-5");
			throws(() => pick(m, { session: SONNET_LEGACY, available: [HAIKU, SONNET_45, SONNET_LEGACY], inputTokens: LARGE }),
				/No usable compaction model/);
		},
	},
	{
		name: "every summary size goes to the newest Sonnet of the catalog first",
		run(m) {
			for (const inputTokens of [0, 50_000, 150_000, LARGE, 450_000]) {
				strictEqual(pick(m, { session: OPUS, available: [HAIKU, ...SONNETS, OPUS], inputTokens }), "claude-sonnet-5-5", String(inputTokens));
			}
		},
	},
	{
		name: "an unusable newest Sonnet hands the summary to the main model before the older Sonnets, which follow newest first",
		run(m) {
			const available = [HAIKU, SONNET_45, SONNET_LEGACY, SONNET_5, OPUS];
			for (const inputTokens of [0, 150_000, LARGE]) {
				strictEqual(pick(m, { session: OPUS, available, inputTokens, catalog: [...available, SONNET_NATIVE] }), "claude-opus-5-5", String(inputTokens));
			}
			const catalog = [...available, SONNET_NATIVE];
			strictEqual(pick(m, { session: SONNET_45, available, inputTokens: LARGE, catalog }), "claude-sonnet-5");
			strictEqual(pick(m, { session: OPUS, available: [HAIKU, OPUS], inputTokens: 50_000 }), "claude-opus-5-5");
		},
	},
	{
		name: "a resting candidate yields to the next one, and when all rest the first one's block is the cause",
		run(m) {
			for (const inputTokens of [0, 50_000, LARGE]) {
				strictEqual(pick(m, { session: OPUS, available: [...SONNETS, OPUS], inputTokens, blocked: [SONNET_NATIVE] }), "claude-opus-5-5");
			}
			strictEqual(pick(m, { session: OPUS, available: [...SONNETS, OPUS], inputTokens: LARGE, blocked: [SONNET_NATIVE, OPUS] }), "claude-sonnet-5");
			const error = failureOf(() => pick(m, { session: OPUS, available: [SONNET_LEGACY, SONNET_5, SONNET_NATIVE, OPUS], inputTokens: LARGE,
				blocked: [OPUS, SONNET_5, SONNET_NATIVE] }));
			strictEqual(error?.message, "Compaction summary provider unavailable");
			strictEqual(error?.failure?.kind, "quota");
			strictEqual(error?.failure?.model, "claude-sonnet-5-5");
		},
	},
	{
		name: "a summary that a quota or account block stops at run time moves once to the next candidate",
		async run(m) {
			for (const kind of ["quota", "account_blocked"]) {
				const outcome = await runSummary(m, { selection: { session: OPUS, available: [...SONNETS, OPUS], inputTokens: LARGE }, failures: { "claude-sonnet-5-5": kind } });
				strictEqual(outcome.error, undefined, kind);
				deepStrictEqual(outcome.requests, ["claude-sonnet-5-5", "claude-opus-5-5"], kind);
				deepStrictEqual(outcome.streamed, ["claude-opus-5-5"], kind);
			}
		},
	},
	{
		name: "run-time blocks on every candidate try each once and keep the first cause",
		async run(m) {
			const failures = { "claude-sonnet-5-5": "quota", "claude-opus-5-5": "account_blocked", "claude-sonnet-5": "quota" };
			const outcome = await runSummary(m, { selection: { session: OPUS, available: [SONNET_LEGACY, SONNET_5, SONNET_NATIVE, OPUS], inputTokens: LARGE }, failures });
			deepStrictEqual(outcome.requests, ["claude-sonnet-5-5", "claude-opus-5-5", "claude-sonnet-5"]);
			deepStrictEqual(outcome.streamed, []);
			strictEqual(outcome.error?.failure?.kind, "quota");
			strictEqual(outcome.error?.failure?.model, "claude-sonnet-5-5");
			strictEqual(outcome.error?.message, "Compaction request authentication failed");
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an explicit compaction model wins over every automatic choice",
		run(m) {
			for (const inputTokens of [50_000, LARGE]) {
				strictEqual(pick(m, { session: OPUS, available: [...SONNETS, OPUS], inputTokens, override: "anthropic-subscription/claude-opus-5-5" }), "claude-opus-5-5");
			}
			strictEqual(pick(m, { session: OPUS, available: [SONNET_LEGACY, OPUS], inputTokens: LARGE, override: "anthropic-subscription/claude-sonnet-4-6" }),
				"claude-sonnet-4-6");
		},
	},
	{
		name: "the Anthropic API provider and ChatGPT keep upstream's light-first choice",
		run(m) {
			strictEqual(pick(m, { session: api(OPUS), available: [...SONNETS.map(api), api(OPUS)], inputTokens: 50_000 }), "claude-sonnet-4-5");
			strictEqual(pick(m, { session: ASTRA, available: [LUNA, ASTRA], inputTokens: 100_000 }), "gpt-6-luna");
			strictEqual(pick(m, { session: ASTRA, available: [LUNA, ASTRA], inputTokens: 700_000 }), "gpt-6-astra");
			throws(() => pick(m, { session: LUNA, available: [LUNA, ASTRA], inputTokens: 700_000 }), /No usable compaction model/);
		},
	},
	{
		name: "a model of another provider writes the summary only while the session model rests",
		run(m) {
			strictEqual(pick(m, { session: SONNET_45, available: [SONNET_45, ASTRA], inputTokens: 50_000, blocked: [SONNET_45] }), "gpt-6-astra");
			throws(() => pick(m, { session: SONNET_45, available: [SONNET_45, ASTRA], inputTokens: LARGE }), /No usable compaction model/);
		},
	},
	{
		name: "only a limit moves the summary on, an explicit model's to the session model as upstream does, and a model offered again is not asked twice",
		async run(m) {
			// Both engines pick the same first model here: an explicit one, or ChatGPT's light model.
			const explicitly = { session: OPUS, available: [...SONNETS, OPUS], inputTokens: 50_000, override: "anthropic-subscription/claude-sonnet-5-5" };
			const chatgpt = { session: ASTRA, available: [LUNA, ASTRA], inputTokens: 100_000 };
			for (const [selection, id, next] of [[explicitly, "claude-sonnet-5-5", "claude-opus-5-5"], [chatgpt, "gpt-6-luna", "gpt-6-astra"]] as const) {
				const expired = await runSummary(m, { selection, failures: { [id]: "auth_expired" } });
				deepStrictEqual(expired.requests, [id], id);
				strictEqual(expired.error?.failure?.kind, "auth_expired", id);
				const limited = await runSummary(m, { selection, failures: { [id]: "quota" } });
				deepStrictEqual(limited.requests, [id, next], id);
				strictEqual(limited.error, undefined, id);
			}
			const again = await runSummary(m, { selection: explicitly, unrecorded: true, failures: { "claude-sonnet-5-5": "quota" } });
			deepStrictEqual(again.requests, ["claude-sonnet-5-5"]);
			strictEqual(again.error?.failure?.kind, "quota");
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes agent-session.ts only",
		run({ targets }) {
			deepStrictEqual(targets, [`packages/coding-agent/src/${AGENT_SESSION}`]);
		},
	},
];

const PATCH = patchFile("senpi", NAME);
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+\t\t\t\t.sort((left, right) => version(right) - version(left));", lines: 2 },
	{ file: PATCH, anchor: "+\t\t\tfits(model, overrideModel !== undefined && same(model, overrideModel) ? model.contextWindow : creditFreeWindow(model));", lines: 2 },
	{ file: PATCH, anchor: "+\t\tif (this._retryFallback.isSpent(sessionModel) || resting(sessionModel) !== undefined) {", lines: 1 },
	{ file: PATCH, anchor: "+\t\tconst block = own.filter(inWindow).map(resting).find((entry) => entry !== undefined);", lines: 2 },
];
// apply-patch checks hunk line counts, so each mutant rewrites one added line in place.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "window-dropped", pattern: /creditFreeWindow\(model\)\);/g, replace: () => "model.contextWindow);" },
	{ name: "main-model-first", pattern: /\[\.\.\.sonnets\.slice\(0, 1\), sessionModel, \.\.\.sonnets\.slice\(1\),/g, replace: () => "[sessionModel, ...sonnets," },
	{ name: "oldest-sonnet-first", pattern: /version\(right\) - version\(left\)/g, replace: () => "version(left) - version(right)" },
	{ name: "rest-ignored", pattern: / && !resting\(model\);/g, replace: () => ";" },
	{ name: "rest-of-the-main-model-ignored", pattern: / \|\| resting\(sessionModel\) !== undefined/g, replace: () => "" },
	{ name: "last-block-kept", pattern: /own\.filter\(inWindow\)\.map\(resting\)\.find\(/g, replace: () => "own.filter(inWindow).map(resting).reverse().find(" },
	{ name: "block-dropped", pattern: /^\+\t\tif \(block\) throw summaryUnavailableError\(block, inputTokens\);$/gm, replace: () => "+" },
];
