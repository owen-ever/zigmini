import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, runMutant, sampleMutants, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS, type Modules } from "../unit/enroll.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const GATE_SIGNATURE = "export function appPortGate(store: Store, headers: Headers): { readonly device: DeviceRecord } | { readonly status: 401 | 403; readonly error: string } {";
const EQUIVALENT: Record<string, string> = {
	[`src/enroll.ts#number-shift#0#${GATE_SIGNATURE}`]: "type annotation only (401 -> 402 in the return type); Bun strips types, so runtime behavior is identical",
	[`src/enroll.ts#number-shift#1#${GATE_SIGNATURE}`]: "type annotation only (403 -> 404 in the return type); Bun strips types, so runtime behavior is identical",
};

test("todo 14 guard tests kill a seeded sample of code mutants of QR enrollment and the app-port gate", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 150_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const load = async (src: string): Promise<Modules> => ({
		enroll: await import(join(src, "enroll.ts")),
		devices: await import(join(src, "devices.ts")),
		store: await import(join(src, "store.ts")),
	}) as Modules;
	const started = performance.now();
	const control = await runMutant({ ...sample[0]!, id: "control", after: sample[0]!.before }, load, GUARDS);
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, load, GUARDS);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-enroll-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "todo 14 QR enrollment (src/enroll.ts, src/devices.ts, src/store.ts)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 200_000);
