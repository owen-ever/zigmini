import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type Mutant, type MutantResult, runControl, runGuardsInChild, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-tool-names.guards.ts";

// Local only (bun run test:mutation agent-tool-web-names, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED
// replays a run. Mutants of the tool names, the migration card and the permission search (work f93e1399) in
// web/decisions.js and web/agents.js are materialized with the i18n runtime, gc.js and the four dictionaries the two
// modules and the guards read, in a temp tree the guards module's load() picks up.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-tool-names.guards.ts") };

const EQUIVALENT: Record<string, string> = {};
const ROOT = join(import.meta.dir, "../..");
const TREE = ["web/decisions.js", "web/agents.js", "web/agent-model-lanes.js", "web/gc.js", "web/i18n.js", "web/i18n/decisions.js", "web/i18n/agents.js", "web/i18n/gc.js", "web/i18n/main.js"];

async function runWebMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-agent-tool-web-names-"));
	try {
		mkdirSync(join(dir, "i18n"), { recursive: true });
		for (const file of TREE) {
			const target = join(dir, file.slice("web/".length));
			if (file !== mutant.file) {
				copyFileSync(join(ROOT, file), target);
				continue;
			}
			const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
			if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
			lines[mutant.line - 1] = mutant.after;
			writeFileSync(target, lines.join("\n"));
		}
		return { ...mutant, ...await runGuardsInChild(SPEC, dir) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("agent tool names guard tests kill a seeded sample of code mutants of the tool names, the migration card and the permission search (web/decisions.js, web/agents.js)", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 24);
	const budgetMs = 150_000;
	const candidates = enumerateMutants(MUTATION_REGIONS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC, runWebMutant);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runWebMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-tool-web-names-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "f93e1399 web/decisions.js tool names + migration card + catalog search, web/agents.js catalog and grant requests", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 200_000);
