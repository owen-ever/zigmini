import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type Mutant, type MutantResult, type MutationOperator, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS as GATEWAY_REGIONS } from "../unit/work-model.guards.ts";
import { MUTATION_REGIONS as WEB_REGIONS } from "../unit/work-model-web.guards.ts";

// Improvement 349 (work 5e0ea718), work 3b1ff69b: the work model record (store, router, board), the sub-task models the
// watcher keeps, and the web card's model lines.
// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const GATEWAY: GuardSpec = { module: join(import.meta.dir, "../unit/work-model.guards.ts") };
const WEB: GuardSpec = { module: join(import.meta.dir, "../unit/work-model-web.guards.ts"), copy: ["web"] };

const OPERATORS: readonly MutationOperator[] = [RELATIONAL_FLIP, NUMBER_SHIFT,
	{ name: "reason-swap", pattern: /"(?:start|fallback|fallback_revert|changed)"/g,
		replace: (m) => ({ '"start"': '"changed"', '"fallback"': '"changed"', '"fallback_revert"': '"fallback"', '"changed"': '"start"' })[m]! },
	{ name: "nullish-dropped", pattern: / \?\? null/g, replace: () => "" },
];

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	'src/store.ts#number-shift#0#return current && { assigned: this.db.query<WorkModel, [string]>(`SELECT ${workModelColumns} FROM work_models WHERE work_id = ? ORDER BY seq LIMIT 1`).get(workId)!, current };':
		"get() takes the first row only, whether the query offers one or two",
	// Only an entry time equal to now tells the two apart, and then both choose the same value: change.at is now.
	'src/work.ts#relational-flip#1#at: change?.at && change.at >= (last?.at ?? "") && change.at <= now ? change.at : now });':
		"change.at === now gives now from either branch, so <= and < record the same time",
	// Every call takes a new ticket and each ticket is observed once, so a ticket never equals the applied one.
	'src/work.ts#relational-flip#0#if (!reads || ticket <= reads.applied) return;':
		"tickets are unique and each is observed once, so ticket === applied never happens",
	// Only the order of tickets matters; starting the count at 1 or 2 keeps every ticket above the applied 0.
	'src/work.ts#number-shift#0#const reads = this.modelReads.get(workId) ?? { issued: 0, applied: 0 };':
		"the first ticket is above applied (0) either way; only relative order is compared",
	// modelLabel treats undefined and null the same way (!model).
	'web/workstatus.js#nullish-dropped#0#modelText: item.kind === "work" ? modelLabel(item.model ?? null) : null,':
		"modelLabel(undefined) and modelLabel(null) both take the !model branch",
	// bun:sqlite binds undefined as NULL, so the stored and read-back row is the same; the returned object only gates the refresh.
	'src/work.ts#nullish-dropped#0#reason: last === null && starting ? "start" : change?.reason ?? null,':
		"bun:sqlite stores undefined as NULL (the surviving run read null back); the returned row only decides onModelChanged, which fires either way",
};

test("work model guard tests kill a seeded sample of model record and web card mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 24);
	const budgetMs = 270_000;
	const tagged = (mutants: Mutant[], spec: GuardSpec) => mutants.filter((mutant) => !(mutant.id in EQUIVALENT)).map((mutant) => ({ mutant, spec }));
	const candidates = [...tagged(enumerateMutants(GATEWAY_REGIONS, OPERATORS), GATEWAY), ...tagged(enumerateMutants(WEB_REGIONS, OPERATORS), WEB)];
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	for (const spec of [GATEWAY, WEB]) {
		const first = sample.find((item) => item.spec === spec);
		if (first) await runControl(first.mutant, spec);
	}
	const results: MutantResult[] = [];
	for (const { mutant, spec } of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-work-model-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "improvement 349 and work 3b1ff69b: work model record, sub-task models and web card", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
