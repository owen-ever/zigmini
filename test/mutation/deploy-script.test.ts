import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS, ROOT } from "../unit/deploy-script.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The shared mutator only knows TypeScript operators, so this run enumerates shell operators on the bug 52 lines of deploy.sh.
// The mutated copy sits next to deploy.sh because the script resolves its checkout from its own directory; it is always removed.

const EQUIVALENT: Record<string, string> = {};
const FILE = "deploy.sh";
const SHELL_OPERATORS: readonly { operator: string; match: RegExp; after: (line: string) => string }[] = [
	{ operator: "negation-removal", match: /^if ! bun install/, after: (line) => line.replace("if ! ", "if ") },
	{ operator: "flag-deletion", match: /bun install --frozen-lockfile; then$/, after: (line) => line.replace(" --frozen-lockfile", "") },
	{ operator: "exit-code-change", match: /^\texit 1$/, after: () => "\texit 0" },
	{ operator: "statement-deletion", match: /^\texit 1$/, after: () => "\t:" },
	{ operator: "statement-deletion", match: /^\techo "  의존성 설치/, after: () => "\t:" },
	{ operator: "statement-deletion", match: /^bun run typecheck$/, after: () => ":" },
];

function enumerateShellMutants(): Mutant[] {
	const lines = readFileSync(join(ROOT, FILE), "utf8").split("\n");
	const mutants: Mutant[] = [];
	lines.forEach((before, index) => {
		for (const { operator, match, after } of SHELL_OPERATORS) {
			if (!match.test(before)) continue;
			const id = `${FILE}#${operator}#${before.trim()}`;
			if (!mutants.some((mutant) => mutant.id === id)) mutants.push({ id, file: FILE, line: index + 1, operator, before, after: after(before) });
		}
	});
	return mutants;
}

async function runShellMutant(mutant: Mutant): Promise<MutantResult> {
	const lines = readFileSync(join(ROOT, FILE), "utf8").split("\n");
	if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
	lines[mutant.line - 1] = mutant.after;
	const script = join(ROOT, `.deploy-mutant-${process.pid}.sh`);
	writeFileSync(script, lines.join("\n"));
	try {
		for (const guard of GUARDS) {
			try {
				await guard.run(script);
			} catch {
				return { ...mutant, killedBy: guard.name };
			}
		}
		return { ...mutant, killedBy: null };
	} finally {
		rmSync(script, { force: true });
	}
}

test("bug 52 guard tests kill a seeded sample of shell mutants of the deploy.sh install step", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 6);
	const budgetMs = 60_000;
	const candidates = enumerateShellMutants().filter((mutant) => !(mutant.id in EQUIVALENT));
	expect(candidates.length).toBe(SHELL_OPERATORS.length);
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	const control = await runShellMutant({ ...sample[0]!, id: "control", after: sample[0]!.before });
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runShellMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-deploy-script-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 52 deploy.sh install step", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 90_000);
