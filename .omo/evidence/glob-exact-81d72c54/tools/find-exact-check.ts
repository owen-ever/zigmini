// Calls the engine's own find and glob tools with the fd in the engine's bin folder. usage: bun entry-<engine>.js <phase> <empty folder> <expected.json of work cd9bcdc5> [label]
//   table  the 40 patterns of work d8ab33ce in three folders with both tools
//   exact  patterns with a full path or '..' (bug 1016) and patterns with letters beyond ASCII or an empty branch (bug 1013), in three folders with both tools
//   walk   the patterns of `exact` through the search without fd
//   kept   hidden files, .gitignore, the limit, a folder that isn't there, patterns fd can't read: only printed, to compare two engines
//   args   what the engine gives fd for patterns at the top of a disk. ARGS_PROGRAM stands in for fd and only writes its arguments to ARGS_FILE, so nothing is searched
//   speed  <empty folder> is a large folder instead, and is only read. SPEED_RUNS: searches for each pattern (5)
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createFindTool } from "@TREE@/packages/coding-agent/src/core/tools/find.ts";
import { createGlobTool } from "@TREE@/packages/coding-agent/src/core/tools/glob.ts";
import { getToolPath } from "@TREE@/packages/coding-agent/src/utils/tools-manager.ts";
import { createLocalFileOps } from "@TREE@/packages/machine-ops/src/files/local-files.ts";

const [phase, folder, expectedFile, label = ""] = process.argv.slice(2);
const base = resolve(folder!), windows = process.platform === "win32", slashes = (path: string) => windows ? path.replaceAll("\\", "/") : path;
const put = (root: string, files: readonly string[]) => { for (const file of files) { const path = join(base, root, ...file.split("/")); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, "x"); } };
type Tool = { execute(id: string, input: object): Promise<{ content: { text: string }[] }> };
const TOOLS = [["find", createFindTool], ["glob", createGlobTool]] as const;
const tidy = (paths: readonly string[]) => paths.map((path) => path.replace(/\/$/, "").normalize("NFC")).sort();
const mask = (text: string) => slashes(text).replaceAll(slashes(base), "<folder>").split("\n")[0]!.slice(0, 160);
async function ask(tool: Tool, input: object): Promise<string[]> {
	try { const text = (await tool.execute("x", input)).content[0]!.text; return text.startsWith("No files found") ? [] : tidy(text.split("\n").filter(Boolean)); }
	catch (error) { return [`ERROR ${mask((error as Error).message)}`]; }
}
const fd = getToolPath("fd"), version = fd === null ? "none" : Bun.spawnSync([fd, "--version"], { windowsHide: true }).stdout.toString().trim();
let asked = 0, wrong = 0;
function check(where: string, pattern: string, want: readonly string[], got: readonly string[], quiet = false): void {
	asked++;
	if (JSON.stringify(tidy(want)) === JSON.stringify(got)) return;
	wrong++;
	if (!quiet) console.log(`   WRONG ${where} ${pattern} want ${want.length} got ${got.length}: ${got.join(" ").slice(0, 110)}`);
}

const TABLE_FILES = ["top.md", "top.txt", "sub/a.md", "sub/b.md", "sub/bb.md", "sub/b.txt", "sub/deep/c.md", "sub/deep/er/d.md", "other/a.md", "with space/one two.md", "한글 폴더/메모.md", "한글 폴더/안/글.txt",
	"Upper/File.MD", "br[1]/x.md", "a+b/z.md", "p(q)/w.md", ".hidden/h.md", "other/sub/e.md"];
/** The table's right answer. The answers in expected.json are those of the engine before, which bug 1016 made wrong here. In the folder r[1] they are empty: a full path can't name it as it is. */
const TABLE_BELOW = ["sub/a.md", "sub/b.md", "sub/bb.md"];

