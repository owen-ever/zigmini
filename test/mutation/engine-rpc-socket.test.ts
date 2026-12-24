import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/engine-rpc-socket.guards.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/engine-rpc-socket.guards.ts"), timeoutMs: 10_000 };
const EQUIVALENT: Record<string, string> = {
	"src/engine/rpc-socket.ts#return-change#0#if ((error as NodeJS.ErrnoException).code === \"ENOENT\") return null;":
		"Both callers read the result only through ?.name and ?.exports: null and a string give undefined for both, so no input can tell them apart.",
};

test("engine RPC socket guards kill a fresh seeded sample", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	if (count > 40) throw new Error("mutation_process_cap_exceeded:40");
	const candidates = enumerateMutants(MUTATION_REGIONS, [{
		name: "auth-key-root",
		pattern: /keyRoot: options\.agentDir/g,
		replace: () => "keyRoot: options.socketPath",
	}]).filter((mutant) => !(mutant.id in EQUIVALENT));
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
	writeFileSync(join(dir, `${new Date().toISOString().replaceAll(":", "")}-engine-rpc-socket-seed${seed}.json`),
		`${JSON.stringify({ target: "engine-rpc-socket", seed, count, results, survivors, excluded: EQUIVALENT }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 180_000);
