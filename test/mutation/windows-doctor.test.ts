import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/windows-doctor.guards.ts";

// The preload removes the launchd prefix. The mutant children inherit this one, so no mutant can name the installed services.
process.env.ZIGMINI_LAUNCHD_PREFIX = "test.zigmini.mutation";
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/windows-doctor.guards.ts"), timeoutMs: 20_000 };
const EQUIVALENT: Record<string, string> = {};

test("windows doctor guards kill a fresh seeded sample", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	if (count > 40) throw new Error("mutation_process_cap_exceeded:40");
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		{ name: "running-bridge-restarted", pattern: /started\.includes\(label\)/g, replace: () => "false" },
		{ name: "supervisor-options-lost", pattern: /args\.slice\(2\)/g, replace: () => "args" },
		{ name: "hung-engine-is-gone", pattern: /then\(\(\) => true\)/g, replace: () => "then(() => false)" },
		{ name: "unknown-service-is-bad", pattern: /status: "warn", detail: say\("doctorServiceUnknown"\)/g, replace: () => 'status: "bad", detail: say("doctorServiceUnknown")' },
		{ name: "ended-bridge-waited-for", pattern: /"service\.bridge"(?=.*\]\.includes)/g, replace: () => '"none"' },
		{ name: "no-heavy-slots-on-windows", pattern: /heavySlots: \(\) => heavySlotsItem/g, replace: () => "heavySlots: () => isWindows(platform) ? null : heavySlotsItem" },
		{ name: "windows-checks-everywhere", pattern: /isWindows\(platform\) \? \{ windowsChecks/g, replace: () => "true ? { windowsChecks" },
		{ name: "throwing-stop-passes", pattern: /return 1;/g, replace: () => "return 0;" },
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
	writeFileSync(join(dir, `${new Date().toISOString().replaceAll(":", "")}-windows-doctor-seed${seed}.json`),
		`${JSON.stringify({ target: "windows-doctor", seed, count, results, survivors, excluded: EQUIVALENT }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 180_000);
