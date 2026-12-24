import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { patchFile } from "../fixtures/engine-source.ts";
import { mirrorSource, type Module } from "../fixtures/engine-source-mirror.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// The compaction-original-payload patch (engine 5.1.188 source port of omo-5.1.79-compaction-original-payload): the final
// provider input of a turn carries the latest checkpoint's protected region exactly once and byte for byte (an OpenAI
// payload after every hook, a remote checkpoint replay, the Claude subscription lane's flat or frames prompt), and a
// resident delta carries none. Anything else throws before the request is sent.
const NAME = "compaction-original-payload";
const INTENT = "core/extensions/builtin/compaction/task-intent.ts";
const CONVERT = "core/extensions/builtin/compaction/openai-remote-convert.ts";
const STREAM = "core/extensions/builtin/anthropic-subscription/session-stream.ts";
const MESSAGES = "core/messages.ts";

type Fields = Record<string, unknown>;
type Fn = (...args: never[]) => unknown;
export interface Modules {
	readonly at: (path: string) => Module;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const mirror = await mirrorSource(src, root, NAME, [INTENT, CONVERT, STREAM, MESSAGES], options.without === true ? "without" : "patched");
	return { at: mirror.at, targets: mirror.targets };
}

function need<T extends Fn>(m: Modules, path: string, name: string): T {
	const value = m.at(path)[name];
	ok(typeof value === "function", `missing export ${name}`);
	return value as T;
}

const RECEIPT = { version: 1, inputId: "in-1", origin: "human", receiptId: "r-1", textBlocks: ["keep these exact words"] };
const at = "2026-01-01T00:00:00.000Z";
const BRANCH = [{ type: "message", id: "u1", parentId: null, timestamp: at, message: { role: "user", content: "x", timestamp: 0 }, originalInput: RECEIPT }];

