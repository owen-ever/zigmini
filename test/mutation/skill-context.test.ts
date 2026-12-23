import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/skill-context.guards.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/skill-context.guards.ts"), copy: ["src"] };

const EQUIVALENT: Record<string, string> = {};

/** Mutants that remove one work 013ff0d3 decision; each runs in every sample. */
const DECISIONS: readonly MutationOperator[] = [
	{ name: "skill-first-drop", pattern: /if \(!commands\) return context \+ body;/g, replace: () => "return context + body;" },
	{ name: "skill-handoff-drop", pattern: /\(nativeCommand && !skillCommand\) \|\| authored/g, replace: () => "nativeCommand || authored" },
	{ name: "skill-bind-drop", pattern: /\(!nativeCommand \|\| skillCommand\) && rt\.clientInputIdentity/g, replace: () => "!nativeCommand && rt.clientInputIdentity" },
	{ name: "skill-refusal-drop", pattern: /input !== null && \(!nativeCommand \|\| skillCommand\)/g, replace: () => "input !== null && !nativeCommand" },
	{ name: "identity-check-drop", pattern: /nativeCommand && rt\.clientInputIdentity && startsWithSkillCommand/g, replace: () => "nativeCommand && startsWithSkillCommand" },
	{ name: "handoff-context-plain", pattern: /withContext\(`\$\{context\}\\n\\n\[이번 메시지\]\\n`, text\)/g, replace: () => "`${context}\\n\\n[이번 메시지]\\n${text}`" },
	{ name: "skill-context-host-bound", pattern: /hello\.capabilities\?\.skillContext === 1 \?/g, replace: () => "hello.capabilities?.skillContext === 1 && available ?" },
];

test("work 013ff0d3 guards kill a fresh seeded sample of skill context mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 24);
	const candidates = enumerateMutants(MUTATION_REGIONS, DECISIONS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const decisions = candidates.filter((mutant) => DECISIONS.some((operator) => operator.name === mutant.operator));
	const sample = [...decisions, ...sampleMutants(candidates.filter((mutant) => !decisions.includes(mutant)), seed, Math.max(0, count - decisions.length))];
	const first = sample[0];
	if (!first) throw new Error("mutation_candidates_missing");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 200_000)) throw new Error(`mutation_budget_exceeded seed=${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-skill-context-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "work 013ff0d3 skill context", seed, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((m) => m.id) }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((mutant) => mutant.id)).toEqual([]);
}, 260_000);
