import { deepStrictEqual, rejects } from "node:assert/strict";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { context, type FileOps, given, inTree, sorted, walked, withoutFd } from "./glob-exact.guards.ts";

// Bug 1022, the glob-escaped-folder patch. On a Mac and on Linux '\' in a pattern takes the next character as it is, but the engine cut a full
// path there as it does on Windows: '<folder>/br\[1\]/*.md' ended with "no such folder <folder>/br".
export const PATCH = patchFile("senpi", "glob-escaped-folder");
const FILES = "packages/machine-ops/src/files/local-files.ts";
export interface Modules { readonly files: (options: { readonly resolveFd?: () => Promise<string> }) => FileOps }

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const placed = await importPlaced(await patchedSource(src, root, "senpi", "glob-escaped-folder", options), [FILES]);
	return { files: placed[FILES]!.createLocalFileOps as Modules["files"] };
}

const TREE = ["out.md", "in/br[1]/x.md", "in/br[1]/sub/y.md", "in/q/br[1]/z.md", "in/st*r/s.md", "in/a\\b/w.md", "in/{x}.md", "in/plain/p.md"];
/** `<in>` is the folder that is searched. */
const ESCAPED: readonly (readonly [pattern: string, files: readonly string[]])[] = [
	["<in>/br\\[1\\]/*.md", ["in/br[1]/x.md"]],
	["<in>/br\\[1\\]/x.md", ["in/br[1]/x.md"]],
	["<in>/br\\[1\\]/**/*.md", ["in/br[1]/x.md", "in/br[1]/sub/y.md"]],
	["<in>/br\\[1\\]/s*/*.md", ["in/br[1]/sub/y.md"]],
	["<in>/st\\*r/*.md", ["in/st*r/s.md"]],
	["<in>/a\\\\b/*.md", ["in/a\\b/w.md"]],
	["<in>/pl\\ain/*.md", ["in/plain/p.md"]],
	["<in>/\\{x\\}.md", ["in/{x}.md"]],
	["../in/br\\[1\\]/*.md", ["in/br[1]/x.md"]],
	// The folder is known, so the one above it is, too.
	["<in>/br\\[1\\]/../plain/*.md", ["in/plain/p.md"]],
	["\\.\\./*.md", ["out.md"]],
];
const PLAIN: typeof ESCAPED = [["<in>/br[[]1]/*.md", ["in/br[1]/x.md"]], ["br\\[1\\]/*.md", ["in/br[1]/x.md"]], ["<in>/plain/*.md", ["in/plain/p.md"]], ["../*.md", ["out.md"]]];
const inFolder = (run: (top: string, folder: string) => Promise<void>) => inTree((top) => run(top, join(top, "in")), "Work", TREE);
const finds = (m: Modules, asked: typeof ESCAPED) => inFolder(async (top, folder) => {
	for (const [pattern, files] of asked) deepStrictEqual([pattern, await walked(m, pattern.replace("<in>", folder), top, folder).then((found) => found.files, (error: Error) => error.message)], [pattern, sorted(files)]);
});
/** A search that may not leave `folder`. */
const inside = (m: Modules, folder: string, pattern: string) => withoutFd(() => m.files({}).glob({ pattern, cwd: folder }, { ...context(new AbortController().signal), scope: { id: "scoped", root: folder } }));

/** Fail without the patch. */
export const CHANGE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "bug 1022: a full path, and one with '..', finds what is in a folder whose name has protected characters", run: (m) => finds(m, ESCAPED) },
	{
		name: "a protected '..' is still the folder above, so a search that may not leave its folder refuses it",
		run: (m) => inFolder(async (_top, folder) => {
			for (const pattern of ["\\.\\./*.md", "*/\\.\\./\\.\\./*.md", "br\\[1\\]/../../*.md"]) await rejects(inside(m, folder, pattern), { code: "policy_denied" }, pattern);
		}),
	},
];

export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "the patterns that worked find the same files", run: (m) => finds(m, PLAIN) },
	{
		name: "on Windows a full path is still cut at every '\\'",
		run: async (m) => {
			for (const pattern of ["/work\\sub\\*.md", "/work/sub\\*.md", "..\\sub\\*.md"]) deepStrictEqual([pattern, (await inFolderStart(m, pattern))], [pattern, "sub"]);
		},
	},
	{
		name: "a search that may not leave its folder still refuses '..' there and finds its own files",
		run: (m) => inFolder(async (_top, folder) => {
			for (const pattern of ["../*.md", "*/../*.md"]) await rejects(inside(m, folder, pattern), { code: "policy_denied" }, pattern);
			deepStrictEqual((await inside(m, folder, `${folder}/plain/*.md`)).entries.map((entry) => entry.path), [join(folder, "plain/p.md")]);
		}),
	},
];
/** The last folder of where fd starts on Windows; `/work` is a folder that is there. */
async function inFolderStart(m: Modules, pattern: string): Promise<string> {
	let start = "";
	await inTree(async (folder) => { start = (await given(m, "win32", pattern.replace("/work", folder), join(folder, "other"))).start; }, "Work", ["sub/a.md", "other/b.md"]);
	return start.split("/").at(-1)!;
}
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...CHANGE_GUARDS, ...KEPT_GUARDS];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+			if (isAbsolute(pattern)", lines: 1 },
	{ file: PATCH, anchor: "+const segmentsOf = ", lines: 2 },
	{ file: PATCH, anchor: "+	const segments = segmentsOf(", lines: 2 },
	{ file: PATCH, anchor: "+	const fixed = ", lines: 1 },
	{ file: PATCH, anchor: "+	if (rest.map(", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "escapes-kept", pattern: /\.map\(withoutEscapes\)/g, replace: () => "" },
	{ name: "protected-read-as-syntax", pattern: /\.replace\(\/\\\\\.\/gs, ""\)/g, replace: () => "" },
	{ name: "first-escape-only", pattern: /\/gs, "\$1"/g, replace: () => '/s, "$1"' },
	{ name: "character-dropped", pattern: /"\$1"/g, replace: () => '""' },
	{ name: "platform-swap", pattern: /"win32"/g, replace: () => '"darwin"' },
];
