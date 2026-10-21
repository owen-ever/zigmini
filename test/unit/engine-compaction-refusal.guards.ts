import { deepStrictEqual, strictEqual } from "node:assert/strict";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { load, PATCH, type Modules, type Scenario } from "../fixtures/engine-compaction-refusal.ts";

export { load, PATCH };
const PREFIX = "senpi:no-turn-retry:";
const EXPLANATIONS = ["synthetic_refusal", "HTTP 429 rate_limit", "connection reset by peer", "Extra usage is required for long context"] as const;

const scenarios: Scenario[] = (["ambient", "oauth-slots"] as const).flatMap((lane) =>
	[false, true].flatMap((output) => (["system", "assistant"] as const).flatMap((wire) =>
		EXPLANATIONS.map((explanation) => ({ lane, output, wire, explanation })))));

export const GUARDS: readonly Guard<Modules>[] = [
	...scenarios.map((scenario) => ({
		name: `refusal stays terminal when ${scenario.lane}/${scenario.wire}/output=${scenario.output}/${scenario.explanation}`,
		run: async ({ run }: Modules) => {
			// Given: valid SDK refusal frames, optionally following a visible text delta.
			// When: the real adapter and summary producer consume the synthetic SDK boundary.
			const result = await run(scenario);
			// Then: structured refusal survives, and no billed recovery is authorized.
			strictEqual(result.response.stopReason, "error");
			strictEqual(result.response.stopDetails?.type, "refusal");
			strictEqual(result.response.stopDetails?.explanation?.includes(scenario.explanation ?? ""), true);
			strictEqual(result.summaryError?.name, "SummaryRequestError");
			strictEqual(result.summaryError?.refused, true);
			strictEqual(result.summaryError?.transient, false);
			strictEqual(result.summaryError?.failureKind, undefined);
			strictEqual(result.summary, undefined);
			deepStrictEqual(result.counts, { dispatch: 1, retry: 0, spent: 0, failover: 0, fallback: 0, closed: 2, payload: 1 });
			strictEqual(result.events.includes("text_delta"), scenario.output);
			strictEqual(result.events.includes("done"), false);
			strictEqual(result.events.at(-1), "error");
			strictEqual(result.response.content.length, scenario.output ? 1 : 0);
			strictEqual(result.response.errorMessage?.startsWith(PREFIX), scenario.lane === "oauth-slots" && scenario.output);
		},
	})),
	...([0, 1, 2] as const).flatMap((wrappers) => [false, true].map((prefix) => ({
		name: `wrapped refusal keeps structure when original depth=${wrappers} prefix=${prefix}`,
		run: async ({ run }: Modules) => {
			// Given: the SDK boundary throws through existing classification wrappers.
			const scenario: Scenario = { lane: "ambient", wire: "throw", explanation: "HTTP 429 connection reset by peer", wrappers, prefix };
			// When: the provider stream is consumed by the summary producer.
			const result = await run(scenario);
			// Then: both the structured refusal and the independent machine prefix survive.
			strictEqual(result.response.stopDetails?.type, "refusal");
			strictEqual(result.summaryError?.refused, true);
			strictEqual(result.summaryError?.transient, false);
			strictEqual(result.response.errorMessage?.startsWith(PREFIX), wrappers > 0 && prefix);
			deepStrictEqual([result.counts.dispatch, result.counts.retry, result.counts.spent, result.counts.failover, result.counts.fallback], [1, 0, 0, 0, 0]);
		},
	}))),
	...EXPLANATIONS.flatMap((explanation) => [0, 1, 2].map((wrappers) => ({
		name: `classification ignores retry words when refusal depth=${wrappers}/${explanation}`,
		run: ({ classify }: Modules) => {
			// Given / When: a typed refusal reaches the classifier through original wrappers.
			const result = classify(explanation, wrappers);
			// Then: text cannot override its terminal semantics.
			deepStrictEqual(result, { kind: "other", retryable: false });
		},
	}))),
	...([false, true] as const).flatMap((prefix) => [false, true].map((transient) => ({
		name: `fallback rejects refusal before prefix and truncation approval when prefix=${prefix} transient=${transient}`,
		run: ({ fallback }: Modules) => {
			// Given / When: refusal metadata reaches the common fallback classifier.
			const result = fallback(true, prefix, transient, transient ? "upstream-stream-truncated" : undefined);
			// Then: even a recovery marker cannot authorize context reduction.
			strictEqual(result, undefined);
		},
	}))),
	...(["ambient", "oauth-slots"] as const).map((lane) => ({
		name: `normal completion preserves text and usage when lane=${lane}`,
		run: async ({ run }: Modules) => {
			// Given / When: a normal SDK result reaches the same adapter and summary producer.
			const result = await run({ lane, normal: true });
			// Then: the existing completion, usage and async payload hook remain intact.
			strictEqual(result.response.stopReason, "stop");
			strictEqual(result.response.stopDetails, undefined);
			strictEqual(result.summaryError, undefined);
			strictEqual(result.summary?.summary, "SYNTHETIC_SUMMARY");
			deepStrictEqual(result.response.usage, {
				input: 11, output: 7, cacheRead: 3, cacheWrite: 2, totalTokens: 23,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			});
			deepStrictEqual(result.counts, { dispatch: 1, retry: 0, spent: 0, failover: 0, fallback: 0, closed: 2, payload: 1 });
			strictEqual(result.events.at(-1), "done");
		},
	})),
	{
		name: "ordinary errors keep text classification without unsafe original traversal",
		run: ({ classifyOther }) => {
			// Given / When: non-refusal values pass through the same classifier.
			// Then: null, ordinary Error objects and unrelated wrappers retain existing behavior.
			deepStrictEqual(classifyOther(null), { kind: "other", retryable: false });
			deepStrictEqual(classifyOther(new Error("HTTP 429")), { kind: "rate_limit", retryable: true });
			deepStrictEqual(classifyOther(new Error("connection reset by peer")), { kind: "other", retryable: true });
			deepStrictEqual(classifyOther({ original: null, message: "synthetic_failure" }), { kind: "other", retryable: false });
		},
	},
	{
		name: "non-refusal terminal failures retain their existing fallback classification",
		run: ({ fallback }) => {
			// Given / When: an ordinary terminal provider failure has no refusal metadata.
			// Then: this narrow refusal patch does not change the later preservation task.
			strictEqual(fallback(false, false), "summarization-provider-failure");
			strictEqual(fallback(false, true), "summarization-provider-failure");
			strictEqual(fallback(false, false, true), undefined);
		},
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+    if (isClaudeSdkRefusal(error))", lines: 2 },
	{ file: PATCH, anchor: "+    return getClaudeSdkRefusal(error) !== undefined;", lines: 1 },
	{ file: PATCH, anchor: '+    if (error !== null && typeof error === "object" && "original" in error)', lines: 2 },
	{ file: PATCH, anchor: '+                output.stopDetails = { type: "refusal"', lines: 1 },
	{ file: PATCH, anchor: "+    if (error instanceof SummaryRequestError && error.refused)", lines: 2 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "refusal-stop-removal", pattern: /type: "refusal"/g, replace: () => 'type: "stop"' },
	{ name: "refusal-unwrapping-removal", pattern: /getClaudeSdkRefusal\(error\.original\)/g, replace: () => "undefined" },
	{ name: "refusal-priority-removal", pattern: /if \(isClaudeSdkRefusal\(error\)\)/g, replace: () => "if (false)" },
	{ name: "refusal-fallback-removal", pattern: /if \(error instanceof SummaryRequestError && error\.refused\)/g, replace: () => "if (false)" },
];
