import { deepStrictEqual, match, rejects } from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import { type Guard, type MutationOperator, type MutationRegion, NUMBER_SHIFT, RELATIONAL_FLIP } from "../fixtures/mutation.ts";

// Bugs 1016 and 1013, the glob-exact patch. The engine splits a pattern with a full path or '..' into a folder and a rest, and searched
// the rest like any other pattern: at every depth, and in other folders of the same name. And fd's own globs count '?' and '[...]' in
// bytes, so they miss Korean letters, and leave out the empty branch of '{,x}'.
export const PATCH = patchFile("senpi", "glob-exact");
const FILES = "packages/machine-ops/src/files/local-files.ts", GLOB = "packages/machine-ops/src/files/glob.ts";

export interface Found { readonly entries: readonly { readonly path: string }[]; readonly truncated: boolean; readonly unsearched?: readonly string[] }
export interface FileOps { glob(request: { readonly pattern: string; readonly cwd: string; readonly limit?: number }, context: object): Promise<Found> }
export interface Modules {
	readonly files: (options: { readonly resolveFd?: () => Promise<string> }) => FileOps;
	readonly localGlob: (pattern: string, start: string, limit: undefined, signal: AbortSignal, resolveFd: undefined, dirs: { readonly paths: readonly string[]; readonly caseInsensitive: boolean }, order?: "walk", anchored?: boolean) => Promise<Found>;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", "glob-exact", options);
	const placed = await importPlaced(source, [FILES, GLOB]);
	return { files: placed[FILES]!.createLocalFileOps as Modules["files"], localGlob: placed[GLOB]!.localGlob as Modules["localGlob"] };
}

export const PLATFORMS = ["darwin", "win32"] as const;
export type Platform = typeof PLATFORMS[number];
export const context = (signal: AbortSignal) => ({ scope: { id: "glob-exact" }, principal: { kind: "local-session", id: "test" }, signal, policy: {},
	limits: { readMaxBytes: 1 << 20, execStdoutMaxBytes: 0, execStderrMaxBytes: 0, execTimeoutDefaultMs: 60_000 } });

interface Given { readonly flags: readonly string[]; readonly limit: string | undefined; readonly depth: string | undefined; readonly pattern: string; readonly start: string }
/** What the engine gives fd on `platform`. echo stands in for fd: nothing is searched, and the one file it "finds" is its arguments. */
export async function given(m: Pick<Modules, "files">, platform: Platform, pattern: string, cwd: string): Promise<Given> {
	const own = process.platform;
	Object.defineProperty(process, "platform", { value: platform });
	try {
		const { entries } = await m.files({ resolveFd: async () => "/bin/echo" }).glob({ pattern, cwd, limit: 7 }, context(new AbortController().signal));
		const [, options, asked, start] = /^(.*) -- (\S+) (.*)$/s.exec(entries[0]!.path)!, flags = options!.split(" ");
		const after = (name: string) => flags.includes(name) ? flags[flags.indexOf(name) + 1] : undefined;
		return { flags, limit: after("--max-results"), depth: after("--max-depth"), pattern: asked!, start: start! };
	} finally { Object.defineProperty(process, "platform", { value: own }); }
}

const TREE = ["top.md", "sub/a.md", "sub/B.MD", "sub/deep/a.md", "sub/deep/b.md", "other/sub/e.md", "s/b/x.md", "br[1]/x.md", "q*r/q.md", "메모.md", "한글/메모.md", "한글/😀.md", "code/a.ts", "code/a.tsx", "code/a-b.ts", "code/a&b.ts", "code/a^b.ts"];
/** Runs `run` in a folder with `files`. Its name has a capital letter and Korean letters, which count as more than one byte. */
export async function inTree(run: (folder: string) => Promise<void>, name = "Work 폴더", files: readonly string[] = TREE): Promise<void> {
	const above = realpathSync(mkdtempSync(join(tmpdir(), "zgw-glob-exact-"))), folder = join(above, name);
	for (const file of files) { mkdirSync(dirname(join(folder, file)), { recursive: true }); writeFileSync(join(folder, file), ""); }
	try { await run(folder); } finally { rmSync(above, { recursive: true, force: true }); }
}
/** And in one whose name would be a pattern. A full path can't name that folder as it is. */
const inTrees = async (run: (folder: string) => Promise<void>) => { await inTree(run); await inTree(run, "Work [1]{x,y}"); };

