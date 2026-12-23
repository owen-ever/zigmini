import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, runControl, runGuardsInChild, sampleMutants, type GuardSpec, type Mutant, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-isolation-t27.guards.ts";

// Local only (bun run test:mutation agent-isolation-t27, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a
// run. Mutants of todo 27's request revision fence in web/collaboration.js run in a temp tree with gc.js, the i18n runtime and
// the dictionaries. The seed samples every region on its own, so each run mutates every fence region at least once.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-isolation-t27.guards.ts") };
const ROOT = join(import.meta.dir, "../..");
const EQUIVALENT: Record<string, string> = {};

async function runWebMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-t27-web-"));
	try {
		const lines = readFileSync(join(ROOT, mutant.file), "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		writeFileSync(join(dir, "collaboration.js"), lines.join("\n"));
		copyFileSync(join(ROOT, "web/gc.js"), join(dir, "gc.js"));
		copyFileSync(join(ROOT, "web/i18n.js"), join(dir, "i18n.js"));
		mkdirSync(join(dir, "i18n"), { recursive: true });
		for (const name of ["agents.js", "gc.js"]) copyFileSync(join(ROOT, "web/i18n", name), join(dir, "i18n", name));
		return { ...mutant, ...await runGuardsInChild(SPEC, dir) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("todo 27 guards kill a fresh seeded sample of mutants in every region of the collaboration request revision fence", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const perRegion = Number(process.env.ZGW_MUTATION_COUNT ?? 6);
	const regions = MUTATION_REGIONS.map((region) => ({ anchor: region.anchor,
		candidates: enumerateMutants([region], [RELATIONAL_FLIP]).filter((mutant) => !(mutant.id in EQUIVALENT)) }));
	for (const region of regions) expect(region.candidates.length, region.anchor).toBeGreaterThan(0);
	const sample = regions.flatMap((region, index) => sampleMutants(region.candidates, seed + index, perRegion));
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${regions.map((region) => `${region.anchor}:${region.candidates.length}`).join(",")} excluded=${Object.keys(EQUIVALENT).length}`);
	await runControl(sample[0]!, SPEC, runWebMutant);
	const started = performance.now();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 200_000)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runWebMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${Math.round(performance.now() - started)}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-isolation-t27-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "todo 27 collaboration request revision fence (web/collaboration.js)", seed, perRegion,
		candidates: Object.fromEntries(regions.map((region) => [region.anchor, region.candidates.length])), excluded: EQUIVALENT,
		results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(process.env.HOME ?? "", "~")}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 260_000);
