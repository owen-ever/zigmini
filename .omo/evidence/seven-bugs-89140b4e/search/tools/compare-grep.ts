// Asks the content search for random globs, and the file search for the same patterns. Both have to come to the same files (bug 1021).
// usage: SENPI_GREP_ENGINE=<auto|rg> SENPI_GREP_NATIVE_PATH=<senpi_grep.node> bun compare-grep.ts <tree> <empty folder> <seed> <count>
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
const [tree, base, seedText, countText] = process.argv.slice(2) as [string, string, string, string];
const { createGrepTool } = await import(join(tree, "packages/coding-agent/src/core/tools/grep/index.ts")), { createFindTool } = await import(join(tree, "packages/coding-agent/src/core/tools/find.ts"));
const FILES = ["a.md", "b.md", "ab.md", "A.MD", "top.ts", "sub/a.md", "sub/b.md", "sub/ab.ts", "sub/deep/a.md", "sub/deep/er/b.md", "other/a.md", "other/sub/a.md", "other/sub/deep/b.ts", "s/b/a.md", "a/b.md", ".hid/a.md", "a-b.md", "a&b/c.md", "br[1]/a.md", "x{1}.md", "st*r.md",
	"메모.md", "가/메모.md", "é.md", "한글/é가.ts", "a/메.md", ...["나/메모.md", "나/Élan.md", "sub/각.md", "나/é.ts"].map((file) => file.normalize("NFD"))];
rmSync(base, { recursive: true, force: true });
for (const file of FILES) { mkdirSync(dirname(join(base, file)), { recursive: true }); writeFileSync(join(base, file), "needle\n"); }
let seed = Number(seedText);
const random = (n: number) => { seed = (Math.imul(seed, 1_103_515_245) + 12_345) & 0x7fffffff; return (seed >>> 8) % n; };
const safe = (char: string) => "*?[]{}".includes(char) ? `\\${char}` : char;
const loose = (char: string) => [char, "?", "*", `[${char}]`, "[!z]", `[${char}-${char}]`, `{${safe(char)},zz}`, `{zz,${safe(char)}b}`, `{,${safe(char)}}`][random(9)]!;
const fromFile = () => FILES[random(FILES.length)]!.split("/").map((part) => random(7) === 0 ? "**" : [...part].map((char) => random(3) === 0 && /[\p{L}.]/u.test(char) ? loose(char) : safe(char)).join("")).slice(random(4) === 0 ? 1 : 0).join("/") || "*";
const patterns = [...new Set(Array.from({ length: Number(countText) }, () => { const one = fromFile(); return random(2) ? one.normalize("NFD") : one.normalize("NFC"); }))];
const paths = [undefined, "sub", "other", "나"], grep = createGrepTool(base), find = createFindTool(base), engines: Record<string, number> = {};
let same = 0, withFiles = 0;
for (const pattern of patterns) {
	const path = paths[random(paths.length)], text = (await find.execute("x", { pattern, path, limit: 9999 })).content[0].text as string;
	const want = text.startsWith("No files") ? [] : text.split("\n").filter(Boolean).map((file) => (path ? `${path}/` : "") + file).filter((file) => statSync(join(base, file)).isFile()).map((file) => file.normalize()).sort();
	const { details } = await grep.execute("x", { pattern: "needle", glob: pattern, path, mode: "files", limit: 9999 });
	const all = [...details.fileMatches];
	for (let skip = details.nextSkip; skip !== null;) { const next = (await grep.execute("x", { pattern: "needle", glob: pattern, path, mode: "files", limit: 9999, skip })).details; all.push(...next.fileMatches); skip = next.nextSkip; }
	engines[details.engine] = (engines[details.engine] ?? 0) + 1;
	const got = [...new Set(all.map((file: { path: string }) => file.path.normalize()))].sort();
	// A glob may also start at the working folder; the file search starts at the folder it is given.
	const extra = path && pattern.includes("/") ? got.filter((file) => !want.includes(file)) : [], allowed = extra.length === 0 ? [] : ((await find.execute("x", { pattern, limit: 9999 })).content[0].text as string).split("\n").map((file) => file.normalize());
	if (want.length > 0) withFiles++;
	if (JSON.stringify(got.filter((file) => !extra.includes(file))) === JSON.stringify(want) && extra.every((file) => allowed.includes(file))) same++; else console.log("DIFF", pattern, path ?? "", "\n  find", want.join(" "), "\n  grep", got.join(" "));
}
console.log(`COMPARED seed=${seedText} same ${same}/${patterns.length} (${withFiles} with files) engines ${JSON.stringify(engines)}`);
rmSync(base, { recursive: true, force: true });
process.exit(0);
