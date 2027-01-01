import { deepStrictEqual, rejects } from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { inTree, sorted } from "./glob-exact.guards.ts";

// Bug 1021, the grep-globs patch. The content search gave its globs to the native engine or to ripgrep. Both count bytes, so '메?.md' left '메모.md'
// out, and '*.md{,x}' every '.md'. The native engine also read 'src/*.ts' from the working folder when another one was searched. Now the globs
// mean what they mean to the file search: when the native engine can't tell that, it gets wider ones, and the tool leaves out what they don't name.
export const PATCH = patchFile("senpi", "grep-globs");
const TOOL = "packages/coding-agent/src/core/tools/grep/index.ts", RG = "packages/coding-agent/src/core/tools/grep/rg-engine.ts";

interface Details { readonly engine: string; readonly fileMatches: readonly { readonly path: string }[]; readonly nextSkip: number | null; readonly scan: { readonly counts: { readonly files: number } } }
interface Input { readonly pattern: string; readonly glob?: string | readonly string[]; readonly path?: string | readonly string[]; readonly mode?: string; readonly limit?: number }
interface Asked { readonly glob?: readonly string[]; readonly maxCount?: number; readonly paths: readonly string[] }
interface Result { readonly fileCounts: readonly { readonly path: string }[] }
export interface Modules {
	/** The folder of the program in the place of the native engine. */
	readonly bin: string;
	readonly tool: (cwd: string) => { execute(id: string, input: Input): Promise<{ readonly details: Details }> };
	readonly rg: () => { search(request: object): Promise<Result> };
}
declare global { var zgwNativeAsked: Asked[] | undefined }

/** In the place of ripgrep: lists every file, whatever it is asked to leave out, and finds the word in every file it is given. It writes what it was asked into the file ZGW_RG_ASKED. */
const RIPGREP = `#!/bin/sh
case " $* " in
*" --files "*)
	for last; do :; done
	printf '%s\\n' "$@" > "\${ZGW_RG_ASKED:-/dev/null}"
	exec /usr/bin/find "$last" -type f -print0 ;;
esac
for file; do case "$file" in /dev/fd/*) printf '{"type":"begin","data":{"path":{"text":"%s"}}}\\n' "$file"; printf '{"type":"match","data":{"path":{"text":"%s"},"lines":{"text":"needle\\\\n"},"line_number":1,"absolute_offset":0,"submatches":[{"match":{"text":"needle"},"start":0,"end":6}]}}\\n' "$file" ;; esac; done
`;
/** In the place of the native engine: writes down what it was asked, and finds the word in every file whatever the globs are, up to the limit. */
const NATIVE = `const { readdirSync, statSync } = require("node:fs"), { join, relative } = require("node:path");
const files = (path) => statSync(path).isDirectory() ? readdirSync(path).flatMap((name) => files(join(path, name))) : [path];
const grep = async ({ glob, maxCount, mode, paths, cwd }) => {
	(globalThis.zgwNativeAsked ??= []).push({ glob, maxCount, paths: paths.map((path) => relative(cwd, path)) });
	const found = paths.flatMap(files).map((path) => relative(cwd, path)).sort().slice(0, maxCount);
	return { matches: mode === "content" ? found.map((path) => ({ path, line: 1, text: "needle", isContext: false, truncated: false })) : [], fileCounts: found.map((path) => ({ path, count: null, limitReached: false })),
		counts: { matches: null, files: found.length, exact: true }, filesSearched: found.length, filesTotal: found.length, resumeAfter: null, limitReached: false, perFileLimitReached: false, skippedBinary: 0,
		missingPaths: [], warnings: [], timedOut: false, elapsedMs: 0, effectivePattern: "", patternKind: "regex", regexEngine: "rust" };
};
module.exports = { __senpiGrepAbi2: () => "2", grep, grepGuarded: grep };
`;

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", "grep-globs", options), agent = join(source.tree, "agent"), bin = join(agent, "bin");
	mkdirSync(bin, { recursive: true });
	writeFileSync(join(bin, "rg"), RIPGREP, { mode: 0o755 });
	writeFileSync(join(bin, "native.cjs"), NATIVE);
	// The engine keeps its programs in the agent folder, and reads where that is when it is imported. The test loads two engines at the same time,
	// and either folder will do, so it stays set: put back, it could be gone before the other engine reads it.
	process.env.SENPI_CODING_AGENT_DIR = agent;
	const placed = await importPlaced(source, [TOOL, RG]);
	return { bin, tool: placed[TOOL]!.createGrepTool as Modules["tool"], rg: placed[RG]!.createRgEngine as Modules["rg"] };
}

