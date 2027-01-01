import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/cli-doctor.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/cli-doctor.guards.ts") };
// Bug 735: collect() reads the slot records, which only these guards set up; a survivor of SPEC runs against them too.
const SLOT_SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/doctor-active-slot.guards.ts") };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("plan todo 11 guard tests kill a seeded sample of code mutants of zigmini doctor", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = Math.max(60_000, count * 2_000);
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		RELATIONAL_FLIP, NUMBER_SHIFT,
		// Bug 982: the last line names what has a warning.
		{ name: "warnings-not-named", pattern: /labels\("warn"\)/g, replace: () => '""' },
		{ name: "warned-flip", pattern: /warned === ""/g, replace: () => 'warned !== ""' },
		// Bug 1018: the wait for a gateway that is still connecting.
		{ name: "connect-wait-skipped", pattern: /notConnectedYet\(report\)/g, replace: () => "false" },
		{ name: "connect-limit-ignored", pattern: /started \+ limitMs/g, replace: () => "started + HEALTH_WAIT_MS" },
		{ name: "connect-limit-halved", pattern: /CONNECT_WAIT_MS = 60_000/g, replace: () => "CONNECT_WAIT_MS = 30_000" },
		{ name: "connect-wait-talks", pattern: /\{ \.\.\.deps, out: \(\) => \{\} \}/g, replace: () => "deps" },
		{ name: "broken-bridge-waited-for", pattern: /"(?:launchd\.bridge|bridge\.port|gateway\.health)"(?=.*\]\.includes)/g, replace: () => '"none"' },
	]).filter((mutant) => !(mutant.id in EQUIVALENT));
	// ZGW_MUTATION_SLICE=k/n runs the k-th of n fixed slices of all candidates instead of a seeded sample, so separate
	// processes (each mutant's module copy stays in memory) can cover every candidate.
	const slice = /^(\d+)\/(\d+)$/.exec(process.env.ZGW_MUTATION_SLICE ?? "");
	const sample = slice
		? candidates.filter((_, index) => index % Number(slice[2]) === Number(slice[1]) - 1)
		: sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} slice=${slice?.[0] ?? "none"} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		let result = await runMutant(mutant, SPEC);
		if (result.killedBy === null) result = await runMutant(mutant, SLOT_SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-cli-doctor-${slice ? `slice${slice[1]}of${slice[2]}` : `seed${seed}`}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "plan todo 11 zigmini doctor (src/cli/doctor.ts)", seed, slice: slice?.[0] ?? null, count,
		candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 900_000);
