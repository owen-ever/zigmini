import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requireOperators, sampleMutants, type Mutant, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { processesOf } from "../unit/android-build-lock.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Mutates the bug 65 process cleanup in the build-lock test harness and runs the bug 65 leak check plus the bug 53 guards
// against modules imported from the mutated copy.

type Harness = typeof import("../unit/android-build-lock.guards.ts");

const ROOT = join(import.meta.dir, "../..");
const HARNESS = "test/unit/android-build-lock.guards.ts";
const SCRIPT = join(ROOT, "android/build.sh");
const REGIONS: readonly { from: string; to: string }[] = [
	{ from: "\t\t\tstdin: \"ignore\"", to: "\t\t});" },
	{ from: "\tconst signal = ", to: "\treturn { dir, lock" },
];
const EQUIVALENT: Record<string, string> = {
	"statement-deletion#0#rmSync(dir, { recursive: true, force: true });": "bug 141: cleanup first awaits the sandbox reaper, which removes the sandbox before it exits, so this rmSync never finds the dir; it stays only as a second line of defence",
	"boolean-flip#0#rmSync(dir, { recursive: true, force: true });": "bug 141: cleanup first awaits the sandbox reaper, which removes the sandbox before it exits, so this rmSync never finds the dir; it stays only as a second line of defence",
	"statement-deletion#0#await Promise.all(runs.map((run) => run.proc.exited));": "the next line waits for EOF on the pipes that build.sh itself holds, so it already waits for build.sh to exit",
	"statement-deletion#0#await within(Promise.all(runs.map((run) => run.closed)), 5_000, `bug 65: a process of ${dir} still holds the build output pipes`);": "removes only the wait after the group SIGKILL; the kill still ends every process, so a leftover is visible only in a sub-millisecond race and detecting it needs a timing assertion",
	"equality-flip#1#if (code !== \"ESRCH\" && code !== \"EPERM\") throw error;": "EPERM comes only when every member of the group is an unreaped zombie; the guards cannot create that state on demand, so the mutant shows only in a race",
	"boolean-flip#1#rmSync(dir, { recursive: true, force: true });": "mkdtemp created the sandbox and nothing else removes it, so it always exists at cleanup; force only ignores a missing path",
};
const OPERATORS: readonly { name: string; pattern: RegExp; replace: (match: string) => string }[] = [
	{ name: "boolean-flip", pattern: /\b(?:true|false)\b/g, replace: (m) => m === "true" ? "false" : "true" },
	{ name: "equality-flip", pattern: /[!=]==/g, replace: (m) => m === "===" ? "!==" : "===" },
	{ name: "group-to-pid", pattern: /process\.kill\(-/g, replace: () => "process.kill(" },
	{ name: "signal-change", pattern: /"SIGKILL"/g, replace: () => '"SIGCONT"' },
];
const DELETABLE = /^(?:for \(const run of runs\) .*;|await .*;|rmSync\(.*\);)$/;

function enumerate(): Mutant[] {
	const lines = readFileSync(join(ROOT, HARNESS), "utf8").split("\n");
	const mutants: Mutant[] = [];
	for (const { from, to } of REGIONS) {
		const start = lines.findIndex((line) => line.startsWith(from));
		const end = lines.findIndex((line, i) => i > start && line.startsWith(to));
		if (start < 0 || end < start) throw new Error(`mutation_region_missing:${from}`);
		for (let i = start; i < end; i++) {
			const before = lines[i]!;
			const code = before.trim();
			if (!code || code.startsWith("//")) continue;
			const add = (operator: string, n: number, after: string) => {
				if (after !== before) mutants.push({ id: `${operator}#${n}#${code}`, file: HARNESS, line: i + 1, operator, before, after });
			};
			for (const { name, pattern, replace } of OPERATORS) {
				let n = 0;
				for (const m of before.matchAll(pattern)) add(name, n++, before.slice(0, m.index!) + replace(m[0]) + before.slice(m.index! + m[0].length));
			}
			if (DELETABLE.test(code)) add("statement-deletion", 0, before.replace(code, ""));
		}
	}
	// Bug 752: an operator whose code is gone fails here instead of dropping out of the candidates.
	requireOperators(OPERATORS, mutants);
	return mutants;
}

async function check(harness: Harness, sandboxes: string[]): Promise<void> {
	const report = await harness.leakCheck(harness.GUARDS[0]!, SCRIPT);
	if (!report.error.includes("ENOENT")) throw new Error(`bug 65 leak check: guard 1 did not fail on the missing lock pid: ${report.error}`);
	if (report.leftovers.length > 0 || report.sandboxLeft) throw new Error(`bug 65 leak check: leftovers=${JSON.stringify(report.leftovers)} sandboxLeft=${report.sandboxLeft}`);
	for (const guard of harness.GUARDS) {
		let timer: Timer | undefined;
		try {
			await Promise.race([guard.run(SCRIPT, (dir) => sandboxes.push(dir)), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("did not settle within 30 s")), 30_000); })]);
		} catch (error) {
			throw new Error(`${guard.name}: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}`);
		} finally {
			clearTimeout(timer);
		}
	}
}

async function runHarnessMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-harness-"));
	const sandboxes: string[] = [];
	try {
		const lines = readFileSync(join(ROOT, mutant.file), "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		// Bug 141: the copy sits in unit/ beside a fixtures/ copy of the sandbox reaper, as in the repo.
		mkdirSync(join(dir, "unit"));
		mkdirSync(join(dir, "fixtures"));
		copyFileSync(join(ROOT, "test/fixtures/build-lock-reaper.pl"), join(dir, "fixtures/build-lock-reaper.pl"));
		const file = join(dir, "unit", "android-build-lock.guards.ts");
		writeFileSync(file, lines.join("\n"));
		try {
			await check(await import(file) as Harness, sandboxes);
			return { ...mutant, killedBy: null };
		} catch (error) {
			return { ...mutant, killedBy: (error instanceof Error ? error.message : String(error)).split("\n")[0]! };
		}
	} finally {
		for (const sandbox of sandboxes) {
			for (const pid of processesOf(sandbox)) {
				try { process.kill(pid, "SIGKILL"); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
			}
			rmSync(sandbox, { recursive: true, force: true });
		}
		rmSync(dir, { recursive: true, force: true });
	}
}

test("bug 65 leak check kills a seeded sample of mutants of the build-lock harness cleanup", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 10);
	const budgetMs = 240_000;
	const candidates = enumerate().filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	const control = await runHarnessMutant({ ...sample[0]!, id: "control", after: sample[0]!.before });
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runHarnessMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-android-build-lock-cleanup-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 65 build-lock harness cleanup", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
