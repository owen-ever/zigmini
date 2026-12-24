import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/voice-install.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/voice-install.guards.ts"), timeoutMs: 30_000 };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	// Work 63902443 (bug 607 sweep).
	"src/voice/install.ts#boolean-flip#1#rmSync(layout.download, { recursive: true, force: true });#copy2":
		"the last rmSync of installUv (install.ts:180) runs only after existsSync(unpacked) passed (install.ts:176), and unpacked is a path under " +
		"layout.download; renameSync then moves only that descendant out, so layout.download always exists here and force (which only matters for a missing path) changes nothing",
	// Bug 753.
	"src/voice/install.ts#statement-deletion#0#return null;":
		"the catch of readInstalledMarker: without the statement `parsed` stays undefined, `(parsed ?? {})` gives no uv, and the shape check below returns the same null",
};

/** Moves a quoted "major.minor" pin such as VOICE_PYTHON ("3.12" -> "3.13"); NUMBER_SHIFT skips digits next to a dot. */
const VERSION_SHIFT: MutationOperator = {
	name: "version-shift", pattern: /"\d+\.\d+"/g,
	replace: (m) => m.replace(/\.(\d+)"$/, (_, minor: string) => `.${Number(minor) + 1}"`),
};

test("Todo 26 guard tests kill a seeded sample of code mutants of the voice install", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 240_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT, VERSION_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	// ZGW_MUTATION_SLICE=k/n runs the k-th of n slices of the seeded shuffle of all candidates, so separate processes
	// (each mutant's module copy stays in memory) cover every candidate.
	const slice = /^(\d+)\/(\d+)$/.exec(process.env.ZGW_MUTATION_SLICE ?? "");
	const sample = slice
		? sampleMutants(candidates, seed, candidates.length)
		: sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} slice=${slice?.[0] ?? "none"} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-voice-install-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "Todo 26 voice on demand (src/voice/install.ts, src/voice/agents.ts, voice parts of launchd, voice-setting, voice-api, doctor)",
		seed, count, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
