import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-tool-held.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const LITERAL_FLIP: MutationOperator = {
	name: "held-literal-flip",
	pattern: /"permission_pending"|"browser\.aside\.read"|"read"|"view"|"text"/g,
	replace: (m) => ({ "\"permission_pending\"": "\"denied\"", "\"browser.aside.read\"": "\"browser.aside.control\"", "\"read\"": "\"click\"",
		"\"view\"": "\"fill\"", "\"text\"": "\"image\"" })[m]!,
};

/** Agent isolation todo 20 (verifier V20-7): the executor drops the engine's abort signal; always run, never sampled away. */
const SIGNAL_DROP: MutationOperator = { name: "aside-signal-drop", pattern: /, signal\)/g, replace: () => ")" };

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-tool-held.guards.ts"), copy: ["src", "host/omo-bridge"] };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"host/omo-bridge/agent-aside-tool.ts#boolean-flip#0#const child = Bun.spawn([bin, \"account\", \"status\"], { stdin: \"ignore\", stdout: \"pipe\", stderr: \"ignore\", timeout: 10_000, windowsHide: true });":
		"windowsHide only keeps a console window from showing on Windows; the program that runs, its output and its exit code are the same, and a Mac ignores the option (test/unit/windows-hide.test.ts requires it at every site)",
};

test("agent tool held-call guard tests kill a seeded sample of code mutants of the session-side request and aside checks", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 120_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [LITERAL_FLIP, RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const fixed = enumerateMutants(MUTATION_REGIONS, [SIGNAL_DROP]).filter((mutant) => mutant.operator === SIGNAL_DROP.name);
	if (fixed.length === 0) throw new Error("agent_tool_held_signal_mutant_missing");
	const sample = [...fixed, ...sampleMutants(candidates, seed, count)];
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} fixed=${fixed.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("agent_tool_held_mutation_sample_empty");
	const started = performance.now();
	await runControl(first, SPEC);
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-tool-held-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "294 D1/D2 session side (host/omo-bridge/agent-aside-tool.ts)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(process.env.HOME ?? "\u0000", "~")}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 200_000);
