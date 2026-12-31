import { deepStrictEqual, doesNotMatch, rejects } from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 1003, the glob-windows-fd patch. The engine's `find` and `glob` tools search with the program fd. For Windows the engine rewrote a
// pattern with a folder in it for the fd of that time, and fd 10.5.1 reads the rewritten pattern in another way: every such search
// found nothing and said so without an error. Each new installation got that fd, because the engine downloaded the newest one, unchecked.
export const PATCH = patchFile("senpi", "glob-windows-fd");
const GLOB = "packages/machine-ops/src/files/glob.ts";
const TOOL = "packages/coding-agent/src/core/tools/find.ts";
const TOOLS = "packages/coding-agent/src/utils/tools-manager.ts";

type LocalGlob = (pattern: string, start: string, limit: number | undefined, signal: AbortSignal, resolveFd: (() => Promise<string>) | undefined,
	dirs: { readonly paths: readonly string[]; readonly caseInsensitive: boolean }) => Promise<{ readonly entries: readonly { readonly path: string }[] }>;
type EnsureTool = (tool: "fd") => Promise<string | undefined>;
interface FindTool { execute(id: string, input: { readonly pattern: string }): Promise<unknown> }
export interface Modules {
	readonly glob: LocalGlob;
	readonly toRegExp: (glob: string) => RegExp;
	readonly tool: (cwd: string) => FindTool;
	/** The download code, with the SHA-256 of `archive` in the place of the pinned one. */
	readonly ensure: EnsureTool;
	/** An archive with a program named fd. */
	readonly archive: Uint8Array<ArrayBuffer>;
	/** The folder the engine puts fd in. */
	readonly bin: string;
}

const PINNED: Readonly<Record<string, readonly [name: string, sha256: string]>> = {
	"darwin/arm64": ["v10.5.2/fd-v10.5.2-aarch64-apple-darwin.tar.gz", "81bf98a16d3d7230e4a9123fcede243d71ea31a577113476ed43f1cdf4773162"],
	"darwin/x64": ["v10.3.0/fd-v10.3.0-x86_64-apple-darwin.tar.gz", "50d30f13fe3d5914b14c4fff5abcbd4d0cdab4b855970a6956f4f006c17117a3"],
	"linux/arm64": ["v10.5.2/fd-v10.5.2-aarch64-unknown-linux-musl.tar.gz", "63ea52cb31586e6d98efa2f06d73d542f16c7d0c4af0f07b579aaf9714cf907a"],
	"linux/x64": ["v10.5.2/fd-v10.5.2-x86_64-unknown-linux-musl.tar.gz", "7e2d07fa2b8807642aaec67b7e2972a9fbe4db26fcb340a7372392db42b26694"],
};
const [ASSET, SHA256] = PINNED[`${process.platform}/${process.arch}`]!;