const apart = (text: string) => text.normalize("NFD");
const TREE = ["메모.md", apart("nfd/메모.md"), "a.md", "B.MD", "src/a.ts", "src/a.tsx", "src/gen/g.ts", "pkg/src/d.ts", "pkg/src/gen/h.ts", "build/x.md", "pkg/build/y.md", "br[1]/z.md", "문서/한글.md", "#c.md", "é.txt".normalize("NFC")];
const MD = TREE.filter((file) => /\.md$/i.test(file)), TS = TREE.filter((file) => file.endsWith(".ts"));
const inSources = (run: (folder: string) => Promise<void>) => inTree(run, "build/App", TREE);

/** Searches with the tool as it is installed: with the native engine, and ripgrep beside it. */
async function grep(m: Modules, folder: string, input: Omit<Input, "pattern">): Promise<{ readonly details: Details; readonly native: readonly Asked[] }> {
	const before = { native: process.env.SENPI_GREP_NATIVE_PATH, engine: process.env.SENPI_GREP_ENGINE };
	process.env.SENPI_GREP_NATIVE_PATH = join(m.bin, "native.cjs");
	delete process.env.SENPI_GREP_ENGINE;
	globalThis.zgwNativeAsked = [];
	try {
		const { details } = await m.tool(folder).execute("call-1", { pattern: "needle", ...input });
		return { details, native: globalThis.zgwNativeAsked };
	} finally {
		if (before.native === undefined) delete process.env.SENPI_GREP_NATIVE_PATH; else process.env.SENPI_GREP_NATIVE_PATH = before.native;
		if (before.engine !== undefined) process.env.SENPI_GREP_ENGINE = before.engine;
	}
}
/** The files that the ripgrep engine alone searches. */
const chosen = async (m: Modules, folder: string, glob: readonly string[], path = "") => sorted((await m.rg().search({ pattern: "needle", paths: [join(folder, path)], cwd: folder, glob, mode: "files" })).fileCounts.map((file) => file.path));

