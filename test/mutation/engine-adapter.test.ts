import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/engine-adapter.guards.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/engine-adapter.guards.ts") };

const EQUIVALENT: Record<string, string> = {};
const ENGINE_LITERAL = {
	name: "engine-wire-literal",
	pattern: /"(?:--mode|rpc|--listen|--session-dir|-e|omo|current|omo-ai|senpi|npm)"|OMO_CODING_AGENT_DIR|SENPI_CODING_AGENT_DIR/g,
	replace: (value: string) => value.startsWith('"') ? `${value.slice(0, -1)}-mutated"` : `${value}_MUTATED`,
};
/** Bug 829: each takes one part out of the patterns that tell an engine by the file it runs. */
const PATTERN_PARTS = [
	[String.raw`(?:\S*/env )?`, ""], [String.raw`/(?:(?! [-/]).)*/|`, ""], ["(?! [-/])", ""], [String.raw`|\S*/)?`, ")?"], [String.raw`(?:[-.\d]\S*)?`, ""],
	[String.raw`(?:[^-\s]\S* )??`, ""], ["|sh ", ""], ["`^", "`"], ["(?:${RUNS})?", "${RUNS}"], [String.raw`[^/\s]+`, ".+"],
].map(([part, left]): MutationOperator => ({ name: `pattern-part ${part}`, pattern: new RegExp(part!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), replace: () => left! }));

test("engine adapter guards kill a fresh seeded sample of source mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	if (count > 60) throw new Error("mutation_process_cap_exceeded:60");
	const candidates = enumerateMutants(MUTATION_REGIONS, [ENGINE_LITERAL, ...PATTERN_PARTS]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	let peakRssKb = 0;
	for (const mutant of sample) {
		if (overBudget(started, 120_000)) throw new Error(`mutation_budget_exceeded:${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
		const ps = Bun.spawn(["ps", "-o", "rss=", "-p", String(process.pid)], { stdout: "pipe", stderr: "pipe" });
		const rss = Number((await new Response(ps.stdout).text()).trim());
		if (await ps.exited !== 0 || !Number.isFinite(rss)) throw new Error("mutation_rss_probe_failed");
		peakRssKb = Math.max(peakRssKb, rss);
		if (rss > 3 * 1024 * 1024) throw new Error(`mutation_rss_cap_exceeded:${rss}KB`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms} peakRssKb=${peakRssKb}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-engine-adapter-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "Todo 7 engine adapter", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, peakRssKb, results, survivors: survivors.map((mutant) => mutant.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((mutant) => mutant.id)).toEqual([]);
}, 180_000);
