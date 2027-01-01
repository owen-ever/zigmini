// Calls the engine's own find, glob and grep tools with the fd and rg in the engine's bin folder. usage: bun entry-<engine>.js <phase> <empty folder> <expected.json of work cd9bcdc5> [label]
// Made from find-exact-check.ts of work 81d72c54. New: the answers since bug 1019, and the phases forms and grep.
//   table  the 40 patterns of work d8ab33ce in three folders with both tools
//   exact  patterns with a full path or '..' (bug 1016) and patterns with letters beyond ASCII or an empty branch (bug 1013), in three folders with both tools
//   walk   the patterns of `exact` through the search without fd
//   forms  names stored in one character for each letter (NFC) or in several (NFD), asked in both forms, and whether the paths that come back open (bug 1020)
//   grep   the content search with a glob has to read the files that the file search finds (bug 1021). Engine: SENPI_GREP_ENGINE, SENPI_GREP_NATIVE_PATH
//   kept   hidden files, .gitignore, the limit, a folder that isn't there, patterns fd can't read: only printed, to compare two engines
//   args   what the engine gives fd for patterns at the top of a disk. ARGS_PROGRAM stands in for fd and only writes its arguments to ARGS_FILE, so nothing is searched
//   speed  <empty folder> is a large folder instead, and is only read. SPEED_RUNS: searches for each pattern (5). SPEED_PATTERNS: the patterns, as a JSON list
//   grepspeed  the same for the content search with globs, for a word that no file has
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createFindTool } from "@TREE@/packages/coding-agent/src/core/tools/find.ts";
import { createGlobTool } from "@TREE@/packages/coding-agent/src/core/tools/glob.ts";
import { createGrepTool } from "@TREE@/packages/coding-agent/src/core/tools/grep/index.ts";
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
const withFolders = (files: readonly string[]) => [...new Set(files.flatMap((file) => file.split("/").map((_, at, all) => all.slice(0, at + 1).join("/"))))];
/** The answer of a relative pattern with a folder since bug 1019, by Bun's own glob. fd tells upper from lower case only if the pattern has a capital letter. */
function startsHere(pattern: string): string[] | undefined {
	const glob = windows ? pattern.replaceAll("\\", "/") : pattern, any = glob === glob.toLowerCase();
	if (!glob.includes("/") || glob.startsWith("**/") || glob.startsWith("<ABS") || glob.split("/").includes("..")) return undefined;
	const own = new Bun.Glob(glob.replace(/^(?:\.\/)+/, ""));
	return withFolders(TABLE_FILES).filter((file) => own.match(any ? file.toLowerCase() : file));
}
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
	{ pattern: "sub/*.md", want: ["sub/a.md"] },
	{ pattern: "**/sub/*.md", want: ["sub/a.md", "other/sub/e.md"] },
	{ pattern: "./sub/*.md", want: ["sub/a.md"] },
	{ pattern: "./*.md", want: ["top.md", "메모.md"] },
	{ pattern: "sub\\*.md", windows: true, want: ["sub/a.md"] },
	{ pattern: "other/a.md", want: [] },
	{ pattern: "deep/*.md", want: [] },
	{ pattern: "sub/**/*.md", want: ["sub/a.md", "sub/deep/a.md", "sub/deep/b.md"] },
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
			const want = startsHere(pattern) ?? (!root.includes("[") && (pattern === "<ABS>/sub/*.md" || pattern === "<ABSBACK>\\sub\\*.md") ? TABLE_BELOW : expected.found[root]![windows && pattern === "sub\\*.md" ? "sub/*.md" : pattern]!);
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
} else if (phase === "forms") {
	const one = (text: string) => text.normalize("NFC"), apart = (text: string) => text.normalize("NFD");
	const names = [one("nfc/메모.md"), apart("nfd/메모.md"), apart("nfd/각.md"), apart("nfd/Élan.md"), "nfd/a.md", apart("폴더/b.md"), "nfc/😀.md"], both = ["nfc/메모.md", "nfd/메모.md"];
	put("forms", names);
	const start = join(base, "forms"), stored = readdirSync(join(start, "nfd")).some((name) => name !== name.normalize("NFC"));
	console.log("   stored in several characters:", stored);
	for (const [asked, want] of [["메모.md", both], ["메?.md", both], ["메*.md", both], ["*모.md", both], ["[메]모.md", both], ["[가-힣]모.md", both], ["[!메]모.md", []], ["{메모,x}.md", both], ["nfd/메?.md", ["nfd/메모.md"]], ["**/메모.md", both],
		["?.md", ["nfd/각.md", "nfd/a.md", "폴더/b.md", "nfc/😀.md"]], ["??.md", both], ["????.md", ["nfd/Élan.md"]], ["각.md", ["nfd/각.md"]], ["가*.md", []], ["é*.md", ["nfd/Élan.md"]], ["폴더/*.md", ["폴더/b.md"]], ["*더/?.md", ["폴더/b.md"]], ["<ABS>/nfd/메모.md", ["nfd/메모.md"]], ["<ABS>/nfd/메?.md", ["nfd/메모.md"]]] as const)
		for (const pattern of new Set([one(asked), apart(asked)])) for (const [name, make] of TOOLS) {
			const text = await (make(start) as Tool).execute("x", { pattern: pattern.replace("<ABS>", slashes(start)) }).then((answer) => answer.content[0]!.text, (error: Error) => `ERROR ${mask(error.message)}`), paths = text.startsWith("No files") ? [] : text.split("\n").filter(Boolean);
			check(`${name} ${pattern === one(asked) ? "NFC" : "NFD"}`, asked, want, tidy(paths));
			check(`${name} opens`, asked, paths, paths.filter((path) => existsSync(join(start, path))).map((path) => path.normalize("NFC")).sort());
		}
} else if (phase === "grep") {
	const start = join(base, "Grep"), nfd = "nfd/메모.md".normalize("NFD"), engines: Record<string, number> = {};
	put("Grep", ["메모.md", nfd, "a.md", "B.MD", "src/a.ts", "src/a.tsx", "src/gen/g.ts", "pkg/src/d.ts", "pkg/src/gen/h.ts", "build/x.md", "pkg/build/y.md", "br[1]/z.md", "문서/한글.md", ".hid/h.md", "skip/s.md"]);
	mkdirSync(join(start, ".git"), { recursive: true });
	writeFileSync(join(start, ".gitignore"), "skip/\n");
	const grep = async (glob: unknown, path?: string) => { const { details } = await (createGrepTool(start) as never as { execute(id: string, input: object): Promise<{ details: { engine: string; fileMatches: { path: string }[] } }> }).execute("x", { pattern: "x", glob, mode: "files", ...path && { path } }); engines[details.engine] = (engines[details.engine] ?? 0) + 1; return tidy(details.fileMatches.map((file) => file.path)); };
	for (const [pattern, path] of [["메?.md"], ["[메]모.md"], ["메모.md"], ["메*.md"], ["메???.md"], ["*.md"], ["*.MD"], ["*.md{,x}"], ["?.md"], ["[!a]*.md"], ["*.ts"], ["*.[jt]s"], ["*.ts{,x}"], ["src/*.ts"], ["**/src/*.ts"], ["src/**/*.ts"], ["./*.md"], ["src/*.ts", "pkg"], ["*.ts", "pkg"], ["?.ts", "pkg"], ["문서/*.md"], ["br[[]1]/*.md"], ["<ABS>/src/*.ts"], ["{src,pkg}/**/*.ts"], ["**/메?.md"], ["skip/*.md"], [windows ? "src\\*.ts" : "br\\[1\\]/*.md"]] as [string, string?][]) {
		const asked = pattern.replace("<ABS>", slashes(start)), found = await ask(createFindTool(start) as Tool, { pattern: asked, ...path && { path } });
		const files = found.filter((file) => /\.\w+$/.test(file)).map((file) => path ? `${path}/${file}` : file).sort();
		check("grep and find", `${pattern} ${path ?? ""}`, files, await grep(asked, path));
	}
	const all = ["메모.md", "nfd/메모.md", "a.md", "B.MD", "build/x.md", "pkg/build/y.md", "br[1]/z.md", "문서/한글.md", ".hid/h.md"];
	for (const [glob, want, path] of [[["*.md", "!build"], all.filter((file) => !file.includes("build"))], [["!메?.md", "*.md"], all.filter((file) => !file.includes("메모"))], [["*.ts", "!src/gen"], ["src/a.ts", "pkg/src/d.ts", "pkg/src/gen/h.ts"]], [["*.ts", "!src/gen/**"], ["pkg/src/d.ts"], "pkg"], [["src/**/*.ts"], ["src/a.ts", "src/gen/g.ts"], "src"]] as [string[], string[], string?][])
		check("grep", JSON.stringify(glob), want, await grep(glob, path));
	console.log("   engines", JSON.stringify(engines));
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
	for (const pattern of process.env.SPEED_PATTERNS ? JSON.parse(process.env.SPEED_PATTERNS) as string[] : ["*.zzz", "**/*.zzz", "sub/*.zzz", "?.zzz", "*가.zzz", "**/?*.zzz", `${slashes(base)}/**/*.zzz`, `${slashes(base)}/*.zzz`]) {
		const times: number[] = [];
		for (let run = 0; run < Number(process.env.SPEED_RUNS ?? 5); run++) { const from = performance.now(); await ask(createFindTool(base) as Tool, { pattern }); times.push(performance.now() - from); }
		console.log("  ", pattern.replace(slashes(base), "<ABS>").padEnd(16), `middle of ${times.length}: ${Math.round(times.sort((a, b) => a - b)[times.length >> 1]!)} ms`);
	}
}
if (phase === "grepspeed") for (const glob of JSON.parse(process.env.SPEED_PATTERNS!) as string[]) {
	const times: number[] = [];
	let engine = "", files = 0;
	for (let run = 0; run < Number(process.env.SPEED_RUNS ?? 5); run++) {
		const from = performance.now(), { details } = await (createGrepTool(base) as never as { execute(id: string, input: object): Promise<{ details: { engine: string; scan: { filesTotal: number } } }> }).execute("x", { pattern: "zgwzz" + "needle", glob, mode: "files" });
		times.push(performance.now() - from); engine = details.engine; files = details.scan.filesTotal;
	}
	console.log("  ", glob.padEnd(16), `middle of ${times.length}: ${Math.round(times.sort((a, b) => a - b)[times.length >> 1]!)} ms, ${engine}, ${files} files`);
}
if (phase !== "speed" && phase !== "grepspeed") rmSync(base, { recursive: true, force: true });
if (asked) console.log(`RESULT ${phase} ${label} right ${asked - wrong}/${asked}`);
process.exit(0);
