import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, type GuardSpec, type Mutant, type MutantResult, overBudget } from "../fixtures/mutation.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/provider-retry.guards.ts"),
	copy: ["src", "host/omo-bridge/provider-retry.ts"], ...(process.platform === "darwin" ? { childProcess: "leaf" } : {}) };
// Bug 556: the Hub guards run apart, so their Hub import stays out of the queue guards' control time.
const HUB_SPEC: GuardSpec = { ...SPEC, guards: ["HUB_GUARDS"] };
// Assignments and bare calls are not in the fixture's statement-deletion set, so the bug 555/556 lines get named deletions.
const deleteStatement = (name: string, pattern: RegExp) => ({ name, pattern, replace: () => "" });
const QUEUE_DELETIONS = [
	deleteStatement("keep-old-deliver", /existing\.deliver = deliver;/g),
	deleteStatement("stuck-in-flight", /queued\.inFlight = false;/g),
	deleteStatement("no-self-retry", /arm\(Math\.max\(retry\.retryAtMs - this\.clock\(\), backoff\)\);/g),
];
const HUB_DELETIONS = [deleteStatement("stop-mark-dropped", /this\.mainProviderRetryStopped = (?:true|false);/g)];
const DISPATCH_OPERATORS = ["negation-removal", "equality-flip", "logical-flip", "statement-deletion", "consume-before-check",
	...[...QUEUE_DELETIONS, ...HUB_DELETIONS].map(operator => operator.name)];

test("bug 421 guards kill fresh code mutations in retry eligibility, dispatch, native admission and waiting status", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants([
		{ file: "src/engine/provider-retry.ts", anchor: "value.persisted !== true", lines: 1 },
		{ file: "src/engine/provider-retry.ts", anchor: 'human.some((wait)', lines: 1 },
		{ file: "src/engine/provider-retry.ts", anchor: "state.isBashRunning !== false", lines: 2 },
		{ file: "host/omo-bridge/provider-retry.ts", anchor: "Date.now() < requested.retryAtMs", lines: 1 },
		{ file: "host/omo-bridge/provider-retry.ts", anchor: 'if (!current || !sameProviderRetry', lines: 1 },
		{ file: "host/omo-bridge/provider-retry.ts", anchor: 'if (!gate.can_admit', lines: 1 },
		{ file: "src/work-watch.ts", anchor: 'if (typeof live.providerRetry === "number"', lines: 1 },
		{ file: "src/work-watch.ts", anchor: 'if (live.providerRetry === "settling")', lines: 1 },
	], [RELATIONAL_FLIP]).filter(m =>
		(m.operator === "equality-flip" || m.operator === "relational-flip") ||
		(m.operator === "negation-removal" && /\b(?:sameProviderRetry|providerFailure|gate\.can_admit)\b/.test(m.before)));
	const dispatch = enumerateMutants([
		{ file: "src/engine/provider-retry.ts", anchor: "if (!this.current(id, retry) || this.attempted", lines: 1 },
		{ file: "src/engine/provider-retry.ts", anchor: "void deliver(retry).catch", lines: 1 },
		// Bug 555: an unclaimed attempt keeps the run, retries by itself, and a fresh observation's deliver takes over.
		{ file: "src/engine/provider-retry.ts", anchor: "existing.deliver = deliver;", lines: 1 },
		{ file: "src/engine/provider-retry.ts", anchor: "queued.inFlight = false;", lines: 1 },
		{ file: "src/engine/provider-retry.ts", anchor: "arm(Math.max(retry.retryAtMs - this.clock(), backoff));", lines: 1 },
	], [{ name: "consume-before-check", pattern: /void deliver\(retry\)/g,
		replace: () => "this.attempted.set(id, retry.runId); void deliver(retry)" }, ...QUEUE_DELETIONS])
		.filter(mutant => DISPATCH_OPERATORS.includes(mutant.operator));
	// Bug 556: a main Stop that reaches no engine consumes the next observed retry; the next turn ends that Stop.
	const hub = enumerateMutants([
		{ file: "src/hub.ts", anchor: 'if (convId === "main") this.mainProviderRetryStopped = true;', lines: 1 },
		{ file: "src/hub.ts", anchor: "if (retry && this.mainProviderRetryStopped) {", lines: 1 },
		{ file: "src/hub.ts", anchor: 'this.providerRetries.cancel("main", retry.runId);', lines: 1 },
		{ file: "src/hub.ts", anchor: "this.mainProviderRetryStopped = false;", lines: 1 },
	], HUB_DELETIONS).filter(mutant => DISPATCH_OPERATORS.includes(mutant.operator));
	const queued = [...sampleMutants(candidates, seed, 12), ...sampleMutants(dispatch, seed, dispatch.length)];
	const hubSample = sampleMutants(hub, seed, hub.length);
	const runs: [Mutant, GuardSpec][] = [...queued.map(m => [m, SPEC] as [Mutant, GuardSpec]), ...hubSample.map(m => [m, HUB_SPEC] as [Mutant, GuardSpec])];
	const first = queued[0], firstHub = hubSample[0];
	if (!first || !firstHub) throw new Error("mutation_candidates_missing");
	const count = candidates.length + dispatch.length + hub.length;
	console.log(`MUTATION_SEED seed=${seed} sample=${runs.length} candidates=${count} excluded=0`);
	const started = performance.now();
	await runControl(first, SPEC);
	await runControl(firstHub, HUB_SPEC);
	const results: MutantResult[] = [];
	for (const [mutant, spec] of runs) {
		if (overBudget(started, 60_000)) throw new Error("mutation_budget_exceeded");
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter(m => m.killedBy === null).map(m => m.id);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(directory, { recursive: true });
	await Bun.write(join(directory, `provider-retry-seed${seed}.json`), JSON.stringify({ seed, candidates: count, results, survivors }, null, 2));
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 90_000);
