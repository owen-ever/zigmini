import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationRegion, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { ENGINE_MUTATION_REGIONS, MUTATION_REGIONS } from "../unit/agent-isolation-t18.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Gateway mutants change one line of the todo 18 cancel judgement, lifecycle and receipt readers and wiring (src/work-watch.ts), the
// router's Stop receipt (src/work.ts) and the late-success rule (src/store.ts); GUARDS import them from the mutant tree. Engine mutants
// change one '+' line of host/omo-check/patches/omo-5.1.79-agent-isolation-t18.patch (owned-execution registry, stopAll, the session Stop
// of interruptRunningTurn and its validation); ENGINE_GUARDS import those modules with every candidate patch applied to the E2 files
// (AGENT_TOOL_ENGINE_SOURCE, read only) by the gateway's applier. No guard starts a process.

const MODULE = join(import.meta.dir, "../unit/agent-isolation-t18.guards.ts");
const SUITES: readonly { readonly name: string; readonly regions: readonly MutationRegion[]; readonly spec: GuardSpec; readonly count: number }[] = [
	{ name: "gateway", regions: MUTATION_REGIONS, spec: { module: MODULE, guards: ["GUARDS"], copy: ["src", "host/omo-bridge", "host/omo-check/patches", "test/fixtures/agent-isolation-candidate.manifest.json"],
		timeoutMs: 30_000 }, count: 24 },
	{ name: "engine", regions: ENGINE_MUTATION_REGIONS, spec: { module: MODULE, guards: ["ENGINE_GUARDS"],
		copy: ["src", "host/omo-bridge", "host/omo-check/patches", "test/fixtures/agent-isolation-candidate.manifest.json"], timeoutMs: 30_000 }, count: 12 },
];
/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"src/work.ts#relational-flip#0#const earlier = commands.filter((c) => c.seq < command.seq);":
		"`command` itself is an instruct whose delivery is `sending` when this runs: it is never the interrupt cancel the next line looks for and never an accepted owner instruct, so including it changes nothing.",
	"src/work.ts#literal-swap#0#const stop = earlier.filter((c) => c.kind === \"cancel\" && record(c.payload) && c.payload.mode === \"interrupt\" && c.delivery !== \"pending\").at(-1);":
		"The transmit loop sends a pending cancel before any later command (its `find` takes the first pending cancel in seq order), so no instruct is ever sent while an earlier cancel is still pending: the `pending` exclusion never decides.",
	"src/work.ts#relational-flip#0#return stop !== undefined && !earlier.some((c) => c.seq > stop.seq && ownerInstruct(c) && c.delivery === \"accepted\");":
		"The only command with seq equal to stop.seq is the stop itself, a cancel, which ownerInstruct rejects.",
	"src/hub.ts#relational-flip#0#return { seq, revision, lifted: this.store.lastSeq(convId, OWNER_STOP_LIFTED) > seq };":
		"Event seqs are unique across the Store: a lift event can never have the stop marker's own seq, so > and >= agree.",
};

test("agent isolation todo 18 guards kill a seeded sample of code mutants of the cancel evidence, the Stop receipt and the owned-execution Stop", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const budgetMs = 270_000;
	const started = performance.now();
	const results: (MutantResult & { suite: string })[] = [];
	const counts: Record<string, { candidates: number; sample: number }> = {};
	for (const suite of SUITES) {
		const candidates = enumerateMutants(suite.regions, [RELATIONAL_FLIP]).filter((mutant) => !(mutant.id in EQUIVALENT));
		const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? suite.count));
		counts[suite.name] = { candidates: candidates.length, sample: sample.length };
		console.log(`MUTATION_SEED seed=${seed} suite=${suite.name} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
		const first = sample[0];
		if (!first) throw new Error(`agent_isolation_t18_mutation_sample_empty:${suite.name}`);
		await runControl(first, suite.spec);
		for (const mutant of sample) {
			if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
			const result = { ...await runMutant(mutant, suite.spec), suite: suite.name };
			results.push(result);
			console.log(`MUTANT ${JSON.stringify({ suite: suite.name, file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
		}
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-isolation-t18-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "agent isolation todo 18: src/work-watch.ts cancel evidence (judge), ownedQuiet, ownedStopReceipt, storedStopReceipt, setLifecycle, lifecycle(); src/work.ts recordStopReceipt; src/store.ts late success (GUARDS); omo-5.1.79-agent-isolation-t18.patch run-background-jobs.js ownedExecutionRegistry, stopAll; session-control-actions-data.js session Stop; pause-command-validation.js (ENGINE_GUARDS)",
		seed, counts, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
