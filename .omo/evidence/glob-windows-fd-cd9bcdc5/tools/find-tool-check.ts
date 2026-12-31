// Calls the engine's own find and glob tools. usage: bun tool-<engine>.js <phase> <folder> <expected.json> <out.json> [label]
//   fresh  no fd anywhere: four searches at once, as a model sends them, then what was downloaded
//   table  the 40 patterns of work d8ab33ce in three folders with both tools, compared with the answers of the same tools on a Mac
//   back   every relative pattern with a folder of the table written with \\, some with both, and patterns that use \\ to escape
//   more   hidden files, .gitignore, the limit, a folder that does not exist
//   wrong  the download answers with another file
//   busy   another fd is put in place and runs while the download is on its way
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createFindTool } from "@TREE@/packages/coding-agent/src/core/tools/find.ts";
import { createGlobTool } from "@TREE@/packages/coding-agent/src/core/tools/glob.ts";
import { getToolPath } from "@TREE@/packages/coding-agent/src/utils/tools-manager.ts";
import { getBinDir } from "@TREE@/packages/coding-agent/src/config.ts";

const [phase, folder, expectedFile, out, label = ""] = process.argv.slice(2);
const base = resolve(folder!), windows = process.platform === "win32", slashes = (path: string) => path.replaceAll("\\", "/");
const mask = (text: string) => slashes(text).replaceAll(slashes(getBinDir()), "<bin>").replaceAll(slashes(base), "<folder>");
const FILES = ["top.md", "top.txt", "sub/a.md", "sub/b.md", "sub/bb.md", "sub/b.txt", "sub/deep/c.md", "sub/deep/er/d.md", "other/a.md", "with space/one two.md", "한글 폴더/메모.md", "한글 폴더/안/글.txt",
	"Upper/File.MD", "br[1]/x.md", "a+b/z.md", "p(q)/w.md", ".hidden/h.md", "other/sub/e.md"];
const expected = JSON.parse(readFileSync(expectedFile!, "utf8")) as { roots: string[]; patterns: string[]; found: Record<string, Record<string, string[]>> };
const put = (root: string, files: readonly string[]) => { for (const file of files) { const path = join(base, root, ...file.split("/")); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, "x"); } };
type Tool = { execute(id: string, input: object): Promise<{ content: { text: string }[] }> };
const lines = async (tool: Tool, input: object): Promise<string[]> => {
	const text = (await tool.execute("x", input)).content[0]!.text;
	return text.startsWith("No files found") ? [] : text.split("\n").filter(Boolean).map((line) => line.replace(/\/$/, "").normalize("NFC")).sort();
};
const fd = () => { const path = getToolPath("fd"); return path === null ? "none" : `${mask(path)} ${Bun.spawnSync([path, "--version"], { windowsHide: true }).stdout.toString().trim()}`; };
const calls: string[] = [], real = globalThis.fetch;
let other: ReturnType<typeof Bun.spawn> | undefined;
const occupy = () => { const path = join(getBinDir(), "fd.exe"); mkdirSync(getBinDir(), { recursive: true }); copyFileSync(process.env.BUSY_FD!, path); other = Bun.spawn([path, "--hidden", "--no-ignore", "--threads", "1", "zzz-nothing", process.env.SystemRoot!], { stdout: "ignore", stderr: "ignore", windowsHide: true }); };
globalThis.fetch = (async (input: any, init: any) => { const url = String(input?.url ?? input); const answer = phase === "wrong" && !url.endsWith("/latest") ? new Response("another file") : await real(input, init); if (phase === "busy" && !url.endsWith("/latest")) occupy(); calls.push(`${answer.status} ${url.replace(/[?].*/, "")}`); return answer; }) as typeof fetch;
const binFiles = () => existsSync(getBinDir()) ? readdirSync(getBinDir()) : [];
console.log(`${phase} ${label} platform=${process.platform}/${process.arch} fd=${fd()}`);
let bad = 0;

