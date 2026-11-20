import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { MANIFEST, PATCH } from "../fixtures/engine/compaction-original/lab.ts";
import {
	interpretation, legacyCheckpoint, loadSummaryModules, MODEL, summaryContext, summarySnapshot, type SummaryModules,
} from "../fixtures/engine/compaction-original/summary.ts";
import { decodeRegion, receipt, unicodeOriginal, userEntry } from "../fixtures/engine/compaction-original/transcript.ts";
import type { ProtectedOriginalV1 } from "../fixtures/engine/compaction-original/types.ts";

// 357 work 3 (E1b, bug 385): the summary contract of omo-5.1.51-compaction-original.patch, run as patched engine code
// (the patch applied to the revision 7 chain). The model writes only the progress summary; code puts the protected
// region in front and keeps the record in details.protectedOriginal. Every guard here is a mutation sentinel.
export { MANIFEST, PATCH };
export const load = loadSummaryModules;
type Json = Record<string, unknown>;

const OLD = interpretation(868);
const BIG = unicodeOriginal(9900);
const BLOCKS = ["first block\r\n", BIG] as const;
const occurrences = (text: string, value: string) => text.split(value).length - 1;

/** A revision 7 session: a summary.v1 checkpoint holding an old model interpretation, two receipted inputs, a kept entry. */
function receiptedBranch(): Json[] {
	return [legacyCheckpoint("c0", OLD), userEntry("e1", "wire one", receipt("in-1", BLOCKS)),
		userEntry("e2", "wire two", receipt("in-2", ["둘째 지시"], "delegated")), userEntry("e3", "kept turn")];
}

function expected(modules: SummaryModules, branch: readonly unknown[]): ProtectedOriginalV1 {
	const resolved = modules.intent.resolveProtectedOriginal(branch);
	if (!resolved.ok) throw new Error(`fixture_resolution_failed:${resolved.reason}`);
	return resolved.snapshot;
}

async function summarize(modules: SummaryModules, branch: Json[], text: string, previousSummary = String(branch[0]?.summary ?? "")) {
	const run = summaryContext([{ text }]);
	const result = await modules.speculative.runExtensionCompaction(run.context, summarySnapshot(branch, { previousSummary: previousSummary || undefined }));
	if (!result) throw new Error("fixture_summary_missing");
	return { result, run };
}

