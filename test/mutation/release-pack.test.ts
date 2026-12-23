import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, sampleMutants, type Mutant, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS, PACK_FILE, ROOT } from "../unit/release-pack.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// scripts/release-pack.ts imports src/ and scripts/ modules, so each mutant gets a copy of both, and its guards run in a child
// process with a hard 30 s timeout (a timeout counts as killed).

const EQUIVALENT: Record<string, string> = {
	"scripts/release-pack.ts#equality-flip#0#privateList: source.kind === \"legacy-list\" ? source.path : null,":
		"Bug 299: deps.scan always passes baselineSource, so runScan loads the private set from it (scripts/secret-scan.ts:252); privateList only fills report.privateStrings.list, and scan() returns only counts.total and counts.failing, so no caller can observe it",
};
const MUTANT_TIMEOUT_MS = 30_000;
const CHILD = join(import.meta.dir, "release-pack.child.ts");

async function runMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-"));
	try {
		cpSync(join(ROOT, "src"), join(dir, "src"), { recursive: true });
		cpSync(join(ROOT, "scripts"), join(dir, "scripts"), { recursive: true });
		const target = join(dir, mutant.file);
		const lines = readFileSync(target, "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		writeFileSync(target, lines.join("\n"));
		const env = { ...process.env };
		delete env.ZIGMINI_REGISTRY_URL;
		const child = Bun.spawn(["bun", CHILD, target], { cwd: ROOT, env, stdout: "pipe", stderr: "pipe", timeout: MUTANT_TIMEOUT_MS, killSignal: "SIGKILL" });
		const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		if (child.signalCode !== null) return { ...mutant, killedBy: `timeout: no verdict in ${MUTANT_TIMEOUT_MS} ms (${child.signalCode})` };
		const verdict = stdout.split("\n").find((line) => line.startsWith("KILLED ") || line === "SURVIVED");
		if (code === 0 && verdict === "SURVIVED") return { ...mutant, killedBy: null };
		return { ...mutant, killedBy: verdict?.slice("KILLED ".length) ?? `crash: exit ${code} ${stderr.trim().split("\n").at(-1) ?? ""}` };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("release-pack guard tests kill a seeded sample of mutants of scripts/release-pack.ts", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 1_080_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	const control = await runMutant({ ...candidates[0]!, id: `control-${PACK_FILE}`, after: candidates[0]!.before });
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-release-pack-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "npm-distribution Todo 28 scripts/release-pack.ts", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 1_200_000);
