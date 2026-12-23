import { deepStrictEqual, notStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { loadLab, MANIFEST, PATCH } from "../fixtures/engine/compaction-original/lab.ts";
import { bounded, messageEntries, type Engine } from "../fixtures/engine/compaction-original/state.ts";
import {
	CHECKPOINT_SCHEMAS, checkpoint, compactionEntry, decodeRegion, forgedSources, independentDigest, JUNK, receipt, STEER,
	SUMMARY_SCHEMA, unicodeOriginal, userEntry,
} from "../fixtures/engine/compaction-original/transcript.ts";
import type { Modules, OriginalRecordV1, ProtectedOriginalV1, TaskIntentModule } from "../fixtures/engine/compaction-original/types.ts";

// 357 work 1 (E1): verified original-input receipts and the protected-original helpers of
// omo-<pin>-compaction-original.patch, run as patched engine code (the patch applied to the revision 7 chain).
// GUARDS are the mutation sentinels (fast: helpers, RPC schema, get_state). BEHAVIOR_GUARDS drive a real session.
export { MANIFEST, PATCH };
const INTENT = "core/extensions/builtin/compaction/task-intent.js";

export async function load(src: string, root: string): Promise<Modules> {
	const lab = await loadLab(src, root);
	try {
		return {
			intent: await import(lab.path(INTENT)),
			validation: await import(lab.path("modes/rpc/rpc-input-validation.js")),
			state: await import(lab.path("modes/rpc/rpc-session-state.js")),
		};
	} finally {
		lab.cleanup();
	}
}

function resolved(intent: TaskIntentModule, branch: readonly unknown[]): ProtectedOriginalV1 {
	const result = intent.resolveProtectedOriginal(branch);
	if (!result.ok) throw new Error(`fixture_resolution_failed:${result.reason}`);
	return result.snapshot;
}

function texts(snapshot: ProtectedOriginalV1): readonly (readonly string[])[] {
	return snapshot.records.map((record) => record.textBlocks);
}

/** A self-consistent record with one field changed and the digest recomputed, so only the named check can fail. */
function withRecords(intent: TaskIntentModule, records: OriginalRecordV1[], extra: Partial<Pick<ProtectedOriginalV1, "revision" | "throughEntryId">> = {}): ProtectedOriginalV1 {
	const value = { version: 1 as const, revision: records.length, throughEntryId: records.at(-1)?.entryId ?? "", records, ...extra };
	return { ...value, digest: intent.protectedOriginalDigest(value) };
}

const BIG = unicodeOriginal(9900);
const BLOCKS = ["first block\r\n", "", "  inner  spaces  ", BIG] as const;

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "verified receipt preserves exact blocks: multi-block and 9900-byte Unicode originals render, strip and decode byte for byte",
		run({ intent }) {
			const first = intent.captureOriginalInput(receipt("in-1", BLOCKS), "in-1");
			const second = intent.captureOriginalInput(receipt("in-2", ["둘째 지시"], "delegated"), "in-2");
			const snapshot = resolved(intent, [userEntry("e1", "composed wire body", first), userEntry("plain", STEER), userEntry("e2", "x", second)]);
			deepStrictEqual(texts(snapshot), [[...BLOCKS], ["둘째 지시"]]);
			strictEqual(Buffer.byteLength(snapshot.records[0]!.textBlocks[3]!, "utf8"), 9900);
			deepStrictEqual(snapshot.records.map((record) => [record.origin, record.order, record.entryId, record.receiptId]),
				[["human", 1, "e1", "receipt-in-1"], ["delegated", 2, "e2", "receipt-in-2"]]);
			strictEqual(snapshot.revision, 2);
			strictEqual(snapshot.throughEntryId, "e2");
			const region = intent.renderProtectedOriginal(snapshot);
			const summary = `${region}model progress summary`;
			deepStrictEqual(intent.stripProtectedOriginal(summary), { region, body: "model progress summary" });
			deepStrictEqual(decodeRegion(region, intent.PROTECTED_ORIGINAL_CLOSE), [
				{ order: 1, origin: "human", inputId: "in-1", textBlocks: [...BLOCKS] },
				{ order: 2, origin: "delegated", inputId: "in-2", textBlocks: ["둘째 지시"] },
			]);
			const stored = JSON.parse(JSON.stringify({ summary, details: { schema: SUMMARY_SCHEMA, protectedOriginal: snapshot } }));
			intent.assertProtectedOriginal(stored.details.protectedOriginal, snapshot, stored.summary);
			// A later checkpoint carries the record by itself: the original entries are no longer in the (trimmed) branch.
			const third = receipt("in-3", ["셋째"]);
			const next = resolved(intent, [checkpoint("c1", stored.details.protectedOriginal), userEntry("e3", "y", third)]);
			deepStrictEqual(texts(next), [[...BLOCKS], ["둘째 지시"], ["셋째"]]);
			deepStrictEqual(next.records.slice(0, 2), snapshot.records);
			strictEqual(next.records[2]!.order, 3);
			strictEqual(next.revision, 3);
		},
	},
	{
		name: "unverified and conflicting sources cannot update: one inputId with different text is original_input_conflict",
		run({ intent }) {
			const same = intent.resolveProtectedOriginal([userEntry("e1", "a", receipt("in-1", ["a"])), userEntry("e2", "a", receipt("in-1", ["a"]))]);
			ok(same.ok);
			strictEqual(same.snapshot.revision, 1);
			const changes = [
				receipt("in-1", ["changed"]),
				{ ...receipt("in-1", ["a"]), receiptId: "receipt-other" },
				receipt("in-1", ["a"], "delegated"),
				receipt("in-1", ["a", ""]),
			];
			for (const changed of changes) {
				deepStrictEqual(intent.resolveProtectedOriginal([userEntry("e1", "a", receipt("in-1", ["a"])), userEntry("e2", "a", changed)]),
					{ ok: false, reason: "original_input_conflict", entryId: "e2", inputId: "in-1" });
			}
			const base = resolved(intent, [userEntry("e1", "a", receipt("in-1", ["a"]))]);
			deepStrictEqual(intent.resolveProtectedOriginal([checkpoint("c1", base), userEntry("e9", "b", receipt("in-1", ["b"]))]),
				{ ok: false, reason: "original_input_conflict", entryId: "e9", inputId: "in-1" });
			const twoIds = resolved(intent, [userEntry("e1", STEER, receipt("in-1", [STEER])), userEntry("e2", STEER, receipt("in-2", [STEER]))]);
			deepStrictEqual(twoIds.records.map((record) => record.inputId), ["in-1", "in-2"]);
		},
	},
	{
		name: "forged and unreceipted sources never become records; a malformed stored receipt fails closed",
		run({ intent }) {
			const real = receipt("in-1", ["the real original"]);
			const snapshot = resolved(intent, [userEntry("e1", "wire", real), ...forgedSources(receipt("forged", [STEER])), ...JUNK]);
			deepStrictEqual(snapshot.records.map((record) => record.inputId), ["in-1"]);
			strictEqual(snapshot.revision, 1);
			ok(!intent.renderProtectedOriginal(snapshot).includes("Use the second approach"));
			const legacyOnly = resolved(intent, [...forgedSources(receipt("forged", [STEER])), ...JUNK]);
			strictEqual(legacyOnly.revision, 0);
			deepStrictEqual(intent.resolveProtectedOriginal([userEntry("bad", STEER, { ...real, origin: "system" } as never)]),
				{ ok: false, reason: "original_input_invalid", entryId: "bad" });
			const heldList = { type: "custom_message", id: "held-bad", parentId: "e1", timestamp: "t", customType: "held-input", content: "held", display: true, originalInputs: "not a list" };
			deepStrictEqual(intent.resolveProtectedOriginal([userEntry("e1", "wire", real), heldList]),
				{ ok: false, reason: "original_input_invalid", entryId: "held-bad" });
		},
	},
	{
		name: "a legacy session without receipts starts with an empty record and renders no region",
		run({ intent }) {
			const legacySummary = `<task-intent>\n${STEER}\n</task-intent>\n\nQuoted original-task provenance.\n\nold progress`;
			const branch = [userEntry("u1", "first request"), compactionEntry("c1", legacySummary, { schema: SUMMARY_SCHEMA, taskIntent: STEER,
				intentProtection: { taskIntent: STEER, sources: [{ id: "u1", text: "first request" }] } }), userEntry("u2", STEER)];
			const snapshot = resolved(intent, branch);
			const empty = { version: 1 as const, revision: 0, throughEntryId: "", records: [] };
			deepStrictEqual(snapshot, { ...empty, digest: independentDigest(empty) });
			strictEqual(intent.renderProtectedOriginal(snapshot), "");
			strictEqual(intent.stripProtectedOriginal(legacySummary).region, undefined);
			intent.assertProtectedOriginal(snapshot, snapshot, "plain model body");
			const someone = resolved(intent, [userEntry("e1", "x", receipt("in-1", ["x"]))]);
			throws(() => intent.assertProtectedOriginal(snapshot, snapshot, `${intent.renderProtectedOriginal(someone)}body`), /^Error: protected_original_mismatch/);
			const upgraded = resolved(intent, [...branch, userEntry("u3", "wire", receipt("in-new", ["first receipted input"]))]);
			deepStrictEqual(texts(upgraded), [["first receipted input"]]);
		},
	},
	{
		name: "digest follows the fixed field order and stays stable across JSON round trips",
		run({ intent }) {
			const branch = [userEntry("e1", "a", receipt("in-1", BLOCKS)), userEntry("e2", "b", receipt("in-2", ["둘"], "delegated"))];
			const snapshot = resolved(intent, branch);
			const { digest, ...fields } = snapshot;
			strictEqual(digest, independentDigest(fields));
			strictEqual(resolved(intent, branch).digest, digest);
			const copy = JSON.parse(JSON.stringify(snapshot));
			strictEqual(intent.protectedOriginalDigest(copy), digest);
			strictEqual(intent.protectedOriginalError(copy), undefined);
			const [one, two] = snapshot.records as [OriginalRecordV1, OriginalRecordV1];
			const variants = [
				[{ ...one, textBlocks: [...one.textBlocks, ""] }, two],
				[{ ...one, origin: "delegated" as const }, two],
				[{ ...one, receiptId: "other" }, two],
				[{ ...one, entryId: "e9" }, two],
				[{ ...one, inputId: "in-9" }, two],
				[one, { ...two, order: 3 }],
			];
			for (const records of variants) {
				notStrictEqual(intent.protectedOriginalDigest({ ...fields, records }), digest);
				strictEqual(intent.protectedOriginalError({ ...snapshot, records }), records[1]!.order === 3 ? "record_order" : "digest");
			}
		},
	},
	{
		name: "every checkpoint schema is a verified base; a tampered, reordered or inconsistent record is protected_original_corrupt",
		run({ intent }) {
			const base = resolved(intent, [userEntry("e1", "a", receipt("in-1", ["a"])), userEntry("e2", "b", receipt("in-2", ["b"]))]);
			for (const schema of CHECKPOINT_SCHEMAS) {
				deepStrictEqual(texts(resolved(intent, [checkpoint("c1", base, schema), userEntry("e3", "c", receipt("in-3", ["c"]))])), [["a"], ["b"], ["c"]]);
			}
			const viaEntrySchema = { ...compactionEntry("c2", "s", { protectedOriginal: base }), schema: "senpi.compaction.resume-slice.v1" };
			strictEqual(resolved(intent, [viaEntrySchema]).revision, 2);
			const newer = resolved(intent, [userEntry("e5", "z", receipt("in-5", ["z"]))]);
			deepStrictEqual(texts(resolved(intent, [checkpoint("c1", base), checkpoint("c2", newer)])), [["z"]]);
			const [one, two] = base.records as [OriginalRecordV1, OriginalRecordV1];
			const corrupt: [unknown, string][] = [
				[{ ...base, records: [{ ...one, textBlocks: ["changed"] }, two] }, "digest"],
				[withRecords(intent, [two, one]), "record_order"],
				[withRecords(intent, [one, { ...two, inputId: "in-1", order: 2 }]), "record_duplicate"],
				[withRecords(intent, [one, two], { revision: 3 }), "revision"],
				[withRecords(intent, [one, two], { throughEntryId: "e1" }), "through_entry"],
				[withRecords(intent, [one, { ...two, entryId: "" }]), "record_entry"],
				[withRecords(intent, [one, { ...two, origin: "system" as never }]), "record_input"],
				[withRecords(intent, [one, { ...two, extra: 1 } as never]), "record_shape"],
				[{ ...base, records: [one, null] }, "record_shape"],
				[{ ...base, records: "none" }, "records"],
				[{ ...base, version: 2 }, "version"],
				[{ ...base, extra: true }, "shape"],
				[null, "shape"],
			];
			for (const [value, detail] of corrupt) {
				strictEqual(intent.protectedOriginalError(value), detail);
				deepStrictEqual(intent.resolveProtectedOriginal([checkpoint("c1", base), checkpoint("c9", value)]),
					{ ok: false, reason: "protected_original_corrupt", entryId: "c9", detail });
			}
		},
	},
	{
		name: "rpc schema rejects a receipt whose inputId differs from clientInputId and append_session_entry receipts",
		run({ intent, validation }) {
			const valid = receipt("in-1", ["text"]);
			for (const type of ["prompt", "steer", "follow_up"]) {
				strictEqual(validation.rpcCommandPayloadError({ type, message: "wire", clientInputId: "in-1", originalInput: valid }), undefined);
				ok(validation.rpcCommandPayloadError({ type, message: "wire", clientInputId: "in-2", originalInput: valid }));
				ok(validation.rpcCommandPayloadError({ type, message: "wire", originalInput: valid }));
				strictEqual(validation.rpcCommandPayloadError({ type, message: "wire", clientInputId: "in-2" }), undefined);
			}
			const max = "x".repeat(1_000_000);
			const accepted = [
				valid,
				{ ...valid, inputId: "i".repeat(128) },
				{ ...valid, receiptId: "r".repeat(256) },
				{ ...valid, textBlocks: ["", "x"] },
				{ ...valid, textBlocks: [max.slice(1), "x"] },
				{ ...valid, origin: "delegated" },
			];
			for (const value of accepted) strictEqual(intent.originalInputError(value, value.inputId), undefined, JSON.stringify(Object.keys(value)));
			const rejected: unknown[] = [
				null, [], "text",
				{ ...valid, extra: 1 },
				{ version: 1, inputId: "in-1", origin: "human", receiptId: "r" },
				{ ...valid, version: 2 },
				{ ...valid, inputId: "" },
				{ ...valid, inputId: "i".repeat(129) },
				{ ...valid, inputId: 7 },
				{ ...valid, origin: "system" },
				{ ...valid, receiptId: "" },
				{ ...valid, receiptId: "r".repeat(257) },
				{ ...valid, textBlocks: [] },
				{ ...valid, textBlocks: "text" },
				{ ...valid, textBlocks: ["a", 1] },
				{ ...valid, textBlocks: ["", ""] },
				{ ...valid, textBlocks: [max, "x"] },
			];
			for (const value of rejected) {
				const inputId = typeof value === "object" && value !== null && "inputId" in value ? (value as { inputId: string }).inputId : "in-1";
				ok(intent.originalInputError(value, inputId), JSON.stringify(value)?.slice(0, 80));
				ok(validation.rpcCommandPayloadError({ type: "prompt", message: "m", clientInputId: inputId, originalInput: value }));
			}
			const message = { type: "message", id: "m1", parentId: null, timestamp: "t", message: { role: "user", content: "x" } };
			strictEqual(validation.rpcCommandPayloadError({ type: "append_session_entry", entry: message }), undefined);
			ok(validation.rpcCommandPayloadError({ type: "append_session_entry", entry: { ...message, originalInput: valid } }));
			ok(validation.rpcCommandPayloadError({ type: "append_session_entry", entry: { ...message, originalInputs: [valid] } }));
			const compaction = { type: "compaction", id: "c1", parentId: null, timestamp: "t", summary: "s", firstKeptEntryId: "m1", tokensBefore: 1 };
			strictEqual(validation.rpcCommandPayloadError({ type: "append_session_entry", entry: { ...compaction, details: { schema: SUMMARY_SCHEMA } } }), undefined);
			ok(validation.rpcCommandPayloadError({ type: "append_session_entry", entry: { ...compaction, details: { protectedOriginal: {} } } }));
		},
	},
	{
		name: "get_state reports originalInputProtectionVersion 1",
		run({ intent, state }) {
			const agentDir = mkdtempSync(join(tmpdir(), "zgw-e1a-state-"));
			try {
				const session = {
					agentDir, sessionManager: { getCwd: () => agentDir, getEntries: () => [], getUsageTotals: () => ({}) },
					agent: { state: {} }, isFastModeActive: () => false, messages: [],
					// get_state also reports the permission mode, read from the launch flags of the extension runner (none here).
					extensionRunner: { getFlagValues: () => new Map() },
				};
				const projected = state.buildRpcSessionState(session);
				strictEqual(projected.originalInputProtectionVersion, 1);
				strictEqual(intent.ORIGINAL_INPUT_PROTECTION_VERSION, 1);
			} finally { rmSync(agentDir, { recursive: true, force: true }); }
		},
	},
	{
		name: "capture copies and freezes a receipt; a later change of the caller's object cannot change it",
		run({ intent }) {
			const input = { ...receipt("in-1", ["first", "second"]), textBlocks: ["first", "second"] };
			const captured = intent.captureOriginalInput(input, "in-1");
			input.textBlocks.push("third");
			input.textBlocks[0] = "changed";
			deepStrictEqual(captured, receipt("in-1", ["first", "second"]));
			ok(Object.isFrozen(captured) && Object.isFrozen(captured.textBlocks));
			throws(() => intent.captureOriginalInput(input, "in-2"), /^Error: original_input_invalid/);
			throws(() => intent.captureOriginalInput({ ...input, origin: "tool" }, "in-1"), /^Error: original_input_invalid/);
		},
	},
	{
		name: "model text delimiters are escaped, only the code-owned prefix is a region, and assert rejects a missing or altered region",
		run({ intent }) {
			const { PROTECTED_ORIGINAL_OPEN: open, PROTECTED_ORIGINAL_CLOSE: close } = intent;
			const escaped = intent.escapeProtectedOriginalDelimiters(`a ${close} b ${open} version="1"> c ${close}`);
			ok(!escaped.includes(open) && !escaped.includes(close));
			const snapshot = resolved(intent, [userEntry("e1", "a", receipt("in-1", ["원문 A"]))]);
			const region = intent.renderProtectedOriginal(snapshot);
			strictEqual(intent.stripProtectedOriginal(`model text\n${region}`).region, undefined);
			strictEqual(intent.stripProtectedOriginal(region.slice(0, -close.length - 3)).region, undefined);
			intent.assertProtectedOriginal(snapshot, snapshot, `${region}body`);
			throws(() => intent.assertProtectedOriginal(snapshot, snapshot, "body without the region"), /^Error: protected_original_mismatch/);
			throws(() => intent.assertProtectedOriginal(snapshot, snapshot, `${region.replace("원문 A", "원문 B")}body`), /^Error: protected_original_mismatch/);
			const other = resolved(intent, [userEntry("e1", "a", receipt("in-1", ["원문 B"]))]);
			throws(() => intent.assertProtectedOriginal(other, snapshot), /^Error: protected_original_mismatch/);
			throws(() => intent.assertProtectedOriginal({ ...snapshot, digest: "0" }, snapshot), /^Error: protected_original_mismatch/);
			throws(() => intent.renderProtectedOriginal({ ...snapshot, revision: 5 }), /^Error: protected_original_invalid/);
			throws(() => intent.assertProtectedOriginal(snapshot, { ...snapshot, revision: 5 }), /^Error: protected_original_invalid/);
		},
	},
];

