import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { failureTable, fallbackBranch } from "../fixtures/engine/compaction-original/fallback.ts";
import { MANIFEST, PATCH } from "../fixtures/engine/compaction-original/lab.ts";
import { compactions, type PersistenceEngine } from "../fixtures/engine/compaction-original/persistence.ts";
import { loadSummaryModules, MODEL, summaryContext, summarySnapshot, type SummaryModules } from "../fixtures/engine/compaction-original/summary.ts";
import { checkpoint, decodeRegion, unicodeOriginal, userEntry } from "../fixtures/engine/compaction-original/transcript.ts";
import type { ProtectedOriginalV1 } from "../fixtures/engine/compaction-original/types.ts";

// 357 work 3 (E1b): the deterministic fallback (R-4', R-11), the repeat stop (R-5') and their records (R-12) of
// omo-5.1.51-compaction-original.patch, run as patched engine code. GUARDS (mutation sentinels) call the patched modules;
// BEHAVIOR_GUARDS drive a real AgentSession with the builtin compaction extension and a scripted local provider.
export { MANIFEST, PATCH };
export const load = loadSummaryModules;
type Json = Record<string, unknown>;

const BIG = unicodeOriginal(9900);
const occurrences = (text: string, value: string) => text.split(value).length - 1;

function resolved(modules: SummaryModules, branch: readonly unknown[]): ProtectedOriginalV1 {
	const result = modules.intent.resolveProtectedOriginal(branch);
	if (!result.ok) throw new Error(`fixture_resolution_failed:${result.reason}`);
	return result.snapshot;
}

/** A session start and a previous checkpoint that carries a region of its own (one earlier receipt) and a long body. */
function previousCheckpoint(modules: SummaryModules): Json[] {
	const earlier = resolved(modules, fallbackBranch([["the earlier original"]], [], "old"));
	return [userEntry("root", "the first turn"), { ...checkpoint("c0", earlier), firstKeptEntryId: "in-u1",
		summary: `${modules.intent.renderProtectedOriginal(earlier)}${"earlier progress ".repeat(400)}` }];
}

