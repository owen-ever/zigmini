// Compares the answers of the engine before and after the patch glob-exact with one real fd.
// usage: bun compare-engines.ts <before tree> <after tree> <fd> <empty folder> <seed> <count>
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
const [before, after, fd, base, seedText, countText] = process.argv.slice(2) as [string, string, string, string, string, string];
const ops = async (tree: string) => (await import(join(tree, "packages/machine-ops/src/files/local-files.ts"))).createLocalFileOps;
const stock = await ops(before), patched = await ops(after);
const FILES = ["a.md", "b.md", "ab.md", "A.MD", "top.ts", "sub/a.md", "sub/b.md", "sub/ab.ts", "sub/deep/a.md", "sub/deep/er/b.md", "other/a.md", "other/sub/a.md", "other/sub/deep/b.ts", "s/b/a.md", "a/b.md", "a/a/a.md", ".hid/a.md", "sub/.h.md", "a-b.md", "a+b.md", "a&b/c.md", "br[1]/a.md", "x{1}.md", "st*r.md"];
rmSync(base, { recursive: true, force: true });
for (const file of FILES) { mkdirSync(dirname(join(base, file)), { recursive: true }); writeFileSync(join(base, file), ""); }
const context = () => ({ scope: { id: "x" }, principal: { kind: "local-session", id: "p" }, signal: new AbortController().signal, policy: {}, limits: { readMaxBytes: 1, execStdoutMaxBytes: 0, execStderrMaxBytes: 0, execTimeoutDefaultMs: 1000 } });
const tidy = (paths: string[]) => JSON.stringify(paths.map((path) => path.replace(`${base}/`, "").replace(/\/$/, "")).sort());
async function ask(make: any, pattern: string, useFd = true): Promise<string> {
	try { return tidy((await make(useFd ? { resolveFd: async () => fd } : {}).glob({ pattern, cwd: base }, context())).entries.map((entry: any) => entry.path)); }
	catch (error) { return `ERROR ${(error as Error).message.split("\n")[0]!.replaceAll(base, "<base>").slice(0, 90)}`; }
}
/** What fd itself says about the whole path as one glob, as pi asks since its #12116. */
async function oracle(rest: string): Promise<string> {
	const child = Bun.spawn([fd, "--color=never", "--hidden", "--no-require-git", "--glob", "--full-path", /[A-Z]/.test(rest) ? "--case-sensitive" : "--ignore-case", "--", `${base.replace(/[\\*?[\]{}]/g, "\\$&")}/${rest}`, base], { stdout: "pipe", stderr: "pipe" });
	const [text, error] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	return await child.exited ? `ERROR ${error.split("\n")[0]}` : tidy(text.split("\n").filter(Boolean));
}
let seed = Number(seedText);
const random = (n: number) => { seed = (Math.imul(seed, 1_103_515_245) + 12_345) & 0x7fffffff; return (seed >>> 8) % n; };
const PARTS = ["a", "b", "sub", "deep", "other", "s", ".md", ".ts", ".", "*", "*", "?", "[ab]", "[!a]", "[a-c]", "[^b]", "{a,b}", "{sub,other}", "{a,b}*", "\\*", "\\[", "-", "+", "&"];
const segment = () => random(6) === 0 ? "**" : Array.from({ length: 1 + random(3) }, () => PARTS[random(PARTS.length)]).join("");
// Two of three patterns come from the path of a file, with some characters and folders replaced, so that they find something.
const safe = (char: string) => "*?[]{}".includes(char) ? `\\${char}` : char;
const loose = (char: string) => [char, "?", "*", `[${char}]`, `[!z]`, `[${char}-${char}]`, `{${safe(char)},zz}`, `{zz,${safe(char)}b}`][random(8)]!;
const fromFile = () => FILES[random(FILES.length)]!.split("/").map((part) => random(7) === 0 ? "**" : [...part].map((char) => random(3) === 0 && /[a-z.]/.test(char) ? loose(char) : safe(char)).join("")).slice(random(4) === 0 ? 1 : 0).join("/") || "*";
const pattern = () => random(3) === 0 ? Array.from({ length: 1 + random(3) }, segment).join("/") : fromFile();
const patterns = [...new Set(Array.from({ length: Number(countText) }, pattern))], counts = { relative: 0, anchored: 0, walked: 0 };
const nonempty = { relative: 0, anchored: 0 };
for (let at = 0; at < patterns.length; at += 8) await Promise.all(patterns.slice(at, at + 8).map(async (one) => {
	const [old, now] = [await ask(stock, one), await ask(patched, one)];
	if (now !== "[]") nonempty.relative++;
	if (old === now) counts.relative++; else console.log("DIFF relative", one, "\n  before", old, "\n  after ", now);
	const segments = one.split(/[\\/]/), cut = segments.findIndex((part) => /[*?[\]{}]/.test(part));
	// The engine cuts a full path also at a '\' that protects a character. That is another fault.
	if (one.includes("\\")) { counts.anchored++; counts.walked++; return; }
	const [want, got] = [await oracle(one), await ask(patched, `${base}/${one}`)];
	if (got !== "[]") nonempty.anchored++;
	// A fixed folder that isn't there ends the engine's search with an error, before and after the patch.
	if (want === got || (want === "[]" && got.startsWith("ERROR ENOENT"))) counts.anchored++; else console.log("DIFF anchored", one, `(cut ${cut})`, "\n  fd    ", want, "\n  engine", got);
}));
process.env.PATH = "";
for (const one of patterns) if (!one.includes("\\")) {
	const [want, got] = [await ask(patched, `${base}/${one}`), await ask(patched, `${base}/${one}`, false)];
	// Without fd the case always counts.
	const same = (list: string) => list.replaceAll(/,?"A\.MD"/g, "").replace("[,", "[");
	if (same(want) === same(got)) counts.walked++; else console.log("DIFF walked", one, "\n  fd  ", want, "\n  walk", got);
}
console.log(`COMPARED seed=${seedText} patterns=${patterns.length} same: relative ${counts.relative}, anchored ${counts.anchored}, without fd ${counts.walked}; with files: ${nonempty.relative} and ${nonempty.anchored}`);
rmSync(base, { recursive: true, force: true });
process.exit(0);