/** `<in>` is the folder of TREE. The native engine can't tell these. */
const OWN: readonly (readonly [glob: string | readonly string[], files: readonly string[], path?: string])[] = [
	["메?.md", ["메모.md", apart("nfd/메모.md")]],
	[apart("메?.md"), ["메모.md", apart("nfd/메모.md")]],
	["[메]모.md", ["메모.md", apart("nfd/메모.md")]],
	["메모.md", ["메모.md", apart("nfd/메모.md")]],
	// In separate characters it begins with a plain 'e', and the name that is stored does not.
	[apart("é.txt"), ["é.txt".normalize("NFC")]],
	["*.md{,x}", MD],
	["{src,x}/a.ts{x,}", ["src/a.ts", "src/a.tsx"]],
	["[!a]*.md", MD.filter((file) => file !== "a.md")],
	["?.md", MD.filter((file) => /(?:^|\/).\.md$/i.test(file))],
	["./*.md", ["메모.md", "a.md", "B.MD", "#c.md"]],
	["문서/*.md", ["문서/한글.md"]],
	["br\\[1\\]/*.md", ["br[1]/z.md"]],
	["<in>/src/*.ts", ["src/a.ts"]],
	["<in>/*.MD", ["B.MD"]],
	["<in>/b.md", ["B.MD"]],
	[["*.md", "!메?.md"], MD.filter((file) => !file.normalize().endsWith("메모.md"))],
	[["!문서", "*.md"], MD.filter((file) => !file.startsWith("문서"))],
	[["*.md", "!<in>/build"], MD.filter((file) => !file.startsWith("build/"))],
	["?.ts", ["pkg/src/d.ts", "pkg/src/gen/h.ts"], "pkg"],
];
/** These it reads the same way, when they are written for it. `native`: how. */
const SHARED: readonly (readonly [glob: string | readonly string[], files: readonly string[], native: readonly string[], path?: string])[] = [
	["*.md", MD, ["*.[mM][dD]"]],
	["*.MD", ["B.MD"], ["*.MD"]],
	["*.[jt]s", TS, ["*.[jJtT][sS]"]],
	["[a-c].ts", ["src/a.ts"], ["[a-cA-C].[tT][sS]"]],
	["src/*.ts", ["src/a.ts"], ["[sS][rR][cC]/*.[tT][sS]"]],
	["src/", ["src/a.ts", "src/a.tsx", "src/gen/g.ts"], ["[sS][rR][cC]/**"]],
	["src/*.ts", ["pkg/src/d.ts"], ["[sS][rR][cC]/*.[tT][sS]", "pkg/[sS][rR][cC]/*.[tT][sS]"], "pkg"],
	["pkg/src/*.ts", ["pkg/src/d.ts"], ["[pP][kK][gG]/[sS][rR][cC]/*.[tT][sS]", "pkg/[pP][kK][gG]/[sS][rR][cC]/*.[tT][sS]"], "pkg"],
	["**/src/*.TS", [], ["**/src/*.TS"], "pkg"],
	["Z/*", [], ["Z/*", "br[[]1[]]/Z/*"], "br[1]"],
	[["*.ts", "!src/gen"], ["src/a.ts", "pkg/src/d.ts", "pkg/src/gen/h.ts"], ["*.[tT][sS]", "!src/gen"]],
	[["*.ts", "!src/gen/**"], ["pkg/src/d.ts"], ["*.[tT][sS]", "!src/gen/**", "!pkg/src/gen/**"], "pkg"],
	[["!build", "*.md"], MD.filter((file) => !file.includes("build/")), ["*.[mM][dD]", "!build"]],
	[["!*.md"], TREE.filter((file) => !file.endsWith(".md")), ["!*.md"]],
	[["*.md", "*.ts"], [...MD, ...TS], ["*.[mM][dD]", "*.[tT][sS]"]],
	[["!build", "!*.ts*"], TREE.filter((file) => !/build\/|\.ts/.test(file)), ["!build", "!*.ts*"]],
	// The searched folder itself is no hidden file.
	[["*.md", "!.*"], MD, ["*.[mM][dD]", "!.*"]],
];
const listed = (glob: string | readonly string[], folder: string) => (typeof glob === "string" ? [glob] : glob).map((text) => text.replace("<in>", folder));