const FILES = ["top.md", "sub/a.md", "sub/deep/a.md", "sub/deep/b.md", "other/n.md", "other/sub/e.md", "s/b/x.md", "br[1]/x.md", "메모.md", "한글/메모.md", "한글/안/메일.md", "코드/a.ts", "코드/a.tsx", "코드/b.ts", "Cap/F.MD", ".hid/h.md"];
const MEMOS = ["메모.md", "한글/메모.md"];
/** `from` is the folder the search starts in. Without fd the case always counts and a relative pattern with a folder starts at the top: `walk` is that answer. */
const EXACT: readonly { pattern: string; from?: string; want: readonly string[]; walk?: readonly string[]; windows?: true }[] = [
	{ pattern: "<ABS>/sub/*.md", want: ["sub/a.md"] },
	{ pattern: "<ABS>/sub/a.md", want: ["sub/a.md"] },
	{ pattern: "<ABS>/s*/*.md", want: ["sub/a.md"] },
	{ pattern: "<ABS>/s[!x]b/*.md", want: ["sub/a.md"] },
	{ pattern: "<ABS>/*.md", want: ["top.md", "메모.md"] },
	{ pattern: "<ABS>/sub/", want: ["sub/a.md", "sub/deep"] },
	{ pattern: "<ABS>/{sub,other}/*.md", want: ["sub/a.md", "other/n.md"] },
	{ pattern: "<ABS>/Cap/*.md", want: ["Cap/F.MD"], walk: [] },
	{ pattern: "<ABS>/.hid/*.md", want: [".hid/h.md"] },
	{ pattern: "<ABS>/br[[]1]/*.md", want: ["br[1]/x.md"] },
	{ pattern: "<ABS>/한글/메?.md", want: ["한글/메모.md"] },
	{ pattern: "<ABS>/한글/**/메?.md", want: ["한글/메모.md", "한글/안/메일.md"] },
	{ pattern: "<ABS>/sub/**/*.md", want: ["sub/a.md", "sub/deep/a.md", "sub/deep/b.md"] },
	{ pattern: "<ABS>/**/sub/*.md", want: ["sub/a.md", "other/sub/e.md"] },
	{ pattern: "../sub/*.md", from: "other", want: ["../sub/a.md"] },
	{ pattern: "../s*/*.md", from: "other", want: ["../sub/a.md"] },
	{ pattern: "<ABS>\\sub\\*.md", windows: true, want: ["sub/a.md"] },
	{ pattern: "<ABS>\\s*\\*.md", windows: true, want: ["sub/a.md"] },
	{ pattern: "..\\sub\\*.md", windows: true, from: "other", want: ["../sub/a.md"] },
	{ pattern: "메?.md", want: [...MEMOS, "한글/안/메일.md"] },
	{ pattern: "[메]모.md", want: MEMOS },
	{ pattern: "[!a]모.md", want: MEMOS },
	{ pattern: "[가-힣]모.md", want: MEMOS },
	{ pattern: "메???.md", want: [] },
	{ pattern: "한?/메?.md", want: ["한글/메모.md"] },
	{ pattern: "**/메?.md", want: [...MEMOS, "한글/안/메일.md"] },
	{ pattern: "*.ts{,x}", want: ["코드/a.ts", "코드/a.tsx", "코드/b.ts"] },
	{ pattern: "{a,}.ts", want: ["코드/a.ts"] },
	{ pattern: "코드/*.ts{,x}", want: ["코드/a.ts", "코드/a.tsx", "코드/b.ts"] },
	{ pattern: "sub/*.md", want: ["sub/a.md", "other/sub/e.md"], walk: ["sub/a.md"] },
	{ pattern: "top.md", want: ["top.md"] },
	{ pattern: "a.*", want: ["sub/a.md", "sub/deep/a.md", "코드/a.ts", "코드/a.tsx"] },
];
const relative = (path: string, start: string) => { const from = slashes(start).split("/"), to = slashes(path).split("/"); while (from.length && from[0] === to[0]) { from.shift(); to.shift(); } return [...from.map(() => ".."), ...to].join("/"); };
const context = () => ({ scope: { id: "check" }, principal: { kind: "local-session", id: "check" }, signal: new AbortController().signal, policy: {}, limits: { readMaxBytes: 1, execStdoutMaxBytes: 0, execStderrMaxBytes: 0, execTimeoutDefaultMs: 1_000 } }) as never;

