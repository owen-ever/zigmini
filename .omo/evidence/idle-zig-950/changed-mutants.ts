// Bug 950 (work 52664c6d): every mutant of the changed lines of web/workstatus-zig.js, not a sample, and each changed statement left out.
//   bun changed-mutants.ts <commit before the change> <output file>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { enumerateMutants, type GuardSpec, runControl, runMutant } from "../../../test/fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../../../test/unit/work-figures-web.guards.ts";

const [base, out] = process.argv.slice(2), FILE = "web/workstatus-zig.js", root = join(import.meta.dir, "../../..");
if (!base || !out) throw new Error("usage: bun changed-mutants.ts <commit before the change> <output file>");
const diff = Bun.spawnSync(["git", "-C", root, "diff", "-U0", base, "--", FILE], { env: process.env }).stdout.toString();
const changed = new Set([...diff.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)].flatMap(([, from, count]) => Array.from({ length: Number(count ?? 1) }, (_, i) => Number(from) + i)));
const mutants = enumerateMutants(MUTATION_REGIONS).filter((mutant) => mutant.file === FILE && changed.has(mutant.line));
// The operators of the repository change conditions and numbers; a statement that is gone is added here.
const lines = readFileSync(join(root, FILE), "utf8").split("\n");
for (const line of changed) if (/^\s*(hub\.settle\(\);|last = null;|return;|clock\.onLite\(wake\);)$/.test(lines[line - 1]!)) mutants.push({ ...mutants[0]!, id: `${FILE}#left-out#${line}`, line, operator: "left-out", before: lines[line - 1]!, after: "" });
if (mutants.length === 0) throw new Error("no mutant on the changed lines");
const spec: GuardSpec = { module: join(root, "test/unit/work-figures-web.guards.ts"), copy: ["web"] };
await runControl(mutants[0]!, spec);
const rows = [];
for (const mutant of mutants) {
	const { line, operator, before, after, killedBy } = await runMutant(mutant, spec);
	rows.push({ line, operator, before: before.trim(), after: after.trim(), killedBy });
	console.log(`CHANGED ${killedBy === null ? "SURVIVED" : "killed"} ${line} ${operator}: ${after.trim().slice(0, 150)}`);
}
const survived = rows.filter((row) => row.killedBy === null).length;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify({ file: FILE, changedLines: [...changed], mutants: rows.length, survived, rows }, null, 1)}\n`);
console.log(`CHANGED_RESULT killed=${rows.length - survived}/${rows.length} lines=${changed.size}`);
process.exit(survived === 0 ? 0 : 1);
