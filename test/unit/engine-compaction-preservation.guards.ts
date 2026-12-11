import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { load, PATCH, type Modules, type Observation, type Scenario } from "../fixtures/engine-compaction-preservation.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
export { load };

function preserved(result: Observation, kind: string, dispatches = 1): void {
	strictEqual(result.accepted, false);
	strictEqual(result.aborted, false);
	strictEqual(result.failure?.kind, kind);
	deepStrictEqual(result.after.slice(0, result.before.length), result.before);
	for (const entry of result.sourceBefore) deepStrictEqual(result.sourceAfter.find((current) => current.id === entry.id), entry);
	deepStrictEqual(result.pendingAfter, result.pending);
	strictEqual(result.sourceAfter.filter((entry) => entry.type === "compaction").length, 0);
	deepStrictEqual([result.counts.checkpoint, result.counts.invalidate, result.counts.continuation], [0, 0, 0]);
	strictEqual(result.counts.text, dispatches);
	strictEqual(result.events.filter((event) => event.accepted).length, 0);
}
const failures: readonly { readonly name: string; readonly kind: string; readonly scenario: Scenario; readonly dispatches?: number }[] = [
	{ name: "non-assistant result", kind: "incomplete", scenario: { response: { role: "user" } } },
	{ name: "length", kind: "incomplete", scenario: { response: { stopReason: "length" } } },
	{ name: "partial error", kind: "provider", scenario: { response: { stopReason: "error", errorMessage: "HTTP 503" } } },
	{ name: "empty", kind: "empty", scenario: { response: { content: [] } } },
	{ name: "empty after parsing", kind: "empty", scenario: { response: { content: [{ type: "text", text: "<summary> </summary>" }] } } },
	{ name: "intent without body", kind: "empty", scenario: { response: { content: [{ type: "text", text: "<task-intent>PUBLIC_INTENT</task-intent>" }] } } },
	{ name: "tool use with text", kind: "incomplete", scenario: { response: { stopReason: "toolUse", content: [{ type: "text", text: "PUBLIC_PARTIAL" }, { type: "toolCall", id: "public-call", name: "read", arguments: {} }] } } },
	{ name: "stop with tool call", kind: "incomplete", scenario: { response: { content: [{ type: "text", text: "PUBLIC_PARTIAL" }, { type: "toolCall", id: "public-call", name: "read", arguments: {} }] } } },
	{ name: "unsignalled abort", kind: "incomplete", scenario: { response: { stopReason: "aborted" } } },
	{ name: "refusal with 429", kind: "refused", scenario: { response: { stopReason: "error", stopDetails: { type: "refusal" }, errorMessage: "429 connection" } } },
	{ name: "refusal with retry prefix", kind: "refused", scenario: { response: { stopReason: "error", stopDetails: { type: "refusal" }, errorMessage: "fixture-no-retry:429 connection" } } },
	{ name: "refusal with normal stop", kind: "refused", scenario: { response: { stopDetails: { type: "refusal" } } } },
	{ name: "timeout", kind: "timeout", scenario: { providerFailure: "timeout" } },
	...["auth_missing", "auth_expired", "quota", "org_denied", "model_unavailable"].map((kind) => ({ name: `auth ${kind}`, kind, scenario: { authFailure: kind }, dispatches: 0 })),
	...["quota", "org_denied", "model_unavailable", "context_budget"].map((kind) => ({ name: `provider ${kind}`, kind, scenario: { providerFailure: kind } })),
	...["quota", "org_denied", "auth_expired"].map((kind) => ({ name: `structured response ${kind}`, kind, scenario: { response: { stopReason: "error", content: [], errorMessage: "HTTP 429 connection reset", failure: { kind } } } })),
	{ name: "active fit", kind: "context_budget", scenario: { oversized: true } },
	{ name: "changed active model fit", kind: "context_budget", scenario: { fitModelWindow: 100 } },
];
import { IDLE_GUARDS } from "./engine-compaction-preservation-idle.guards.ts";
export const GUARDS: readonly Guard<Modules>[] = [
	...IDLE_GUARDS,
	...[false, true].map((pendingDuringFit) => ({
		name: `final active fit includes large pending input arriving duringFit=${pendingDuringFit}`,
		run: async (modules: Modules) => preserved(await modules.run({
			concurrent: "pending", pendingRepeats: 100000, pendingDuringFit,
		}), "context_budget"),
	})),
	{ name: "final active fit uses the routed physical model with an unchanged selector", run: async (modules) =>
		preserved(await modules.run({ routedModelWindow: 100 }), "context_budget") },
	{ name: "routed physical model change during asynchronous fit is stale", run: async (modules) =>
		preserved(await modules.run({ routedModelWindow: 100, routeDuringFit: true }), "stale") },
	{ name: "message revision change alone during asynchronous fit is stale", run: async (modules) =>
		preserved(await modules.run({ revisionDuringFit: true }), "stale") },
	...(["cursor", "cursor-cli-oauth"] as const).map((busyProvider) => ({
		name: `non-idle ${busyProvider} stands down without summary dispatch`,
		run: async (modules: Modules) => preserved(await modules.run({ busyProvider, blocking: true, providerFailure: "quota" }), "provider", 0),
	})),
	...(["cursor", "cursor-cli-oauth"] as const).map((busyProvider) => ({
		name: `idle ${busyProvider} reaches dispatch instead of the busy rejection`,
		run: async (modules: Modules) => preserved(
			await modules.run({ busyProvider, idle: true, blocking: true, providerFailure: "quota" }), "quota"),
	})),
	...([
		{ type: "toolCall", id: "public-partial-tool", name: "read", arguments: {} },
		{ type: "toolUse", id: "public-partial-tool", name: "read", arguments: {} },
		{ type: "thinking", thinking: "PUBLIC_PARTIAL_REASONING" },
		{ type: "text", text: " \n" },
	] as const).map((block) => ({
		name: `actual producer never retries transient error after ${block.type} output`,
		run: async (modules: Modules) => {
			// Given: the provider emitted a block but no non-whitespace summary text.
			// When: the actual producer and retry loop consume the transient error.
			const result = await modules.run({ response: { stopReason: "error", errorMessage: "HTTP 503", content: [block] }, concurrent: "pending" });
			// Then: the paid attempt is terminal; all three preservation projections hold.
			preserved(result, "provider");
			strictEqual(result.counts.retries, 0);
		},
	})),
	{ name: "actual producer retains bounded same-model retries before any output", run: async (modules) => {
		// Given / When: the real provider boundary fails before emitting any block.
		const result = await modules.run({ response: { stopReason: "error", errorMessage: "HTTP 503", content: [] }, concurrent: "pending" });
		// Then: the existing three-retry budget remains, without a model change or loss.
		preserved(result, "provider", 4);
		strictEqual(result.counts.retries, 3);
		strictEqual(new Set(result.dispatches.map((request) => request.model)).size, 1);
	} },
	{ name: "actual producer preserves retry suppression even without a content block", run: async (modules) => {
		const result = await modules.run({ response: { stopReason: "error", errorMessage: "fixture-no-retry:HTTP 503", content: [] }, concurrent: "pending" });
		preserved(result, "provider");
		strictEqual(result.counts.retries, 0);
	} },
	...[false, true].flatMap((output) => [false, true].map((prefix) => ({
		name: `actual SDK refusal output=${output} prefix=${prefix} remains terminal through common apply`,
		run: async (modules: Modules) => preserved(await modules.run({ sdkRefusal: { output, prefix }, concurrent: "pending" }), "refused"),
	}))),
	...(["length", "toolUse", "aborted"] as const).map((stopReason) => ({
		name: `core default rejects ${stopReason} at the actual stream result boundary`,
		run: async (modules: Modules) => preserved(await modules.run({ coreDefault: true, response: { stopReason }, concurrent: "pending" }), "incomplete"),
	})),
	{ name: "core default accepts a normal body through common fit and pending checks", run: async (modules) => {
		const result = await modules.run({ coreDefault: true, concurrent: "pending" });
		strictEqual(result.accepted, true);
		strictEqual(result.counts.text, 1);
		deepStrictEqual(result.pendingAfter, result.pending);
		strictEqual(result.dispatches[0]?.purpose, "auxiliary");
	} },
	{ name: "core default rejects refusal metadata even with a normal stop", run: async (modules) => preserved(await modules.run({ coreDefault: true, response: { stopDetails: { type: "refusal" } } }), "refused") },
	...failures.map(({ name, kind, scenario, dispatches }) => ({
		name: `retains three independent projections when ${name} fails`,
		run: async (modules: Modules) => preserved(await modules.run({ ...scenario, concurrent: "pending", reason: "overflow" }), kind, dispatches),
	})),
	...(["manual", "threshold", "overflow"] as const).map((reason) => ({
		name: `applies one valid ${reason} summary with identity-deduped pending input`,
		run: async (modules: Modules) => {
			const result = await modules.run({ reason, concurrent: "pending" });
			strictEqual(result.accepted, true);
			strictEqual(result.counts.text, 1);
			strictEqual(result.counts.invalidate, 1);
			strictEqual(result.sourceAfter.filter((entry) => entry.type === "compaction").length, 1);
			deepStrictEqual(result.pendingAfter, result.pending);
			for (const entry of result.sourceBefore) deepStrictEqual(result.sourceAfter.find((current) => current.id === entry.id), entry);
			strictEqual(result.dispatches[0]?.purpose, "auxiliary");
			strictEqual(result.afterTokens <= 200000 - 16384, true);
		},
	})),
	{ name: "stale revision preserves newly persisted input without rewind", run: async (modules) => preserved(await modules.run({ concurrent: "persisted" }), "stale") },
	{ name: "manual failure reaches the caller as failure rather than cancellation", run: async (modules) => {
		const result = await modules.run({ providerFailure: "quota" });
		preserved(result, "quota");
		strictEqual(result.manualFailureKind, "quota");
	} },
	{ name: "accepted summary deduplicates the same pending identity in both preservation sources", run: async (modules) => {
		const result = await modules.run({ concurrent: "pending-duplicate" });
		strictEqual(result.accepted, true);
		deepStrictEqual(result.pendingAfter, result.pending);
		strictEqual(result.sourceAfter.length, result.sourceBefore.length + 1);
	} },
	{ name: "common apply rejects an empty precomputed candidate", run: async (modules) => preserved(await modules.run({ precomputedEmpty: true }), "empty", 0) },
	{ name: "stale replacement is not rewound to an older snapshot", run: async (modules) => {
		const result = await modules.run({ concurrent: "replacement" });
		strictEqual(result.accepted, false);
		strictEqual(result.failure?.kind, "stale");
		deepStrictEqual(result.after, result.before.slice(1));
		strictEqual(result.counts.invalidate, 0);
		strictEqual(result.counts.continuation, 0);
	} },
	{ name: "actual abort is cancellation without checkpoint or continuation", run: async (modules) => {
		const result = await modules.run({ abort: true, concurrent: "pending", reason: "overflow" });
		strictEqual(result.accepted, false);
		strictEqual(result.aborted, true);
		strictEqual(result.failure, undefined);
		deepStrictEqual(result.after.slice(0, result.before.length), result.before);
		deepStrictEqual(result.pendingAfter, result.pending);
		deepStrictEqual([result.counts.checkpoint, result.counts.invalidate, result.counts.continuation], [0, 0, 0]);
	} },
	...(["endpoint", "v2", "websocket"] as const).flatMap((remote) => [
		{ name: `native ${remote} envelope passes the common apply separately from text`, run: async (modules: Modules) => {
			const result = await modules.run({ remote, concurrent: "pending" });
			strictEqual(result.accepted, true);
			deepStrictEqual([result.counts.remote, result.counts.text, result.counts.invalidate], [1, 0, 1]);
			const entry = result.sourceAfter.find((entry) => entry.type === "compaction");
			strictEqual(entry?.details !== undefined, true);
			deepStrictEqual(result.pendingAfter, result.pending);
		} },
		...(["quota", "timeout", "malformed"] as const).map((remoteFailure) => ({
			name: `native ${remote} ${remoteFailure} after dispatch cannot fall back`,
			run: async (modules: Modules) => {
				const result = await modules.run({ remote, remoteFailure, concurrent: "pending" });
				preserved(result, remoteFailure === "malformed" ? "provider" : remoteFailure, 0);
				strictEqual(result.counts.remote, 1);
			},
		})),
	]),
	{ name: "remote pre-dispatch ineligible uses only same-model text", run: async (modules) => {
		const result = await modules.run({ remote: "ineligible" });
		strictEqual(result.accepted, true);
		deepStrictEqual([result.counts.remote, result.counts.text], [0, 1]);
	} },
	// Work 63902443 (bug 607 sweep): applyCompaction's own failure frame (an error after the apply) keeps the idle flag too.
	{ name: "an idle apply that fails after it was applied ends with a non-blocking failure frame", run: async (modules) => {
		const result = await modules.run({ idleApply: true, contextChangedError: true });
		const frames = result.events.filter((event) => event.type === "compaction_start" || event.type === "compaction_end");
		deepStrictEqual(frames.map((frame) => [frame.type, frame.blocking, frame.result === undefined]),
			[["compaction_start", false, true], ["compaction_end", false, false], ["compaction_end", false, true]]);
	} },
	{ name: "failed idle warm summary is inherited without a second dispatch", run: async (modules) => preserved(await modules.run({ warm: true, providerFailure: "quota" }), "quota") },
	{ name: "blocking failure cannot resume queued work", run: async (modules) => preserved(await modules.run({ blocking: true, providerFailure: "quota" }), "quota") },
	{ name: "blocking inherits failed idle warm work without a second dispatch", run: async (modules) => preserved(await modules.run({ warm: true, blocking: true, providerFailure: "quota" }), "quota") },
	...(["quota", "timeout", "malformed"] as const).map((remoteFailure) => ({
		name: `blocking remote ${remoteFailure} is terminal after exactly one dispatch`,
		run: async (modules: Modules) => {
			const result = await modules.run({ blocking: true, remote: "endpoint", remoteFailure });
			preserved(result, remoteFailure === "malformed" ? "provider" : remoteFailure, 0);
			strictEqual(result.counts.remote, 1);
		},
	})),
	...[false, true].map((breaker) => ({
		name: `context handoff with breaker=${breaker} never truncates or resumes after failure`,
		run: async (modules: Modules) => {
			const result = await modules.context(breaker);
			deepStrictEqual(result.after, result.before);
			strictEqual(result.continued, 0);
			strictEqual(result.compact, breaker ? 0 : 1);
			strictEqual(result.aborted > 0, true);
		},
	})),
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "host/omo-check/patches/omo-5.1.35-compaction-idle.patch", anchor: "+            const result = await applyGeneratedCompaction(ctx, job.snapshot", lines: 1 },
	{ file: "host/omo-check/patches/omo-5.1.35-compaction-idle.patch", anchor: "+export async function applyGeneratedCompaction", lines: 1 },
	{ file: "host/omo-check/patches/omo-5.1.35-compaction-idle.patch", anchor: "+        blocking,", lines: 1 },
	{ file: "host/omo-check/patches/omo-5.1.35-compaction-idle.patch", anchor: "+                blocking: options.blocking,", lines: 1 },
	{ file: "host/omo-check/patches/omo-5.1.35-compaction-idle.patch", anchor: "@@ -6208,4", lines: 4 },
	{ file: "host/omo-check/patches/omo-5.1.35-compaction-idle.patch", anchor: "@@ -6227,4", lines: 5 },
	{ file: "host/omo-check/patches/omo-5.1.35-compaction-idle.patch", anchor: "+                blocking: request.blocking,", lines: 1 },
	{ file: "host/omo-check/patches/omo-5.1.35-compaction-idle.patch", anchor: "@@ -6591,4", lines: 5 },
	{ file: PATCH, anchor: '+            const fitModel = this._limitsModel() ?? model;', lines: 1 },
	{ file: PATCH, anchor: '+            if (this._limitsModel() !== fitModel ||', lines: 1 },
	{ file: PATCH, anchor: '+            if (preservedPendingMessages.length > 0 &&', lines: 3 },
	{ file: PATCH, anchor: '+    messages = [...messages, ...pendingMessages];', lines: 1 },
	{ file: PATCH, anchor: '+            if ((provider === "cursor" || provider === "cursor-cli-oauth") && !ctx.isIdle())', lines: 1 },
	{ file: PATCH, anchor: '+                    throw new SummaryRequestError(attempt.errorMessage', lines: 1 },
	{ file: PATCH, anchor: '+    if (response && isRefusalStop(response))', lines: 2 },
	{ file: PATCH, anchor: '+    if (!response || !isAssistantMessage(response)', lines: 2 },
	{ file: PATCH, anchor: '+    if (!parsed.summaryText.trim())', lines: 2 },
	{ file: PATCH, anchor: '+                    if (remote.status === "failed")', lines: 2 },
	{ file: PATCH, anchor: '+                    if (failure !== undefined)', lines: 2 },
	{ file: PATCH, anchor: '+    const marked = markOpenAiRemoteReplayBoundary(input.event.messages', lines: 1 },
	{ file: PATCH, anchor: '+            if (typeof compactionResult.summary !== "string"', lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "idle-blocking-forwarding-removal", pattern: /blocking: (?:options|request)\.blocking/g, replace: () => "blocking: true" },
	{ name: "idle-apply-flag-removal", pattern: /^\+        blocking,$/gm, replace: () => "+        blocking: true," },
	{ name: "physical-fit-model-removal", pattern: /this\._limitsModel\(\)/g, replace: () => "this.model" },
	{ name: "pending-fit-removal", pattern: /, \.\.\.pendingMessages/g, replace: () => "" },
	{ name: "source-prefix-removal", pattern: /input\.event\.messages/g, replace: () => "input.event.messages.slice(1)" },
	{ name: "refusal-acceptance", pattern: /if \(response && isRefusalStop\(response\)\)/g, replace: () => "if (false)" },
];
