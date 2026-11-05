import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type Mutant, type MutantResult, runControl, runGuardsInChild, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-web.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Mutants of web/agents.js are materialized with gc.js, the i18n runtime and both dictionaries in a temp dir;
// mutants of src/hub.ts go through runMutant, which copies src/.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-web.guards.ts") };

const EQUIVALENT: Record<string, string> = {
	// T21W-B2 (mutation seed 1062417859): these mutants only stop a finished lane from being removed from the map. A kept
	// finished lane has no timer, no state, nothing due and nothing on the wire, so pending, idle, flush, settle and the
	// next touch of that draft behave the same; the only difference is memory.
	"web/agents.js#equality-flip#0#if (lane.latest === null && lane.handle === null && lane.inflight === null && lane.due.length === 0) lanes.delete(lane.id);": "createDraftSaver prune runs only after a request ends (inflight null) with nothing due (due empty), and latest/handle are always set together by touch and cleared together by fire; latest !== null with handle === null never holds at prune.",
	"web/agents.js#equality-flip#1#if (lane.latest === null && lane.handle === null && lane.inflight === null && lane.due.length === 0) lanes.delete(lane.id);": "createDraftSaver prune runs only after a request ends (inflight null) with nothing due (due empty), and latest/handle are always set together by touch and cleared together by fire; latest === null with handle !== null never holds at prune.",
	"web/agents.js#equality-flip#2#if (lane.latest === null && lane.handle === null && lane.inflight === null && lane.due.length === 0) lanes.delete(lane.id);": "createDraftSaver prune runs only after a request ends (inflight null) with nothing due (due empty), and latest/handle are always set together by touch and cleared together by fire; inflight is always null at prune.",
	"web/agents.js#equality-flip#3#if (lane.latest === null && lane.handle === null && lane.inflight === null && lane.due.length === 0) lanes.delete(lane.id);": "createDraftSaver prune runs only after a request ends (inflight null) with nothing due (due empty), and latest/handle are always set together by touch and cleared together by fire; due is always empty at prune.",
	"web/agents.js#logical-flip#0#if (lane.latest === null && lane.handle === null && lane.inflight === null && lane.due.length === 0) lanes.delete(lane.id);": "createDraftSaver prune runs only after a request ends (inflight null) with nothing due (due empty), and latest/handle are always set together by touch and cleared together by fire; with inflight null and due empty the flipped condition equals latest === null || handle === null, which is the original's latest === null && handle === null under that invariant.",
};
const ROOT = join(import.meta.dir, "../..");

async function runWebMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-agent-web-"));
	try {
		const lines = readFileSync(join(ROOT, mutant.file), "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		writeFileSync(join(dir, "agents.js"), lines.join("\n"));
		copyFileSync(join(ROOT, "web/gc.js"), join(dir, "gc.js"));
		copyFileSync(join(ROOT, "web/i18n.js"), join(dir, "i18n.js"));
		mkdirSync(join(dir, "i18n"), { recursive: true });
		for (const name of ["agents.js", "gc.js"]) copyFileSync(join(ROOT, "web/i18n", name), join(dir, "i18n", name));
		return { ...mutant, ...await runGuardsInChild(SPEC, dir) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const run = (mutant: Mutant): Promise<MutantResult> => (mutant.file.startsWith("web/") ? runWebMutant(mutant) : runMutant(mutant, SPEC));

test("agent web guard tests kill a seeded sample of code mutants of web/agents.js and the hub's agent command filter", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 24);
	const budgetMs = 150_000;
	const candidates = enumerateMutants(MUTATION_REGIONS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC, run);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await run(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-web-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "agent-sessions todo 10 web/agents.js + src/hub.ts allowedAgentCommands", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 200_000);
