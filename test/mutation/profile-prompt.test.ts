import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/profile-prompt.guards.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/profile-prompt.guards.ts"), copy: ["src", "host/omo-bridge"] };
const PROFILE_SHAPE = 'if (typeof data !== "object" || data === null || !("nickname" in data) || !("agentName" in data)) return undefined;';
const AGENT_SHAPE = 'if (typeof data !== "object" || data === null || !("fields" in data) ||';
const AGENT_FIELDS = 'typeof data.fields !== "object" || data.fields === null || !("name" in data.fields) ||';
// These shape guards narrow JSON for TypeScript. Relaxing them cannot admit an invalid name:
// the following string checks (or a caught property/replace TypeError) still return the same fallback
// and the same content-free warning. JSON cannot contain getters, prototypes or callable replace methods.
const EQUIVALENT: Readonly<Record<string, string>> = Object.fromEntries([
	...["logical-flip#0", "logical-flip#1", "logical-flip#2", "statement-deletion#0"].map(operator => [
		`src/profile-prompt.ts#${operator}#${PROFILE_SHAPE}`,
		"Valid JSON profiles still pass; missing/non-object fields fail the following string checks or throw into the identical fallback boundary.",
	]),
	...["logical-flip#0", "logical-flip#1", "logical-flip#2"].map(operator => [
		`src/profile-prompt.ts#${operator}#${AGENT_SHAPE}`,
		"Valid definitions still pass; missing/non-object fields fail subsequent name checks or throw into the identical fallback boundary.",
	]),
	...["logical-flip#0", "logical-flip#1", "logical-flip#2"].map(operator => [
		`src/profile-prompt.ts#${operator}#${AGENT_FIELDS}`,
		"Valid string names still pass; invalid JSON name values fail the remaining check or promptName.replace and return the identical fallback.",
	]),
]);

test("bug 265 profile prompt guards kill a fresh seeded sample of code mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const all = enumerateMutants(MUTATION_REGIONS);
	expect(Object.keys(EQUIVALENT).filter(id => !all.some(mutant => mutant.id === id))).toEqual([]);
	const candidates = all.filter(mutant => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const control = sample[0];
	if (!control) throw new Error("mutation_candidates_missing");
	const started = performance.now();
	await runControl(control, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 60_000)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter(result => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-profile-prompt-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 265 session profile prompts", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map(survivor => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map(survivor => survivor.id)).toEqual([]);
}, 90_000);
