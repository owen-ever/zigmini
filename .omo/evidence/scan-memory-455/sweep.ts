// Bug 455: every RELATIONAL/NUMBER/default mutant on the lines bug 455 changed, run against all
// private-strings guard lists. Usage (from the worktree root): bun <this> <out.json>
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const ROOT = process.cwd();
const m = await import(join(ROOT, "test/fixtures/mutation.ts"));
const out = process.argv[2]!;
const changed = new Map<string, Set<number>>();
for (const file of ["src/security/repo-scan.ts", "src/security/terms.ts"]) {
  const diff = execFileSync("git", ["-C", ROOT, "diff", "-U0", "origin/dev", "--", file]).toString();
  const lines = new Set<number>();
  for (const match of diff.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)) { const s = Number(match[1]); const n = Number(match[2] ?? 1); for (let i = s; i < s + n; i++) lines.add(i); }
  changed.set(file, lines);
}
const regions = ["export function* binaryStrings", "export function scanBinary", "export function* zipEntries", "export function scanBytes", "export function scanPrivateFiles", "export function scanGitObjects"].map((anchor) => ({ file: "src/security/repo-scan.ts", anchor }));
regions.push({ file: "src/security/terms.ts", anchor: "function candidateHash" });
const all = m.enumerateMutants(regions, [m.RELATIONAL_FLIP, m.NUMBER_SHIFT]);
const mutants = all.filter((x: any) => changed.get(x.file)?.has(x.line));
console.log(`SWEEP candidates=${mutants.length} (of ${all.length} in regions)`);
const SPEC = { module: join(ROOT, "test/unit/private-strings.guards.ts"), guards: ["GUARDS", "REPO_GUARDS", "ENGINE_GUARDS", "MEMORY_GUARDS", "REPO_ALLOW_GUARDS"], timeoutMs: 30_000 };
const helpers = ["src/security/repo-scan.ts", "src/security/scan-cache.ts", "src/security/dex-strings.ts", "src/security/terms.ts", "src/security/baseline.ts", "src/runtime/paths.ts", "src/security-allow.ts", "src/security/secret-rules.ts", "src/security/secret-scan.rules.json", "src/security/secret-scan.allow.json"];
const results: any[] = [];
for (const mutant of mutants) {
  const dir = mkdtempSync(join(tmpdir(), "zgw-sweep-455-"));
  try {
    for (const h of helpers) { mkdirSync(join(dir, h, ".."), { recursive: true }); copyFileSync(join(ROOT, h), join(dir, h)); }
    const lines = readFileSync(join(ROOT, mutant.file), "utf8").split("\n");
    lines[mutant.line - 1] = mutant.after;
    writeFileSync(join(dir, mutant.file), lines.join("\n"));
    const r = await m.runGuardsInChild(SPEC, dir);
    results.push({ ...mutant, ...r });
    console.log(`SWEEP ${r.verdict ?? (r.killedBy ? "killed" : "survived")} ${mutant.id.slice(0, 160)} :: ${String(r.killedBy ?? "").slice(0, 80)}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
writeFileSync(out, JSON.stringify(results, null, 2));
console.log(`SWEEP_DONE survived=${results.filter((r) => r.verdict === "survived" || (!r.verdict && !r.killedBy)).length}`);
