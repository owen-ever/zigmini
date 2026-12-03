// Bug 455: bun compare.ts <checkout before> <checkout after> <repo>. Per object, old (base) vs new (wt) scanBytes findings on the test repo; values are hashed, never printed.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
const [base, wt, repo] = process.argv.slice(2);
const old = await import(base + "/src/security/repo-scan.ts");
const neu = await import(wt + "/src/security/repo-scan.ts");
const set = { hashes: new Set([old.hashTerm("zp455hashed")]), terms: ["zq455probe", "zr455history"] };
const git = (args: string[]) => execFileSync("git", ["-C", repo, ...args], { maxBuffer: 2 ** 30 });
const h = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 12);
const key = (hits: any[]) => hits.map((x) => [x.rule, h(x.value), x.file, x.line ?? null, (x.occurrences ?? []).map((o: any) => [o.start, o.end, h(o.token)])]);
const loose = (hits: any[]) => hits.map((x) => [x.rule, h(x.value), x.file, x.line ?? null, (x.occurrences ?? []).length]);
const items: [string, () => Uint8Array][] = [];
for (const line of git(["rev-list", "--objects", "HEAD", "dev", "v1"]).toString().split("\n")) {
  const [id, ...p] = line.split(" "); if (!id) continue;
  const type = git(["cat-file", "-t", id]).toString().trim(); if (type === "tree") continue;
  items.push([(p.join(" ") || type + " " + id) + " @" + id.slice(0, 8), () => git(["cat-file", type, id])]);
}
for (const f of git(["ls-files"]).toString().split("\n").filter(Boolean)) items.push(["worktree " + f, () => readFileSync(repo + "/" + f)]);
let exact = 0, looseOnly = 0, diff = 0, total = 0; const byRule: Record<string, number> = {};
for (const [name, read] of items) {
  const bytes = read(); const file = name.startsWith("worktree ") ? name.slice(9) : name.split(" @")[0]!;
  const a = old.scanBytes(file, bytes, set), b = neu.scanBytes(file, bytes, set);
  total += a.length; for (const x of a) byRule[x.rule] = (byRule[x.rule] ?? 0) + 1;
  const same = JSON.stringify(key(a)) === JSON.stringify(key(b));
  const sameLoose = JSON.stringify(loose(a)) === JSON.stringify(loose(b));
  if (same) exact++; else if (sameLoose) looseOnly++; else diff++;
  console.log((same ? "EXACT" : sameLoose ? "SAME_FINDINGS_TOKEN_DIFF" : "DIFFERENT"), name, "findings", a.length, b.length);
}
console.log("COMPARE objects", items.length, "exact", exact, "tokenOnly", looseOnly, "different", diff, "findingsBefore", total, "byRule", JSON.stringify(byRule));
