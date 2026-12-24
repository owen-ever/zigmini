import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 300: the memory-receipts patch drops the receipt lines of system/agreements.md from the memory size estimate. The
// prompt never shows them (the ledger parser skips them), but they counted, so receipts alone tripped the memory advisory
// and, in this engine, the pressure dream (systemPressureReached). Port of omo-5.1.79-memory-receipts.patch to the source.
const NAME = "memory-receipts";
const STATUS = "packages/omo-senpi/src/components/memory/status.ts";

interface Repo {
	readonly lsTree: (revision: string) => Promise<string[]>;
	readonly show: (revision: string, path: string) => Promise<string>;
}
interface Status {
	estimateSystemTokens(repo: Repo, head: string): Promise<number>;
	estimateSystemTokensCached(repo: Repo, head: string, cache: Map<string, number>): Promise<number>;
}
export interface Modules {
	readonly status: Status;
	readonly text: string;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const modules = await importPlaced(source, [STATUS]);
	return { status: modules[STATUS] as unknown as Status, text: source.read(STATUS), targets: source.targets };
}

const RECEIPT = (index: number) => `<!-- agreement-event: ${index.toString(16).padStart(64, "0")} -->`;
const RECEIPT_LINE = /^<!-- agreement-event: [0-9a-f]{64} -->$/;
const bytes = (text: string) => Buffer.byteLength(text, "utf8");

function repo(files: Readonly<Record<string, string>>): Repo {
	return { lsTree: async () => Object.keys(files), show: async (_revision, path) => files[path] ?? "" };
}

// Independent expectation: the agreements as the prompt shows them, without receipt lines (trimmed match, CRLF or LF).
function shown(agreements: string): string {
	return agreements.split(/\r?\n/).filter((line) => !RECEIPT_LINE.test(line.trim())).join("\n");
}

// Pad so the total is 3 modulo 4: an estimate that is one byte off then changes the floored token count.
function padTo3(text: string, others: number): string {
	return text + " ".repeat((7 - ((bytes(text) + others) % 4)) % 4);
}

const FRONT = "---\ndescription: Agreements - standing agreements\n---\n";
const ITEM = (index: number) => `- [project] [agent] [broken x${index}] Keep agreement number ${index} in the prompt (한국어 포함).`;

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "receipt lines in system/agreements.md do not count toward the memory estimate",
		async run({ status }) {
			const receipts = Array.from({ length: 400 }, (_, index) => RECEIPT(index));
			receipts[3] = `  ${receipts[3]}`;
			const agreements = `${FRONT}${ITEM(1)}\r\n${ITEM(2)}\n${receipts.join("\n")}\n`;
			// A receipt-shaped line outside agreements.md is prompt content and keeps counting.
			const persona = padTo3(`I am the agent.\n${RECEIPT(9)}\n`, bytes(shown(agreements)));
			const files = { "system/agreements.md": agreements, "system/persona.md": persona, "reference/notes.md": "x".repeat(4000) };
			const expected = Math.floor((bytes(shown(agreements)) + bytes(persona)) / 4);
			strictEqual(await status.estimateSystemTokens(repo(files), "rev"), expected);
			strictEqual(expected * 4 < bytes(agreements), true);
		},
	},
	{
		name: "real memory content over the 30000-token advisory still estimates over it, receipts left out",
		async run({ status }) {
			const items = Array.from({ length: 1500 }, (_, index) => ITEM(index)).join("\n");
			const agreements = padTo3(`${FRONT}${items}\n${RECEIPT(1)}\n${RECEIPT(2)}`, 0);
			const expected = Math.floor(bytes(shown(agreements)) / 4);
			strictEqual(expected >= 30000, true, `expected ${expected}`);
			strictEqual(await status.estimateSystemTokens(repo({ "system/agreements.md": agreements }), "rev"), expected);
			// The cached estimate the prompt and the pressure dream read gives the same number.
			strictEqual(await status.estimateSystemTokensCached(repo({ "system/agreements.md": agreements }), "rev", new Map()), expected);
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "other system files count in full, receipt-shaped lines included, and files outside system/ do not count",
		async run({ status }) {
			const persona = padTo3(`I am the agent.\r\n${RECEIPT(9)}\n${RECEIPT(10)}\n`, 0);
			const files = { "system/persona.md": persona, "system/notes.txt": "y".repeat(400), "reference/agreements.md": RECEIPT(1) };
			strictEqual(await status.estimateSystemTokens(repo(files), "rev"), Math.floor(bytes(persona) / 4));
			strictEqual(await status.estimateSystemTokens(repo({ "reference/a.md": "z".repeat(400) }), "rev"), 0);
		},
	},
	{
		name: "agreements without receipts count byte for byte, and a cached estimate is read once per commit",
		async run({ status }) {
			const agreements = padTo3(`${FRONT}${ITEM(1)}\n${ITEM(2)}\n`, 0);
			let shows = 0;
			const counting: Repo = { lsTree: async () => ["system/agreements.md"], show: async () => { shows++; return agreements; } };
			const cache = new Map<string, number>();
			strictEqual(await status.estimateSystemTokensCached(counting, "head-1", cache), Math.floor(bytes(agreements) / 4));
			strictEqual(await status.estimateSystemTokensCached(counting, "head-1", cache), Math.floor(bytes(agreements) / 4));
			strictEqual(shows, 1);
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes status.ts only and filters with the engine's own ledger parser",
		run({ text, targets }) {
			deepStrictEqual(targets, [STATUS]);
			strictEqual(text.split("\n").filter((line) => line.startsWith("function withoutAgreementReceipts(")).length, 1);
			strictEqual(text.includes("parseAgreementsLedger(line).receipts.length === 0"), true);
		},
	},
];

const PATCH = patchFile("omo", NAME);
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+function withoutAgreementReceipts(", lines: 7 },
	{ file: PATCH, anchor: "+    systemMarkdownPaths.map(async (path) => withoutAgreementReceipts(", lines: 1 },
];
// apply-patch checks hunk line counts, so each mutant rewrites one added line in place (the default operators also flip
// the two comparisons).
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "receipt-test-dropped", pattern: /parseAgreementsLedger\(line\)\.receipts\.length === 0/g, replace: () => "true" },
	{ name: "path-widened", pattern: /path !== AGREEMENTS_PATH/g, replace: () => '!path.startsWith("system/")' },
	{ name: "crlf-kept", pattern: /\/\\r\?\\n\//g, replace: () => "/\\n/" },
	{ name: "crlf-joined", pattern: /\.join\("\\n"\)/g, replace: () => '.join("\\r\\n")' },
	{ name: "estimate-unfiltered", pattern: /withoutAgreementReceipts\(path, await repo\.show\(head, path\)\)/g, replace: () => "repo.show(head, path)" },
];