async function withEnv<T>(values: Readonly<Record<string, string | undefined>>, run: () => Promise<T>): Promise<T> {
	const before = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
	const set = (entries: Readonly<Record<string, string | undefined>>) => {
		for (const [name, value] of Object.entries(entries)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
	};
	set(values);
	try { return await run(); } finally { set(before); }
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", "glob-windows-fd", options), agent = join(source.tree, "agent"), packed = join(source.tree, "packed");
	mkdirSync(packed);
	writeFileSync(join(packed, "fd"), "#!/bin/sh\n", { mode: 0o755 });
	const made = Bun.spawnSync(["tar", "czf", join(source.tree, "fd.tar.gz"), "-C", packed, "fd"]);
	if (made.exitCode !== 0) throw new Error(`glob_windows_fd_archive_failed:${made.stderr}`);
	const archive = new Uint8Array(readFileSync(join(source.tree, "fd.tar.gz"))), sha256 = createHash("sha256").update(archive).digest("hex");
	const own = { ...source, read: (path: string) => path === TOOLS ? source.read(path).replaceAll(SHA256, sha256) : source.read(path) };
	// The engine reads its folder when the module loads.
	return withEnv({ SENPI_CODING_AGENT_DIR: agent }, async () => {
		const placed = await importPlaced(source, [TOOL, GLOB]), download = await importPlaced(own, [TOOLS]);
		return {
			glob: placed[GLOB]!.localGlob as LocalGlob, toRegExp: placed[GLOB]!.globToRegExp as Modules["toRegExp"], tool: placed[TOOL]!.createFindTool as Modules["tool"],
			ensure: download[TOOLS]!.ensureTool as EnsureTool, archive, bin: join(agent, "bin"),
		};
	});
}

/** What the engine gives fd on `platform`. A program that notes its arguments stands in for fd. */
async function given(m: Modules, platform: NodeJS.Platform, pattern: string): Promise<{ readonly glob: boolean; readonly fullPath: boolean; readonly limit: string | undefined; readonly pattern: string }> {
	const folder = realpathSync(mkdtempSync(join(tmpdir(), "zgw-glob-windows-fd-"))), fd = join(folder, "fd"), own = process.platform;
	writeFileSync(fd, `#!/bin/sh\nprintf '%s\\n' "$@" > "${folder}/given"\n`, { mode: 0o755 });
	Object.defineProperty(process, "platform", { value: platform });
	try {
		await m.glob(pattern, folder, 7, new AbortController().signal, async () => fd, { paths: [], caseInsensitive: false });
		const args = readFileSync(join(folder, "given"), "utf8").split("\n");
		return { glob: args.includes("--glob"), fullPath: args.includes("--full-path"), limit: args[args.indexOf("--max-results") + 1], pattern: args[args.indexOf("--") + 1]! };
	} finally {
		Object.defineProperty(process, "platform", { value: own });
		rmSync(folder, { recursive: true, force: true });
	}
}

/** What the search without fd finds on `platform` among top.md, sub/a.md and sub/deep/c.md. */
async function walked(m: Modules, platform: NodeJS.Platform, pattern: string): Promise<string[]> {
	const folder = realpathSync(mkdtempSync(join(tmpdir(), "zgw-glob-windows-fd-"))), own = process.platform;
	mkdirSync(join(folder, "sub/deep"), { recursive: true });
	for (const file of ["top.md", "sub/a.md", "sub/deep/c.md"]) writeFileSync(join(folder, file), "");
	Object.defineProperty(process, "platform", { value: platform });
	try {
		const { entries } = await withEnv({ PATH: "" }, () => m.glob(pattern, folder, 7, new AbortController().signal, undefined, { paths: [], caseInsensitive: false }));
		return entries.map((entry) => entry.path.slice(folder.length + 1)).sort();
	} finally {
		Object.defineProperty(process, "platform", { value: own });
		rmSync(folder, { recursive: true, force: true });
	}
}

const FILES = ["top.md", "sub/a.md", "sub/bb.md", "sub/deep/c.md", "other/a.md", "other/sub/e.md", "br[1]/x.md", "a+b/z.md", "한글 폴더/메모.md", "Upper/File.MD"];
/**
 * The files below C:\work that fd finds with this regular expression. Inside `[...]`, fd (Rust) reads a bare `[`, `&&` or `~~` in another
 * way than JavaScript, so there must be none. fd tells upper case from lower case only when the pattern has an upper-case letter.
 */
function found(pattern: string): string[] {
	for (const [inside] of pattern.matchAll(/(?<=\[)(?:\\.|[^\]\\])+(?=\])/g)) doesNotMatch(inside.replace(/\\./g, ""), /[[&~]/);
	const test = new RegExp(pattern, /\p{Lu}/u.test(pattern) ? "" : "i");
	return FILES.filter((file) => test.test(`C:\\work\\${file.replaceAll("/", "\\")}`));
}
/** The answers fd gives on a Mac, measured with five versions of it by work d8ab33ce and with two for the patterns with `**` here. */
const ANSWERS: readonly (readonly [pattern: string, files: readonly string[]])[] = [
	["**/*.md", FILES],
	["sub/*.md", ["sub/a.md", "sub/bb.md", "other/sub/e.md"]],
	["sub/**/*.md", ["sub/a.md", "sub/bb.md", "sub/deep/c.md", "other/sub/e.md"]],
	["**/deep/**", ["sub/deep/c.md"]],
	["sub/**.md", ["sub/a.md", "sub/bb.md", "other/sub/e.md"]],
	["{sub/**,none}/c.md", ["sub/deep/c.md"]],
	["**/", FILES],
	["{sub,other}/*.md", ["sub/a.md", "sub/bb.md", "other/a.md", "other/sub/e.md"]],
	["sub/?.md", ["sub/a.md", "other/sub/e.md"]],
	["sub/[!a].md", ["other/sub/e.md"]],
	["**/br[[]1]/*.md", ["br[1]/x.md"]],
	["a+b/*.md", ["a+b/z.md"]],
	["한글 폴더/*.md", ["한글 폴더/메모.md"]],
	["upper/*.md", ["Upper/File.MD"]],
	["Upper/*.MD", ["Upper/File.MD"]],
	["SUB/*.md", []],
];

/** The engine's download with `m.archive` at every address, and the addresses it asked for. No fd is installed; `meanwhile` runs before an answer. */
async function downloading<T>(m: Modules, run: () => Promise<T>, meanwhile: () => void = () => {}): Promise<{ readonly answer: T; readonly asked: readonly string[] }> {
	const asked: string[] = [], own = globalThis.fetch;
	rmSync(m.bin, { recursive: true, force: true });
	globalThis.fetch = (async (input: unknown) => {
		asked.push(String(input));
		meanwhile();
		return String(input).endsWith("/latest") ? new Response(null, { status: 302, headers: { location: "https://github.com/sharkdp/fd/releases/tag/v99.0.0" } }) : new Response(m.archive);
	}) as typeof fetch;
	try {
		return { answer: await withEnv({ PATH: "/usr/bin:/bin", OMO_OFFLINE: undefined, SENPI_OFFLINE: undefined, PI_OFFLINE: undefined }, run), asked };
	} finally { globalThis.fetch = own; }
}

/** Fail without the patch. */
export const CHANGE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "bug 1003: on Windows fd gets a pattern with a folder as one regular expression, and it finds what fd finds on a Mac",
		run: async (m) => {
			for (const [pattern, files] of ANSWERS) {
				const args = await given(m, "win32", pattern);
				deepStrictEqual([pattern, args.glob, args.fullPath, args.limit], [pattern, false, true, "7"]);
				deepStrictEqual([pattern, found(args.pattern)], [pattern, files]);
			}
		},
	},
	{
		name: "bug 1003: on Windows a pattern with \\ goes to fd as the same pattern with /, and so do both in one pattern",
		run: async (m) => {
			for (const [pattern] of ANSWERS) deepStrictEqual(await given(m, "win32", pattern.replaceAll("/", "\\")), await given(m, "win32", pattern));
			for (const pattern of ["sub/**\\*.md", "sub\\**/*.md"]) deepStrictEqual([pattern, found((await given(m, "win32", pattern)).pattern)], [pattern, ["sub/a.md", "sub/bb.md", "sub/deep/c.md", "other/sub/e.md"]]);
		},
	},
	{
		name: "bug 1003: on Windows a search without fd takes \\ for / in a pattern, too",
		run: async (m) => deepStrictEqual(await walked(m, "win32", "sub\\*.md"), ["sub/a.md"]),
	},
	{
		name: "bug 1003: on Windows a pattern with an open bracket goes to fd as it is, so the search ends with fd's error and not with no files",
		run: async (m) => {
			for (const pattern of ["sub/[a", "sub/{a,b", "sub/a}.md"]) deepStrictEqual(await given(m, "win32", pattern), { glob: true, fullPath: true, limit: "7", pattern: `**/${pattern}` });
		},
	},
	{
		name: "bug 1003: fd comes from the pinned release, without a question for the newest one",
		run: async (m) => {
			const { answer, asked } = await downloading(m, () => m.ensure("fd"));
			deepStrictEqual(asked, [`https://github.com/sharkdp/fd/releases/download/${ASSET}`]);
			deepStrictEqual([answer, readdirSync(m.bin)], [join(m.bin, "fd"), ["fd"]]);
		},
	},
	{
		name: "bug 1003: searches that start together all get the fd that is in place first, also when it can't be replaced",
		run: async (m) => {
			// Windows refuses to replace a program that runs. A folder of that name can't be replaced by a file anywhere.
			const { answer } = await downloading(m, () => m.ensure("fd"), () => mkdirSync(join(m.bin, "fd", "in-use"), { recursive: true }));
			deepStrictEqual([answer, readdirSync(m.bin)], [join(m.bin, "fd"), ["fd"]]);
		},
	},
	{
		name: "bug 1003: an fd with another SHA-256 is not put in place, and the search says why",
		run: async (m) => {
			await downloading(m, () => rejects(m.tool(tmpdir()).execute("call-1", { pattern: "*.md" }), new RegExp(`fd-v[^ ]+ .*SHA-256.*${SHA256}`)));
			deepStrictEqual(existsSync(m.bin) ? readdirSync(m.bin) : [], []);
		},
	},
];

