import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NUMBER_SHIFT, runControl, runMutant, sampleMutants, type GuardSpec, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { FIXTURE, MANIFEST, PATCH } from "../unit/engine-5179-memory-receipts.guards.ts";

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/engine-5179-memory-receipts.guards.ts"),
	guards: ["BEHAVIOR_GUARDS"],
	copy: ["src/engine/apply-patch.ts", "src/engine/compat.json", FIXTURE, MANIFEST, PATCH],
};

const OPERATORS: readonly { readonly name: string; readonly pattern: RegExp; readonly replace: (match: string) => string }[] = [
	{ name: "equality-flip", pattern: /===/g, replace: () => "!==" },
	NUMBER_SHIFT,
	{ name: "drop-trim", pattern: /\.trim\(\)/g, replace: () => "" },
	{ name: "drop-receipt-filter", pattern: /\.filter\(e=>void 0===NW\(e\.trim\(\)\)\)/g, replace: () => "" },
	{ name: "path-literal", pattern: /"system\/agreements\.md"/g, replace: () => '"system/agreement.md"' },
	{ name: "join-separator", pattern: /\.join\("\\n"\)/g, replace: () => '.join("")' },
];

// `void 0` and `void 1` are both undefined, so no input can observe that shift.
const EQUIVALENT = new Set(["number-shift:void 0"]);
const SENTINELS = 5;

// The replace block's `+` line is the patched estimate function; mutate its code after the `+` marker.
function candidates(): Mutant[] {
	const lines = readFileSync(join(import.meta.dir, "../..", PATCH), "utf8").split("\n");
	const index = lines.findIndex((line) => line.startsWith("+") && !line.startsWith("+++ "));
	const before = lines[index]!;
	const from = 1;
	const region = before.slice(from);
	const mutants: Mutant[] = [];
	for (const { name, pattern, replace } of OPERATORS) {
		let occurrence = 0;
		for (const match of region.matchAll(pattern)) {
			const at = from + match.index!;
			const context = before.slice(Math.max(from, at - 6), at + match[0].length);
			const id = `${name}#${occurrence++}#${context}`;
			if (EQUIVALENT.has(`${name}:${context.slice(-6)}`)) continue;
			mutants.push({ id, file: PATCH, line: index + 1, operator: name, before, after: before.slice(0, at) + replace(match[0]) + before.slice(at + match[0].length) });
		}
	}
	return mutants;
}

const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
const all = candidates();
const sample = sampleMutants(all, seed, SENTINELS);
const results: Omit<MutantResult, "before" | "after">[] = [];

beforeAll(async () => {
	const first = all[0];
	if (!first || sample.length !== SENTINELS) throw new Error("engine_5179_memory_receipts_mutation_candidates_missing");
	await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${all.length}`);
}, 60_000);

afterAll(() => {
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, `engine-5179-memory-receipts-seed${seed}.json`),
			`${JSON.stringify({ seed, candidates: all.map((mutant) => mutant.id), equivalent: [...EQUIVALENT], results, survivors }, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
});

for (let index = 0; index < SENTINELS; index++) {
	test(`5179 memory estimate sentinel ${index + 1}/${SENTINELS} kills a seeded mutant of the patched estimate`, async () => {
		const mutant = sample[index];
		if (!mutant) throw new Error("engine_5179_memory_receipts_mutant_missing");
		const { before: _before, after: _after, ...result } = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
		expect(result.killedBy).not.toBeNull();
	}, 60_000);
}
