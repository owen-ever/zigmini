import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationRegion, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { OPERATORS, SERVER_GUARDS, SERVER_REGIONS, WEB_GUARDS, WEB_REGIONS } from "../unit/owner-guard.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Plan web-onboarding-login todo 3: real mutants of the Mac-only rule (src/owner-guard.ts, AgentToolClients.ownerRefusal) and of the
// web/app.js callers that send the owner proof.
const MODULE = join(import.meta.dir, "../unit/owner-guard.guards.ts");
const EQUIVALENT: Record<string, string> = {};

async function suite(bundle: string, regions: readonly MutationRegion[], spec: GuardSpec, guards: readonly { name: string }[], count: number) {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(regions, OPERATORS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	if (sample.length === 0) throw new TypeError(`${bundle}_mutation_candidates_missing`);
	console.log(`MUTATION_SEED bundle=${bundle} seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	const started = performance.now();
	const control = await runControl(sample[0]!, spec);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 280_000)) throw new TypeError(`${bundle}_mutation_budget_exceeded`);
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const watched = guards.filter((guard) => results.some((result) => result.killedBy?.startsWith(`${guard.name}:`))).map((guard) => guard.name);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${new Date().toISOString().replaceAll(":", "")}-${bundle}-seed${seed}.json`), `${JSON.stringify({
		target: bundle, seed, count: sample.length, candidates: candidates.length, excluded: EQUIVALENT, control, ms, results, survivors, watched }, null, 2)}\n`);
	console.log(`MUTATION_RESULT bundle=${bundle} seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	expect(survivors).toEqual([]);
	expect(watched.length).toBeGreaterThanOrEqual(1);
}

test("Mac-only rule guards kill a fresh seeded sample of src/owner-guard.ts and ownerRefusal mutants", async () => {
	await suite("owner-guard", SERVER_REGIONS, { module: MODULE, guards: ["SERVER_GUARDS"], copy: ["src", "web/app.js"] }, SERVER_GUARDS, 24);
}, 300_000);

test("web owner-proof guards kill a fresh seeded sample of web/app.js caller mutants", async () => {
	await suite("owner-guard-web", WEB_REGIONS, { module: MODULE, guards: ["WEB_GUARDS"], copy: ["src", "web/app.js"] }, WEB_GUARDS, 16);
}, 300_000);
