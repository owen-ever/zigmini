import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, overBudget, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/owned-processes.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/owned-processes.guards.ts"), copy: ["test/fixtures/owned-processes.py"], timeoutMs: 60_000 };

const swap = (name: string, a: string, b: string): MutationOperator => ({
	name, pattern: new RegExp(`${a.replaceAll("|", "\\|")}(?=[^"]*(?:"[^"]*"[^"]*)*$)|${b.replaceAll("|", "\\|")}(?=[^"]*(?:"[^"]*"[^"]*)*$)`, "g"), replace: (found) => found === a ? b : a,
});
/** The script is Python, so the operators of mutation.ts find little in it. */
const PYTHON: readonly MutationOperator[] = [
	swap("set-operation", " & ", " | "), swap("equality", " == ", " != "), swap("none-check", " is not None", " is None"),
	swap("logical", " and ", " or "), swap("signal", "SIGKILL", "SIGTERM"),
	{ name: "condition-negation", pattern: /(?<=\bif )(?:not )?(?=[a-z])/g, replace: (found) => found === "" ? "not " : "" },
	{ name: "difference-removal", pattern: / - owned$/g, replace: () => "" },
	{ name: "call-deletion", pattern: /(?<=^\s*)(?:refuse_foreign|raise|owned\.(?:add|update)|watched\.add|found\.add|watch\.send|pending -=|stopped\.update)\b.*$/g, replace: () => "pass" },
];

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("improvement 517 guards kill a seeded sample of code mutants of the fixture process selection and its signals", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 12);
	const budgetMs = 270_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, PYTHON).filter((mutant) => !/^(?:#|""")/.test(mutant.before.trim()) && !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-owned-processes-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "improvement 517: which processes the contract harness may end, and how (test/fixtures/owned-processes.py)", seed, count,
		candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
