import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/overlap-policy.guards.ts"), guards: ["POLICY_GUARDS", "RESOURCE_GUARDS"] };

const EQUIVALENT: Readonly<Record<string, string>> = {
	"src/runtime/resource-sample.ts#relational-flip#0#while (pending.length > 0) {":
		"With >= 0 the empty work list enters once more, but the undefined pop immediately breaks before any observable side effect.",
};
const THRESHOLD_SHIFT: MutationOperator = {
	name: "number-shift",
	pattern: /(?<![\w.])\d+(?:_\d+)*(?:\.\d+)?(?![\w.])/g,
	replace: (value) => String(Number(value.replaceAll("_", "")) + 1),
};

test("overlap policy and resource parser guards kill seeded source mutants", async () => {
	const seed = Number(process.env.ZGW_MUTATION_SEED ?? crypto.getRandomValues(new Uint32Array(1))[0]);
	const regions = [
		{ file: "src/runtime/overlap-policy.ts", anchor: "export const GIB", lines: 12 },
		{ file: "src/runtime/overlap-policy.ts", anchor: "export function initialOverlap" },
		{ file: "src/runtime/overlap-policy.ts", anchor: "export function observe" },
		...["parseSysctlNumber", "parseAvailableBytes", "parseSwapUsedBytes", "parseWrittenBytes", "parseProcessRss", "treeRss"].map((name) => ({
			file: "src/runtime/resource-sample.ts", anchor: `export function ${name}`,
		})),
		{ file: "src/runtime/resource-sample.ts", anchor: "export async function sampleHost" },
	];
	const candidates = enumerateMutants(regions, [RELATIONAL_FLIP, THRESHOLD_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 64));
	await runControl(sample[0]!, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	console.log(`MUTATION_EQUIVALENT ${JSON.stringify(EQUIVALENT)}`);
	const results: MutantResult[] = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (overBudget(started, 120_000)) throw new Error(`mutation_budget_exceeded:${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${Math.round(performance.now() - started)}`);
	expect(survivors.map((result) => result.id)).toEqual([]);
}, 150_000);