interface Protection { readonly region: string; readonly snapshot: Fields & { readonly revision: number; readonly digest: string } }
function fixture(m: Modules) {
	const protection = need<(entries: unknown[]) => Protection>(m, INTENT, "protectedOriginalFor")(BRANCH);
	const prefix = m.at(MESSAGES).COMPACTION_SUMMARY_PREFIX as string;
	const suffix = m.at(MESSAGES).COMPACTION_SUMMARY_SUFFIX as string;
	const summaryText = `${prefix}${protection.region}BODY${suffix}`;
	const expectation = { revision: protection.snapshot.revision, digest: protection.snapshot.digest, region: protection.region };
	const openAi = (...texts: string[]) => ({ input: texts.map((text) => ({ type: "message", role: "user", content: [{ type: "input_text", text }] })) });
	return { protection, prefix, summaryText, expectation, openAi };
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a request carries the checkpoint's region exactly once and byte for byte, or it is not sent",
		run(m) {
			const check = need<(payload: unknown, expectation: unknown, delta?: boolean) => void>(m, CONVERT, "assertProtectedOriginalPayload");
			const { summaryText, expectation, openAi, prefix, protection } = fixture(m);
			check(openAi(summaryText, "next question"), expectation);
			throws(() => check(openAi("next question"), expectation), /protected_original_payload_mismatch: 0 regions, expected 1/);
			throws(() => check(openAi(summaryText, summaryText), expectation), /2 regions/);
			throws(() => check(openAi(summaryText.replace("keep these", "keep those")), expectation), /region differs/);
			// Only a user text that starts with the summary prefix and the region counts; a quoted copy elsewhere does not.
			check({ input: [{ role: "user", content: [{ type: "input_text", text: summaryText }] }, { role: "assistant", content: [{ type: "output_text", text: summaryText }] },
				{ role: "user", content: [{ type: "input_text", text: `quote: ${protection.region}` }] }] }, expectation);
			const none = { revision: 0, digest: "", region: "" };
			check(openAi(`${prefix}plain summary`), none);
			throws(() => check(openAi(summaryText), none), /1 regions, expected 0/);
		},
	},
	{
		name: "a resident delta carries no region and a full Claude prompt carries it once",
		run(m) {
			const blocks = need<(blocks: unknown[], expectation: unknown, delta?: boolean) => unknown[]>(m, STREAM, "protectedPromptBlocks");
			const { summaryText, expectation } = fixture(m);
			const full = [{ type: "text", text: summaryText }, { type: "text", text: "next question" }];
			strictEqual(blocks(full, expectation), full);
			throws(() => blocks([{ type: "text", text: "next question" }], expectation), /0 regions/);
			blocks([{ type: "text", text: "next question" }], expectation, true);
			throws(() => blocks(full, expectation, true), /expected 0/);
			strictEqual(blocks(full, undefined), full);
		},
	},
	{
		name: "a remote checkpoint with a record replays its region as its own item outside the opaque items",
		run(m) {
			const replay = need<(details: unknown, record: unknown) => Fields[]>(m, CONVERT, "remoteCheckpointInput");
			const check = need<(payload: unknown, expectation: unknown) => void>(m, CONVERT, "assertProtectedOriginalPayload");
			const { protection, expectation } = fixture(m);
			const opaque = { type: "compaction", encrypted_content: "opaque" };
			const items = replay({ replacementInput: [opaque] }, protection.snapshot);
			strictEqual(items.length, 2);
			strictEqual(items[0], opaque);
			check({ input: items }, expectation);
			deepStrictEqual(replay({ replacementInput: [opaque] }, { ...protection.snapshot, records: [], revision: 0, throughEntryId: "",
				digest: (need<(value: unknown) => string>(m, INTENT, "protectedOriginalDigest"))({ version: 1, revision: 0, throughEntryId: "", records: [] }) }), [opaque]);
		},
	},
	{
		name: "the expectation is the latest checkpoint's region, frozen, and a corrupt record throws before any request",
		run(m) {
			const expect = need<(entries: unknown[]) => Readonly<{ revision: number; digest: string; region: string }>>(m, CONVERT, "protectedOriginalExpectation");
			const { protection } = fixture(m);
			const checkpoint = (protectedOriginal: unknown) => ({ type: "compaction", id: "c1", parentId: "u1", timestamp: at, summary: "S", firstKeptEntryId: "u1", tokensBefore: 1,
				details: { schema: "senpi.compaction.summary.v1", protectedOriginal } });
			const frozen = expect([...BRANCH, checkpoint(protection.snapshot)]);
			deepStrictEqual({ ...frozen }, { revision: 1, digest: protection.snapshot.digest, region: protection.region });
			ok(Object.isFrozen(frozen));
			deepStrictEqual({ ...expect(BRANCH) }, { revision: 0, digest: "", region: "" });
			throws(() => expect([checkpoint({ ...protection.snapshot, digest: "0" })]), /protected_original_invalid/);
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a remote checkpoint without a record keeps its legacy quoting of the user's words",
		run(m) {
			const legacy = m.at(INTENT).protectedRemoteInput as (input: Fields[], protection: unknown) => Fields[];
			const intentProtection = { sources: [{ id: "u1", text: "fix the build" }] };
			const quoted = legacy([{ type: "compaction", encrypted_content: "opaque" }], intentProtection);
			ok(JSON.stringify(quoted).includes("fix the build"));
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = BEHAVIOR_GUARDS;

const PATCH = patchFile("senpi", NAME);
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+\t\t.filter((text) => text.startsWith(PROTECTED_ORIGINAL_MESSAGE_START))", lines: 1 },
	{ file: PATCH, anchor: "+\tconst expected = expectation.region && !delta ? 1 : 0;", lines: 1 },
	{ file: PATCH, anchor: "+\tif (expected === 1 && found[0] !== expectation.region)", lines: 1 },
	{ file: PATCH, anchor: "+\treturn region ? [...details.replacementInput, protectedOriginalItem(region)] : [...details.replacementInput];", lines: 1 },
	{ file: PATCH, anchor: "+\tif (protectedOriginal !== undefined)", lines: 2 },
];
// apply-patch checks hunk line counts, so each mutant rewrites one added line in place.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "any-text-counted", pattern: /\.filter\(\(text\) => text\.startsWith\(PROTECTED_ORIGINAL_MESSAGE_START\)\)/g, replace: () => ".filter((text) => text.includes(PROTECTED_ORIGINAL_MESSAGE_START))" },
	{ name: "delta-expects-region", pattern: /expectation\.region && !delta \? 1 : 0/g, replace: () => "expectation.region ? 1 : 0" },
	{ name: "bytes-unchecked", pattern: /if \(expected === 1 && found\[0\] !== expectation\.region\)/g, replace: () => "if (false)" },
	{ name: "region-item-dropped", pattern: /\? \[\.\.\.details\.replacementInput, protectedOriginalItem\(region\)\]/g, replace: () => "? [...details.replacementInput]" },
	{ name: "prompt-unchecked", pattern: /^\+\tif \(protectedOriginal !== undefined\)$/gm, replace: () => "+\tif (false)" },
];
