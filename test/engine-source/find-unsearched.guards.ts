import { deepStrictEqual, match } from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// senpi#7562, the find-unsearched patch. On macOS the engine's file search (the `find` tool) leaves Documents, Downloads, Desktop
// and other folders out when it starts above them, so that no permission dialog opens. It said so nowhere: main starts in the
// home folder, and the model took a file in Documents for missing. The result names the folders it left out now.
export const PATCH = patchFile("senpi", "find-unsearched");
const TOOL = "packages/coding-agent/src/core/tools/find.ts";
const GLOB = "packages/machine-ops/src/files/glob.ts";

interface Found { readonly entries: readonly { readonly path: string }[]; readonly unsearched?: readonly string[] }
type LocalGlob = (pattern: string, start: string, limit: undefined, signal: AbortSignal, resolveFd: undefined,
	dirs: { readonly paths: readonly string[]; readonly caseInsensitive: boolean }) => Promise<Found>;
interface FindTool { execute(id: string, input: { readonly pattern: string; readonly path?: string }): Promise<{ readonly content: readonly { readonly text: string }[] }> }
export interface Modules { readonly glob: LocalGlob; readonly tool: (cwd: string) => FindTool }

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const placed = await importPlaced(await patchedSource(src, root, "senpi", "find-unsearched", options), [TOOL, GLOB]);
	return { glob: placed[GLOB]!.localGlob as LocalGlob, tool: placed[TOOL]!.createFindTool as Modules["tool"] };
}

/** A home folder with one file in Documents and one in a folder of its own. */
async function inHome(run: (home: string) => Promise<void>): Promise<void> {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-find-unsearched-"))), before = process.env.HOME;
	for (const folder of ["Documents/inner", "work"]) mkdirSync(join(home, folder), { recursive: true });
	for (const file of ["Documents/needle-a.txt", "Documents/inner/needle-b.txt", "work/needle-c.txt"]) writeFileSync(join(home, file), "x");
	process.env.HOME = home;
	try { await run(home); } finally {
		if (before === undefined) delete process.env.HOME; else process.env.HOME = before;
		rmSync(home, { recursive: true, force: true });
	}
}
const glob = (m: Modules, home: string, start: string, left: readonly string[]) => m.glob("**/needle*", start, undefined, new AbortController().signal, undefined,
	{ paths: left.map((folder) => join(home, folder)), caseInsensitive: false });
async function find(m: Modules, home: string, pattern: string, path?: string): Promise<string[]> {
	return (await m.tool(home).execute("call-1", { pattern, ...(path === undefined ? {} : { path }) })).content.map((block) => block.text);
}

/** Fail without the patch. */
export const CHANGE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a search names the folders it left out, and a folder inside one of them not again",
		run: (m) => inHome(async (home) => {
			const found = await glob(m, home, home, ["Documents", "Documents/inner", "Music"]);
			deepStrictEqual([found.entries.length, found.unsearched], [1, [join(home, "Documents"), join(home, "Music")]]);
		}),
	},
	{
		name: "the find tool tells the model, with matches elsewhere and without any (macOS)",
		run: (m) => inHome(async (home) => {
			for (const [pattern, first] of [["**/needle*", "work/needle-c.txt\n"], ["**/needle-a*", "No files found matching pattern\n"]] as const) {
				const [text, notice = ""] = await find(m, home, pattern);
				deepStrictEqual(text, first);
				match(notice, new RegExp(`^\\[Not searched, .*${join(home, "Documents")}, `));
			}
		}),
	},
];

export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a search that starts inside such a folder searches it and names none",
		run: (m) => inHome(async (home) => {
			const found = await glob(m, home, join(home, "Documents"), ["Documents", "Music"]);
			deepStrictEqual([found.entries.length, "unsearched" in found], [2, false]);
			deepStrictEqual((await find(m, home, "**/needle*", join(home, "Documents"))).length, 1);
			deepStrictEqual(await find(m, home, "**/none*", join(home, "Documents")), ["No files found matching pattern"]);
		}),
	},
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...CHANGE_GUARDS, ...KEPT_GUARDS];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+							unsearched = left;", lines: 1 },
	{ file: PATCH, anchor: "+							unsearched.length === 0", lines: 1 },
	{ file: PATCH, anchor: "+										unsearchedNotice === undefined", lines: 1 },
	{ file: PATCH, anchor: "+						if (unsearchedNotice !== undefined) notices.push(unsearchedNotice);", lines: 1 },
	{ file: PATCH, anchor: "+		guard.folders.length === 0 ? found", lines: 1 },
	{ file: PATCH, anchor: "+		folders.push(dir);", lines: 1 },
	{ file: PATCH, anchor: "+		folders: folders.filter(", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "statement-dropped", pattern: /(unsearched = left|notices\.push\(unsearchedNotice\)|folders\.push\(dir\))/g, replace: () => "void 0" },
	{ name: "result-untold", pattern: /unsearched: guard\.folders/g, replace: () => "" },
	{ name: "inner-only", pattern: /!folders\.some/g, replace: () => "folders.some" },
	{ name: "some-to-every", pattern: /\.some\(/g, replace: () => ".every(" },
];
