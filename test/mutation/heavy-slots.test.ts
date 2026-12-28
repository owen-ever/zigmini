import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/heavy-slots.guards.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/heavy-slots.guards.ts"), copy: ["src/heavy-slots.ts"] };

test("improvement 371 guards kill a bounded seeded sample of heavy slot boundary mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	// Sample boundary decisions, rather than generated type-invalid mutations of nullable return values.
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]).filter(({ operator, before }) =>
		(operator === "relational-flip" && before.includes("chars.length > 80")) ||
		(operator === "equality-flip" && /flag === "--"|v !== 1|time\.toISOString\(\) !== startedAt|info\?\.kind === kind|key === this\.key/.test(before)) ||
		(operator === "negation-removal" && /!alive\(pid, path\)|!waiting\.has\(exclusive\)/.test(before)) ||
		(operator === "logical-flip" && before.includes("|| a.pid - b.pid")) ||
		// Bug 558: the root session in the header and in the sixth key of a record.
		(operator === "equality-flip" && /keys !== 5|keys === 6|root === null|value\.type !== "session"|value !== ""|basename\(value\) === value|session !== null/.test(before)) ||
		(operator === "negation-removal" && before.includes("!(keys === 6")) ||
		(operator === "logical-flip" && /keys === 6 &&|typeof value === "string" &&/.test(before)) ||
		// Work 567c0b80: run records, end records, deadlines and session ownership for the gateway work watcher.
		(operator === "relational-flip" && /<= END_KEEP_MS|value > 0/.test(before)) ||
		(operator === "equality-flip" && /holder\.(?:deadline|kind|startedAt) !== null|name === endRecordName|toISOString\(\) === value|typeof value !== "string"|length !== 3|value\.v !== 1|typeof timedOut !== "boolean"|exitCode !== null|signal !== null|ended === null|session === file|root === \(id/.test(before)) ||
		(operator === "negation-removal" && /!isLimit\(|!Number\.isSafeInteger\(exitCode\)|!\(typeof signal/.test(before)) ||
		(operator === "logical-flip" && /holder\.kind !== null &&|record && name ===|exitCode !== null &&|signal !== null &&|typeof value === "number" &&/.test(before)) ||
		// Improvement 514 todo 8/9: the input-changed marker and the old exclusive holder.
		(operator === "equality-flip" && /length === 1 &&/.test(before)) ||
		(operator === "logical-flip" && /includes\("total-1"\) &&|typeof value === "object" &&/.test(before)));
	const sample = sampleMutants(candidates, seed, 8);
	const first = sample[0];
	if (!first) throw new Error("heavy_slots_mutation_candidates_missing");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const started = performance.now();
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 60_000)) throw new Error(`heavy_slots_mutation_budget_exceeded seed=${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `heavy-slots-seed${seed}.json`), JSON.stringify({ seed, ms, results, survivors }, null, 2) + "\n");
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	expect(survivors).toEqual([]);
}, 90_000);
