import { deepStrictEqual, notStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { fallbackBranch } from "../fixtures/engine/compaction-original/fallback.ts";
import {
	activeCheckpoint, checkpointedFile, compactions, loadGapModules, readLines, replaceLine, resealed, RESUME_SLICE_SCHEMA, STORAGE_REJECTED,
	SUMMARY_SCHEMA, textBlocksOf, writeLines, type GapEngine, type GapHarness, type GapModules, type Manager,
} from "../fixtures/engine/compaction-original/gaps.ts";
import { MANIFEST, PATCH } from "../fixtures/engine/compaction-original/lab.ts";
import { receiptFor } from "../fixtures/engine/compaction-original/persistence.ts";
import { bounded } from "../fixtures/engine/compaction-original/state.ts";
import { checkpoint, compactionEntry, decodeRegion, receipt, unicodeOriginal, userEntry } from "../fixtures/engine/compaction-original/transcript.ts";
import type { OriginalInputV1, ProtectedOriginalV1 } from "../fixtures/engine/compaction-original/types.ts";

// 357 work E1c: the three stage-A gaps of omo-<pin>-compaction-original.patch, run as patched engine code. GUARDS
// (mutation sentinels) call the patched resume-slice, task-intent, session-manager and RPC modules; BEHAVIOR_GUARDS
// drive a real AgentSession (restore admission, reopen after injected damage, held inputs released later).
export { MANIFEST, PATCH };
export const load = loadGapModules;
type Json = Record<string, unknown>;

const BIG = unicodeOriginal(9900);
const PROJECTION = { contextWindow: 200_000, systemPromptTokens: 0, activeToolSchemaTokens: 0, outputReserveTokens: 0,
	compactionReserveTokens: 0, speculationLeadTokens: 0, safetyMarginTokens: 0, liveContextTokens: 5_000 };
const occurrences = (text: string, value: string) => text.split(value).length - 1;
const inputsOf = (records: readonly Json[]) => records.map(({ entryId: _entry, order: _order, ...input }) => input);

function withTemp(body: (dir: string) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-e1c-guard-"));
	try {
		body(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

function linked(entries: Json[]): Json[] {
	let parent: unknown = null;
	for (const entry of entries) {
		entry.parentId = parent;
		parent = entry.id;
	}
	return entries;
}

function resolvedSnapshot(modules: GapModules, branch: readonly unknown[]): ProtectedOriginalV1 {
	const result = modules.intent.resolveProtectedOriginal(branch);
	if (!result.ok) throw new Error(`fixture_resolution_failed:${result.reason}`);
	return result.snapshot;
}

/** An earlier protected checkpoint (one record, long body) and a receipted 9900-byte turn after it. */
function earlierCheckpointBranch(modules: GapModules): Json[] {
	const earlier = resolvedSnapshot(modules, fallbackBranch([["the earlier original"]], [], "old"));
	const c0 = { ...checkpoint("c0", earlier), firstKeptEntryId: "in-u1",
		summary: `${modules.intent.renderProtectedOriginal(earlier)}${"earlier progress ".repeat(400)}` };
	return fallbackBranch([[BIG]], [userEntry("root", "the first turn"), c0]);
}

function marker(target: Json, parentId: unknown, id = "marker-1"): Json {
	return { type: "custom", id, parentId, timestamp: "2026-11-19T00:00:00.000Z", customType: STORAGE_REJECTED, data: { entryId: target.id, reason: "fixture" } };
}

function digestCorrupt(entry: Json): Json {
	const details = entry.details as Json & { protectedOriginal: Json };
	return { ...entry, details: { ...details, protectedOriginal: { ...details.protectedOriginal, digest: "0".repeat(64) } } };
}

function altered(modules: GapModules, entry: Json): Json {
	return resealed(modules.intent, entry, (records) => records.map((record, index) => (index === 0 ? { ...record, textBlocks: ["forged first original"] } : record)));
}

function reordered(modules: GapModules, entry: Json): Json {
	return resealed(modules.intent, entry, (records) => [records[1]!, records[0]!, ...records.slice(2)]);
}

/** A checkpoint after `path` built the way the session builds one: the record and region of `path` itself. */
function nextCheckpoint(modules: GapModules, path: readonly Json[], id: string, firstKeptEntryId: string): Json {
	const protection = modules.intent.protectedOriginalFor(path);
	return { type: "compaction", id, parentId: path.at(-1)?.id ?? null, timestamp: "2026-11-19T00:00:00.000Z", firstKeptEntryId, tokensBefore: 1_000,
		summary: modules.intent.protectedSummary(protection, `progress ${id}`), details: { schema: SUMMARY_SCHEMA, protectedOriginal: protection.snapshot } };
}

function delivery(id: string, customType: string, originalInputs: unknown): Json {
	return { type: "custom_message", id, parentId: null, timestamp: "2026-11-19T00:00:00.000Z", customType, content: "delivered", display: true,
		...(originalInputs === undefined ? {} : { originalInputs }) };
}

export const GUARDS: readonly Guard<GapModules>[] = [
	{
		name: "resume admission: an unprotected plan is planned again with the branch's region and record, a protected plan is kept, an unknown plan is refused",
		run(modules) {
			const { intent, resume } = modules;
			const branch = earlierCheckpointBranch(modules);
			const calls: [readonly unknown[], Json][] = [];
			const protect = (entries: readonly unknown[], projection: Json) => {
				calls.push([entries, projection]);
				return intent.protectedOriginalFor(entries);
			};
			const plain = resume.planResumeSlice({ entries: branch, projection: PROJECTION });
			ok(plain);
			strictEqual(intent.stripProtectedOriginal(plain.summary).region, undefined);
			const slice = resume.protectResumeSlicePlan(plain, protect);
			strictEqual(calls.length, 1);
			deepStrictEqual(calls[0]![0], branch);
			strictEqual(calls[0]![1], PROJECTION);
			const expected = intent.protectedOriginalFor(branch);
			deepStrictEqual(slice.protection, expected);
			strictEqual(slice.projection, PROJECTION);
			ok(slice.plan);
			strictEqual(intent.stripProtectedOriginal(slice.plan.summary).region, expected.region);
			strictEqual(occurrences(slice.plan.summary, intent.PROTECTED_ORIGINAL_OPEN), 1);
			ok(slice.plan.summary.includes("earlier progress"));
			deepStrictEqual(decodeRegion(expected.region, intent.PROTECTED_ORIGINAL_CLOSE).map((record) => record.textBlocks), [["the earlier original"], [BIG]]);
			const kept = resume.planResumeSlice({ entries: branch, projection: PROJECTION, protection: expected });
			ok(kept);
			deepStrictEqual(slice.plan, kept);
			const again = resume.protectResumeSlicePlan(kept, () => { throw new Error("protect_called_for_a_protected_plan"); });
			strictEqual(again.plan, kept);
			strictEqual(again.protection, expected);
			throws(() => resume.protectResumeSlicePlan({ ...plain }, protect), /resume_slice_plan_unknown/);
		},
	},
	{
		name: "resume admission: a slice whose protected summary no longer fits is refused, never applied without its region",
		run(modules) {
			const { intent, resume } = modules;
			const legacy = { ...compactionEntry("c0", "legacy progress ".repeat(300), { schema: SUMMARY_SCHEMA }), firstKeptEntryId: "tail-u" };
			const entries = linked([userEntry("root", "root"), userEntry("in-u1", "big", receipt("in-1", [BIG])), userEntry("tail-u", "tail"),
				legacy, userEntry("last-u", "last")]);
			const wide = resume.planResumeSlice({ entries, projection: PROJECTION });
			ok(wide);
			const tight = { ...PROJECTION, contextWindow: wide.tokensAfter + 50 };
			const plain = resume.planResumeSlice({ entries, projection: tight });
			ok(plain, "fixture: the unprotected slice fits the tight window");
			let protectCalls = 0;
			const slice = resume.protectResumeSlicePlan(plain, (planned) => {
				protectCalls++;
				return intent.protectedOriginalFor(planned);
			});
			strictEqual(protectCalls, 1);
			strictEqual(slice.plan, undefined);
			strictEqual(slice.projection, tight);
			deepStrictEqual(textBlocksOf(slice.protection.snapshot.records), [[BIG]]);
		},
	},
	{
		name: "reopen predicate: an altered, reordered, dropped or digest-corrupt record and a storage-rejected checkpoint are inactive; a later valid checkpoint is not",
		run(modules) {
			withTemp((dir) => {
				const base = checkpointedFile(modules, dir);
				const inactive = (lines: readonly Json[]) => [...modules.sessions.inactiveCompactionIds(lines)].sort();
				deepStrictEqual(inactive(base.lines), []);
				const regionOnly = { ...base.c2, summary: String(altered(modules, base.c2).summary) };
				for (const [name, bad] of [["altered", altered(modules, base.c2)], ["reordered", reordered(modules, base.c2)],
					["summarized record dropped", resealed(modules.intent, base.c2, (records) => records.slice(1))],
					["digest", digestCorrupt(base.c2)], ["region only", regionOnly]] as const)
					deepStrictEqual(inactive(replaceLine(base.lines, bad)), [String(base.c2.id)], name);
				// A record still received while the summary ran stays valid when its entry is kept (the write-time rule).
				deepStrictEqual(inactive(replaceLine(base.lines, resealed(modules.intent, base.c2, (records) => records.slice(0, -1)))), []);
				// The kept range may start at the earlier valid checkpoint itself: its path keeps that checkpoint, so the input after it
				// (in-4, not yet in the record) is still a kept entry and the later checkpoint stays valid.
				const path = base.lines.filter((line) => line.type !== "session");
				const throughC2 = path.slice(0, path.findIndex((line) => line.id === base.c2.id) + 1);
				const keptFromCheckpoint = { ...nextCheckpoint(modules, throughC2, "c3-kept-from-c2", String(base.c2.id)), parentId: base.lines.at(-1)!.id };
				deepStrictEqual(inactive([...base.lines, keptFromCheckpoint]), []);
				// Only a storage-rejected marker names an inactive checkpoint, and only compactions are judged: another custom entry
				// naming c2 and a non-compaction entry carrying a forged record change nothing.
				const otherCustom = { ...marker(base.c2, base.lines.at(-1)!.id, "other-custom"), customType: "note" };
				const forgedDetails = { type: "custom_message", id: "forged-record", parentId: "other-custom", timestamp: "2026-11-19T00:00:00.000Z",
					customType: "note", content: "note", display: true, details: { protectedOriginal: (altered(modules, base.c2).details as Json).protectedOriginal } };
				deepStrictEqual(inactive([...base.lines, otherCustom, forgedDetails]), []);
				deepStrictEqual(inactive([...base.lines, marker(base.c2, base.lines.at(-1)!.id)]), [String(base.c2.id)]);
				const legacy = { ...compactionEntry("legacy", "legacy", { schema: SUMMARY_SCHEMA }), parentId: base.lines.at(-1)!.id, firstKeptEntryId: "legacy" };
				deepStrictEqual(inactive([...base.lines, legacy]), []);
				const forged = altered(modules, base.c2);
				const damaged = replaceLine(base.lines, forged);
				const entries = damaged.filter((line) => line.type !== "session");
				const lastUser = entries.filter((line) => line.type === "message" && (line.message as Json).role === "user").at(-1)!;
				const valid = nextCheckpoint(modules, entries.filter((line) => line.id !== forged.id), "c3", String(lastUser.id));
				deepStrictEqual(inactive([...damaged, valid]), [String(base.c2.id)]);
				const shuffled = replaceLine(base.lines, reordered(modules, base.c2));
				const onReorderedBase = nextCheckpoint(modules, shuffled.filter((line) => line.type !== "session"), "c3-reordered", String(lastUser.id));
				deepStrictEqual(inactive([...shuffled, onReorderedBase]), ["c3-reordered", String(base.c2.id)].sort());
			});
		},
	},
	{
		name: "reopen predicate: a reopened session file never activates a bad candidate and its context starts at the newest valid checkpoint",
		run(modules) {
			withTemp((dir) => {
				const base = checkpointedFile(modules, dir);
				const receipts = textBlocksOf(base.receipts);
				const open = (name: string, lines: readonly Json[], tail = ""): Manager =>
					modules.sessions.SessionManager.open(writeLines(join(dir, "variants", name, basename(base.file)), lines, tail));
				const torn = JSON.stringify(nextCheckpoint(modules, base.lines.filter((line) => line.type !== "session"), "torn", String(base.c2.firstKeptEntryId))).slice(0, 90);
				const cases: readonly (readonly [string, Manager, Json])[] = [
					["intact", open("intact", base.lines), base.c2],
					["altered", open("altered", replaceLine(base.lines, altered(modules, base.c2))), base.c1],
					["reordered", open("reordered", replaceLine(base.lines, reordered(modules, base.c2))), base.c1],
					["digest", open("digest", replaceLine(base.lines, digestCorrupt(base.c2))), base.c1],
					["storage rejected", open("marker", [...base.lines, marker(base.c2, base.lines.at(-1)!.id)]), base.c1],
					["torn last line", open("torn", base.lines, torn), base.c2],
				];
				for (const [name, manager, expected] of cases) {
					strictEqual(activeCheckpoint(manager)?.id, expected.id, name);
					const summary = manager.buildSessionContext().messages.find((message) => message.role === "compactionSummary")?.summary;
					strictEqual(summary, expected.summary, name);
					if (expected.id !== base.c2.id) ok(!manager.getBranch().some((entry) => entry.id === base.c2.id), name);
					const resolved = modules.intent.resolveProtectedOriginal(manager.getBranch());
					ok(resolved.ok, name);
					deepStrictEqual(textBlocksOf(resolved.snapshot.records), receipts, name);
				}
				const tornFile = join(dir, "variants", "torn", basename(base.file));
				ok(readFileSync(tornFile, "utf8").endsWith("\n"));
				deepStrictEqual(readLines(tornFile).map((line) => line.id), base.lines.map((line) => line.id));
			});
		},
	},
	{
		name: "held receipts: delivery messages commit their receipts as records in order, other custom messages never do, a malformed list fails closed",
		run({ intent }) {
			const first = receipt("in-1", ["first"]);
			const heldOne = receipt("in-h1", ["held one\r\n", BIG]);
			const heldTwo = receipt("in-h2", ["held two"], "delegated");
			const heldThree = receipt("in-h3", ["held three"]);
			const branch = [userEntry("u1", "first", first), delivery("resume-1", "session-resumed", [heldOne, heldTwo]),
				delivery("held-1", "held-input", [heldThree]), delivery("held-again", "held-input", [heldThree]),
				delivery("memory-1", "memory", [receipt("in-m", ["never"])]),
				{ ...delivery("held-single", "held-input", undefined), originalInput: receipt("in-s", ["never"]) }];
			const result = intent.resolveProtectedOriginal(branch);
			ok(result.ok);
			deepStrictEqual(result.snapshot.records.map((record) => [record.inputId, record.entryId, record.order, record.origin]),
				[["in-1", "u1", 1, "human"], ["in-h1", "resume-1", 2, "human"], ["in-h2", "resume-1", 3, "delegated"], ["in-h3", "held-1", 4, "human"]]);
			deepStrictEqual(textBlocksOf(result.snapshot.records), [["first"], ["held one\r\n", BIG], ["held two"], ["held three"]]);
			deepStrictEqual(decodeRegion(intent.renderProtectedOriginal(result.snapshot), intent.PROTECTED_ORIGINAL_CLOSE).map((record) => record.inputId),
				["in-1", "in-h1", "in-h2", "in-h3"]);
			for (const bad of [[], {}, "in-h4", [{ ...heldThree, inputId: "in-h4", textBlocks: [] }], [{ ...heldThree, inputId: "in-h4", extra: 1 }], [null]])
				deepStrictEqual(intent.resolveProtectedOriginal([userEntry("u1", "first", first), delivery("bad", "held-input", bad)]),
					{ ok: false, reason: "original_input_invalid", entryId: "bad" }, JSON.stringify(bad));
			deepStrictEqual(intent.resolveProtectedOriginal([...branch, delivery("held-conflict", "session-resumed", [{ ...heldThree, textBlocks: ["changed"] }])]),
				{ ok: false, reason: "original_input_conflict", entryId: "held-conflict", inputId: "in-h3" });
		},
	},
	{
		name: "held receipts: only the session writes them; append_session_entry refuses receipt fields and the transcript entry stores plain copies",
		run({ validation, sessions }) {
			const held = receipt("in-h", ["held"]);
			const entry = (fields: Json) => ({ id: "x1", parentId: null, timestamp: "2026-11-19T00:00:00.000Z", ...fields });
			const cases: readonly [Json, boolean][] = [
				[{ type: "custom_message", customType: "held-input", content: "held", display: true, originalInputs: [held] }, true],
				[{ type: "custom_message", customType: "memory", content: "held", display: true, originalInputs: [held] }, true],
				[{ type: "custom", customType: "held-input", data: { inputId: "h1", revision: 0, text: "held", originalInput: held } }, true],
				[{ type: "message", message: { role: "user", content: "held" }, originalInput: held }, true],
				[{ type: "custom_message", customType: "held-input", content: "held", display: true }, false],
				[{ type: "custom", customType: "held-input", data: { inputId: "h1", revision: 0, text: "held" } }, false],
			];
			for (const [fields, rejected] of cases)
				strictEqual(validation.rpcCommandPayloadError({ type: "append_session_entry", entry: entry(fields) }) !== undefined, rejected, JSON.stringify(fields));
			const manager = sessions.SessionManager.inMemory();
			const frozen = Object.freeze({ ...held, textBlocks: Object.freeze([...held.textBlocks]) }) as OriginalInputV1;
			const stored = manager.getEntry(manager.appendCustomMessageEntry("held-input", "held", true, undefined, { originalInputs: [frozen] }))!;
			deepStrictEqual(stored.originalInputs, [held]);
			const copy = (stored.originalInputs as unknown as Json[])[0]!;
			notStrictEqual(copy, frozen);
			notStrictEqual(copy.textBlocks, frozen.textBlocks);
			ok(!Object.isFrozen(copy) && !Object.isFrozen(copy.textBlocks));
			ok(!("originalInputs" in manager.getEntry(manager.appendCustomMessageEntry("memory", "plain", false))!));
		},
	},
];

function recordsOf(entry: Json): Json[] {
	return [...((entry.details as { protectedOriginal: { records: Json[] } }).protectedOriginal.records)];
}

function receiptEntryId(branch: readonly Json[], inputId: string): string {
	return String(branch.find((entry) => (entry.originalInput as Json | undefined)?.inputId === inputId)?.id);
}

function receiptsOn(branch: readonly Json[]): Json[] {
	return branch.flatMap((entry) => (entry.type === "message" && entry.originalInput ? [entry.originalInput as Json] : []));
}

async function withWorkspace(engine: GapEngine, body: (workspace: ReturnType<GapEngine["workspace"]>) => Promise<void>): Promise<void> {
	const workspace = engine.workspace();
	try {
		await body(workspace);
	} finally {
		await workspace.cleanup();
	}
}

function lastEnd(harness: GapHarness): Json | undefined {
	return harness.events.filter((event) => event.type === "compaction_end").at(-1);
}

const OWNER = { parentSessionId: "parent-e1c", runRef: { kind: "run", id: "run-e1c" }, parentPauseSeq: 1 };

export const BEHAVIOR_GUARDS: readonly Guard<GapEngine>[] = [
	{
		name: "restore admission applies a protected resume slice",
		async run(engine) {
			await withWorkspace(engine, async (workspace) => {
				const first = await workspace.open({ answer: (turn) => `answer ${turn} ${"long progress ".repeat(4_000)}` });
				await first.prompt("in-1", "first original", ["first block\r\n", BIG]);
				await first.prompt("in-2", "second steering", ["second steering"], "delegated");
				await first.prompt("in-3", "third turn");
				const receipts = receiptsOn(first.session.sessionManager.getBranch());
				const file = first.session.sessionManager.getSessionFile();
				await first.close();
				const restored = await workspace.open({ sessionFile: file, contextWindow: 32_000, maxTokens: 1_024, reserveTokens: 1_024 });
				const slices = compactions(restored.session.sessionManager.getBranch());
				deepStrictEqual(slices.map((entry) => (entry.details as Json).schema), [RESUME_SLICE_SCHEMA]);
				const slice = slices[0]!;
				deepStrictEqual(inputsOf(recordsOf(slice)), receipts);
				const region = engine.intent.renderProtectedOriginal((slice.details as { protectedOriginal: ProtectedOriginalV1 }).protectedOriginal);
				strictEqual(engine.intent.stripProtectedOriginal(String(slice.summary)).region, region);
				strictEqual(occurrences(String(slice.summary), engine.intent.PROTECTED_ORIGINAL_OPEN), 1);
				const sent = restored.session.agent.state.messages.find((message) => message.role === "compactionSummary");
				strictEqual(sent?.summary, slice.summary);
				await restored.close();
				const reopened = engine.sessions.SessionManager.open(file);
				strictEqual(activeCheckpoint(reopened)?.id, slice.id);
				deepStrictEqual(activeCheckpoint(reopened)?.details, JSON.parse(JSON.stringify(slice.details)));
			});
		},
	},
	{
		name: "reopen never activates a corrupt or rejected checkpoint and the next compaction works",
		async run(engine) {
			await withWorkspace(engine, async (workspace) => {
				const base = await workspace.open();
				await base.prompt("in-1", `first original ${"request ".repeat(40)}`, ["first block\r\n", BIG]);
				await base.prompt("in-2", `second steering ${"words ".repeat(40)}`, ["second steering"], "delegated");
				await base.prompt("in-3", `third turn ${"kept ".repeat(40)}`);
				base.summaries.push({ text: "<summary>progress one</summary>" });
				await base.session.compact();
				await base.prompt("in-4", `fourth turn ${"more ".repeat(40)}`);
				await base.prompt("in-5", `fifth turn ${"more ".repeat(40)}`);
				base.summaries.push({ text: "<summary>progress two</summary>" });
				await base.session.compact();
				await base.prompt("in-6", `sixth turn ${"more ".repeat(40)}`);
				const file = base.session.sessionManager.getSessionFile();
				await base.close();
				const lines = readLines(file);
				// The newest checkpoint is the candidate; the one before it (a turn_end recovery checkpoint may sit between the two manual ones) is the fallback.
				const [c1, c2] = compactions(lines).slice(-2);
				ok(c1 && c2, "fixture: two accepted checkpoints");
				const receipts = receiptsOn(lines);
				const modules = { intent: engine.intent } as GapModules;
				const torn = JSON.stringify({ ...c2, id: "torn-checkpoint", parentId: lines.at(-1)!.id }).slice(0, 120);
				const variants: readonly (readonly [string, readonly Json[], string, Json])[] = [
					["altered", replaceLine(lines, altered(modules, c2)), "", c1],
					["reordered", replaceLine(lines, reordered(modules, c2)), "", c1],
					["digest", replaceLine(lines, digestCorrupt(c2)), "", c1],
					["storage rejected", [...lines, marker(c2, lines.at(-1)!.id)], "", c1],
					["torn last line", lines, torn, c2],
				];
				for (const [name, variant, tail, expected] of variants) {
					const path = writeLines(join(workspace.root, "variants", name.replaceAll(" ", "-"), basename(file)), variant, tail);
					const harness = await workspace.open({ sessionFile: path });
					const manager = harness.session.sessionManager;
					strictEqual(activeCheckpoint(manager)?.id, expected.id, name);
					strictEqual(harness.session.agent.state.messages.find((message) => message.role === "compactionSummary")?.summary, expected.summary, name);
					if (expected.id !== c2.id) ok(!manager.getBranch().some((entry) => entry.id === c2.id), name);
					await harness.prompt("in-7", `seventh turn ${"after ".repeat(40)}`);
					harness.summaries.push({ text: "<summary>progress after reopen</summary>" });
					await harness.session.compact();
					strictEqual(lastEnd(harness)?.accepted, true, name);
					const latest = compactions(manager.getBranch()).at(-1)!;
					deepStrictEqual(inputsOf(recordsOf(latest)), [...receipts, receiptFor("in-7", [`seventh turn ${"after ".repeat(40)}`])], name);
					await harness.close();
					strictEqual(activeCheckpoint(engine.sessions.SessionManager.open(path))?.id, latest.id, name);
				}
			});
		},
	},
	{
		name: "held inputs keep their receipt through release",
		async run(engine) {
			for (const release of ["run resume", "person input after a Stop"] as const) {
				await withWorkspace(engine, async (workspace) => {
					const harness = await workspace.open();
					const session = harness.session;
					await harness.prompt("in-1", "first turn");
					const inherited = await bounded(session.pauseForRun(OWNER), "pause_for_run");
					const held = receiptFor("in-h", ["held words\r\n", BIG]);
					await bounded(session.prompt("held words", { clientInputId: "in-h", originalInput: held }), "held_prompt");
					strictEqual(session.pausedHeldInputCount, 1, release);
					const resume = { parentSessionId: OWNER.parentSessionId, parentPauseSeq: OWNER.parentPauseSeq, childSeqCutoff: inherited.childSeq };
					if (release === "run resume") {
						await bounded(session.resumeForRun(resume), "resume_for_run");
						await bounded(session.resumeSettled() ?? Promise.resolve(), "resume_settled");
					}
					else {
						await bounded(session.stop(), "stop");
						await bounded(session.resumeForRun(resume), "resume_for_run");
						await harness.prompt("in-2", "after the stop");
					}
					await bounded(session.waitForIdle(), "idle");
					strictEqual(session.pausedHeldInputCount, 0, release);
					const branch = session.sessionManager.getBranch();
					const carriers = branch.filter((entry) => entry.originalInputs !== undefined);
					deepStrictEqual(carriers.map((entry) => [entry.type, entry.customType, entry.originalInputs]),
						[["custom_message", release === "run resume" ? "session-resumed" : "held-input", [held]]], release);
					ok(!branch.some((entry) => entry.type === "message" && (entry.originalInput as Json | undefined)?.inputId === "in-h"), release);
					const resolved = engine.intent.resolveProtectedOriginal(branch);
					ok(resolved.ok, release);
					deepStrictEqual(resolved.snapshot.records.map((record) => [record.inputId, record.entryId]), [["in-1", receiptEntryId(branch, "in-1")],
						["in-h", String(carriers[0]!.id)], ...(release === "run resume" ? [] : [["in-2", receiptEntryId(branch, "in-2")]])], release);
					harness.summaries.push({ text: "<summary>progress with held input</summary>" });
					await session.compact();
					strictEqual(lastEnd(harness)?.accepted, true, release);
					const latest = compactions(session.sessionManager.getBranch()).at(-1)!;
					deepStrictEqual(textBlocksOf(recordsOf(latest) as unknown as OriginalInputV1[])[1], ["held words\r\n", BIG], release);
					const file = session.sessionManager.getSessionFile();
					await harness.close();
					const reopened = engine.sessions.SessionManager.open(file).getBranch();
					deepStrictEqual(reopened.filter((entry) => entry.originalInputs !== undefined).map((entry) => entry.originalInputs), [[held]], release);
				});
			}
		},
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+    if (input.protection !== undefined)", lines: 2 },
	{ file: PATCH, anchor: "+    if (input === undefined)", lines: 2 },
	{ file: PATCH, anchor: "+        if (entry.type === \"custom\" && entry.customType === STORAGE_REJECTED_ENTRY && typeof entry.data?.entryId === \"string\")", lines: 2 },
	{ file: PATCH, anchor: "+        if (entry.type !== \"compaction\" || inactive.has(entry.id) || entry.details?.protectedOriginal === undefined)" },
	{ file: PATCH, anchor: "+            if (!(current.type === \"compaction\" && inactive.has(current.id)))", lines: 2 },
	{ file: PATCH, anchor: "+        if (protectedCompactionError(entry, before.reverse()) !== undefined)", lines: 2 },
	{ file: PATCH, anchor: "+        if (this.inactiveCompactions.size === 0)", lines: 3 },
	{ file: PATCH, anchor: "+        return entry.message?.role === \"user\" && entry.originalInput !== undefined ? [entry.originalInput] : [];" },
	{ file: PATCH, anchor: "+    if (entry.type !== \"custom_message\" || !HELD_DELIVERY_TYPES.has(entry.customType) || entry.originalInputs === undefined)" },
	{ file: PATCH, anchor: "+    return Array.isArray(entry.originalInputs) && entry.originalInputs.length > 0 ? entry.originalInputs : undefined;" },
	{ file: PATCH, anchor: "+        (value.entry.originalInput !== undefined || value.entry.originalInputs !== undefined ||", lines: 2 },
	{ file: PATCH, anchor: "+            ...(options?.originalInputs === undefined ? {} : { originalInputs: options.originalInputs.map((input) => ({ ...input, textBlocks: [...input.textBlocks] })) })," },
];