export const GUARDS: readonly Guard<SummaryModules>[] = [
	{
		name: "R-4' eligibility follows the failing site: summary failures qualify, refusals, account and auth failures, undefined results and protection failures never do",
		run(modules) {
			for (const row of failureTable(modules))
				strictEqual(modules.fallback.classifyRequiredCompactionFallbackFailure(row.error), row.cause, row.name);
			ok(modules.fallback.formatRequiredCompactionFallbackNotice("summarization-incomplete").includes("did not finish normally"));
		},
	},
	{
		name: "real summary responses classify at their site: empty body, abnormal stop, tool call and pre-send budget",
		async run(modules) {
			const branch = fallbackBranch([["first"]]);
			const cases: readonly [object, string][] = [
				[{ text: "" }, "summarization-empty-summary"],
				[{ text: "<summary>cut</summary>", stop: "length" }, "summarization-incomplete"],
				[{ text: "", content: [{ type: "toolCall", id: "t1", name: "read", arguments: {} }] }, "summarization-incomplete"],
			];
			for (const [answer, cause] of cases) {
				const run = summaryContext([answer as never]);
				await rejects(modules.speculative.runExtensionCompaction(run.context, summarySnapshot(branch)),
					(error) => modules.fallback.classifyRequiredCompactionFallbackFailure(error) === cause);
			}
			const tiny = { ...MODEL, contextWindow: 2_000, maxTokens: 1_000 };
			const unreceipted = branch.map((entry) => ({ ...entry, originalInput: undefined }));
			const budget = summaryContext([{ text: "<summary>never</summary>" }], undefined, tiny);
			await rejects(modules.speculative.runExtensionCompaction(budget.context, { ...summarySnapshot(unreceipted, { summarized: "summarized work ".repeat(2_000) }), model: tiny, contextWindow: 2_000 }),
				(error) => modules.fallback.classifyRequiredCompactionFallbackFailure(error) === "summarization-overflow-exhausted");
			strictEqual(budget.calls(), 0);
		},
	},
	{
		name: "R-11: the fallback summary is one region, the marker and the previous checkpoint without its region; the cap never trims the region",
		run(modules) {
			const { intent, fallback } = modules;
			const branch = fallbackBranch([["first block\r\n", BIG], ["둘째"]], previousCheckpoint(modules));
			const protection = intent.protectedOriginalFor(branch);
			const preparation = { firstKeptEntryId: "in-kept", tokensBefore: 5_000, previousSummary: String(branch[1]!.summary), settings: { reserveTokens: 1_000 } };
			const summary = fallback.protectedFallbackSummary(preparation, 4_000, protection);
			strictEqual(intent.stripProtectedOriginal(summary).region, protection.region);
			strictEqual(occurrences(summary, intent.PROTECTED_ORIGINAL_OPEN), 1);
			ok(Buffer.byteLength(summary) - Buffer.byteLength(protection.region) <= 1_600);
			ok(summary.endsWith("[Older checkpoint truncated]"));
			deepStrictEqual(decodeRegion(protection.region, intent.PROTECTED_ORIGINAL_CLOSE).map((record) => record.textBlocks),
				[["the earlier original"], ["first block\r\n", BIG], ["둘째"]]);
			const failure = { kind: "empty", provider: "p", model: "m", error: "Compaction summary body is empty", inputTokens: 1, inputTokensSource: "estimate" };
			const result = fallback.createRequiredCompactionFallback(preparation, 200_000, "summarization-empty-summary",
				{ summary, protectedOriginal: protection.snapshot, summaryFailure: failure, skippedRequest: true }, branch);
			ok(result);
			strictEqual(result.summary, summary);
			deepStrictEqual(result.details.protectedOriginal, protection.snapshot);
			deepStrictEqual(result.details.summaryFailure, failure);
			strictEqual(result.details.skippedRequest, true);
			strictEqual(result.details.failureKind, "summarization-empty-summary");
			strictEqual(intent.protectedCompactionError(result, branch), undefined);
		},
	},
	{
		name: "R-11: a protected resume slice starts with the region and carries the earlier checkpoint without its region",
		run(modules) {
			const { intent, resume } = modules;
			const branch = fallbackBranch([[BIG]], previousCheckpoint(modules));
			const protection = intent.protectedOriginalFor(branch);
			const projection = { contextWindow: 200_000, systemPromptTokens: 0, activeToolSchemaTokens: 0, outputReserveTokens: 0,
				compactionReserveTokens: 0, speculationLeadTokens: 0, safetyMarginTokens: 0, liveContextTokens: 5_000 };
			const plan = resume.planResumeSlice({ entries: branch, projection, protection });
			ok(plan);
			strictEqual(intent.stripProtectedOriginal(plan.summary).region, protection.region);
			strictEqual(occurrences(plan.summary, intent.PROTECTED_ORIGINAL_OPEN), 1);
			ok(plan.summary.includes("earlier progress"));
			// The earlier checkpoint's own region is dropped, not carried as escaped text: no delimiter beyond the new region's.
			strictEqual(occurrences(plan.summary, "protected-original"), occurrences(protection.region, "protected-original"));
			const plain = resume.planResumeSlice({ entries: branch, projection });
			strictEqual(intent.stripProtectedOriginal(plain!.summary).region, undefined);
			// Without protection the slice is the pristine one: the earlier checkpoint is carried whole, its region included.
			const earlier = [...branch].reverse().find((entry) => entry.type === "compaction")!;
			const earlierRegion = intent.stripProtectedOriginal(String(earlier.summary)).region;
			ok(earlierRegion);
			ok(plain!.summary.includes(earlierRegion));
		},
	},
	{
		name: "R-5' repeat key is {provider, model, cause}: another selected model or 30 minutes clears it, an unknown model does not",
		run({ speculative }) {
			const key = `e1b-repeat-${crypto.randomUUID()}`;
			const manager = { getSessionFile: () => key };
			const record = { provider: "p", model: "m", cause: "summarization-empty-summary", kind: "empty", firstKeptEntryId: "k", failure: { kind: "empty" } };
			speculative.noteSummaryRepeatFailure(manager, record, 1_000);
			strictEqual(speculative.summaryRepeatFailure(manager, undefined, 1_001), undefined);
			strictEqual(speculative.summaryRepeatFailure(manager, { provider: "p", id: "m" }, 1_001)?.cause, "summarization-empty-summary");
			strictEqual(speculative.summaryRepeatFailure(manager, { provider: "p", id: "m" }, 1_000 + 30 * 60_000 - 1)?.cause, "summarization-empty-summary");
			strictEqual(speculative.summaryRepeatFailure(manager, { provider: "p", id: "m" }, 1_000 + 30 * 60_000), undefined);
			strictEqual(speculative.summaryRepeatFailure(manager, { provider: "p", id: "m" }, 1_001), undefined);
			speculative.noteSummaryRepeatFailure(manager, record, 1_000);
			strictEqual(speculative.summaryRepeatFailure(manager, { provider: "p", id: "other" }, 1_001), undefined);
			strictEqual(speculative.summaryRepeatFailure(manager, { provider: "p", id: "m" }, 1_001), undefined);
			speculative.noteSummaryRepeatFailure(manager, record, 1_000);
			speculative.clearSummaryRepeatFailure(manager);
			strictEqual(speculative.summaryRepeatFailure(manager, { provider: "p", id: "m" }, 1_001), undefined);
		},
	},
];

