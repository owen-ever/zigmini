import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/update-helper.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/update-helper.guards.ts"), timeoutMs: 30_000 };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"src/update/helper.ts#boolean-flip#0#return await untouchedRollback(request, deps, { failure: { untouched: true, message }, ...steps });":
		"Bugs 299, 513: untouchedRollback reads only failure.message; untouched is the type tag of UntouchedFailure (src/update/strategy.ts:31) and no code on this path reads its value, so true and false give the same rollback and result",
	"src/update/target.ts#statement-deletion#0#if (text === null) return null;": "without the line JSON.parse(null) parses the string \"null\" to null, reading .omo of null throws inside the try, and the catch returns null: the same result",
	"src/update/install-list.ts#statement-deletion#0#return null;":
		"the catch of the global package.json read: without the line spec stays undefined (the read threw before assigning it), and the next line returns null for a spec that is no string: the same result",
	"src/update/helper.ts#boolean-flip#0#let fromRegistry = false;":
		"fromRegistry is read only in reinstall, which runs only after the pack step passed, and that step assigns it first; a pack step that throws returns before reinstall: the initial value is never read",
	"src/update/cli.ts#boolean-flip#0#const child = Bun.spawn([...args], { cwd, env: { ...process.env, ...BUN_IDLE, ...env }, stdin: \"ignore\", stdout: \"pipe\", stderr: \"pipe\", windowsHide: true });":
		"windowsHide only keeps a console window from showing on Windows; the program that runs, its output and its exit code are the same, and a Mac ignores the option (test/unit/windows-hide.test.ts requires it at every site)",
};

test("Todo 23 guard tests kill a seeded sample of code mutants of the update pre-check, helper and rollback", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 240_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		RELATIONAL_FLIP,
		// Bug 983: the consent to another engine license before the update.
		{ name: "accepted-license-asked-again", pattern: / && !input\.licenses\.includes\(license\.sha256\)/g, replace: () => "" },
		{ name: "license-asked-although-the-engine-stays", pattern: /engineChanged && license !== undefined/g, replace: () => "license !== undefined" },
		{ name: "app-gets-the-license-question", pattern: /input\.origin === "app" \? refuse\("license_required"/g, replace: () => 'input.origin === "cli" ? refuse("license_required"' },
		// Bug 1038: a line that brings nothing ends an install, and no command waits for it again.
		{ name: "idle-line-never-ends", pattern: / \.\.\.BUN_IDLE,/g, replace: () => "" },
		{ name: "idle-line-in-milliseconds", pattern: /STALL_MS \/ 1000/g, replace: () => "STALL_MS" },
		{ name: "dead-line-not-known", pattern: /Connection\\w\+\|/g, replace: () => "" },
		{ name: "another-license-accepted", pattern: /target\.license\?\.sha256 !== licenseSha256/g, replace: () => "target.license === undefined" },
	]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-update-helper-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "plan Todo 23 update pre-check, helper, rollback, state events and target (src/update/*.ts)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
