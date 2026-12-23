import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, runControl, runGuardsInChild, runMutant, sampleMutants, type GuardSpec, type Mutant, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS as SERVER_REGIONS } from "../unit/agent-isolation-t26.guards.ts";
import { MUTATION_REGIONS as WEB_REGIONS } from "../unit/agent-isolation-t26-web.guards.ts";

// Local only (bun run test:mutation agent-isolation-t26, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a
// run. Server mutants (src/agent/tool-catalog.ts, src/agent/tool-permissions.ts) run in a mutated copy of src/; web mutants
// (web/agents.js) in a temp tree with the i18n runtime and the dictionaries web/agents.js reads, like agent-tool-web.

const SERVER: GuardSpec = { module: join(import.meta.dir, "../unit/agent-isolation-t26.guards.ts") };
const WEB: GuardSpec = { module: join(import.meta.dir, "../unit/agent-isolation-t26-web.guards.ts") };
const ROOT = join(import.meta.dir, "../..");
const TREE = ["web/agents.js", "web/agent-model-lanes.js", "web/gc.js", "web/i18n.js", "web/i18n/agents.js", "web/i18n/gc.js", "web/i18n/main.js", "web/i18n/decisions.js", "web/decisions.js"];
const EQUIVALENT: Record<string, string> = {};

async function runWebMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-t26-web-"));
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
		return { ...mutant, ...await runGuardsInChild(WEB, dir) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const run = (mutant: Mutant) => mutant.file.startsWith("web/") ? runWebMutant(mutant) : runMutant(mutant, SERVER);

test("todo 26 guards kill a fresh seeded sample of mutants of the owner pre-grant list and the web permission editor state", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const candidates = enumerateMutants([...SERVER_REGIONS, ...WEB_REGIONS], [RELATIONAL_FLIP]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const web = sample.find((mutant) => mutant.file.startsWith("web/"));
	const server = sample.find((mutant) => !mutant.file.startsWith("web/"));
	if (web) await runControl(web, WEB, runWebMutant);
	if (server) await runControl(server, SERVER);
	const started = performance.now();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 240_000)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await run(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${Math.round(performance.now() - started)}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-isolation-t26-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "todo 26 owner pre-grant list + web permission editor state", seed, count, candidates: candidates.length, excluded: EQUIVALENT,
		results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(process.env.HOME ?? "", "~")}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 290_000);
