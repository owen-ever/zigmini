import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { ENGINE_MUTATION_REGIONS } from "../unit/agent-isolation-t12.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// A mutant changes one '+' line of host/omo-check/patches/omo-5.1.79-agent-isolation-t12.patch; ENGINE_GUARDS clone the E2 engine's
// senpi package (AGENT_TOOL_ENGINE_SOURCE, read only), apply the candidate patches from the mutated tree and drive look_at, read_video,
// generate_image and show_html_page of a registered agent session through the host's own executor. A surviving mutant fails the run.

const MODULE = join(import.meta.dir, "../unit/agent-isolation-t12.guards.ts");
const SPEC: GuardSpec = { module: MODULE, guards: ["ENGINE_GUARDS"], copy: ["src", "web", "host/omo-bridge", "host/omo-check/patches",
	"test/fixtures/agent-isolation-baseline.manifest.json", "test/fixtures/agent-isolation-candidate.manifest.json"], timeoutMs: 120_000 };
const COUNT = 16;
const BUDGET_MS = 900_000;

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("agent isolation todo 12 engine guards kill a seeded sample of code mutants of the media input, output and display boundary", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const started = performance.now();
	const candidates = enumerateMutants(ENGINE_MUTATION_REGIONS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? COUNT));
	console.log(`MUTATION_SEED seed=${seed} suite=engine sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("agent_isolation_t12_mutation_sample_empty");
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, BUDGET_MS)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} suite=engine killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-isolation-t12-engine-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "agent isolation todo 12: omo-5.1.79-agent-isolation-t12.patch media scope (dispatch.js), look_at, read_video, generate_image, show_html_page and host tool routing",
		seed, suite: "engine", candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, BUDGET_MS + 60_000);