type Harness = Awaited<ReturnType<PersistenceEngine["open"]>>;

async function withSession(engine: PersistenceEngine, body: (harness: Harness) => Promise<void>): Promise<void> {
	const harness = await engine.open();
	try {
		await body(harness);
	} finally {
		await harness.close();
	}
}

async function receiptedTurns(harness: Harness): Promise<void> {
	await harness.prompt("in-1", `first original ${"request ".repeat(40)}`, ["first block\r\n", BIG]);
	await harness.prompt("in-2", `second steering ${"words ".repeat(40)}`, ["second steering"], "delegated");
	await harness.prompt("in-3", `third turn ${"kept ".repeat(40)}`);
}

function lastEnd(harness: Harness): Json | undefined {
	return harness.events.filter((event) => event.type === "compaction_end").at(-1);
}

function expectedRecord(engineBranch: readonly Json[]): Json[] {
	return engineBranch.flatMap((entry) => entry.type === "message" && entry.originalInput ? [entry.originalInput as Json] : []);
}

export const BEHAVIOR_GUARDS: readonly Guard<PersistenceEngine>[] = [
	{
		name: "eligible summary failure applies protected fallback",
		async run(engine) {
			for (const [answer, cause] of [[{ text: "" }, "summarization-empty-summary"], [{ text: "<summary>cut</summary>", stop: "length" }, "summarization-incomplete"]] as const) {
				await withSession(engine, async (harness) => {
					await receiptedTurns(harness);
					const receipts = expectedRecord(harness.session.sessionManager.getBranch());
					harness.summaries.push(answer);
					await harness.session.compact();
					strictEqual(harness.summaryRequests(), 1);
					const end = lastEnd(harness);
					strictEqual(end?.accepted, true);
					const fallback = end?.fallback as { summaryFailure: Json; skippedRequest?: boolean } | undefined;
					strictEqual(fallback?.summaryFailure.kind, cause === "summarization-empty-summary" ? "empty" : "incomplete");
					strictEqual(fallback?.skippedRequest, undefined);
					const stored = compactions(harness.session.sessionManager.getBranch()).at(-1)!;
					const details = stored.details as Json & { protectedOriginal: ProtectedOriginalV1 };
					deepStrictEqual([details.schema, details.failureKind], ["senpi.compaction.deterministic-fallback.v1", cause]);
					deepStrictEqual(details.protectedOriginal.records.map(({ entryId: _entry, order: _order, ...input }) => input), receipts);
					strictEqual(details.protectedOriginal.records[0]?.textBlocks[1], BIG);
					const reopened = compactions(harness.reopen().getBranch()).at(-1)!;
					deepStrictEqual(reopened.details, JSON.parse(JSON.stringify(details)));
					strictEqual(reopened.summary, stored.summary);
					ok(String(stored.summary).startsWith("<protected-original "));
					const log = (await harness.logLines()).filter((line) => line.event === "fallback_applied");
					deepStrictEqual(log.map((line) => [line.kind, line.route, line.cause]), [[fallback?.summaryFailure.kind, "manual", cause]]);
				});
			}
		},
	},
	{
		name: "ineligible failure or stored protection loss keeps context",
		async run(engine) {
			await withSession(engine, async (harness) => {
				await receiptedTurns(harness);
				const before = JSON.stringify(harness.session.agent.state.messages);
				const contextBefore = JSON.stringify(harness.session.sessionManager.buildSessionContext().messages);
				harness.summaries.push({ text: "", refusal: true });
				await harness.session.compact().catch(() => undefined);
				strictEqual(harness.summaryRequests(), 1);
				const end = lastEnd(harness);
				strictEqual(end?.accepted, false);
				strictEqual((end?.failure as Json | undefined)?.kind, "refused");
				strictEqual(compactions(harness.session.sessionManager.getBranch()).length, 0);
				strictEqual(JSON.stringify(harness.session.sessionManager.buildSessionContext().messages), contextBefore);
				strictEqual(JSON.stringify(harness.session.agent.state.messages), before);
			});
			await withSession(engine, async (harness) => {
				await receiptedTurns(harness);
				const before = JSON.stringify(harness.session.agent.state.messages);
				const manager = harness.session.sessionManager;
				const leafBefore = manager.getLeafId();
				const write = manager._persist.bind(manager);
				// The file loses the record while memory keeps it: only the re-read of the stored line can see it.
				manager._persist = (entry) => write(entry.type !== "compaction" ? entry : { ...entry,
					details: { ...(entry.details as Json), protectedOriginal: { version: 1, revision: 0, throughEntryId: "", records: [], digest: "0" } } });
				harness.summaries.push({ text: "<summary>a normal progress summary</summary>" });
				await harness.session.compact().catch(() => undefined);
				const end = lastEnd(harness);
				strictEqual(end?.accepted, false);
				strictEqual(JSON.stringify(harness.session.agent.state.messages), before);
				strictEqual(compactions(manager.getBranch()).length, 0);
				// The rejected entry stays in the file as a dead branch: the marker entry continues from the leaf before it.
				const lines = readFileSync(manager.getSessionFile(), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Json);
				const rejected = lines.filter((entry) => entry.type === "compaction");
				strictEqual(rejected.length, 1);
				const marker = lines.find((entry) => entry.customType === "senpi_compaction_storage_rejected");
				deepStrictEqual([marker?.parentId, (marker?.data as Json | undefined)?.entryId], [rejected[0]!.parentId, rejected[0]!.id]);
				ok(manager.getBranch().some((entry) => entry.id === leafBefore));
				const reopened = harness.reopen();
				strictEqual(compactions(reopened.getBranch()).length, 0);
				ok(reopened.getBranch().some((entry) => entry.id === marker?.id));
				deepStrictEqual(reopened.buildSessionContext().messages.map((message) => message.role), JSON.parse(before).map((message: Json) => message.role));
			});
		},
	},
	{
		name: "a legacy model-written task intent stays only inside the previous checkpoint text of a fallback",
		async run(engine) {
			await withSession(engine, async (harness) => {
				await receiptedTurns(harness);
				const manager = harness.session.sessionManager as unknown as { getBranch(): Json[];
					appendCompaction(summary: string, firstKeptEntryId: string, tokensBefore: number, details: Json): string };
				const legacy = "LEGACY-READING the old interpretation of the request";
				const kept = manager.getBranch().filter((entry) => entry.type === "message").at(-2)!;
				manager.appendCompaction(`legacy progress body\n\n<task-intent>\n${legacy}\n</task-intent>`, String(kept.id), 4_000,
					{ schema: "senpi.compaction.summary.v1", taskIntent: legacy });
				await harness.prompt("in-4", `fourth ${"turn ".repeat(40)}`);
				harness.summaries.push({ text: "" });
				await harness.session.compact();
				const stored = compactions(manager.getBranch()).at(-1)!;
				const details = stored.details as Json;
				strictEqual(details.schema, "senpi.compaction.deterministic-fallback.v1");
				ok(!("taskIntent" in details), "the fallback record carries no model-written intent");
				const summary = String(stored.summary);
				ok(!summary.includes("Task intent:"), "no task intent heading");
				strictEqual(occurrences(summary, legacy), 1);
				const regionEnd = summary.indexOf("</protected-original>");
				ok(regionEnd > 0 && summary.indexOf(legacy) > summary.indexOf("legacy progress body"), "only the previous checkpoint copy");
				ok(summary.indexOf("legacy progress body") > regionEnd, "the previous checkpoint text follows the protected region");
				strictEqual(occurrences(summary.slice(0, regionEnd), legacy), 0);
			});
		},
	},
	{
		name: "repeat failure sends no second summary request",
		async run(engine) {
			await withSession(engine, async (harness) => {
				await receiptedTurns(harness);
				// A summary larger than its input: the next turn_end runs the optional recovery compaction.
				harness.summaries.push({ text: `<summary>${"long progress ".repeat(400)}</summary>` });
				await harness.session.compact();
				harness.summaries.push({ text: "" });
				await harness.prompt("in-4", `fourth ${"turn ".repeat(40)}`);
				strictEqual(harness.summaryRequests(), 2);
				harness.setTurnInput(195_000);
				await harness.prompt("in-5", `fifth ${"turn ".repeat(40)}`);
				await harness.prompt("in-6", `sixth ${"turn ".repeat(40)}`);
				strictEqual(harness.summaryRequests(), 2);
				const fallbacks = compactions(harness.session.sessionManager.getBranch()).map((entry) => entry.details as Json)
					.filter((details) => details.schema === "senpi.compaction.deterministic-fallback.v1");
				deepStrictEqual(fallbacks.map((details) => [details.failureKind, details.skippedRequest]),
					[["summarization-empty-summary", undefined], ["summarization-empty-summary", true]]);
				strictEqual((lastEnd(harness)?.fallback as Json | undefined)?.skippedRequest, true);
				const skips = (await harness.logLines()).filter((line) => line.event === "summary_skipped_repeat_failure");
				deepStrictEqual(skips.map((line) => [line.route, line.kind, line.cause]),
					[["optional", "empty", "summarization-empty-summary"], ["blocking", "empty", "summarization-empty-summary"],
						["optional", "empty", "summarization-empty-summary"]]);
			});
		},
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+    if (error instanceof ProtectedOriginalError)", lines: 2 },
	{ file: PATCH, anchor: "+    const kind = error?.failure?.kind ?? error?.kind;", lines: 3 },
	{ file: PATCH, anchor: "+        (error instanceof SummaryRequestError && error.failureKind === \"timeout\")) {", lines: 1 },
	{ file: PATCH, anchor: "+    if (error instanceof SummaryRequestError && error.failureKind === \"upstream-stream-truncated\") {", lines: 1 },
	{ file: PATCH, anchor: "+    if (error instanceof SummarizationOverflowExhaustedError || error?.summaryOverflow === true) {", lines: 1 },
	{ file: PATCH, anchor: "+    if (error instanceof SummaryGenerationError && error.summaryResponse === true && error.kind === \"empty\")", lines: 1 },
	{ file: PATCH, anchor: "+    if (error instanceof SummaryGenerationError && error.summaryResponse === true && error.kind === \"incomplete\")", lines: 3 },
	{ file: PATCH, anchor: "+export function protectedFallbackSummary(preparation, contextWindow, protection) {" },
	{ file: PATCH, anchor: "+        ...(metadata.protectedOriginal ? { protectedOriginal: metadata.protectedOriginal } : {}),", lines: 3 },
	{ file: PATCH, anchor: "+export function summaryRepeatFailure(manager, model, now = Date.now()) {" },
	{ file: PATCH, anchor: "+    const carried = (protection && latest !== undefined", lines: 1 },
	{ file: PATCH, anchor: "+        return protection ? protectedSummary(protection, CHECKPOINT_MARKER) : CHECKPOINT_MARKER;", lines: 1 },
	{ file: PATCH, anchor: "+    return protection ? protectedSummary(protection, body) : body;", lines: 1 },
	{ file: PATCH, anchor: "throw Object.assign(new SummaryGenerationError(\"incomplete\", \"Compaction summary did not finish normally\"), { summaryResponse: true });", lines: 1 },
	{ file: PATCH, anchor: "+            if (error?.message === LOCAL_BUDGET)", lines: 2 },
];