console.log(`${phase} ${label} ${process.platform}/${process.arch} ${version}`);
if (phase === "table") {
	const expected = JSON.parse(readFileSync(expectedFile!, "utf8")) as { roots: string[]; patterns: string[]; found: Record<string, Record<string, string[]>> };
	for (const root of expected.roots) {
		put(root, TABLE_FILES);
		const start = join(base, root);
		for (const pattern of expected.patterns) {
			const want = !root.includes("[") && (pattern === "<ABS>/sub/*.md" || pattern === "<ABSBACK>\\sub\\*.md") ? TABLE_BELOW : expected.found[root]![windows && pattern === "sub\\*.md" ? "sub/*.md" : pattern]!;
			// A '\' in a full path means nothing on a Mac.
			if (!windows && pattern.startsWith("<ABSBACK>")) continue;
			for (const [name, make] of TOOLS) check(`${root} ${name}`, pattern, want, await ask(make(start) as Tool, { pattern: pattern.replace("<ABSBACK>", start).replace("<ABS>", slashes(start)) }), root !== "plain" || name !== "find");
		}
	}
} else if (phase === "exact" || phase === "walk") {
	if (phase === "walk") process.env.PATH = "";
	for (const root of ["exact", "정확 Folder", "name [2]{x,y}"]) {
		put(root, FILES);
		for (const { pattern, from = "", want, walk = want, windows: only } of EXACT) {
			// A full path can't name the third folder as it is: '[2]{x,y}' would be a pattern.
			if ((only && !windows) || (root.includes("[") && pattern.startsWith("<ABS>"))) continue;
			const start = join(base, root, from), full = pattern.replace("<ABS>", pattern.includes("\\") ? join(base, root) : slashes(join(base, root)));
			if (phase === "walk") {
				const got = await createLocalFileOps({}).glob({ pattern: full, cwd: start }, context()).then((answer) => tidy(answer.entries.map((entry) => relative(entry.path, start))), (error: Error) => [`ERROR ${mask(error.message)}`]);
				check(root, pattern, walk, got, root !== "exact");
			} else for (const [name, make] of TOOLS) check(`${root} ${name}`, pattern, want, await ask(make(start) as Tool, { pattern: full }), root !== "exact" || name !== "find");
		}
	}
} else if (phase === "kept") {
	const start = join(base, "kept"), tool = createFindTool(start) as Tool;
	mkdirSync(join(start, ".git"), { recursive: true });
	put("kept", ["keep/a.md", "keep/b.md", "keep/c.md", "skip/d.md", "keep/skip.md", ".dot/e.md", "keep/node_modules/f.md", "keep/deep/g.md"]);
	writeFileSync(join(start, ".gitignore"), "skip/\nkeep/skip.md\n");
	for (const pattern of ["*.md", "**/*.md", "keep/*.md", "keep/**/*.md", `${slashes(start)}/**/*.md`, `${slashes(start)}/keep/**/*.md`, "[a", "{a,b", "a}.md", "keep/[a", "nothing.md"]) console.log("  ", pattern.replace(slashes(start), "<ABS>"), JSON.stringify(await ask(tool, { pattern })));
	for (const pattern of ["**/*.md", `${slashes(start)}/**/*.md`]) console.log("   limit 2", pattern.replace(slashes(start), "<ABS>"), JSON.stringify((await tool.execute("x", { pattern, limit: 2 })).content.map((part) => part.text.replace(/^.*\.md$/gm, "<file>"))));
	console.log("   no folder", JSON.stringify(await ask(tool, { pattern: "a/*.md", path: join(start, "none") })));
} else if (phase === "args") {
	const { ARGS_PROGRAM: program, ARGS_FILE: file } = process.env;
	if (!program || !file) throw new Error("ARGS_PROGRAM and ARGS_FILE are needed");
	mkdirSync(base, { recursive: true });
	for (const pattern of ["/*.md", "/", "/*/*.md", "/**/*.md", ...windows ? ["\\*.md", "C:\\*.md", "C:/*.md", "C:\\*\\*.md"] : []]) {
		rmSync(file, { force: true });
		await createLocalFileOps({ resolveFd: async () => program }).glob({ pattern, cwd: base }, context());
		const args = JSON.parse(readFileSync(file, "utf8")) as string[];
		console.log("  ", pattern.padEnd(10), "start", args.at(-1), " depth", args.includes("--max-depth") ? args[args.indexOf("--max-depth") + 1] : "no end", " pattern", args.at(-2));
	}
} else if (phase === "speed") {
	for (const pattern of ["*.zzz", "**/*.zzz", "sub/*.zzz", `${slashes(base)}/**/*.zzz`, `${slashes(base)}/*.zzz`]) {
		const times: number[] = [];
		for (let run = 0; run < Number(process.env.SPEED_RUNS ?? 5); run++) { const from = performance.now(); await ask(createFindTool(base) as Tool, { pattern }); times.push(performance.now() - from); }
		console.log("  ", pattern.replace(slashes(base), "<ABS>").padEnd(16), `middle of ${times.length}: ${Math.round(times.sort((a, b) => a - b)[times.length >> 1]!)} ms`);
	}
}
if (phase !== "speed") rmSync(base, { recursive: true, force: true });
if (asked) console.log(`RESULT ${phase} ${label} right ${asked - wrong}/${asked}`);
process.exit(0);
