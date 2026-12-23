// Improvement 741: every mutant on the lines of src/heavy-slot.ts that this work changed, instead of the seeded sample of
// test/mutation/heavy-slot.test.ts. Run from the repository root: bun .omo/evidence/db4ee867/changed-lines.ts <base commit> <result file>
// [<earlier result file> <pattern of the guards changed since>]. With an earlier result only the mutants run that it does not have
// killed by an unchanged guard.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant } from "../../../test/fixtures/mutation.ts";
import { ENGINE_FILE, MUTATION_REGIONS, SCRIPT_FILE } from "../../../test/unit/heavy-slot.guards.ts";

const root = join(import.meta.dir, "../../..");
const [base = "", out = "", earlier, changedGuards = "$^"] = process.argv.slice(2);
const diff = await Bun.$`git -C ${root} diff -U0 ${base} -- ${ENGINE_FILE}`.text();
const changed = new Set([...diff.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)].flatMap(([, from, count]) => Array.from({ length: Number(count ?? 1) }, (_, i) => Number(from) + i)));
const all = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]);
const excluded = [...readFileSync(join(root, "test/mutation/heavy-slot.test.ts"), "utf8").matchAll(/^\t("src\/.*"):$/gm)].map(([, id]) => JSON.parse(id!) as string);
const stale = excluded.filter((id) => !all.some((mutant) => mutant.id === id));
const onChanged = all.filter((mutant) => mutant.file === ENGINE_FILE && changed.has(mutant.line) && !excluded.includes(mutant.id));
const before: MutantResult[] = earlier ? JSON.parse(readFileSync(earlier, "utf8")).results : [];
const known = new Set(before.filter(({ killedBy }) => killedBy !== null && !new RegExp(changedGuards).test(killedBy)).map(({ id }) => id));
const mutants = onChanged.filter(({ id }) => !known.has(id));
console.log(`CHANGED_LINES lines=${changed.size} mutants=${onChanged.length} alreadyKilled=${onChanged.length - mutants.length} toRun=${mutants.length} of=${all.length} excluded=${excluded.length} staleExclusions=${JSON.stringify(stale)}`);

const spec = (group: string): GuardSpec => ({ module: join(root, "test/unit/heavy-slot.guards.ts"), guards: [group], copy: [ENGINE_FILE, SCRIPT_FILE], timeoutMs: 45_000 });
const specs = [spec("RULE_GUARDS"), spec("SLOT_GUARDS")];
for (const one of specs) await runControl(mutants[0]!, one);
const started = performance.now();
const results = [];
for (const mutant of mutants) {
	let result = await runMutant(mutant, specs[0]!);
	if (result.killedBy === null) result = await runMutant(mutant, specs[1]!);
	results.push(result);
	console.log(`MUTANT ${JSON.stringify({ line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
}
const survivors = results.filter(({ killedBy }) => killedBy === null).map(({ id }) => id);
writeFileSync(out, `${JSON.stringify({ target: `${ENGINE_FILE}, every mutant on a changed line`, base, ms: Math.round(performance.now() - started), stale, alreadyKilled: onChanged.filter(({ id }) => known.has(id)).map(({ id }) => id), results, survivors }, null, 2)}\n`);
console.log(`CHANGED_LINES_RESULT killed=${results.length - survivors.length}/${results.length}`);
process.exit(survivors.length === 0 && stale.length === 0 ? 0 : 1);