/**
 * Those of `files` in `folder` that fd finds with these arguments. fd (Rust) matches the bytes of the full path: '(?-u:.){n}' at the start
 * is n bytes, and elsewhere '(?-u:' makes no difference for a name in UTF-8. An upper-case letter in the pattern makes the case count.
 */
export function found(args: Pick<Given, "depth" | "pattern" | "start">, folder: string, platform: Platform, files: readonly string[] = TREE): string[] {
	const [, skipped = "0", rest = ""] = /^\^(?:\(\?-u:\.\)\{(\d+)\})?(.*)$/su.exec(args.pattern)!, top = args.start.split("/").length;
	const test = new RegExp(`^${rest.replaceAll("(?-u:", "(?:")}`, /\p{Lu}/u.test(rest) ? "v" : "vi");
	return files.filter((file) => {
		const path = `${folder}/${file}`;
		return path.startsWith(`${args.start}/`) && path.split("/").length - top <= Number(args.depth ?? Infinity)
			&& test.test(Buffer.from(platform === "win32" ? path.replaceAll("/", "\\") : path).subarray(Number(skipped)).toString());
	});
}

export async function withoutFd<T>(run: () => Promise<T>): Promise<T> {
	const path = process.env.PATH;
	process.env.PATH = "";
	try { return await run(); } finally { process.env.PATH = path; }
}
/** What a search without fd finds, and how many folders it read. */
export async function walked(m: Pick<Modules, "files">, pattern: string, folder: string, cwd = folder): Promise<{ readonly files: readonly string[]; readonly read: number }> {
	const { signal } = new AbortController();
	let read = 0;
	// The search asks this before it reads a folder.
	Object.defineProperty(signal, "aborted", { get: () => { read++; return false; } });
	const { entries } = await withoutFd(() => m.files({}).glob({ pattern, cwd }, context(signal)));
	return { files: entries.map((entry) => entry.path.slice(folder.length + 1)).sort(), read };
}
export const sorted = (files: readonly string[]) => [...files].sort();

/** `<in>` is the folder of TREE, and each pattern is asked from its folder `other`. `walked`: the answer without fd where it is another one, as it always tells upper from lower case and lists folders. */
const BELOW: readonly (readonly [pattern: string, depth: string | undefined, files: readonly string[], walked?: readonly string[]])[] = [
	["<in>/sub/*.md", "1", ["sub/a.md", "sub/B.MD"], ["sub/a.md"]],
	["<in>/sub/a.md", "1", ["sub/a.md"]],
	["<in>/sub/", "1", ["sub/a.md", "sub/B.MD"], ["sub/a.md", "sub/B.MD", "sub/deep"]],
	["<in>/s*/*.md", "2", ["sub/a.md", "sub/B.MD"], ["sub/a.md"]],
	["<in>/s[!x]b/*.md", "2", ["sub/a.md", "sub/B.MD"], ["sub/a.md"]],
	["<in>/**.md", "1", ["top.md", "메모.md"]],
	["../sub/*.md", "1", ["sub/a.md", "sub/B.MD"], ["sub/a.md"]],
	["../{sub,other/sub}/?.md", "3", ["sub/a.md", "sub/B.MD", "other/sub/e.md"], ["sub/a.md", "other/sub/e.md"]],
	["<in>/한글/?.md", "1", ["한글/😀.md"]],
	["<in>/sub/**/a.md", undefined, ["sub/a.md", "sub/deep/a.md"]],
	["<in>/**/sub/*.MD", undefined, ["sub/B.MD"]],
	["<in>/sub/**", undefined, ["sub/a.md", "sub/B.MD", "sub/deep/a.md", "sub/deep/b.md"], ["sub/a.md", "sub/B.MD", "sub/deep", "sub/deep/a.md", "sub/deep/b.md"]],
];
const belowOf = (folder: string) => folder.includes("[") ? BELOW.filter(([pattern]) => pattern.startsWith("..")) : BELOW;

