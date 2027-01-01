/**
 * Every code mutant of the lines that this branch changed in a file the guards watch, in an order that a new seed picks. The suites in test/mutation take a sample
 * of the whole file, so most of their mutants would be of other lines.
 *   bun mutate-lines.ts <base commit> <folder for the records> [suite...]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants } from "../../../test/fixtures/mutation.ts";

const ROOT = join(import.meta.dir, "../../..");
const [base, out, ...only] = process.argv.slice(2) as [string, string, ...string[]];
const guards = (name: string) => join(ROOT, `test/unit/${name}.guards.ts`);
const SUITES: Record<string, { readonly spec: GuardSpec; readonly operators: readonly MutationOperator[]; readonly equivalent?: Readonly<Record<string, string>> }> = {
	"update-helper": { spec: { module: guards("update-helper"), timeoutMs: 30_000 }, operators: [RELATIONAL_FLIP,
		{ name: "idle-line-never-ends", pattern: / \.\.\.BUN_IDLE,/g, replace: () => "" },
		{ name: "idle-line-in-milliseconds", pattern: /STALL_MS \/ 1000/g, replace: () => "STALL_MS" },
		{ name: "dead-line-not-known", pattern: /Connection\\w\+\|/g, replace: () => "" }],
		equivalent: { 'src/update/cli.ts#boolean-flip#0#const child = Bun.spawn([...args], { cwd, env: { ...process.env, ...BUN_IDLE, ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe", windowsHide: true });':
			"windowsHide only keeps a console window from showing on Windows; a Mac ignores the option (test/unit/windows-hide.test.ts requires it at every site)" } },
	"engine-artifact-install": { spec: { module: guards("engine-artifact-install"), timeoutMs: 20_000 }, operators: [RELATIONAL_FLIP] },
	"usage-web": { spec: { module: guards("usage-web"), copy: ["web/usage.js", "web/app.js"] }, operators: [RELATIONAL_FLIP, NUMBER_SHIFT] },
	"insight-web": { spec: { module: guards("insight-web"), copy: ["web/insight.js"] }, operators: [RELATIONAL_FLIP, NUMBER_SHIFT] },
};

/** The line numbers of `file` that are new since `base`; all of a file that git does not know yet. */
function changed(file: string): (line: number) => boolean {
	const git = (...args: string[]) => Bun.spawnSync(["git", "-C", ROOT, ...args], { stdout: "pipe" }).stdout.toString();
	if (git("ls-tree", base, "--", file) === "") return () => true;
	const lines = new Set<number>();
	for (const [, from, count] of git("diff", "-U0", base, "--", file).matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)) for (let at = 0; at < Number(count ?? 1); at++) lines.add(Number(from) + at);
	return (line) => lines.has(line);
}

let survived = 0;
for (const [name, { spec, operators, equivalent = {} }] of Object.entries(SUITES)) {
	if (only.length > 0 && !only.includes(name)) continue;
	const { MUTATION_REGIONS } = await import(spec.module as string) as { readonly MUTATION_REGIONS: Parameters<typeof enumerateMutants>[0] };
	const files = new Map([...new Set(MUTATION_REGIONS.map(({ file }) => file))].map((file) => [file, changed(file)] as const));
	const found = enumerateMutants(MUTATION_REGIONS, operators).filter((mutant) => files.get(mutant.file)!(mutant.line));
	const candidates = found.filter((mutant) => !(mutant.id in equivalent));
	const seed = crypto.getRandomValues(new Uint32Array(1))[0]! % 2 ** 31;
	console.log(`LINES ${name}: seed=${seed} mutants=${candidates.length} excluded=${found.length - candidates.length}`);
	if (candidates.length === 0) continue;
	const order = sampleMutants(candidates, seed, candidates.length);
	await runControl(order[0]!, spec);
	const results: MutantResult[] = [];
	for (const mutant of order) {
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy, verdict: result.verdict })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	survived += survivors.length;
	console.log(`LINES_RESULT ${name}: seed=${seed} killed=${results.length - survivors.length}/${results.length}${survivors.map((id) => `\n  SURVIVED ${id}`).join("")}`);
	mkdirSync(out, { recursive: true });
	writeFileSync(join(out, `${new Date().toISOString().replaceAll(":", "")}-lines-${name}-seed${seed}.json`), `${JSON.stringify({ base, suite: name, seed, excluded: equivalent, results, survivors }, null, 2)}\n`);
}
process.exit(survived === 0 ? 0 : 1);
