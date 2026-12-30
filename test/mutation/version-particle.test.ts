import { expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { overBudget, runControl, runMutant, sampleMutants, type GuardSpec, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { TEXT_ROOTS } from "../unit/version-particle.guards.ts";

// Local only (bun run test:mutation, before a dev merge). Bug 881: each mutant puts a particle back right after one version
// of a real sentence, and the walk over the texts has to find it.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/version-particle.guards.ts"), copy: TEXT_ROOTS };
const ROOT = join(import.meta.dir, "../..");
const PARTICLES = ["이", "가", "은", "는", "을", "를", "과", "와", "로", "으로", "(으)로"];
/** A version placeholder that the fixed wording keeps apart with a noun. */
const KEPT_APART = /(\$\{[\w.]+\}|\{\w+\}) (?=버전|엔진)/g;

function candidates(): Mutant[] {
	return TEXT_ROOTS.flatMap((folder) => readdirSync(join(ROOT, folder), { recursive: true, encoding: "utf8" })
		.filter((name) => /\.(?:ts|js|kt)$/.test(name)).sort()
		.flatMap((name) => {
			const file = `${folder}/${name.replaceAll("\\", "/")}`;
			return readFileSync(join(ROOT, file), "utf8").split("\n").flatMap((before, index) => [...before.matchAll(KEPT_APART)]
				.flatMap((match, nth) => PARTICLES.map((particle): Mutant => ({
					id: `${file}#particle-${particle}#${nth}#${before.trim()}`, file, line: index + 1, operator: `particle-${particle}`, before,
					after: before.slice(0, match.index) + match[1] + particle + before.slice(match.index + match[1]!.length),
				}))));
		}));
}

test("the version-particle guard kills a seeded sample of particles put back after a version", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 120_000;
	const all = candidates();
	const sample = sampleMutants(all, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${all.length}`);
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
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${Math.round(performance.now() - started)}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${new Date().toISOString().replaceAll(":", "")}-version-particle-seed${seed}.json`),
		`${JSON.stringify({ target: "bug 881 version particles", seed, count, candidates: all.length, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	expect(survivors).toEqual([]);
}, 180_000);