const LOWER = ["top.md", "sub/a.md", "sub/deep/a.md", "sub/deep/b.md", "other/sub/e.md", "s/b/x.md", "br[1]/x.md", "q*r/q.md", "메모.md", "한글/메모.md", "한글/😀.md"];
/** Asked from the folder of TREE. */
const ANYWHERE: readonly (readonly [pattern: string, files: readonly string[], walked?: readonly string[]])[] = [
	["메?.md", ["메모.md", "한글/메모.md"]],
	["[메]모.md", ["메모.md", "한글/메모.md"]],
	["[가-힣]모.md", ["메모.md", "한글/메모.md"]],
	["[!a]모.md", ["메모.md", "한글/메모.md"]],
	["[^메]모.md", []],
	["메???.md", []],
	["[😀].md", ["한글/😀.md"]],
	["한?/메?.md", ["한글/메모.md"]],
	["?.md", ["sub/B.MD", ...LOWER.filter((file) => /(?:^|\/).\.md$/u.test(file))], LOWER.filter((file) => /(?:^|\/).\.md$/u.test(file))],
	["*.ts{,x}", ["code/a.ts", "code/a.tsx", "code/a-b.ts", "code/a&b.ts", "code/a^b.ts"]],
	["{a,}.ts", ["code/a.ts"]],
	["*.md", ["sub/B.MD", ...LOWER], LOWER],
	["*.MD", ["sub/B.MD"]],
	["**/", TREE, []],
	["sub/*.md", ["sub/a.md", "sub/B.MD", "other/sub/e.md"], ["sub/a.md"]],
	["sub/**.md", ["sub/a.md", "sub/B.MD", "other/sub/e.md"], ["sub/a.md", "sub/deep/a.md", "sub/deep/b.md"]],
	["s[!x]b/*.md", ["sub/a.md", "sub/B.MD", "other/sub/e.md"], ["sub/a.md"]],
	["br[[]1]/*.md", ["br[1]/x.md"]],
	["a[]&-]b.ts", ["code/a-b.ts", "code/a&b.ts"]],
	["a[%-'-]b.ts", ["code/a-b.ts", "code/a&b.ts"]],
	["a[x^]b.ts", ["code/a^b.ts"]],
];
/** Except on Windows, '\' takes the next character as it is. */
const ESCAPED: typeof ANYWHERE = [["br\\[1\\]/*.md", ["br[1]/x.md"]], ["\\*.md", []], ["a\\^b.ts", ["code/a^b.ts"]], ["q\\**/q.md", ["q*r/q.md"]], ["q\\*/q.md", []]];

