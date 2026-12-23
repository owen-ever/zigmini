import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/send-mode-message.guards.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/send-mode-message.guards.ts"), copy: ["src"] };

const EQUIVALENT: Record<string, string> = {};

/** Mutants that remove one work 013ff0d3 send mode decision; each runs in every sample. */
const DECISIONS: readonly MutationOperator[] = [
	{ name: "directive-drop", pattern: /if \(!mode\) return text;/g, replace: () => "return text;" },
	{ name: "fence-short", pattern: /run\.length \+ 1/g, replace: () => "run.length" },
	{ name: "slash-refusal-drop", pattern: / \|\| body\.startsWith\("\/"\)/g, replace: () => "" },
	{ name: "agent-refusal-drop", pattern: /if \(mode && this\.store\.getConversation\(convId\)\?\.agentId\)/g, replace: () => "if (false)" },
	{ name: "recovery-mode-drop", pattern: /data\.attachments, data\.mode\)/g, replace: () => "data.attachments)" },
	{ name: "replay-mode-drop", pattern: /sendModePrompt\(replayed, lastUser\?\.mode\)/g, replace: () => "replayed" },
	{ name: "admission-mode-drop", pattern: /, \.\.\.\(request\.mode \? \{ mode: request\.mode \} : \{\}\)/g, replace: () => "" },
	{ name: "hold-snapshot-mode-drop", pattern: /referenceIds, \.\.\.\(mode \? \{ mode \} : \{\}\)/g, replace: () => "referenceIds" },
];

test("work 013ff0d3 guards kill a fresh seeded sample of send mode message mutants", async () => {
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-send-mode-message-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "work 013ff0d3 send mode message", seed, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((m) => m.id) }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((mutant) => mutant.id)).toEqual([]);
}, 260_000);
