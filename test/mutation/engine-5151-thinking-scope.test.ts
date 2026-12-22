import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runControl, runMutant, sampleMutants, type GuardSpec, type Mutant, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { MANIFEST, PATCH } from "../unit/engine-5151-thinking-scope.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Bug 369 sentinels: each mutant changes one added line of omo-5.1.51-thinking-scope.patch; the guards apply the mutated
// patch and run the patched engine code. The constructor line that first sets the session level is not mutated here: the
// guards call the two methods on a stand-in session object, and the contract test covers a real session. The sdk.js
// lines (configured default before a model's own default) are covered by test/contract/thinking-scope.contract.test.ts.

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/engine-5151-thinking-scope.guards.ts"),
	guards: ["BEHAVIOR_GUARDS"],
	copy: ["src/engine/apply-patch.ts", MANIFEST, "host/omo-check/patches"],
	timeoutMs: 30_000,
};

const OPERATORS: readonly { readonly name: string; readonly pattern: RegExp; readonly replace: (match: string) => string }[] = [
	{ name: "equality-flip", pattern: /===|!==/g, replace: (m) => (m === "===" ? "!==" : "===") },
	{ name: "scope-negation", pattern: /this\.(?:settingsManager\.)?isThinkingSessionScoped\(\)/g, replace: (m) => `!${m}` },
	{ name: "nullish-to-and", pattern: /\?\?/g, replace: () => "&&" },
	{ name: "literal-swap", pattern: /"session"/g, replace: () => '"sessions"' },
];
const DELETABLE = /^(?:return[^;]*;|this\._scopedThinkingLevel = .*;|\[.*\],)$/;
const SKIPPED = "this._scopedThinkingLevel = this.agent.state.thinkingSelection?.requested";

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

function candidates(section: string): Mutant[] {
	const lines = readFileSync(join(import.meta.dir, "../..", PATCH), "utf8").split("\n");
	const mutants: Mutant[] = [];
	let inSection = false;
	lines.forEach((before, index) => {
		if (before.startsWith("+++ ")) inSection = before.endsWith(`/${section}`);
		if (!inSection || !before.startsWith("+") || before.startsWith("+++ ")) return;
		const code = before.slice(1).trim();
		if (!code || code.startsWith("//") || code.startsWith("*") || code.startsWith("/*") || code.startsWith(SKIPPED)) return;
		const add = (operator: string, occurrence: number, after: string) => {
			const id = `${section}#${operator}#${occurrence}#${code}`;
			if (after !== before && !(id in EQUIVALENT)) mutants.push({ id, file: PATCH, line: index + 1, operator, before, after });
		};
		for (const { name, pattern, replace } of OPERATORS) {
			let occurrence = 0;
			for (const match of before.matchAll(pattern)) {
				const at = match.index!;
				add(name, occurrence++, before.slice(0, at) + replace(match[0]) + before.slice(at + match[0].length));
			}
		}
		if (DELETABLE.test(code)) add("statement-deletion", 0, "+");
	});
	return mutants;
}

async function run(section: string, label: string): Promise<void> {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const all = candidates(section);
	if (all.length === 0) throw new Error(`thinking_scope_mutation_candidates_missing:${section}`);
	const sample = sampleMutants(all, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 8));
	console.log(`MUTATION_SEED ${section} seed=${seed} sample=${sample.length} candidates=${all.length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 170_000)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT ${section} seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const evidence = join(dir, `${new Date().toISOString().replaceAll(":", "")}-engine-thinking-scope-${section.replace(/\.js$/, "")}-seed${seed}.json`);
	writeFileSync(evidence, `${JSON.stringify({ target: label, seed, candidates: all.map((mutant) => mutant.id), excluded: EQUIVALENT, ms, results,
		survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${evidence}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}

test("bug 369 engine guards kill seeded mutants of the scoped shared-memory gate (settings-manager.js)", async () => {
	await run("settings-manager.js", "bug 369 engine patch: SettingsManager shared thinking memory gate");
}, 210_000);

test("bug 369 engine guards kill seeded mutants of the scoped model-switch level (agent-session.js)", async () => {
	await run("agent-session.js", "bug 369 engine patch: AgentSession session level and model switch order");
}, 210_000);
