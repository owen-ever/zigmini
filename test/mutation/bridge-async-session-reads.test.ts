import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, overBudget, RELATIONAL_FLIP, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/bridge-async-session-reads.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Each mutant is a copy of src/ and host/omo-bridge/ with one line of the bridge's awaited session reads changed.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/bridge-async-session-reads.guards.ts"), copy: ["src", "host/omo-bridge"], timeoutMs: 60_000 };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	'host/omo-bridge/agent-collaboration.ts#logical-flip#1#if (saved.state !== "reserved" || this.bound !== saved.bound || this.retiredClientInputs.has(identity.inputId)) return fail("reservation_conflict");':
		"Arm: while a reservation is reserved, its binding is replaced only through revoke(), which retires its client input in the same step. " +
		"Only the release of that same reservation takes the input back, and it leaves the reserved state; no second reservation can take the input before. " +
		"So `another binding` and `retired input` are true together, and || and && of the two give the same answer.",
};

const deleteStatement = (name: string, pattern: RegExp) => ({ name, pattern, replace: () => "" });

test("work 0d5f1d7d guards kill a seeded sample of code mutants of the bridge's awaited session reads", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 12);
	if (!Number.isInteger(count) || count < 1 || count > 60) throw new Error("mutation_count_must_be_1_to_60");
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		RELATIONAL_FLIP,
		// A forgotten wait: the read is used as it comes back.
		{ name: "drop-await", pattern: /\bawait (?=(?:ctx|this\.runtime|runtime|manager|context|read)\b)/g, replace: () => "" },
		// The state checked before the read decides alone again.
		deleteStatement("no-recheck-after-read", /if \(this\.bound !== bound \|\| this\.consumed\) return;/g),
		deleteStatement("no-epoch-check", /gate\.turn_epoch !== epoch \|\| /g),
		deleteStatement("no-live-recheck", /liveReadiness\(ctx\) \?\? /g),
	]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	for (const file of new Set(sample.map((mutant) => mutant.file))) await runControl(sample.find((mutant) => mutant.file === file)!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 540_000)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-bridge-async-session-reads-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "work 0d5f1d7d bridge session reads awaited for engine 5.1.188 (host/omo-bridge)", seed, count,
		candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 600_000);
