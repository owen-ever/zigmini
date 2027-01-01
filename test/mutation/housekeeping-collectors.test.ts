import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/housekeeping-collectors.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/housekeeping-collectors.guards.ts") };

const OPERATORS: readonly MutationOperator[] = [RELATIONAL_FLIP, NUMBER_SHIFT,
];

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"src/housekeeping/collectors/worktree.ts#boolean-flip#0#const child = Bun.spawn([...argv], { env, stdin: \"ignore\", stdout: \"pipe\", stderr: \"ignore\", windowsHide: true, timeout: timeoutMs, killSignal: \"SIGKILL\" });":
		"output: windowsHide only decides whether Windows shows a console window for the child; its exit code and output, all that the function returns, are the same for every input",
	"src/housekeeping/collectors/docker-image.ts#logical-flip#0#return m && unit ? Math.round(Number(m[1]) * unit) : null;":
		"parseDockerSize: unit is truthy exactly when m matched (every [kMGT]?B suffix is a UNITS key, none is 0) and null when m is null, so m || unit and m && unit pick the same branch for every input",
	// Exhaustive run (agent-ux int, seed 1073815448).
	"src/housekeeping/collectors/agent-drafts.ts#statement-deletion#0#if (text === null) return null;":
		"updatedAt: without the early return JSON.parse(null) reads the string \"null\" and gives null, value?.updatedAt is undefined and the function returns null, the same answer for every input",
	"src/housekeeping/collectors/agent-drafts.ts#statement-deletion#0#return null;":
		"updatedAt: without the catch's return, value stays undefined after a JSON error, value?.updatedAt is undefined and the function returns null, the same answer for every input",
	// Improvement 470 (seed 1564822194).
	"src/merge/work-branches.ts#statement-deletion#0#if (raw === null) return [];":
		"WorkBranches.list: without the early return JSON.parse(null) reads the string \"null\" and gives null, Array.isArray(null) is false and list returns [], the same answer for every input",
	"src/agent/files.ts#number-shift#0#if (!match?.[1] || !match[2]) return null;":
		"parseAgentFileTrashName: groups 1 (the fixed-width time) and 2 (one or more path characters) are both mandatory and never empty, so for a match both !match[1] and !match[2] are false and for no match both !match?.[1] and !match?.[2] are true; the test is the same for every entry",
};

test("housekeeping collector guard tests kill a seeded sample of collector mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 240_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, OPERATORS).filter((mutant) => !(mutant.id in EQUIVALENT));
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-housekeeping-collectors-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "housekeeping collectors (src/housekeeping/collectors)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
