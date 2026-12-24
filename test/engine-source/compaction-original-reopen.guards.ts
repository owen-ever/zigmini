import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SUMMARY_DAMAGED } from "../../src/engine/original-input.ts";
import { patchFile } from "../fixtures/engine-source.ts";
import { mirrorSource, type Module } from "../fixtures/engine-source-mirror.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// The compaction-original-reopen patch: a queued input restored after a restart keeps its original-input receipt (its
// admission record stores it; an edited text drops it), and after a reopen the newest protected checkpoint of a branch is
// used only when it is the one the session stored: not named by a storage-rejected marker, and with the record and
// region its path's receipts give. A damaged checkpoint refuses the turn with a typed failure naming it.
const NAME = "compaction-original-reopen";
const SESSIONS = "core/session-manager.ts";
const INTENT = "core/extensions/builtin/compaction/task-intent.ts";
const RECORD = "modes/rpc/client-admission-record.ts";
const ADMISSIONS = "modes/rpc/client-admissions.ts";

type Fields = Record<string, unknown>;
type Fn = (...args: never[]) => unknown;
export interface Modules {
	readonly at: (path: string) => Module;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const mirror = await mirrorSource(src, root, NAME, [SESSIONS, INTENT, RECORD, ADMISSIONS], options.without === true ? "without" : "patched");
	return { at: mirror.at, targets: mirror.targets };
}

function need<T extends Fn>(m: Modules, path: string, name: string): T {
	const value = m.at(path)[name];
	ok(typeof value === "function", `missing export ${name}`);
	return value as T;
}

const RECEIPT = { version: 1, inputId: "in-1", origin: "human", receiptId: "r-1", textBlocks: ["keep these exact words"] };
const SECOND = { version: 1, inputId: "in-2", origin: "delegated", receiptId: "r-2", textBlocks: ["the assigned task"] };
const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const reply = (text: string): Fields => ({ role: "assistant", content: [{ type: "text", text }], api: "openai-completions", provider: "openai",
	model: "gpt-x", usage, stopReason: "stop", timestamp: 0 });
const ask = (text: string): Fields => ({ role: "user", content: text, timestamp: 0 });

interface Manager {
	appendOwnedMessage(message: Fields, options?: Fields): string;
	appendCompaction(summary: string, firstKeptEntryId: string | null, tokensBefore: number, details?: unknown): string;
	getSessionFile(): string | undefined;
	getBranch(): Promise<Fields[]>;
	buildSessionContext(): Promise<{ readonly messages: readonly unknown[] }>;
	peekHistory(reducer: unknown): ReadonlySet<string> | undefined;
	reduceHistory(reducer: unknown): Promise<ReadonlySet<string>>;
	appendCustomEntry(customType: string, data?: unknown): string;
	dispose(): void;
}
interface Statics {
	create(cwd: string, dir: string): Manager;
	open(file: string): Manager;
}