if (phase === "fresh" || phase === "wrong" || phase === "busy") {
	put("plain", FILES);
	const cwd = join(base, "plain"), patterns = phase !== "fresh" ? ["**/*.md"] : ["*.md", "**/*.md", "sub/*.md", "sub/**/*.md"];
	const answers = await Promise.allSettled(patterns.map((pattern, index) => lines((index % 2 ? createGlobTool(cwd) : createFindTool(cwd)) as Tool, { pattern })));
	answers.forEach((answer, index) => console.log("  ", patterns[index], answer.status === "fulfilled" ? `${answer.value.length} files` : `ERROR ${mask(String(answer.reason?.message ?? answer.reason))}`));
	if (other !== undefined) { console.log("   the other fd still runs:", other.exitCode === null); other.kill(); await other.exited; }
	bad = answers.filter((answer, index) => answer.status === "rejected" || answer.value.length !== expected.found.plain![patterns[index]!]!.length).length;
	console.log("   network", calls.length ? calls.join(" | ") : "none");
	console.log("   bin", JSON.stringify(binFiles()), "fd now", fd());
	for (const name of binFiles().filter((file) => /^fd(\.exe)?$/.test(file))) console.log("   ", name, createHash("sha256").update(readFileSync(join(getBinDir(), name))).digest("hex"));
} else if (phase === "table") {
	for (const root of expected.roots) put(root, FILES);
	const rows: object[] = [];
	for (const root of expected.roots) for (const pattern of expected.patterns) for (const [name, make] of [["find", createFindTool], ["glob", createGlobTool]] as const) {
		const start = join(base, root), asked = pattern.replace("<ABSBACK>", start).replace("<ABS>", slashes(start));
		const want = expected.found[root]![windows && pattern === "sub\\*.md" ? "sub/*.md" : pattern]!;
		let got: string[]; try { got = await lines(make(start) as Tool, { pattern: asked }); } catch (error) { got = [`ERROR ${mask((error as Error).message)}`]; }
		const right = JSON.stringify(got) === JSON.stringify(want);
		rows.push({ root, pattern, tool: name, right, got });
		if (!right) { bad++; if (root === "plain" && name === "find") console.log("   WRONG", pattern, "want", want.length, "got", got.length, got[0]?.startsWith("ERROR") ? got[0] : ""); }
	}
	writeFileSync(out!, JSON.stringify({ label, platform: process.platform, fd: fd(), rows }));
	console.log(`   right ${rows.length - bad}/${rows.length}`);
} else if (phase === "back") {
	const rows: object[] = [], slashed = expected.patterns.filter((pattern) => pattern.includes("/") && !pattern.includes("\\") && !pattern.startsWith("<ABS>"));
	const both: [string, string][] = [["sub/**\\*.md", "sub/**/*.md"], ["sub\\**/*.md", "sub/**/*.md"], ["**\\sub/*.md", "**/sub/*.md"], ["한글 폴더\\*.md", "한글 폴더/*.md"]];
	for (const root of expected.roots) put(root, FILES);
	for (const root of expected.roots) for (const [pattern, same] of [...slashed.map((one) => [one.replaceAll("/", "\\"), one]), ...both, ["<ABS>\\sub\\**\\*.md", "<ABS>/sub/**/*.md"], ["<ABS>\\**\\*.md", "<ABS>/**/*.md"]] as [string, string][]) for (const [name, make] of [["find", createFindTool], ["glob", createGlobTool]] as const) {
		const start = join(base, root), tool = make(start) as Tool, got = await lines(tool, { pattern: pattern.replace("<ABS>", start) });
		const want = expected.found[root]![same] ?? await lines(tool, { pattern: same.replace("<ABS>", slashes(start)) }), right = JSON.stringify(got) === JSON.stringify(want);
		rows.push({ root, pattern, tool: name, right, got });
		if (!right) { bad++; if (root === "plain" && name === "find") console.log("   WRONG", pattern, "want", want.length, "got", got.length); }
	}
	console.log(`   right ${rows.length - bad}/${rows.length}`);
	put("escape", ["br[1]/x.md", "br/1/y.md", "br/z.md", "sub/a.md", "sub/b.md", "a.md", "x{1}.md", "x/{1}.md", "x[1].md"]);
	for (const pattern of ["br[[]1]/*.md", "br\\[1\\]/*.md", "br\\[1\\]\\*.md", "**/br\\[1\\]/*.md", "x\\[1\\].md", "x\\{1\\}.md", "a\\.md", "sub\\[ab].md", "sub\\{a,b}.md", "sub\\?.md", "sub\\[a"]) {
		let got: string; try { got = JSON.stringify(await lines(createFindTool(join(base, "escape")) as Tool, { pattern })); } catch (error) { got = `ERROR ${mask((error as Error).message).replaceAll("\n", " ").slice(0, 120)}`; }
		console.log("   escape", pattern, got);
	}
} else if (phase === "more") {
	const start = join(base, "more"); mkdirSync(join(start, ".git"), { recursive: true });
	put("more", ["keep/a.md", "keep/b.md", "keep/c.md", "skip/d.md", "keep/skip.md", ".dot/e.md", "keep/node_modules/f.md"]);
	writeFileSync(join(start, ".gitignore"), "skip/\nkeep/skip.md\n");
	const tool = createFindTool(start) as Tool, answers: Record<string, unknown> = {};
	answers["**/*.md"] = await lines(tool, { pattern: "**/*.md" });
	answers["keep/*.md"] = await lines(tool, { pattern: "keep/*.md" });
	answers["limit 2"] = (await tool.execute("x", { pattern: "**/*.md", limit: 2 })).content.map((part) => part.text.replace(/^.*\.md$/gm, "<file>"));
	try { await tool.execute("x", { pattern: "a/*.md", path: join(start, "none") }); answers.missing = "no error"; } catch (error) { answers.missing = mask((error as Error).message).slice(0, 160); }
	console.log("  ", JSON.stringify(answers));
}
rmSync(base, { recursive: true, force: true });
console.log(`${phase} ${label} bad=${bad}`);
process.exit(0);