/** Fail without the patch. */
export const CHANGE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "bug 1016: a pattern with a full path or '..' finds with fd only what is right below its folder, and fd goes no deeper",
		run: (m) => inTrees(async (folder) => {
			for (const platform of PLATFORMS) for (const [pattern, depth, files] of belowOf(folder)) {
				const args = await given(m, platform, pattern.replace("<in>", folder), join(folder, "other"));
				deepStrictEqual([platform, pattern, args.flags.includes("--full-path"), args.depth, args.limit], [platform, pattern, true, depth, "7"]);
				deepStrictEqual([platform, pattern, sorted(found(args, folder, platform))], [platform, pattern, sorted(files)]);
			}
		}),
	},
	{
		name: "bug 1016: a search without fd finds the same files and reads no folder that the pattern can't reach",
		run: (m) => inTrees(async (folder) => {
			for (const [pattern, , files, own = files] of belowOf(folder)) deepStrictEqual([pattern, (await walked(m, pattern.replace("<in>", folder), folder, join(folder, "other"))).files], [pattern, sorted(own)]);
			if (folder.includes("[")) return;
			const reads = async (pattern: string) => (await walked(m, `${folder}/${pattern}`, folder)).read, one = await reads("s/b/*.md");
			deepStrictEqual([await reads("*.md"), await reads("*/*.md"), await reads("**/*.md")], [one, one + 7, one + 10]);
			deepStrictEqual((await walked(m, `${folder}/s{**,x}`, folder)).files.filter((file) => file.startsWith("other")), []);
		}),
	},
	{
		name: "bug 1016: a pattern at the top of a disk makes fd read that folder and not the disk",
		run: async (m) => {
			for (const [pattern, depth] of [["/*.md", "1"], ["/", "1"], ["/*/*.md", "2"], ["/**/*.md", undefined]] as const) {
				// On a Mac the folders it protects would make these arguments longer than a file name may be.
				const args = await given(m, "win32", pattern, tmpdir());
				deepStrictEqual([pattern, args.start, args.depth, args.pattern.slice(0, 11)], [pattern, "/", depth, "^(?-u:.){1}"]);
			}
		},
	},
	{
		name: "bug 1016: of the folders that macOS protects, the answer names only those where the pattern can find something",
		run: (m) => inTree(async (folder) => {
			const link = `${folder} link`, left = ["sub", "other/sub"];
			symlinkSync(folder, link);
			for (const [pattern, start, anchored, named] of [
				["*.md", folder, true, []], ["*/*.md", folder, true, ["sub"]], ["*/*/*.md", folder, true, left], ["**/*.md", folder, true, left], ["S*", folder, true, ["sub"]],
				["*.md", folder, false, left], ["*.md", link, true, left],
			] as const) {
				const { unsearched = [] } = await withoutFd(() => m.localGlob(pattern, start, undefined, new AbortController().signal, undefined, { paths: left.map((path) => join(folder, path)), caseInsensitive: false }, "walk", anchored));
				deepStrictEqual([pattern, start === link, unsearched.map((path) => path.slice(folder.length + 1))], [pattern, start === link, named]);
			}
		}),
	},
	{
		name: "bug 1013: '?' and '[...]' stand for one letter of any language, and an empty branch counts, with fd on every platform",
		run: (m) => inTrees(async (folder) => {
			for (const platform of PLATFORMS) for (const [pattern, files] of [...ANYWHERE, ...platform === "win32" ? [] : ESCAPED]) {
				const args = await given(m, platform, pattern, folder);
				deepStrictEqual([platform, pattern, args.flags.includes("--glob"), args.flags.includes("--full-path"), args.depth], [platform, pattern, false, true, undefined]);
				deepStrictEqual([platform, pattern, sorted(found(args, folder, platform))], [platform, pattern, sorted(files)]);
			}
		}),
	},
	{
		name: "bug 1013: a search without fd reads patterns the same way",
		run: (m) => inTree(async (folder) => {
			for (const [pattern, files, own = files] of [...ANYWHERE, ...ESCAPED]) deepStrictEqual([pattern, (await walked(m, pattern, folder)).files], [pattern, sorted(own)]);
		}),
	},
	{
		name: "bug 1013: a star still takes any byte, as a name on Linux need not be UTF-8",
		run: async (m) => {
			for (const platform of PLATFORMS) {
				const { pattern } = await given(m, platform, "a/**/*.md", tmpdir());
				// To fd, '.' and '[^...]' outside '(?-u:...)' stand for a letter in UTF-8 only.
				deepStrictEqual([platform, pattern.match(/\(\?-u:[^)]+\)\*/g)?.length, pattern.match(/(?<!\(\?-u:)(?:\.|\])\*/g)], [platform, 3, null]);
			}
		},
	},
];