/** A persisted session with two receipted inputs and one protected checkpoint (or none, with `receipts: false`). */
async function withSession(m: Modules, run: (file: string, before: readonly unknown[], dir: string) => Promise<void>,
	{ receipts = true, keepAll = false }: { readonly receipts?: boolean; readonly keepAll?: boolean } = {}): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-engine-reopen-"));
	try {
		const statics = m.at(SESSIONS).SessionManager as unknown as Statics;
		const manager = statics.create(dir, join(dir, "sessions"));
		const first = manager.appendOwnedMessage(ask("plain words"), receipts ? { originalInput: RECEIPT } : {});
		manager.appendOwnedMessage(reply("ok"));
		const second = manager.appendOwnedMessage(ask("the assigned task"), receipts ? { originalInput: SECOND } : {});
		manager.appendOwnedMessage(reply("done"));
		manager.appendCompaction("SUMMARY BODY", keepAll ? first : second, 100, { schema: "senpi.compaction.summary.v1" });
		const before = (await manager.buildSessionContext()).messages;
		const file = manager.getSessionFile();
		ok(file !== undefined, "the session was not written");
		manager.dispose();
		await run(file, before, dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/** Rewrites the stored checkpoint line of `file`. */
function editCheckpoint(file: string, edit: (entry: Fields) => Fields): void {
	const lines = readFileSync(file, "utf8").split("\n");
	const at = lines.findIndex((line) => line.includes("\"type\":\"compaction\""));
	ok(at >= 0, "no checkpoint line");
	lines[at] = JSON.stringify(edit(JSON.parse(lines[at]!) as Fields));
	writeFileSync(file, lines.join("\n"));
}

interface Snapshot { readonly version: 1; readonly revision: number; readonly throughEntryId: string; readonly records: Fields[]; readonly digest: string }
/** The checkpoint with `records` in place of its record: digest and region made consistent, as a forger would. */
function forged(m: Modules, entry: Fields, records: Fields[]): Fields {
	const digest = need<(value: Omit<Snapshot, "digest">) => string>(m, INTENT, "protectedOriginalDigest");
	const render = need<(value: Snapshot) => string>(m, INTENT, "renderProtectedOriginal");
	const strip = need<(text: string) => { body: string }>(m, INTENT, "stripProtectedOriginal");
	const details = entry.details as { protectedOriginal: Snapshot };
	const base = { version: 1 as const, revision: records.length, throughEntryId: String(records.at(-1)?.entryId ?? ""), records };
	const snapshot = { ...base, digest: digest(base) };
	return { ...entry, summary: `${render(snapshot)}${strip(String(entry.summary)).body}`, details: { ...details, protectedOriginal: snapshot } };
}

/** The reopened session's verdict on its newest checkpoint. */
async function reopened(m: Modules, file: string): Promise<{ error: Error | undefined; manager: Manager }> {
	const statics = m.at(SESSIONS).SessionManager as unknown as Statics;
	const check = need<(path: unknown[], rejected: ReadonlySet<string>) => Error | undefined>(m, SESSIONS, "checkpointProtectionError");
	const manager = statics.open(file);
	const reducer = m.at(SESSIONS).rejectedCompactionIds;
	const rejected = manager.peekHistory(reducer) ?? (await manager.reduceHistory(reducer));
	return { error: check(await manager.getBranch(), rejected), manager };
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a queued input's admission record keeps its receipt, one that names another input is refused",
		run(m) {
			const schema = m.at(RECORD).clientAdmissionRecordSchema as { safeParse(value: unknown): { success: boolean; data?: Fields } };
			const record = (originalInput: object) => ({ clientInputId: "in-1", clientMessageId: "in-1", durableSessionId: "s-1", fingerprint: "f",
				disposition: "queued", state: "queued", prepared: { clientInputId: "in-1", clientMessageId: "in-1", text: "keep these exact words",
					mode: "followUp", enqueueOrder: 1, originalInput } });
			const parsed = schema.safeParse(record(RECEIPT));
			ok(parsed.success);
			deepStrictEqual((parsed.data?.prepared as Fields).originalInput, RECEIPT);
			strictEqual(schema.safeParse(record({ ...RECEIPT, inputId: "in-9" })).success, false);
			strictEqual(schema.safeParse(record({ ...RECEIPT, textBlocks: [] })).success, false);
		},
	},
	{
		name: "an edited queued text drops the receipt, its other fields stay",
		run(m) {
			const admissions = m.at(ADMISSIONS).ClientAdmissions as unknown as { prototype: { editQueuedText(id: string, text: string): void } };
			const saved: Fields[] = [];
			const prepared = { clientInputId: "in-1", text: "keep these exact words", mode: "followUp", enqueueOrder: 1, originalInput: RECEIPT };
			const host = { records: new Map([["in-1", { clientMessageId: "in-1", state: "queued", prepared }]]), save: (record: Fields) => { saved.push(record); } };
			admissions.prototype.editQueuedText.call(host, "in-1", "edited words");
			deepStrictEqual(saved.map((record) => record.prepared), [{ clientInputId: "in-1", text: "edited words", mode: "followUp", enqueueOrder: 1 }]);
		},
	},
	{
		name: "a healthy protected session reopens with the same context and passes the check",
		async run(m) {
			await withSession(m, async (file, before) => {
				const { error, manager } = await reopened(m, file);
				strictEqual(error, undefined);
				deepStrictEqual((await manager.buildSessionContext()).messages, before);
				manager.dispose();
			});
		},
	},
	{
		// The reopened session holds the entries from the first kept one on; a record of an earlier entry is trusted by its digest.
		name: "an altered record, an altered region and reordered records of held entries are found after a reopen and name the checkpoint",
		async run(m) {
			const edits: [string, (entry: Fields) => Fields][] = [
				["record", (entry) => {
					const records = (entry.details as { protectedOriginal: Snapshot }).protectedOriginal.records;
					return forged(m, entry, records.map((record, index) => index === 0 ? { ...record, textBlocks: ["other words"] } : record));
				}],
				["region", (entry) => ({ ...entry, summary: String(entry.summary).replace("keep these exact words", "keep these other words") })],
				["order", (entry) => {
					const records = (entry.details as { protectedOriginal: Snapshot }).protectedOriginal.records;
					return forged(m, entry, [...records].reverse().map((record, index) => ({ ...record, order: index + 1 })));
				}],
				["entry", (entry) => {
					const records = (entry.details as { protectedOriginal: Snapshot }).protectedOriginal.records;
					return forged(m, entry, records.map((record, index) => index === 0 ? { ...record, entryId: "another-entry" } : record));
				}],
			];
			for (const [name, edit] of edits) {
				await withSession(m, async (file) => {
					const id = (JSON.parse(readFileSync(file, "utf8").split("\n").find((line) => line.includes("\"type\":\"compaction\""))!) as Fields).id;
					editCheckpoint(file, edit);
					const { error, manager } = await reopened(m, file);
					ok(error !== undefined, `${name}: not found`);
					ok(error.message.includes(`checkpoint ${String(id)}`), `${name}: ${error.message}`);
					ok(error.message.includes(SUMMARY_DAMAGED), `${name}: the gateway would not explain it: ${error.message}`);
					strictEqual((error as Error & { failure?: Fields }).failure?.kind, "incomplete", name);
					manager.dispose();
				}, { keepAll: true });
			}
		},
	},
	{
		name: "a compaction a storage-rejected marker names is never active after a reopen",
		async run(m) {
			await withSession(m, async (file) => {
				const id = (JSON.parse(readFileSync(file, "utf8").split("\n").find((line) => line.includes("\"type\":\"compaction\""))!) as Fields).id;
				const marker = m.at(SESSIONS).COMPACTION_STORAGE_REJECTED_ENTRY;
				const statics = m.at(SESSIONS).SessionManager as unknown as Statics;
				const writer = statics.open(file);
				writer.appendCustomEntry(String(marker), { entryId: id, reason: "file: protected_original_mismatch: region" });
				writer.dispose();
				const { error, manager } = await reopened(m, file);
				ok(error?.message.includes(`checkpoint ${String(id)}: storage rejected`), String(error?.message));
				manager.dispose();
			});
		},
	},
	{
		name: "a session without receipts is not checked",
		async run(m) {
			await withSession(m, async (file) => {
				const entry = JSON.parse(readFileSync(file, "utf8").split("\n").find((line) => line.includes("\"type\":\"compaction\""))!) as Fields;
				strictEqual((entry.details as Fields).protectedOriginal, undefined);
				const { error, manager } = await reopened(m, file);
				strictEqual(error, undefined);
				manager.dispose();
			}, { receipts: false });
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an admission record without a receipt still parses",
		run(m) {
			const schema = m.at(RECORD).clientAdmissionRecordSchema as { safeParse(value: unknown): { success: boolean } };
			strictEqual(schema.safeParse({ clientMessageId: "m-1", durableSessionId: "s-1", fingerprint: "f", disposition: "queued", state: "queued",
				prepared: { clientMessageId: "m-1", text: "hello", mode: "steer", enqueueOrder: 1 } }).success, true);
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = BEHAVIOR_GUARDS;

const PATCH = patchFile("senpi", NAME);
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+\t\t\tif (!sameInput(known, input as OriginalInputV1)) return \"protected_original_mismatch: records\";", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\tif (known.entryId !== held.id || known.order <= lastOrder) return \"protected_original_mismatch: order\";", lines: 1 },
	{ file: PATCH, anchor: "+\t\tassertProtectedOriginal(record, record, typeof entry.summary === \"string\" ? entry.summary : \"\");", lines: 1 },
	{ file: PATCH, anchor: "+\tconst problem = rejected.has(checkpoint.id)", lines: 1 },
	{ file: PATCH, anchor: "+\t\tconst { originalInput: _receipt, ...prepared } = record.prepared;", lines: 2 },
];
// apply-patch checks hunk line counts, so each mutant rewrites one added line in place.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "records-unchecked", pattern: /if \(!sameInput\(known, input as OriginalInputV1\)\) return "protected_original_mismatch: records";/g, replace: () => "if (known === undefined) return \"protected_original_mismatch: records\";" },
	{ name: "order-unchecked", pattern: / \|\| known\.order <= lastOrder\)/g, replace: () => ")" },
	{ name: "entry-unchecked", pattern: /known\.entryId !== held\.id \|\| /g, replace: () => "" },
	{ name: "region-unchecked", pattern: /typeof entry\.summary === "string" \? entry\.summary : ""\)/g, replace: () => "undefined)" },
	{ name: "marker-ignored", pattern: /rejected\.has\(checkpoint\.id\)$/gm, replace: () => "rejected.has(\"\")" },
	{ name: "receipt-kept-on-edit", pattern: /prepared: \{ \.\.\.prepared, text \}/g, replace: () => "prepared: { ...record.prepared, text }" },
];
