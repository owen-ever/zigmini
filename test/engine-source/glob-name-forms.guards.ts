import { deepStrictEqual } from "node:assert/strict";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { context, type FileOps, type Found, found, inTree, type Platform, PLATFORMS, sorted, walked } from "./glob-exact.guards.ts";

// Bug 1020, the glob-name-forms patch. The letter '메' is stored as one character (NFC) or as two (NFD). A Mac takes both for the same name and
// lists the one that was written, and fd compares what is written. So a file whose name looks like '메모.md' was not found as '메모.md'.
export const PATCH = patchFile("senpi", "glob-name-forms");
const FILES = "packages/machine-ops/src/files/local-files.ts";
export interface Modules { readonly files: (options: { readonly resolveFd?: () => Promise<string> }) => FileOps }

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const placed = await importPlaced(await patchedSource(src, root, "senpi", "glob-name-forms", options), [FILES]);
	return { files: placed[FILES]!.createLocalFileOps as Modules["files"] };
}

const one = (text: string) => text.normalize("NFC"), apart = (text: string) => text.normalize("NFD");
const TREE = [one("nfc/메모.md"), apart("nfd/메모.md"), apart("nfd/각.md"), apart("nfd/Élan.md"), "nfd/a.md", apart("폴더/b.md"), "nfc/😀.md", one("nfc/é.txt")];
const [MEMO, MEMO_APART, GAK, ELAN, A, B, FACE, ACCENT] = TREE as [string, string, string, string, string, string, string, string];
/** `walked`: the answer without fd where it is another one, as it always tells upper from lower case. */
const ASKED: readonly (readonly [pattern: string, files: readonly string[], walked?: readonly string[]])[] = [
	["메모.md", [MEMO, MEMO_APART]],
	["메?.md", [MEMO, MEMO_APART]],
	["메*.md", [MEMO, MEMO_APART]],
	["*모.md", [MEMO, MEMO_APART]],
	["[메]모.md", [MEMO, MEMO_APART]],
	["[가-힣]모.md", [MEMO, MEMO_APART]],
	["[!a]모.md", [MEMO, MEMO_APART]],
	["[!메]모.md", []],
	["{메모,x}.md", [MEMO, MEMO_APART]],
	["\\메모.md", [MEMO, MEMO_APART]],
	["nfd/메?.md", [MEMO_APART]],
	["**/메모.md", [MEMO, MEMO_APART]],
	["?.md", [GAK, A, B, FACE]],
	["??.md", [MEMO, MEMO_APART]],
	["????.md", [ELAN]],
	["각.md", [GAK]],
	["가*.md", []],
	["É*.md", [ELAN]],
	["é*.md", [ELAN], []],
	// In separate characters it begins with a plain 'e', and the name that is stored does not.
	["é.txt", [ACCENT]],
	["폴더/*.md", [B]],
	["*더/?.md", [B]],
];
const forms = (pattern: string) => [...new Set([one(pattern), apart(pattern)])];

interface Searched { readonly answer: Found; readonly flags: readonly string[]; readonly pattern: string; readonly start: string; readonly depth: string | undefined }
/** A search with a program in the place of fd that writes its arguments down and prints every file, so the choice among them is the engine's. */
async function search(m: Modules, platform: Platform, folder: string, request: { readonly pattern: string; readonly limit?: number; readonly order?: "sorted" }): Promise<Searched> {
	const fd = join(dirname(folder), "fd"), own = process.platform;
	writeFileSync(`${fd}.lines`, TREE.map((file) => `${folder}/${file}\n`).join(""));
	writeFileSync(fd, `#!/bin/sh\nprintf '%s\\n' "$@" > "$0.args"\ncat "$0.lines"\n`);
	chmodSync(fd, 0o755);
	Object.defineProperty(process, "platform", { value: platform });
	try {
		const answer = await m.files({ resolveFd: async () => fd }).glob({ cwd: folder, ...request }, context(new AbortController().signal));
		const args = readFileSync(`${fd}.args`, "utf8").trimEnd().split("\n"), at = args.lastIndexOf("--"), flags = args.slice(0, at);
		return { answer, flags, pattern: args[at + 1]!, start: args[at + 2]!, depth: flags.includes("--max-depth") ? flags[flags.indexOf("--max-depth") + 1] : undefined };
	} finally { Object.defineProperty(process, "platform", { value: own }); }
}
const inForms = (run: (folder: string) => Promise<void>) => inTree(run, "Work 폴더", TREE);
const below = (answer: Found, folder: string) => answer.entries.map((entry) => entry.path.slice(folder.length + 1));