/** Fail without the patch. */
export const CHANGE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "bug 1021: a content search reads the files that the file search finds; the native engine is asked for more when it can't tell them, and without a limit",
		run: (m) => inSources(async (folder) => {
			for (const [glob, files, path] of OWN) {
				const { details, native } = await grep(m, folder, { glob: listed(glob, folder), mode: "files", ...path && { path } });
				deepStrictEqual([glob, details.engine, sorted(details.fileMatches.map((file) => file.path)), details.scan.counts.files], [glob, "native", sorted(files), files.length]);
				const [{ glob: asked = ["**"], maxCount }] = native as [Asked];
				const wanted = asked.filter((text) => !text.startsWith("!")).map((text) => new Bun.Glob(text.includes("/") ? text : `**/${text}`));
				deepStrictEqual([glob, maxCount, files.filter((file) => wanted.length > 0 && !wanted.some((one) => one.match(file)))], [glob, undefined, []]);
			}
		}),
	},
	{
		name: "the native engine is asked only for names that can fit, and for every file when the glob's last part says nothing",
		run: (m) => inSources(async (folder) => {
			for (const [glob, expected] of [["메?.md", ["*.[mM][dD]"]], ["src/[!x]/{a,b{c,}}.ts", ["*.[tT][sS]"]], ["./*.md", ["*.[mM][dD]"]], ["문서/**", undefined], ["{문서/x,y}.md", undefined], [["문서/**", "*.ts"], undefined], [["메.md", "!build", "!메"], ["*.[mM][dD]", "!build"]]] as const)
				deepStrictEqual([glob, (await grep(m, folder, { glob, mode: "files" })).native.map((asked) => asked.glob)], [glob, [expected]]);
			// A glob with this folder in front would leave its files out.
			mkdirSync(join(folder, "!odd/src"), { recursive: true });
			for (const file of ["src/o.ts", "p.ts"]) writeFileSync(join(folder, "!odd", file), "");
			const { details, native } = await grep(m, folder, { glob: "src/*.ts", path: "!odd", mode: "files" });
			deepStrictEqual([details.fileMatches.map((file) => file.path), native.map((asked) => asked.glob)], [["!odd/src/o.ts"], [undefined]]);
		}),
	},
	{
		name: "a glob that the native engine reads the same way goes to it with the limit, for upper and lower case and from the folder that is searched",
		run: (m) => inSources(async (folder) => {
			for (const [glob, , expected, path] of SHARED) {
				const { details, native } = await grep(m, folder, { glob: listed(glob, folder), mode: "files", ...path && { path } });
				deepStrictEqual([glob, details.engine, native], [glob, "native", [{ glob: expected, maxCount: 21, paths: [path ?? ""] }]]);
			}
		}),
	},
	{
		name: "without the native engine every glob chooses the same files, and ripgrep gets only what spares it whole folders",
		run: (m) => inSources(async (folder) => {
			for (const [glob, files, , path] of SHARED) deepStrictEqual([glob, await chosen(m, folder, listed(glob, folder), path)], [glob, sorted(files)]);
			for (const [glob, files, path] of OWN) deepStrictEqual([glob, await chosen(m, folder, listed(glob, folder), path)], [glob, sorted(files)]);
			process.env.ZGW_RG_ASKED = `${folder}.asked`;
			try { await chosen(m, folder, ["*.md", "!build", "!**/gen/**", "!gen/", "!/src", "!./src", "!메?", "!a?", "!a[b]"]); } finally { delete process.env.ZGW_RG_ASKED; }
			const args = readFileSync(`${folder}.asked`, "utf8").trimEnd().split("\n");
			deepStrictEqual(args.filter((_, index) => args[index - 1] === "-g"), ["!build", "!**/gen/**", "!.git"]);
		}),
	},
	{
		name: "the matches of a file that a glob chose from the searched folder are read, and the next page is told",
		run: (m) => inSources(async (folder) => {
			const { details, native } = await grep(m, folder, { glob: "?.ts", path: ["pkg/src/gen", "pkg"], limit: 1 });
			deepStrictEqual([details.fileMatches.map((file) => file.path), details.nextSkip, native.at(-1)!.paths, native.at(-1)!.glob], [["pkg/src/d.ts"], 1, ["pkg/src/d.ts"], undefined]);
			// Seen from pkg/src/gen, pkg/src/d.ts is '../d.ts', which is no place for a glob to start at.
			deepStrictEqual((await grep(m, folder, { glob: "[!x]*/d.ts", path: ["pkg/src/gen", "pkg/src"], mode: "files" })).details.fileMatches, []);
		}),
	},
	{
		name: "a glob with an open bracket is an error without the native engine, too",
		run: (m) => inSources(async (folder) => { for (const glob of ["[a", "{a,b", "!a}", "a\\"]) await rejects(chosen(m, folder, [glob]), { code: "INVALID_GLOB" }, glob); }),
	},
];

