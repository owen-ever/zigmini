import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/windows-services.guards.ts";

// The preload removes the launchd prefix. The mutant children inherit this one, so no mutant can name the installed services.
process.env.ZIGMINI_LAUNCHD_PREFIX = "test.zigmini.mutation";
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/windows-services.guards.ts"), timeoutMs: 20_000 };
const EQUIVALENT: Record<string, string> = {};

test("windows services guards kill a fresh seeded sample", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	if (count > 40) throw new Error("mutation_process_cap_exceeded:40");
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		{ name: "posix-folder", pattern: /win32\.relative\(/g, replace: () => "((_from: string, to: string) => to)(" },
		{ name: "percent-kept", pattern: /path\.replaceAll\("%", "%%"\)/g, replace: () => "path" },
		{ name: "path-last", pattern: /ZGW_ACCOUNT_ADD: "1"/g, replace: () => 'ZGW_ACCOUNT_ADD: "0"' },
		{ name: "gone-supervisor-answers", pattern: /!win\.alive\(record\.pid\)/g, replace: () => "false" },
		{ name: "old-supervisor-counts", pattern: /found\.record\.pid !== previous/g, replace: () => "true" },
		{ name: "job-starts-services", pattern: /running \? null : await bringUp\(deps, win\)/g, replace: () => "await bringUp(deps, win)" },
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
	writeFileSync(join(dir, `${new Date().toISOString().replaceAll(":", "")}-windows-services-seed${seed}.json`),
		`${JSON.stringify({ target: "windows-services", seed, count, results, survivors, excluded: EQUIVALENT }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 180_000);