export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "elsewhere fd gets the pattern as a glob, and so it does on Windows for a pattern without a folder",
		run: async (m) => {
			for (const [platform, pattern, fullPath, expected] of [
				["darwin", "sub/*.md", true, "**/sub/*.md"], ["darwin", "**/*.md", true, "**/*.md"], ["darwin", "/work/*.md", true, "/work/*.md"],
				["darwin", "sub/**.md", true, "**/sub/**.md"], ["darwin", "*.md", false, "*.md"], ["win32", "*.md", false, "*.md"], ["darwin", "sub\\*.md", false, "sub\\*.md"], ["darwin", "sub/a\\*.md", true, "**/sub/a\\*.md"],
			] as const) deepStrictEqual(await given(m, platform, pattern), { glob: true, fullPath, limit: "7", pattern: expected });
		},
	},
	{
		name: "the search without fd reads patterns as before",
		run: async (m) => {
			deepStrictEqual([await walked(m, "darwin", "sub/*.md"), await walked(m, "darwin", "sub\\*.md"), await walked(m, "win32", "sub/*.md")], [["sub/a.md"], [], ["sub/a.md"]]);
			for (const [glob, path, matches] of [
				["src/**/*.ts", "src/a.ts", true], ["src/**/*.ts", "src/b/c/a.ts", true], ["src/*.ts", "src/b/a.ts", false], ["src/?.ts", "src//.ts", false], ["src/**", "src/b/a.ts", true], ["src/*.ts", "src\\a.ts", false], ["src/**.ts", "src/b/a.ts", true], ["a}", "a}", true],
				["{a,b}/x", "b/x", true], ["a,b", "a,b", true], ["[!a]x", "bx", true], ["[!a]x", "ax", false], ["[[&~\\]x", "[x", true], ["[[&~\\]x", "\\x", true], ["[[&~\\]x", "ax", false], ["a.b", "axb", false], ["[a", "[a", true],
			] as const) deepStrictEqual([glob, path, m.toRegExp(glob).test(path)], [glob, path, matches]);
		},
	},
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...CHANGE_GUARDS, ...KEPT_GUARDS];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+	if (process.platform === \"win32\") pattern", lines: 1 },
	{ file: PATCH, anchor: "+			fullPath && process.platform ===", lines: 3 },
	{ file: PATCH, anchor: "+	if (glob === \"**/\")", lines: 2 },
	{ file: PATCH, anchor: "+				closed = false;", lines: 1 },
	{ file: PATCH, anchor: "+			if (char === \"}\") closed", lines: 1 },
	{ file: PATCH, anchor: "+	return { source, closed:", lines: 1 },
	{ file: PATCH, anchor: "+const EITHER_SEPARATOR", lines: 1 },
	{ file: PATCH, anchor: "+				source += slashFollows ?", lines: 1 },
	{ file: PATCH, anchor: "+			} else source += ", lines: 3 },
	{ file: PATCH, anchor: "+					.replace(/[", lines: 1 },
	{ file: PATCH, anchor: "+	if (config.pinned && !pinned)", lines: 2 },
	{ file: PATCH, anchor: "+		if (pinned) {", lines: 3 },
	{ file: PATCH, anchor: "+				if (!existsSync(binaryPath)) throw error;", lines: 1 },
	{ file: PATCH, anchor: "+		if (status.type ===", lines: 1 },
	{ file: PATCH, anchor: "+	if (path === undefined)", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "one-separator", pattern: /\[(\^?)\\\\\/\]/g, replace: (match) => match.replace("\\\\", "") },
	{ name: "class-unescaped", pattern: /\[&~\]/g, replace: () => "]" },
	{ name: "part-swap", pattern: /\$\{(?:one|none)\}|\+= (?:one|none);/g, replace: (match) => match.includes("none") ? match.replace("none", "one") : match.replace("one", "none") },
	{ name: "glob-flag-dropped", pattern: /"--glob"/g, replace: () => '"--full-path"' },
	{ name: "stars-as-they-are", pattern: /globSource\(fdStars\(effectivePattern\)/g, replace: () => "globSource((effectivePattern)" },
	{ name: "star-kept", pattern: /\? "\*" : stars/g, replace: () => '? stars : "*"' },
	{ name: "newest-release", pattern: /pinned\?\.version/g, replace: () => "undefined" },
	{ name: "reason-dropped", pattern: /reason = status\.message/g, replace: () => "void status" },
];
