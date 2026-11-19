// 357 work 3 (E1b): summary failures built the way each engine site raises them, for the R-4' fallback eligibility
// table, plus a small replay-safe transcript the deterministic fallback can cut.
import type { SummaryModules } from "./summary.ts";
import { receipt, userEntry } from "./transcript.ts";

type Json = Record<string, unknown>;

export interface FailureCase {
	readonly name: string;
	readonly error: unknown;
	readonly cause: string | undefined;
}

/** Errors whose fallback cause is decided by the site that raised them, not by the error's class alone (R-4'). */
export function failureTable({ speculative, fallback, intent, errors }: SummaryModules): readonly FailureCase[] {
	const { SummaryGenerationError, SummaryRequestError } = speculative;
	const generation = (kind: string, message: string, extra: Json = {}) => Object.assign(new SummaryGenerationError(kind, message), extra);
	const request = (failureKind: string | undefined, kind?: string, transient = false) =>
		Object.assign(new SummaryRequestError("Compaction summary request failed", transient, failureKind), kind ? { failure: { kind } } : {});
	const failover = (kind: string) => Object.assign(Object.create(errors.CredentialFailoverError.prototype) as Error,
		{ message: "rotation ended", name: "CredentialFailoverError", failure: { kind } });
	return [
		{ name: "stream idle watchdog", error: Object.create(errors.StreamIdleTimeoutError.prototype), cause: "summarization-timeout" },
		{ name: "stream duration watchdog", error: Object.create(errors.StreamDurationBudgetError.prototype), cause: "summarization-timeout" },
		{ name: "total summarization budget", error: Object.create(errors.SummarizationTotalBudgetError.prototype), cause: "summarization-timeout" },
		{ name: "provider timeout", error: request("timeout", "timeout"), cause: "summarization-timeout" },
		{ name: "truncated stream, transient", error: request("upstream-stream-truncated", "incomplete", true), cause: "upstream-stream-truncated" },
		{ name: "truncated stream, not transient", error: request("upstream-stream-truncated", "incomplete"), cause: "upstream-stream-truncated" },
		{ name: "provider overflow on the final answer", error: generation("context_budget", "Compaction input exceeds the provider context budget", { summaryOverflow: true }), cause: "summarization-overflow-exhausted" },
		{ name: "overflow retries exhausted", error: Object.create(errors.SummarizationOverflowExhaustedError.prototype), cause: "summarization-overflow-exhausted" },
		{ name: "empty body", error: generation("empty", "Compaction summary body is empty", { summaryResponse: true }), cause: "summarization-empty-summary" },
		{ name: "abnormal stop", error: generation("incomplete", "Compaction summary did not finish normally", { summaryResponse: true }), cause: "summarization-incomplete" },
		{ name: "terminal provider error", error: request(undefined, "provider"), cause: "summarization-provider-failure" },
		{ name: "credential rotation ended", error: failover("provider"), cause: "summarization-provider-failure" },
		{ name: "retry-suppressed error", error: new Error(`${errors.TURN_RETRY_SUPPRESSION_PREFIX}stream ended`), cause: "summarization-provider-failure" },
		{ name: "unsafe retained suffix", error: new fallback.UnsafeRetainedSuffixError({}), cause: "unsafe-retained-content" },
		{ name: "refusal", error: new SummaryRequestError("Compaction summary refused", false, undefined, true), cause: undefined },
		...["quota", "account_blocked", "auth_missing", "auth_expired", "org_denied", "model_unavailable", "invalid_model", "stale"].map((kind) => (
			{ name: `credential rotation ended with ${kind}`, error: failover(kind), cause: undefined })),
		{ name: "quota on the request", error: request(undefined, "quota"), cause: undefined },
		{ name: "warm job returned no result", error: generation("incomplete", "Warm compaction returned no result"), cause: undefined },
		{ name: "core route returned no summary", error: generation("incomplete", "Compaction returned no summary"), cause: undefined },
		{ name: "no compaction source", error: generation("empty", "No compaction source available"), cause: undefined },
		{ name: "no replay-safe resume slice", error: generation("context_budget", "No replay-safe context suffix fits the request budget"), cause: undefined },
		{ name: "busy cursor provider", error: generation("provider", "Compaction unavailable while provider is busy"), cause: undefined },
		{ name: "breaker or cap", error: generation("provider", "Compaction is blocked after an earlier failure"), cause: undefined },
		{ name: "native remote compaction", error: Object.assign(new Error("Remote compaction failed"), { failure: { kind: "provider" } }), cause: undefined },
		{ name: "protected record conflict", error: new intent.ProtectedOriginalError("original_input_conflict", "in-1"), cause: undefined },
		{ name: "protected originals alone over budget", error: new intent.ProtectedOriginalError("protected_original_budget"), cause: undefined },
		{ name: "protected checkpoint corrupt even with a summary marker", error: Object.assign(new intent.ProtectedOriginalError("protected_original_corrupt"), { summaryResponse: true }), cause: undefined },
	];
}

function assistantEntry(id: string, text: string): Json {
	return { type: "message", id, parentId: null, timestamp: "2026-11-19T00:00:00.000Z",
		message: { role: "assistant", content: [{ type: "text", text }], api: "openai-completions", provider: "e1b-offline", model: "e1b",
			stopReason: "stop", timestamp: 0, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } } };
}

/** A linked transcript (parent ids set) of receipted user turns and answers; the last user turn is the kept boundary. */
export function fallbackBranch(blocks: readonly (readonly string[])[], previous: readonly Json[] = [], prefix = "in"): Json[] {
	const entries: Json[] = [...previous];
	blocks.forEach((text, index) => {
		entries.push(userEntry(`${prefix}-u${index + 1}`, text.join("\n"), receipt(`${prefix}-${index + 1}`, text)));
		entries.push(assistantEntry(`${prefix}-a${index + 1}`, `answer ${index + 1}`));
	});
	entries.push(userEntry(`${prefix}-kept`, "the turn after the cut"));
	let parent: unknown = null;
	for (const entry of entries) {
		entry.parentId = parent;
		parent = entry.id;
	}
	return entries;
}
