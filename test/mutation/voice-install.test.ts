import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, runMutant, sampleMutants, type MutantResult, type MutationOperator } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS, type Modules } from "../unit/voice-install.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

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
		? sampleMutants(candidates, seed, candidates.length).filter((_, index) => index % Number(slice[2]) === Number(slice[1]) - 1)
		: sampleMutants(candidates, seed, count);
	const mutantMs = Number(process.env.ZGW_MUTATION_MUTANT_MS ?? 30_000);
	const timed = (mutant: (typeof sample)[number]): Promise<MutantResult> => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const limit = new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(new Error(`mutant_timeout after ${mutantMs} ms: ${mutant.id} (seed ${seed})`)), mutantMs);
		});
		return Promise.race([runMutant(mutant, load, GUARDS), limit]).finally(() => clearTimeout(timer));
	};
	console.log(`MUTATION_SEED seed=${seed} slice=${slice?.[0] ?? "none"} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const load = async (src: string): Promise<Modules> => ({
		install: await import(join(src, "voice/install.ts")),
		agents: await import(join(src, "voice/agents.ts")),
		launchd: await import(join(src, "cli/launchd.ts")),
		setting: await import(join(src, "voice-setting.ts")),
		api: await import(join(src, "voice-api.ts")),
		doctor: await import(join(src, "cli/doctor.ts")),
	}) as Modules;
	const started = performance.now();
	const control = await runMutant({ ...sample[0]!, id: "control", after: sample[0]!.before }, load, GUARDS);
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await timed(mutant);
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
