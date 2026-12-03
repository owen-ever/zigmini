// Every candidate mutant of the regions work 5e22b96e added to test/unit/git-guard.guards.ts, run against that guard file.
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const [ROOT, OUT] = process.argv.slice(2) as [string, string];
const { enumerateMutants, runControl, runMutant } = await import(join(ROOT, "test/fixtures/mutation.ts"));
const { MUTATION_REGIONS } = await import(join(ROOT, "test/unit/git-guard.guards.ts"));
const at = MUTATION_REGIONS.findIndex((r: { anchor: string }) => r.anchor === "function rowExcerpt(");
const regions = [MUTATION_REGIONS.find((r: { anchor: string }) => r.anchor.startsWith("if (guardScope && (values.has")), ...MUTATION_REGIONS.slice(at)];
const spec = { module: join(ROOT, "test/unit/git-guard.guards.ts") };
const mutants = enumerateMutants(regions);
console.log(`NEW_REGIONS regions=${regions.length} candidates=${mutants.length}`);
await runControl(mutants[0], spec);
const results = [];
for (const mutant of mutants) {
	const result = await runMutant(mutant, spec);
	results.push(result);
	if (result.killedBy === null) console.log(`SURVIVOR ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim() })}`);
}
const survivors = results.filter((r: { killedBy: string | null }) => r.killedBy === null).map((r: { id: string }) => r.id);
writeFileSync(OUT, `${JSON.stringify({ target: "work 5e22b96e new regions of git-guard.guards.ts (exhaustive)", candidates: mutants.length, results, survivors }, null, 2)}\n`);
console.log(`NEW_REGIONS_RESULT killed=${results.length - survivors.length}/${results.length}`);
process.exitCode = survivors.length > 0 ? 1 : 0;
