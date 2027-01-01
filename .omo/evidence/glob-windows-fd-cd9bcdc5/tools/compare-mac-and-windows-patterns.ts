
// The same patterns twice through the engine's own localGlob with one real fd: as on a Mac (a glob) and as on Windows (a regular expression).
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
const [tree, fd, base] = process.argv.slice(2);
const { localGlob } = await import(join(tree, "packages/machine-ops/src/files/glob.ts"));
const FILES = ["top.md","top.txt","sub/a.md","sub/b.md","sub/bb.md","sub/b.txt","sub/deep/c.md","sub/deep/er/d.md","other/a.md","with space/one two.md","한글 폴더/메모.md","한글 폴더/안/글.txt","Upper/File.MD","br[1]/x.md","a+b/z.md","p(q)/w.md",".hidden/h.md","other/sub/e.md","src/a.ts","src/b/c.ts","src/x.tsx","src/b/d/e.test.ts","src/a&b.ts","src/a~b.ts","src/a-b.ts","src/a.b.c.ts"];
rmSync(base, { recursive: true, force: true });
for (const f of FILES) { const p = join(base, f); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, "x"); }
const TABLE = ["*.md","?op.md","{top,none}.md","**/*.md","sub/*.md","sub/**/*.md","**/sub/*.md","**/sub/**/*.md","**/deep/**","sub/**","sub/b.md","./sub/*.md","**/*.{md,txt}","{sub,other}/*.md","{sub/a,other/a}.md","sub/{a,b}.md","sub/?.md","s?b/*.md","sub/??.md","sub/[ab].md","[so]*/*.md","sub/[!a].md","**/br[[]1]/*.md","a+b/*.md","p(q)/*.md","with space/*.md","**/one two.md","한글 폴더/*.md","**/메모.md","**/한글*/**/*.txt","SUB/*.md","Sub/*.md","upper/*.md","Upper/*.MD","**/*.MD",".hidden/*.md",base+"/sub/*.md",base+"/**/*.md"];
const MORE = ["src/**.ts","src/**","**/**/*.md","**/*","**/","sub/","sub/**/","**/b*/**","src/**/*.test.ts","src/**/*.{ts,tsx}","src/*.ts{,x}","src/{,b/}*.ts","한글 폴더/메?.md","한글 폴더/[메]모.md","한글 폴더/*모.md","sub/***.md","sub/[a-b].md","sub/[a-].md","sub/[^a].md","src/a[&~-]b.ts","src/a[&&]b.ts","src/a.*.ts","{src/**,sub}/*.ts","{**/deep,other}/*.md","**/{deep,sub}/**/*.md","*/*.md","*/*/*.md","**/.*/**","sub/a.md/","src/a**","src/**b/*.ts","**/s**/*.md","sub/{a,b,bb}.md","src/[!b]*.ts","src/a\\.ts","sub/[a","sub/{a,b","sub/a}.md","sub/[]a].md","sub/,a.md"];
async function ask(platform: string, pattern: string) {
  const own = process.platform; Object.defineProperty(process, "platform", { value: platform });
  try { const r = await localGlob(pattern, base, undefined, new AbortController().signal, async () => fd, { paths: [], caseInsensitive: false }); return r.entries.map((e: any) => e.path.replace(base + "/", "").normalize("NFC")).sort(); }
  catch (e: any) { return ["ERROR " + e.message.replaceAll("\n", " ").slice(0, 160)]; }
  finally { Object.defineProperty(process, "platform", { value: own }); }
}
for (const [name, list] of [["table", TABLE], ["more", MORE]] as const) {
  let same = 0;
  for (const pattern of list) {
    const mac = await ask("darwin", pattern), win = await ask("win32", pattern);
    if (JSON.stringify(mac) === JSON.stringify(win)) same++;
    else console.log("DIFF", name, JSON.stringify(pattern.replace(base, "<base>")), "\n   mac    ", JSON.stringify(mac), "\n   windows", JSON.stringify(win));
  }
  console.log("COMPARED", name, same + "/" + list.length, "the same");
}
rmSync(base, { recursive: true, force: true });