async function intentOf(engine: Engine): Promise<TaskIntentModule> {
	return await import(engine.lab.path(INTENT));
}

function userReceipts(branch: readonly Record<string, unknown>[]): unknown[] {
	return messageEntries(branch).filter((entry) => entry.role === "user").map((entry) => entry.originalInput);
}

export const BEHAVIOR_GUARDS: readonly Guard<Engine>[] = [
	{
		name: "a started and a queued receipt reach their transcript entries and survive reopening the session file",
		async run(engine) {
			const h = await engine.open();
			try {
				const first = receipt("in-a", ["first block\r\n", "", BIG]);
				const queued = receipt("in-b", ["queued original"], "delegated");
				const turn = h.holdNextTurn();
				const prompt = h.session.prompt("wire body with references", { source: "rpc", clientInputId: "in-a", originalInput: first });
				await turn.started;
				strictEqual(await bounded(h.session.followUp("queued wire body", undefined, { source: "rpc", clientInputId: "in-b", originalInput: queued }), "follow_up"), "queued");
				turn.release();
				await bounded(prompt, "prompt");
				strictEqual(h.providerCalls(), 2);
				const reopened = engine.reopen(h.session.sessionManager.getSessionFile()).getBranch();
				deepStrictEqual(userReceipts(reopened), [first, queued]);
				ok(messageEntries(reopened).every((entry) => !entry.messageHasReceipt));
				const snapshot = resolved(await intentOf(engine), reopened);
				deepStrictEqual(texts(snapshot), [first.textBlocks, queued.textBlocks]);
				deepStrictEqual(snapshot.records.map((record) => record.origin), ["human", "delegated"]);
				strictEqual(Buffer.byteLength(snapshot.records[0]!.textBlocks[2]!, "utf8"), 9900);
			} finally { await h.close(); }
		},
	},
	{
		name: "an RPC prompt carries its receipt; a mismatched receipt or a handled input commits nothing",
		async run(engine) {
			const h = await engine.open();
			try {
				const outputs: Record<string, unknown>[] = [];
				const io = { output: (record: Record<string, unknown>) => { outputs.push(record); }, promptCalls: new Set<Promise<unknown>>() };
				await bounded(engine.handleClientInput(h.session, { id: "c1", type: "prompt", message: "rpc wire body", clientInputId: "in-c",
					originalInput: receipt("in-c", ["rpc original"]) }, io), "rpc_prompt");
				await bounded(Promise.all(io.promptCalls), "rpc_prompt_calls");
				await bounded(engine.handleClientInput(h.session, { id: "c2", type: "prompt", message: "mismatched", clientInputId: "in-d",
					originalInput: receipt("in-x", ["mismatch"]) }, io), "rpc_mismatch");
				await bounded(h.session.prompt(".", { source: "rpc", clientInputId: "in-e", originalInput: receipt("in-e", ["."]) }), "handled");
				await bounded(h.session.waitForIdle(), "idle");
				deepStrictEqual(outputs.map((output) => [output.id, output.success, (output.data as { disposition?: string } | undefined)?.disposition]),
					[["c1", true, "started"], ["c2", false, undefined]]);
				const branch = h.session.sessionManager.getBranch();
				deepStrictEqual(userReceipts(branch).filter((value) => value !== undefined), [receipt("in-c", ["rpc original"])]);
				ok(!branch.some((entry) => entry.originalInput !== undefined && (entry.originalInput as { inputId: string }).inputId !== "in-c"));
				ok(!JSON.stringify(branch).includes("mismatched"));
			} finally { await h.close(); }
		},
	},
	{
		name: "an edited queued input loses its receipt",
		async run(engine) {
			const h = await engine.open();
			try {
				const turn = h.holdNextTurn();
				const prompt = h.session.prompt("first", { source: "rpc", clientInputId: "in-f", originalInput: receipt("in-f", ["first"]) });
				await turn.started;
				await bounded(h.session.followUp("queued text", undefined, { source: "rpc", clientInputId: "in-g", originalInput: receipt("in-g", ["queued text"]) }), "follow_up");
				const queuedId = h.session.getQueuedInputs().find((input) => input.clientInputId === "in-g")?.queuedId;
				strictEqual(typeof queuedId, "string");
				strictEqual(await bounded(h.session.changeQueuedInput(String(queuedId), "edited text"), "edit"), "edited");
				turn.release();
				await bounded(prompt, "prompt");
				const users = messageEntries(h.session.sessionManager.getBranch()).filter((entry) => entry.role === "user");
				deepStrictEqual(users.map((entry) => entry.originalInput), [receipt("in-f", ["first"]), undefined]);
				ok(JSON.stringify(h.session.sessionManager.getBranch()).includes("edited text"));
			} finally { await h.close(); }
		},
	},
];