/** Fail without the patch. */
export const CHANGE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "bug 1020: a pattern in either form finds a name in either form, and fd is asked for no less, on every platform",
		run: (m) => inForms(async (folder) => {
			// '\\' separates folders on Windows.
			for (const platform of PLATFORMS) for (const [asked, files] of ASKED) if (platform === "darwin" || !asked.includes("\\")) for (const pattern of forms(asked)) {
				const { answer, ...args } = await search(m, platform, folder, { pattern });
				deepStrictEqual([platform, pattern, sorted(below(answer, folder)), answer.truncated], [platform, pattern, sorted(files), false]);
				const candidates = found(args, folder, platform, TREE);
				deepStrictEqual([platform, pattern, files.filter((file) => !candidates.includes(file))], [platform, pattern, []]);
			}
		}),
	},
	{
		name: "bug 1020: a search without fd finds the same names",
		run: (m) => inForms(async (folder) => {
			for (const [asked, files, own = files] of ASKED) for (const pattern of forms(asked)) deepStrictEqual([pattern, (await walked(m, pattern, folder)).files], [pattern, sorted(own)]);
		}),
	},
	{
		name: "the limit counts the files that are left, and fd does not stop before there are enough",
		run: (m) => inForms(async (folder) => {
			const { answer, flags } = await search(m, "darwin", folder, { pattern: "??.md", limit: 1 });
			deepStrictEqual([below(answer, folder), answer.truncated, flags.includes("--max-results")], [[MEMO], true, false]);
			const smallest = await search(m, "darwin", folder, { pattern: "?.md", limit: 2, order: "sorted" });
			deepStrictEqual([below(smallest.answer, folder), smallest.answer.truncated], [[FACE, A], true]);
		}),
	},
];

export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a pattern of plain letters is left to fd alone, with its limit",
		run: (m) => inForms(async (folder) => {
			for (const pattern of ["*.md", "nfd/*.md", "a.[mx]d", "{a,b}.md", "**/b.md"]) {
				// What fd prints is the answer, so here every file.
				const { answer, flags } = await search(m, "darwin", folder, { pattern, limit: 9 });
				deepStrictEqual([pattern, below(answer, folder), flags[flags.indexOf("--max-results") + 1]], [pattern, TREE, "9"]);
			}
		}),
	},
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...CHANGE_GUARDS, ...KEPT_GUARDS];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+		const names = closed", lines: 1 },
	{ file: PATCH, anchor: "+		if (order === \"walk\"", lines: 1 },
	{ file: PATCH, anchor: "+				if (names?.(", lines: 1 },
	{ file: PATCH, anchor: "+				if (names !== undefined && out.full())", lines: 1 },
	{ file: PATCH, anchor: "+	some: String.raw", lines: 1 },
	{ file: PATCH, anchor: "+		if (some === undefined", lines: 5 },
	{ file: PATCH, anchor: "+	const beyondAscii", lines: 1 },
	{ file: PATCH, anchor: "+		} else if (char === \"?\") put(", lines: 1 },
	{ file: PATCH, anchor: "+				put(`[[", lines: 1 },
	{ file: PATCH, anchor: "+			put(literal(plain)", lines: 1 },
	{ file: PATCH, anchor: "+			put(literal(char)", lines: 1 },
	{ file: PATCH, anchor: "+	return new RegExp(", lines: 1 },
	{ file: PATCH, anchor: "+	return (entry) => matcher", lines: 1 },
	{ file: PATCH, anchor: "+			if (names(anchored", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "forms-apart", pattern: /\.normalize\(\)/g, replace: () => "" },
	{ name: "one-byte-only", pattern: /\)\+`/g, replace: () => ")`" },
	{ name: "case-swap", pattern: /"v" : "vi"/g, replace: () => '"vi" : "v"' },
	{ name: "statement-dropped", pattern: /exact = false;/g, replace: () => "" },
	{ name: "anchor-swap", pattern: /anchored \?/g, replace: () => "!anchored ?" },
	{ name: "ascii-only", pattern: /beyondAscii\((?:set|plain|char)\)/g, replace: () => "false" },
];