export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a glob with an open bracket goes to the native engine as it is, and a search without a glob gives it none",
		run: (m) => inSources(async (folder) => {
			deepStrictEqual((await grep(m, folder, { glob: "[a", mode: "files" })).native.map((asked) => asked.glob), [["[a"]]);
			deepStrictEqual((await grep(m, folder, { mode: "files" })).native.map((asked) => asked.glob), [undefined]);
			deepStrictEqual(await chosen(m, folder, []), sorted(TREE));
		}),
	},
	{
		name: "a file that is named itself is searched whatever the globs are",
		run: (m) => inSources(async (folder) => {
			rmSync(join(folder, "a.md"));
			deepStrictEqual(await chosen(m, folder, ["*.ts"], "B.MD"), ["B.MD"]);
		}),
	},
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...CHANGE_GUARDS, ...KEPT_GUARDS];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+				const exact = engine.name", lines: 1 },
	{ file: PATCH, anchor: "+						maxCount: exact", lines: 1 },
	{ file: PATCH, anchor: "+				if (!exact) {", lines: 14 },
	{ file: PATCH, anchor: "+				selected = preselection", lines: 2 },
	{ file: PATCH, anchor: "+						glob: singleFile", lines: 1 },
	{ file: PATCH, anchor: "+				{ ...request, cwd, paths, glob:", lines: 1 },
	{ file: PATCH, anchor: "+	for (const glob of request.glob ?? [])", lines: 1 },
	{ file: PATCH, anchor: "+			if (!root.file && named", lines: 1 },
	{ file: PATCH, anchor: "+	return read.glob.endsWith(", lines: 1 },
	{ file: PATCH, anchor: "+		if (!globSource(glob, JAVASCRIPT).closed)", lines: 2 },
	{ file: PATCH, anchor: "+		const full = path.isAbsolute(glob)", lines: 5 },
	{ file: PATCH, anchor: "+	const wanted = ", lines: 2 },
	{ file: PATCH, anchor: "+		return parent === place", lines: 1 },
	{ file: PATCH, anchor: "+			const inside = ", lines: 2 },
	{ file: PATCH, anchor: "+		return wanted.length === 0", lines: 1 },
	{ file: PATCH, anchor: "+			{ glob, anchored } = contentGlob(pattern.slice(not", lines: 1 },
	{ file: PATCH, anchor: "+		if (/[^ -~]|", lines: 15 },
	{ file: PATCH, anchor: "+	if (wanted.some((glob) => glob.startsWith", lines: 2 },
	{ file: PATCH, anchor: "+	let name = glob.normalize()", lines: 5 },
	{ file: PATCH, anchor: "+	glob.replace(/", lines: 5 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "limit-kept", pattern: /maxCount: exact \?/g, replace: () => "maxCount: true ?" },
	{ name: "place-above-taken", pattern: /\.filter\(\(place\) => .*\.test\(place\)\)/g, replace: () => "" },
	{ name: "case-dropped", pattern: /flags \?\? caseOf\(own\)/g, replace: () => '"v"' },
	{ name: "exclusion-case", pattern: /, "v"\)\);/g, replace: () => "));" },
	{ name: "every-to-some", pattern: /\.some\(/g, replace: () => ".every(" },
	{ name: "parents-forgotten", pattern: /\.flatMap\(above\)/g, replace: () => "" },
	{ name: "one-place-only", pattern: /full \? paths : from/g, replace: () => "from" },
	{ name: "range-once", pattern: /\(\?:-\[a-z\]\)\?/g, replace: () => "" },
	{ name: "syntax-forgotten", pattern: /\[\?\\\\\]\||\|\\\[\[!\^\\\]\]|\|\[\{,\]\[,\}\]/g, replace: () => "" },
	{ name: "folder-as-pattern", pattern: /\.replace\(\/\[\*\?.*?"\[\$&\]"\)/g, replace: () => "" },
	{ name: "wider-dropped", pattern: /wanted\.push\(wider\)|wanted\.push\(\.\.\.places\)|unwanted\.push\(.*?\)\)/g, replace: () => "void 0" },
	{ name: "every-file-forgotten", pattern: /every \?/g, replace: () => "false ?" },
	{ name: "forms-apart", pattern: /\.normalize\(\)\.slice/g, replace: () => ".slice" },
	{ name: "inner-braces-only", pattern: /while \(/g, replace: () => "if (" },
];
