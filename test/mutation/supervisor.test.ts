import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/supervisor.guards.ts";

// The preload removes the launchd prefix. The mutant children inherit this one, so no mutant can name the installed services.
process.env.ZIGMINI_LAUNCHD_PREFIX = "test.zigmini.mutation";
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/supervisor.guards.ts"), timeoutMs: 20_000 };
const EQUIVALENT: Record<string, string> = {};

test("supervisor guards kill a fresh seeded sample", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	if (count > 40) throw new Error("mutation_process_cap_exceeded:40");
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		{ name: "no-throttle", pattern: /THROTTLE_SECONDS \* 1000/g, replace: () => "0" },
		{ name: "no-stop-wait", pattern: /endsWithin\(proc, STOP_WAIT_MS\)/g, replace: () => "endsWithin(proc, 0)" },
		{ name: "no-reread", pattern: /spec \?\? store\.read\(\)\.find\(\(record\) => record\.spec\.name === name\)\?\.spec \?\? slot\.spec/g, replace: () => "spec ?? slot.spec" },
		{ name: "pid-only-identity", pattern: /ref\.started !== "" && deps\.alive\(ref\.pid\) && await deps\.processStart\(ref\.pid\) === ref\.started/g, replace: () => "deps.alive(ref.pid)" },
		{ name: "gateway-not-first", pattern: /slot\.spec\.name === "gateway"/g, replace: () => "false" },
		{ name: "adopted-throttle", pattern: /slot\.lastStart = Number\.NEGATIVE_INFINITY;/g, replace: () => "slot.lastStart = deps.now();" },
		{ name: "posix-delimiter", pattern: /\.join\(path\.delimiter\)/g, replace: () => '.join(":")' },
		{ name: "path-case", pattern: /key\.toUpperCase\(\) === "PATH"/g, replace: () => 'key === "PATH"' },
	]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	const first = sample[0];
	if (first === undefined) throw new Error("mutation_sample_empty");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	await runControl(first, SPEC);
	const started = performance.now();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 120_000)) throw new Error(`mutation_budget_exceeded:${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${new Date().toISOString().replaceAll(":", "")}-supervisor-seed${seed}.json`),
		`${JSON.stringify({ target: "supervisor", seed, count, results, survivors, excluded: EQUIVALENT }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 180_000);
