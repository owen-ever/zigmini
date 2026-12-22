import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-tool-packaging.guards.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-tool-packaging.guards.ts"), copy: ["src", "scripts/package-shape.ts", "host/omo-check/patches"] };

const EQUIVALENT: Record<string, string> = {};

test("agent tool packaging guards kill a fresh seeded sample of code mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	if (!Number.isInteger(count) || count < 1 || count > 60) throw new Error("mutation_count_must_be_1_to_60");
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		RELATIONAL_FLIP,
		{ name: "capability-proof-deletion", pattern: /await bounded\(proveCapabilities\(.*\), timeout\);/g, replace: () => "void 0;" },
		{ name: "pin-capability-default-drop", pattern: /version === pin\.omo \? pinCapabilities\(pin\) : \[\]/g, replace: () => "[]" },
		{ name: "quickjs-check-drop", pattern: /if \(!existsSync\(join\(candidate, "node_modules\/quickjs-wasi\/package\.json"\)\)\) return false;/g, replace: () => "" },
	]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 240_000)) throw new Error(`mutation_budget_exceeded:${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-tool-packaging-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "294 item 13 engine capability proof and package files", seed, count, candidates: candidates.length, excluded: EQUIVALENT, results, survivors: survivors.map((result) => result.id) }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((result) => result.id)).toEqual([]);
}, 300_000);
