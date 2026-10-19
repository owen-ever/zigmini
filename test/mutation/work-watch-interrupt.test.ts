import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, runMutant, sampleMutants, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS, type Modules } from "../unit/work-watch-interrupt.guards.ts";

const EQUIVALENT: Record<string, string> = {};

test("bug 108 guards kill a fresh seeded sample of interrupted-work watcher mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		RELATIONAL_FLIP,
		{ name: "reason-change", pattern: /"omo_disconnected"/g, replace: () => '"omo_reconnected"' },
		{ name: "ternary-swap", pattern: /interrupted \? requestFrom : requestFrom \+ config\.reportRequestMs/g, replace: () => "interrupted ? requestFrom + config.reportRequestMs : requestFrom" },
	]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, 10);
	const first = sample[0];
	if (!first) throw new Error("mutation_candidates_missing");
	const load = async (src: string): Promise<Modules> => ({ watch: await import(join(src, "work-watch.ts")) });
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	const control = await runMutant({ ...first, id: "control", after: first.before }, load, GUARDS);
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > 60_000) throw new Error(`mutation_budget_exceeded seed=${seed}`);
		const result = await runMutant(mutant, load, GUARDS);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-work-watch-interrupt-seed${seed}.json`);
	await Bun.write(file, `${JSON.stringify({ target: "bug 108 interrupted work status request (src/work-watch.ts)", seed, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((m) => m.id) }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((mutant) => mutant.id)).toEqual([]);
}, 90_000);
