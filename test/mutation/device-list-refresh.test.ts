import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, runMutant, sampleMutants, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS, DEVICE_LIST_MUTATION_REGIONS as MUTATION_REGIONS, type Modules } from "../unit/enroll.guards.ts";

test("bug 100 guards kill seeded enrollment notification mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = 16;
	const budgetMs = 60_000;
	const guards = GUARDS.filter((guard) => guard.name.startsWith("enrollment-notification-"));
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		NUMBER_SHIFT,
		{ name: "notification-removal", pattern: /deps\.onEnrolled\(\);/g, replace: () => "" },
		{ name: "notification-duplication", pattern: /deps\.onEnrolled\(\);/g, replace: (code) => `${code} ${code}` },
	]);
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const load = async (src: string): Promise<Modules> => ({
		enroll: await import(join(src, "enroll.ts")),
		devices: await import(join(src, "devices.ts")),
		store: await import(join(src, "store.ts")),
	});
	const first = sample[0];
	if (!first) throw new Error("no enrollment notification mutants");
	const started = performance.now();
	const control = await runMutant({ ...first, id: "control", after: first.before }, load, guards);
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded seed=${seed}`);
		const result = await runMutant(mutant, load, guards);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	const dir = join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-device-list-refresh-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 100 enrollment device.list notification", seed, count, candidates: candidates.length,
		excluded: {}, ms, results, survivors: survivors.map((result) => result.id) }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((result) => result.id)).toEqual([]);
}, 90_000);
