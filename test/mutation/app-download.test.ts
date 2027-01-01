import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, sampleMutants, type Mutant, type MutantResult, runControl, runGuardsInChild, type GuardSpec, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/app-download.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Like runMutant, but the copy also carries web/vendor/qrcode.js, which pair.ts loads on demand for `pair --apk`, and what the page of
// the download QR code is made of (work 47ca2c5d): the steps with their words, their sheet, the three sheets of its names, and the app's icon.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/app-download.guards.ts") };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	'src/app-download.ts#statement-deletion#0#return { error: "apk_release_unreachable" };':
		"the return in the catch of find: `assets` is assigned by the last step of the try, so it is still undefined there, and the check right after the catch gives the same answer",
};
const ROOT = join(import.meta.dir, "../..");
const WEB = ["vendor/qrcode.js", "install-steps.js", "i18n.js", "i18n/install-steps.js", "install-steps.css", "theme.css", "icons.css", "font.css", "zigmini-tab.svg"];

async function runDownloadMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-app-download-"));
	try {
		cpSync(join(ROOT, "src"), join(dir, "src"), { recursive: true });
		for (const file of WEB) {
			mkdirSync(dirname(join(dir, "web", file)), { recursive: true });
			cpSync(join(ROOT, "web", file), join(dir, "web", file));
		}
		const target = join(dir, mutant.file);
		const lines = readFileSync(target, "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		writeFileSync(target, lines.join("\n"));
		return { ...mutant, ...await runGuardsInChild(SPEC, dir) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("Todo 20 guard tests kill a seeded sample of code mutants of src/app-download.ts and the APK parts of src/cli/pair.ts", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 240_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC, runDownloadMutant);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runDownloadMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-app-download-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "plan Todo 20 src/app-download.ts, src/cli/pair.ts (APK)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
