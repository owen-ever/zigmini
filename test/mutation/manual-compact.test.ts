import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/manual-compact.guards.ts";

// The failure log line redacts through the security check, whose rules live in scripts/ (as in compaction-failure-log.test.ts).
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/manual-compact.guards.ts"),
	copy: ["src", "scripts/secret-rules.ts", "scripts/secret-scan.rules.json", "scripts/secret-scan.allow.json"] };

const EQUIVALENT: Record<string, string> = {};

/** Mutants that remove one improvement 230 decision; each runs in every sample. */
const DECISIONS: readonly MutationOperator[] = [
	{ name: "compact-route-drop", pattern: /if \(compact !== null\) return this\.manualCompact\(convId, input\.seq, compact\);/g, replace: () => "" },
	{ name: "handled-dispatch-drop", pattern: /if \(handled\) this\.appendEvent/g, replace: () => "if (false) this.appendEvent" },
	{ name: "manual-failure-counted", pattern: /data\.reason !== "manual" && /g, replace: () => "" },
	{ name: "retry-refusal-drop", pattern: /\(state\.retryAttempt \?\? 0\) > 0/g, replace: () => "false" },
	{ name: "in-flight-release-drop", pattern: /\.finally\(\(\) => this\.manualCompactions\.delete\(convId\)\)/g, replace: () => ".finally(() => undefined)" },
	{ name: "instructions-drop", pattern: /\.\.\.\(instructions \? \{ customInstructions: instructions \} : \{\}\)/g, replace: () => "" },
	{ name: "reported-check-drop", pattern: /if \(reported\) return;/g, replace: () => "" },
	{ name: "held-refusal-unconfirmed", pattern: /if \(protectedPayload\) throw new SecurityRuntimeError\("dispatch_failed"\);/g, replace: () => "" },
	{ name: "rotation-precheck-drop", pattern: /if \(compact !== null && this\.rt\(convId\)\.rotating\) return/g, replace: () => "if (false) return" },
];

test("improvement 230 guards kill a fresh seeded sample of /compact mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, DECISIONS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const decisions = candidates.filter((mutant) => DECISIONS.some((operator) => operator.name === mutant.operator));
	const sample = [...decisions, ...sampleMutants(candidates.filter((mutant) => !decisions.includes(mutant)), seed, 24 - decisions.length)];
	const first = sample[0];
	if (!first) throw new Error("mutation_candidates_missing");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > 200_000) throw new Error(`mutation_budget_exceeded seed=${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-manual-compact-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "improvement 230 manual /compact", seed, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((m) => m.id) }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((mutant) => mutant.id)).toEqual([]);
}, 260_000);
