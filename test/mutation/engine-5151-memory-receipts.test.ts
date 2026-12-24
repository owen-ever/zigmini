import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NUMBER_SHIFT, runControl, runMutant, requireOperators, sampleMutants, type GuardSpec, type Mutant, overBudget } from "../fixtures/mutation.ts";
import { FIXTURE, MANIFEST, PATCH } from "../unit/engine-5151-memory-receipts.guards.ts";

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/engine-5151-memory-receipts.guards.ts"),
	guards: ["BEHAVIOR_GUARDS"],
	copy: ["src/engine/apply-patch.ts", FIXTURE, MANIFEST, PATCH],
};

const OPERATORS: readonly { readonly name: string; readonly pattern: RegExp; readonly replace: (match: string) => string }[] = [
	{ name: "equality-flip", pattern: /===/g, replace: () => "!==" },
	NUMBER_SHIFT,
	{ name: "drop-trim", pattern: /\.trim\(\)/g, replace: () => "" },
	{ name: "drop-receipt-filter", pattern: /\.filter\(e=>void 0===\$F\(e\.trim\(\)\)\)/g, replace: () => "" },
	{ name: "path-literal", pattern: /"system\/agreements\.md"/g, replace: () => '"system/agreement.md"' },
	{ name: "join-separator", pattern: /\.join\("\\n"\)/g, replace: () => '.join("")' },
];

// `void 0` and `void 1` are both undefined, so no input can observe that shift.
const EQUIVALENT = new Set(["number-shift:void 0"]);

// The replace block's `+` line is the patched estimate function; mutate its code after the `+` marker.
function candidates(): Mutant[] {
	const lines = readFileSync(join(import.meta.dir, "../..", PATCH), "utf8").split("\n");
	const index = lines.findIndex((line) => line.startsWith("+") && !line.startsWith("+++ "));
	const before = lines[index];
	if (before === undefined) throw new Error(`mutation_anchor_missing:${PATCH}:+`);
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
	// Bug 752: an operator whose code is gone fails here instead of dropping out of the candidates.
	requireOperators(OPERATORS, mutants);
	return mutants;
}

// Bug 300 sentinel (one of the two among six new tests, 33%).
test("memory estimate guards kill seeded mutations of the patched estimate", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const all = candidates();
	const first = all[0];
	if (!first) throw new Error("memory_receipts_mutation_candidates_missing");
	const sample = sampleMutants(all, seed, 5);
	await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${all.length}`);
	const results = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (overBudget(started, 120_000)) throw new Error(`mutation_budget_exceeded:${seed}`);
		const { before: _before, after: _after, ...result } = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, `engine-5151-memory-receipts-seed${seed}.json`),
			`${JSON.stringify({ seed, candidates: all.map((mutant) => mutant.id), equivalent: [...EQUIVALENT], results, survivors }, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 150_000);
