import { deepStrictEqual, match } from "node:assert/strict";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { type FileOps, found, given, inTree, PLATFORMS, sorted, walked } from "./glob-exact.guards.ts";

// Bug 1019, the glob-anchored patch. The engine put '**/' in front of 'src/*.ts' before it gave it to fd, which compares whole paths: it found
// 'pkg/src/d.ts' too, and every file of a project that lies in a folder named src. pi starts such a pattern at the search path since its #12116.
export const PATCH = patchFile("senpi", "glob-anchored");
const FILES = "packages/machine-ops/src/files/local-files.ts", TOOL = "packages/coding-agent/src/core/tools/find.ts";

interface FindTool { execute(id: string, input: { readonly pattern: string }): Promise<{ readonly content: readonly { readonly text: string }[] }> }
export interface Modules {
	readonly files: (options: { readonly resolveFd?: () => Promise<string> }) => FileOps;
	readonly tool: (cwd: string, options: { readonly machine: object }) => FindTool;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const placed = await importPlaced(await patchedSource(src, root, "senpi", "glob-anchored", options), [FILES, TOOL]);
	return { files: placed[FILES]!.createLocalFileOps as Modules["files"], tool: placed[TOOL]!.createFindTool as Modules["tool"] };
}

const TREE = ["top.ts", "src/a.ts", "src/deep/e.ts", "lib/b.ts", "test/c.ts", "pkg/src/d.ts"];
/** Runs `run` in a project that lies in a folder named src. */
const inProject = (run: (folder: string) => Promise<void>) => inTree(run, "src/App", TREE);
type Asked = readonly (readonly [pattern: string, depth: string | undefined, files: readonly string[]])[];
const STARTS: Asked = [
	["src/*.ts", "2", ["src/a.ts"]],
	["src/**/*.ts", undefined, ["src/a.ts", "src/deep/e.ts"]],
	["{src,lib}/*.ts", "2", ["src/a.ts", "lib/b.ts"]],
	["src/d.ts", "2", []],
	["app/**/*.ts", undefined, []],
	["**/src/**/*.ts", undefined, ["src/a.ts", "src/deep/e.ts", "pkg/src/d.ts"]],
	["./src/*.ts", "2", ["src/a.ts"]],
	["././*.ts", "1", ["top.ts"]],
];
const EVERYWHERE: Asked = [["**/src/*.ts", undefined, ["src/a.ts", "pkg/src/d.ts"]], ["*.ts", undefined, TREE], ["d.ts", undefined, ["pkg/src/d.ts"]]];

async function finds(m: Modules, folder: string, asked: Asked): Promise<void> {
	for (const [pattern, depth, files] of asked) {
		for (const platform of PLATFORMS) for (const spelling of platform === "win32" ? [pattern, pattern.replaceAll("/", "\\")] : [pattern]) {
			const args = await given(m, platform, spelling, folder);
			deepStrictEqual([platform, spelling, args.depth, sorted(found(args, folder, platform, TREE))], [platform, spelling, depth, sorted(files)]);
		}
		deepStrictEqual([pattern, (await walked(m, pattern, folder)).files], [pattern, sorted(files)]);
	}
}
/** What the find tool answers when nothing was found. */
async function emptyAnswer(m: Modules, pattern: string, unsearched: readonly string[] = []): Promise<readonly string[]> {
	const machine = { begin: () => undefined, context: () => ({}), ops: { files: { glob: async () => ({ entries: [], truncated: false, unsearched }) } } };
	return (await m.tool("/work", { machine }).execute("call-1", { pattern })).content.map((block) => block.text);
}

/** Fail without the patch. */
export const CHANGE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "bug 1019: a pattern with a folder starts at the search path, with fd on every platform and without it, and fd goes no deeper",
		run: (m) => inProject((folder) => finds(m, folder, STARTS)),
	},
	{
		name: "bug 1019: the empty answer of such a pattern gives the pattern for every folder",
		run: async (m) => {
			for (const pattern of ["src/d.ts", "./src/d.ts", "././src/d.ts"]) {
				const [text, hint = ""] = await emptyAnswer(m, pattern);
				deepStrictEqual(text, "No files found matching pattern\n");
				match(hint, /^\[.*\/work\b.*'\*\*\/src\/d\.ts'\]$/);
			}
			// Beside what macOS protects.
			match((await emptyAnswer(m, "src/d.ts", ["/work/Documents"]))[1]!, /'\*\*\/src\/d\.ts'.*\/work\/Documents/);
			const own = process.platform;
			Object.defineProperty(process, "platform", { value: "win32" });
			try { match((await emptyAnswer(m, "src\\d.ts"))[1]!, /'\*\*\/src\/d\.ts'/); } finally { Object.defineProperty(process, "platform", { value: own }); }
		},
	},
];

export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a name, and a pattern with '**/' in front, still match at every depth",
		run: (m) => inProject((folder) => finds(m, folder, EVERYWHERE)),
	},
	{
		name: "the empty answer of a pattern that looked everywhere, or that names its own folder, gives no other pattern",
		run: async (m) => {
			for (const pattern of ["*.none", "**/src/none.ts", "/work/none/*.ts", "../none/*.ts"]) deepStrictEqual([pattern, await emptyAnswer(m, pattern)], [pattern, ["No files found matching pattern"]]);
		},
	},
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...CHANGE_GUARDS, ...KEPT_GUARDS];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+		const glob = fdStars(anchored", lines: 1 },
	{ file: PATCH, anchor: "+			if (matcher.test(anchored", lines: 1 },
	{ file: PATCH, anchor: "+	anchored ||= ", lines: 2 },
	{ file: PATCH, anchor: "+	const slashed = ", lines: 3 },
	{ file: PATCH, anchor: "+							const hints = ", lines: 1 },
	{ file: PATCH, anchor: "+										hints.length", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "every-depth-again", pattern: /anchored \?/g, replace: () => "!anchored ?" },
	{ name: "start-not-seen", pattern: /pattern\.includes\("\/"\)/g, replace: () => "false" },
	{ name: "dot-kept", pattern: /\.replace\(\/\^.*?\/, ""\)/g, replace: () => "" },
	{ name: "one-dot-only", pattern: /\)\+\/, ""/g, replace: () => ')/, ""' },
	{ name: "statement-dropped", pattern: /anchored \|\|= .*;/g, replace: () => "" },
	{ name: "hint-dropped", pattern: /deeperHint\(pattern, searchPath\), /g, replace: () => "" },
	{ name: "platform-swap", pattern: /"win32"/g, replace: () => '"linux"' },
];