/** Mutation regions: added lines of the patch's helper functions, RPC checks and capability flag (no context lines). */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+export function originalInputError(value, clientInputId) {" },
	{ file: PATCH, anchor: "+export function protectedOriginalDigest(value) {" },
	{ file: PATCH, anchor: "+export function protectedOriginalError(value) {" },
	{ file: PATCH, anchor: "+function sameInput(left, right) {" },
	{ file: PATCH, anchor: "+export function resolveProtectedOriginal(branchEntries) {" },
	{ file: PATCH, anchor: "+export function escapeProtectedOriginalDelimiters(text) {" },
	{ file: PATCH, anchor: "+export function renderProtectedOriginal(snapshot) {" },
	{ file: PATCH, anchor: "+export function stripProtectedOriginal(text) {" },
	{ file: PATCH, anchor: "+export function assertProtectedOriginal(actual, expected, summary) {" },
	{ file: PATCH, anchor: "+export function captureOriginalInput(value, clientInputId) {" },
	{ file: PATCH, anchor: "+    if ((value.type === \"prompt\" || value.type === \"steer\" || value.type === \"follow_up\") && value.originalInput !== undefined) {" },
	{ file: PATCH, anchor: "+    if (value.type === \"append_session_entry\" &&", lines: 4 },
	{ file: PATCH, anchor: "+        originalInputProtectionVersion: ORIGINAL_INPUT_PROTECTION_VERSION,", lines: 1 },
];
