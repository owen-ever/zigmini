import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type MutantResult, RELATIONAL_FLIP, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/accounts-service.guards.ts";

// Web onboarding todo 16: the "keys" guards of the accounts service (setApiKey and change, which now asks the hub to re-read the
// re-login notice) against every mutant of that region in a fresh seeded order. Local only (bun run test:mutation); ZGW_MUTATION_SEED replays a run.
test("accounts service keys guards kill every mutant of the account change path that re-reads the notice", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS.keys ?? [], [RELATIONAL_FLIP]);
	const sample = sampleMutants(candidates, seed, candidates.length);
	const spec = { module: join(import.meta.dir, "../unit/accounts-service.guards.ts"), only: "keys:", timeoutMs: 30_000 };
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	const first = sample[0];
	if (!first) throw new Error("mutation_sample_empty");
	await runControl(first, spec);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ line: result.line, operator: result.operator, after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `web-onboarding-login-task-16-seed${seed}.json`), `${JSON.stringify({ suite: "test/mutation/accounts-change-notice.test.ts", seed, excluded: {}, survivors, results }, null, 2)}\n`);
	expect(survivors).toEqual([]);
}, 280_000);