export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "fd still lists hidden files, obeys .gitignore outside a repository, and stops at the limit",
		run: async (m) => {
			for (const pattern of ["*.md", "sub/*.md", join(tmpdir(), "*.md")]) {
				const { flags, limit } = await given(m, "darwin", pattern, tmpdir());
				deepStrictEqual([pattern, flags.includes("--hidden"), flags.includes("--no-require-git"), flags.includes("--no-ignore"), limit], [pattern, true, true, false, "7"]);
			}
		},
	},
	{
		name: "a pattern that fd can't read goes to it as it is, so the search ends with fd's error and not with no files",
		run: async (m) => {
			for (const pattern of ["[a", "[]", "{a,b", "a}.md", "a\\"]) {
				const args = await given(m, "darwin", pattern, tmpdir());
				deepStrictEqual([args.flags.includes("--glob"), args.pattern], [true, pattern]);
			}
		},
	},
	{
		name: "a folder that isn't there is an error",
		run: (m) => inTree(async (folder) => {
			for (const resolveFd of [undefined, async () => "/usr/bin/true"]) await rejects(m.files({ ...resolveFd && { resolveFd } }).glob({ pattern: `${folder}/none/*.md`, cwd: folder }, context(new AbortController().signal)), (error: Error) => { match(error.message, /ENOENT|no such file/i); return true; });
		}),
	},
	{
		name: "a search without fd stops at the limit and skips .git and node_modules",
		run: (m) => inTree(async (folder) => {
			for (const name of [".git", "node_modules"]) { mkdirSync(join(folder, name)); writeFileSync(join(folder, name, "x.md"), ""); }
			const ask = (limit: number) => withoutFd(() => m.files({}).glob({ pattern: "**/x.md", cwd: folder, limit }, context(new AbortController().signal)));
			const [all, one] = [await ask(7), await ask(1)];
			deepStrictEqual([all.entries.map((entry) => entry.path.slice(folder.length + 1)).sort(), all.truncated, one.entries.length, one.truncated], [["br[1]/x.md", "s/b/x.md"], false, 1, true]);
		}),
	},
	{
		name: "a caller that says nothing about the start of a pattern gets every depth",
		run: (m) => inTree(async (folder) => {
			const { entries } = await withoutFd(() => m.localGlob("a.md", folder, undefined, new AbortController().signal, undefined, { paths: [], caseInsensitive: false }));
			deepStrictEqual(entries.map((entry) => entry.path.slice(folder.length + 1)).sort(), ["sub/a.md", "sub/deep/a.md"]);
		}),
	},
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...CHANGE_GUARDS, ...KEPT_GUARDS];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+		const glob = fdStars(", lines: 1 },
	{ file: PATCH, anchor: "+		const syntax = ", lines: 11 },
	{ file: PATCH, anchor: "+		args.push(\"--full-path\");", lines: 3 },
	{ file: PATCH, anchor: "+const JAVASCRIPT", lines: 9 },
	{ file: PATCH, anchor: "+	return glob.replace(", lines: 2 },
	{ file: PATCH, anchor: "+	return glob.includes(", lines: 1 },
	{ file: PATCH, anchor: "+const literal = ", lines: 4 },
	{ file: PATCH, anchor: "+				source += slashFollows", lines: 8 },
	{ file: PATCH, anchor: "+			const not = ", lines: 25 },
	{ file: PATCH, anchor: "+		} else if (char === \"\\\\\") {", lines: 7 },
	{ file: PATCH, anchor: "+	return new RegExp(", lines: 1 },
	{ file: PATCH, anchor: "+	const matchBasename = ", lines: 2 },
	{ file: PATCH, anchor: "+			if (dirent.isDirectory()", lines: 1 },
	{ file: PATCH, anchor: "+	if (parts[0] ===", lines: 2 },
	{ file: PATCH, anchor: "+	anchored = false,", lines: 1 },
	{ file: PATCH, anchor: "+	if (anchored) pattern = ", lines: 1 },
	{ file: PATCH, anchor: "+		const unsearched = ", lines: 2 },
	{ file: PATCH, anchor: "+			let anchored = false;", lines: 1 },
	{ file: PATCH, anchor: "+					anchored = true;", lines: 1 },
];
const PARTS: Readonly<Record<string, string>> = { all: "run", run: "all", one: "slash", slash: "one" };
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	RELATIONAL_FLIP, NUMBER_SHIFT,
	{ name: "letters-for-bytes", pattern: /Buffer\.byteLength\((.+?\))\)/g, replace: (match) => `${match.slice("Buffer.byteLength(".length, -1)}.length` },
	{ name: "start-dropped", pattern: /\$\{start\}/g, replace: () => "" },
	{ name: "flag-swap", pattern: /"--(?:full-path|glob)"/g, replace: (match) => match.includes("glob") ? '"--full-path"' : '"--glob"' },
	{ name: "utf-8-only", pattern: /\(\?-u:/g, replace: () => "(?:" },
	{ name: "separator-forgotten", pattern: /\\x5c|\[\^\\x2f\]/g, replace: (match) => match.startsWith("[") ? "." : "" },
	{ name: "part-swap", pattern: /\$\{(?:all|one|slash)\}|(?:\+= |: )(?:all|one|run|slash);/g, replace: (match) => match.replace(/all|one|run|slash/, (part) => PARTS[part]!) },
	{ name: "escape-forgotten", pattern: /\/\\\\\.\|/g, replace: () => "/" },
	{ name: "signs-as-they-are", pattern: /"\\\\\$&"|!-\/:-@\[-`/g, replace: (match) => match.startsWith('"') ? '"$&"' : "" },
	{ name: "not-dropped", pattern: /\$\{not\}/g, replace: () => "" },
	{ name: "flag-v-dropped", pattern: /, "vi?"\)/g, replace: (match) => match.includes("i") ? ', "v")' : ")" },
	{ name: "stars-as-they-are", pattern: /fdStars\(pattern\)/g, replace: () => "pattern" },
	{ name: "star-is-no-end", pattern: /includes\("\*\*"\)/g, replace: () => 'includes("*")' },
	{ name: "depth-dropped", pattern: /\? reach\(pattern\)/g, replace: () => "? Number.POSITIVE_INFINITY" },
];