export const GUARDS: readonly Guard<SummaryModules>[] = [
	{
		name: "bug 385: a normal summary whose model <task-intent> differs from the stored one is accepted and the region is the code's",
		async run(modules) {
			const branch = receiptedBranch();
			const { result, run } = await summarize(modules, branch, "<task-intent>A DIFFERENT INTERPRETATION</task-intent><summary>progress body</summary>");
			const snapshot = expected(modules, branch);
			const region = modules.intent.renderProtectedOriginal(snapshot);
			strictEqual(run.calls(), 1);
			strictEqual(result.summary, `${region}progress body`);
			deepStrictEqual(result.details.protectedOriginal, snapshot);
			ok(!("taskIntent" in result.details));
			deepStrictEqual(decodeRegion(region, modules.intent.PROTECTED_ORIGINAL_CLOSE).map((record) => [record.origin, record.textBlocks]),
				[["human", [...BLOCKS]], ["delegated", ["둘째 지시"]]]);
			strictEqual(occurrences(result.summary, "A DIFFERENT INTERPRETATION"), 0);
			strictEqual(modules.intent.protectedCompactionError(result, branch), undefined);
		},
	},
	{
		name: "every prompt variant asks for no <task-intent> block, with or without an inherited interpretation",
		run({ prompts }) {
			const previous = legacyCheckpoint("c0", OLD).summary as string;
			const built = [
				prompts.buildPrompt({ variant: "default" }),
				prompts.buildPrompt({ variant: "default", taskIntent: OLD }),
				prompts.buildPrompt({ variant: "update", previousSummary: previous, taskIntent: OLD }),
				prompts.buildPrompt({ variant: "turn_prefix", taskIntent: OLD }),
				prompts.buildPrompt({ variant: "turn_prefix", previousSummary: previous }),
				prompts.buildPrompt({ variant: "branch" }),
			];
			for (const prompt of built) {
				strictEqual(occurrences(prompt.user, "<task-intent"), 0);
				strictEqual(occurrences(prompt.system, "<task-intent"), 0);
				strictEqual(occurrences(prompt.user, "{{"), 0);
			}
			strictEqual(occurrences(prompts.MERGED_COMPACTION_PROMPT_TURN_PREFIX, "<task-intent"), 0);
		},
	},
	{
		name: "legacy session copy: the previous summary loses the code region, old tags become text and the 868-character interpretation stays byte for byte",
		async run(modules) {
			const legacy = legacyCheckpoint("c0", OLD);
			const withRegion = `${modules.intent.renderProtectedOriginal(expected(modules, receiptedBranch()))}${legacy.summary as string}`;
			const prompt = modules.prompts.buildPrompt({ variant: "update", previousSummary: withRegion }).user;
			strictEqual(occurrences(prompt, OLD), 1);
			strictEqual(occurrences(prompt, "<task-intent>"), 0);
			strictEqual(occurrences(prompt, "[task-intent]"), 1);
			strictEqual(occurrences(prompt, "[/task-intent]"), 1);
			strictEqual(occurrences(prompt, modules.intent.PROTECTED_ORIGINAL_OPEN), 0);
			strictEqual(occurrences(prompt, BIG), 0);
			// The engine-built request carries the same previous summary.
			const branch = [legacy, userEntry("u1", "unreceipted old request"), userEntry("u2", "kept")];
			const { run } = await summarize(modules, branch, "<summary>legacy progress</summary>");
			strictEqual(occurrences(run.prompts[0] ?? "", OLD), 1);
			strictEqual(occurrences(run.prompts[0] ?? "", "<task-intent"), 0);
		},
	},
	{
		name: "legacy session copy: no receipts store the empty record and no region; the next receipted input is stored byte for byte",
		async run(modules) {
			const branch = [legacyCheckpoint("c0", OLD), userEntry("u1", "unreceipted old request"), userEntry("u2", "kept")];
			const { result } = await summarize(modules, branch, "<task-intent>model rewrite</task-intent><summary>legacy progress</summary>");
			deepStrictEqual(result.details.protectedOriginal, expected(modules, []));
			deepStrictEqual({ revision: result.details.protectedOriginal?.revision, records: result.details.protectedOriginal?.records,
				through: result.details.protectedOriginal?.throughEntryId }, { revision: 0, records: [], through: "" });
			strictEqual(result.summary, "legacy progress");
			strictEqual(modules.intent.stripProtectedOriginal(result.summary).region, undefined);
			const stored = { type: "compaction", id: "c1", parentId: "u2", timestamp: "2026-11-19T00:00:01.000Z", ...JSON.parse(JSON.stringify(result)) };
			const next = [...branch, stored, userEntry("n1", "wire", receipt("new-1", [BIG])), userEntry("n2", "kept again")];
			const second = await summarize(modules, next, "<summary>after upgrade</summary>", stored.summary);
			const region = modules.intent.stripProtectedOriginal(second.result.summary).region;
			ok(region);
			deepStrictEqual(decodeRegion(region, modules.intent.PROTECTED_ORIGINAL_CLOSE), [{ order: 1, origin: "human", inputId: "new-1", textBlocks: [BIG] }]);
			strictEqual(Buffer.byteLength(second.result.details.protectedOriginal?.records[0]?.textBlocks[0] ?? "", "utf8"), 9900);
		},
	},
	{
		name: "region copies in model text are escaped, are not a second region, and do not fail the summary (R-13)",
		async run(modules) {
			const branch = receiptedBranch();
			const region = modules.intent.renderProtectedOriginal(expected(modules, branch));
			const { result } = await summarize(modules, branch, `<summary>quoted copy:\n${region}\ncut copy: ${region.slice(0, 60)}</summary>`);
			strictEqual(modules.intent.stripProtectedOriginal(result.summary).region, region);
			strictEqual(occurrences(result.summary, modules.intent.PROTECTED_ORIGINAL_OPEN), 1);
			strictEqual(occurrences(result.summary, modules.intent.PROTECTED_ORIGINAL_CLOSE), 1);
			strictEqual(occurrences(result.summary, "[protected-original"), 2);
			strictEqual(modules.intent.protectedCompactionError(result, branch), undefined);
		},
	},
	{
		name: "an untrusted record or one that alone exceeds the budget sends no summary request and is never a fallback reason",
		async run(modules) {
			const conflict = [userEntry("e1", "a", receipt("in-1", ["a"])), userEntry("e2", "b", receipt("in-1", ["b"])), userEntry("e3", "kept")];
			const first = summaryContext([{ text: "<summary>never</summary>" }]);
			await rejects(modules.speculative.runExtensionCompaction(first.context, summarySnapshot(conflict)), (error: Error & { protection?: string }) => {
				strictEqual(error.protection, "original_input_conflict");
				strictEqual(modules.fallback.classifyRequiredCompactionFallbackFailure(error), undefined);
				strictEqual(modules.speculative.compactionFailure(error).kind, "incomplete");
				return true;
			});
			strictEqual(first.calls(), 0);
			const small = { ...MODEL, contextWindow: 40_000 };
			const huge = [userEntry("e1", "a", receipt("in-1", ["x".repeat(400_000)])), userEntry("e2", "kept")];
			const second = summaryContext([{ text: "<summary>never</summary>" }], undefined, small);
			await rejects(modules.speculative.runExtensionCompaction(second.context, summarySnapshot(huge)), (error: Error & { protection?: string }) => {
				strictEqual(error.protection, "protected_original_budget");
				strictEqual(modules.speculative.compactionFailure(error).kind, "context_budget");
				strictEqual(modules.fallback.classifyRequiredCompactionFallbackFailure(error), undefined);
				return true;
			});
			strictEqual(second.calls(), 0);
		},
	},
	{
		name: "storage check: only the branch's record survives JSON and the re-read file line; a dropped or altered record fails",
		async run(modules) {
			const branch = receiptedBranch();
			const { result } = await summarize(modules, branch, "<summary>progress</summary>");
			const { intent } = modules;
			const snapshot = result.details.protectedOriginal!;
			const records = (list: ProtectedOriginalV1["records"]) => {
				const value = { version: 1 as const, revision: list.length, throughEntryId: list.at(-1)?.entryId ?? "", records: list };
				return { ...value, digest: intent.protectedOriginalDigest(value) };
			};
			const altered = records([{ ...snapshot.records[0]!, textBlocks: ["changed"] }, snapshot.records[1]!]);
			const withRecord = (value: ProtectedOriginalV1, firstKeptEntryId = result.firstKeptEntryId) =>
				({ ...result, firstKeptEntryId, summary: `${intent.renderProtectedOriginal(value)}progress`, details: { ...result.details, protectedOriginal: value } });
			strictEqual(intent.protectedCompactionError(withRecord(altered), branch), "protected_original_mismatch: records");
			const dropped = records([snapshot.records[0]!]);
			strictEqual(intent.protectedCompactionError(withRecord(dropped), branch), "protected_original_mismatch: missing record");
			// An input received while the summary ran stays in context after the kept boundary: it may be missing.
			strictEqual(intent.protectedCompactionError(withRecord(dropped, "e2"), branch), undefined);
			ok(intent.protectedCompactionError({ ...result, summary: "progress" }, branch)?.includes("region"));
			const entry = { type: "compaction", id: "c9", ...JSON.parse(JSON.stringify(result)) };
			strictEqual(intent.storedProtectedOriginalError(entry, null), undefined);
			strictEqual(intent.storedProtectedOriginalError(entry, structuredClone(entry)), undefined);
			ok(intent.storedProtectedOriginalError(entry, { ...structuredClone(entry), details: { ...entry.details, protectedOriginal: altered } })?.startsWith("file: "));
			ok(intent.storedProtectedOriginalError(entry, { ...structuredClone(entry), summary: "progress" })?.startsWith("file: "));
			ok(intent.storedProtectedOriginalError(entry, undefined)?.startsWith("file: "));
			ok(intent.storedProtectedOriginalError(entry, { ...structuredClone(entry), id: "other" })?.startsWith("file: "));
		},
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+        const summary = protectedSummary(protection, parsedSummary.summaryText);", lines: 1 },
	{ file: PATCH, anchor: "+    const protection = protectedOriginalFor(snapshot.branchEntries ?? [], selectedModel.contextWindow", lines: 1 },
	{ file: PATCH, anchor: "+                protectedOriginal: protection.snapshot,", lines: 1 },
	{ file: PATCH, anchor: "+    const trimmedSummary = previousSummary === undefined", lines: 1 },
	{ file: PATCH, anchor: "+            return MERGED_COMPACTION_PROMPT_UPDATE.replace(", lines: 1 },
	{ file: PATCH, anchor: "+            return buildUserPrompt({ ...options, variant: options.previousSummary ?", lines: 1 },
	{ file: PATCH, anchor: "+export function neutralizeTaskIntentTags(text) {" },
	{ file: PATCH, anchor: "+export function protectedOriginalFor(branchEntries, budgetTokens) {" },
	{ file: PATCH, anchor: "+export function protectedSummary(protection, body) {" },
	{ file: PATCH, anchor: "+export function protectedCompactionError(compaction, branchEntries) {" },
	{ file: PATCH, anchor: "+export function storedProtectedOriginalError(memory, persisted) {" },
];
