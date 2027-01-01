import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type Mutant, type MutationOperator, overBudget, RELATIONAL_FLIP, requireOperators, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/main-thinking.guards.ts";
import * as gateway from "../unit/main-thinking-hub.guards.ts";

const remove = (name: string, pattern: RegExp): MutationOperator => ({ name, pattern, replace: () => "" });

/** One mutant of every named operator and a few of the general ones, all of them with a fresh seed. */
async function killAll(bundle: string, candidates: readonly Mutant[], operators: readonly MutationOperator[], spec: GuardSpec): Promise<void> {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
	requireOperators(operators, candidates);
	const named = operators.flatMap((operator, index) => sampleMutants(candidates.filter(m => m.operator === operator.name), seed + index, 1));
	const sample = [...named, ...sampleMutants(candidates.filter(m => !named.includes(m)), seed, 8)];
	const first = sample[0];
	if (!first) throw new Error("empty mutation sample");
	console.log(`MUTATION_SEED bundle=${bundle} seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const started = performance.now(), survivors: string[] = [];
	await runControl(first, spec);
	for (const mutant of sample) {
		if (overBudget(started, 100_000)) throw new Error("thinking mutation budget");
		const result = await runMutant(mutant, spec);
		console.log("MUTANT", JSON.stringify(result));
		if (result.killedBy === null) survivors.push(result.id);
	}
	console.log("MUTATION_RESULT", JSON.stringify({ bundle, seed, killed: sample.length - survivors.length, of: sample.length, survivors }));
	expect(survivors).toEqual([]);
}

test("thinking picker guards kill mutants of its offer, its request, its lock and its notice", async () => {
	const operators: MutationOperator[] = [
		RELATIONAL_FLIP,
		{ name: "hide-pair", pattern: /levels\.length < 2/g, replace: () => "levels.length <= 2" },
		{ name: "wrong-route", pattern: /"\/api\/model\/thinking"/g, replace: () => '"/api/model"' },
		{ name: "old-level", pattern: /\{ level \}/g, replace: () => "{ level: modelInfo.thinkingLevel }" },
		{ name: "never-locked", pattern: /= modelSelect\.disabled;/g, replace: () => "= false;" },
		{ name: "silent-change", pattern: /if \(thinkingMoved\)/g, replace: () => "if (false)" },
		{ name: "always-new-model", pattern: /return sameModel \|\| /g, replace: () => "return " },
		{ name: "agent-levels", pattern: /state\.current === "main" \?/g, replace: () => "true ?" },
	];
	await killAll("main-thinking", enumerateMutants(MUTATION_REGIONS, operators), operators,
		{ module: join(import.meta.dir, "../unit/main-thinking.guards.ts"), copy: ["web/app.js"] });
}, 120_000);

test("gateway thinking guards kill mutants of the offered levels, the refusal and the order of changes", async () => {
	const operators: MutationOperator[] = [
		remove("levels-break-models", /\.catch\(\(\) => null\)/g),
		remove("changes-overlap", /await previous;/g),
		remove("change-never-ends", /next\.resolve\(\);/g),
		{ name: "unnamed-level", pattern: / && LABELED_LEVELS\.has\(level\)/g, replace: () => "" },
		{ name: "accept-any-level", pattern: /throw new Error\("unknown_thinking_level"\)/g, replace: () => "void 0" },
	];
	await killAll("main-thinking-gateway", enumerateMutants(gateway.MUTATION_REGIONS, operators), operators,
		{ module: join(import.meta.dir, "../unit/main-thinking-hub.guards.ts") });
}, 120_000);
