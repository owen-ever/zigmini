// Compares the engine before and after the four patches with one real fd, by patterns made at random. usage: bun compare-engines.ts <before tree> <after tree> <fd> <empty folder> <seed> <count>
// The engine before stands for bugs 1016 and 1013 being fixed (patch glob-exact); work 81d72c54 compared its answers for full paths with fd itself. So:
//   names      a pattern without a folder: the answer may not change
//   folders    'x/y' from the search path has to give what '<folder>/x/y' gave before (bug 1019)
//   forms      in a folder whose names are in separate letters (NFD), each pattern has to give what the engine before gives for the same names in NFC (bug 1020)
//   escapes    '<folder>/x/y' with a '\\' has to give what 'x/y' gives (bug 1022; before, it was an error)
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
const [before, after, fd, base, seedText, countText] = process.argv.slice(2) as [string, string, string, string, string, string];
const ops = async (tree: string) => (await import(join(tree, "packages/machine-ops/src/files/local-files.ts"))).createLocalFileOps;
const stock = await ops(before), patched = await ops(after);
const ASCII = ["a.md", "b.md", "ab.md", "A.MD", "top.ts", "sub/a.md", "sub/b.md", "sub/ab.ts", "sub/deep/a.md", "sub/deep/er/b.md", "other/a.md", "other/sub/a.md", "other/sub/deep/b.ts", "s/b/a.md", "a/b.md", "a/a/a.md", ".hid/a.md", "sub/.h.md", "a-b.md", "a+b.md", "a&b/c.md", "br[1]/a.md", "x{1}.md", "st*r.md"];
const LETTERS = ["메모.md", "메a.md", "각.md", "가/메모.md", "é.md", "Élan.md", "한글/é가.ts", "한글/a.md", "a/메.md", "ab가.md", "é/한/b.md"];
rmSync(base, { recursive: true, force: true });
const put = (folder: string, files: readonly string[]) => { for (const file of files) { mkdirSync(dirname(join(base, folder, file)), { recursive: true }); writeFileSync(join(base, folder, file), ""); } };
put("ascii", ASCII); put("nfc", LETTERS.map((file) => file.normalize("NFC"))); put("nfd", LETTERS.map((file) => file.normalize("NFD")));
const context = () => ({ scope: { id: "x" }, principal: { kind: "local-session", id: "p" }, signal: new AbortController().signal, policy: {}, limits: { readMaxBytes: 1, execStdoutMaxBytes: 0, execStderrMaxBytes: 0, execTimeoutDefaultMs: 1000 } });
async function ask(make: typeof stock, folder: string, pattern: string): Promise<string> {
	const start = join(base, folder);
	try { return JSON.stringify((await make({ resolveFd: async () => fd }).glob({ pattern, cwd: start }, context())).entries.map((entry: { path: string }) => entry.path.slice(start.length + 1).replace(/\/$/, "").normalize("NFC")).sort()); }
	catch (error) { return `ERROR ${/ENOENT|no such file/i.test((error as Error).message) ? "no folder" : "pattern"}`; }
}
let seed = Number(seedText);
const random = (n: number) => { seed = (Math.imul(seed, 1_103_515_245) + 12_345) & 0x7fffffff; return (seed >>> 8) % n; };
const safe = (char: string) => "*?[]{}".includes(char) ? `\\${char}` : char;
const loose = (char: string) => [char, "?", "*", `[${char}]`, "[!z]", `[${char}-${char}]`, `{${safe(char)},zz}`, `{zz,${safe(char)}b}`][random(8)]!;
const fromFile = (files: readonly string[]) => files[random(files.length)]!.split("/").map((part) => random(7) === 0 ? "**" : [...part].map((char) => random(3) === 0 && /[\p{L}.]/u.test(char) ? loose(char) : safe(char)).join("")).slice(random(4) === 0 ? 1 : 0).join("/") || "*";
const asked = (files: readonly string[]) => [...new Set(Array.from({ length: Number(countText) }, () => fromFile(files)))];
const same: Record<string, [number, number, number]> = {};
function compare(kind: string, pattern: string, want: string, got: string): void {
	const count = same[kind] ??= [0, 0, 0];
	count[1]++;
	if (got !== "[]" && !got.startsWith("ERROR")) count[2]++;
	// A fixed folder that isn't there is an error in a full path only.
	if (want === got || (want === "ERROR no folder" && got === "[]") || (got === "ERROR no folder" && want === "[]")) count[0]++; else console.log("DIFF", kind, pattern, "\n  want", want, "\n  got ", got);
}
const inTurn = async (patterns: readonly string[], run: (pattern: string) => Promise<void>) => { for (let at = 0; at < patterns.length; at += 4) await Promise.all(patterns.slice(at, at + 4).map(run)); };
await inTurn(asked(ASCII), async (pattern) => {
	const full = `${join(base, "ascii")}/${pattern}`, now = await ask(patched, "ascii", pattern);
	if (!pattern.includes("/")) compare("names", pattern, await ask(stock, "ascii", pattern), now);
	else if (!pattern.includes("\\")) compare("folders", pattern, await ask(stock, "ascii", full), now);
	if (pattern.includes("/") && pattern.includes("\\")) compare("escapes", pattern, now, await ask(patched, "ascii", full));
});
await inTurn(asked(LETTERS), async (pattern) => {
	const one = pattern.normalize("NFC"), want = await ask(stock, "nfc", one.includes("/") ? `${join(base, "nfc")}/${one}` : one);
	compare("forms", pattern, want, await ask(patched, "nfd", one));
	compare("forms", pattern, want, await ask(patched, "nfd", pattern.normalize("NFD")));
	compare("forms", pattern, want, await ask(patched, "nfc", pattern.normalize("NFD")));
});
console.log(`COMPARED seed=${seedText}`, Object.entries(same).map(([kind, [right, all, files]]) => `${kind} ${right}/${all} (${files} with files)`).join(", "));
rmSync(base, { recursive: true, force: true });
process.exit(0);
