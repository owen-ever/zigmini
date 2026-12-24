import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { requireOperators, sampleMutants, type Mutant, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { GUARDS, LIB } from "../unit/voice-host.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The shared mutator only knows TypeScript operators, so this run enumerates shell operators on host/voice/lib.sh.
// The mutated copy sits next to lib.sh because the library resolves the checkout from its own directory; it is always removed.

const FILE = "host/voice/lib.sh";

/** Mutants that cannot change an observable outcome, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	[`${FILE}#relational-flip#0#if { [ -n "$owner" ] && ! kill -0 "$owner" 2>/dev/null; } || { [ -z "$owner" ] && [ "$tries" -ge 25 ]; }; then`]:
		"takes over a lock without a PID one 0.2 s poll later (26 instead of 25 polls); same outcome",
	[`${FILE}#relational-flip#0#if [ "$tries" -ge "$max" ]; then`]: "gives up one 0.2 s poll later; same outcome",
	[`${FILE}#relational-flip#0#elif [ "$tries" -ge $((max + 25)) ]; then`]: "gives up one 0.2 s poll later; same outcome",
	[`${FILE}#statement-deletion#0#continue`]: "after removing a stale lock the loop retries mkdir one 0.2 s poll later instead of at once; same outcome",
	// The three identical disown lines share one id, so only the first is enumerated.
	[`${FILE}#statement-deletion#0#disown`]: "a non-interactive bash never sends SIGHUP to its jobs on exit (huponexit is for interactive login shells) and the servers run under nohup; removing disown changes nothing observable",
};

// failure-swallow only targets failures a guard can cause: a server that never gets ready, a held lock and a stop whose
// port never frees (stubbed lsof/ps on the STT port). The mlx-serve and TTS stop lines repeat the STT pattern and are
// left out to keep the run inside its budget; disk-write failures inside run/ are not produced in a test.
const SWALLOWABLE = /voice_start_|voice_wait_for|voice_lock \|\||voice_stop_server "STT|voice_stop_all/;
const SHELL_OPERATORS: readonly { operator: string; pattern: RegExp; replace: (match: string) => string; line?: RegExp }[] = [
	{ operator: "setting-flip", pattern: /(?<= = )(?:on|off)(?= \])/g, replace: (m) => m === "on" ? "off" : "on" },
	{ operator: "mode-flip", pattern: /(?<= = )boot(?= \])/g, replace: () => "apply" },
	{ operator: "relational-flip", pattern: /-(?:ge|gt|eq|lt)(?= )/g, replace: (m) => ({ "-ge": "-gt", "-gt": "-ge", "-eq": "-ne", "-lt": "-le" })[m]! },
	{ operator: "failure-swallow", pattern: /\|\| return 1/g, replace: () => "|| true", line: SWALLOWABLE },
	{ operator: "failure-swallow", pattern: /\|\| rc=1/g, replace: () => "|| true", line: SWALLOWABLE },
	{ operator: "return-change", pattern: /(?<!\|\| )return [12]\b/g, replace: () => "return 0" },
	{ operator: "negation-removal", pattern: /! (?=kill|mkdir|\{)/g, replace: () => "" },
	{ operator: "matcher-widening", pattern: /"(?:server\.py|mlx-serve)"/g, replace: () => '"python"' },
	{ operator: "test-flip", pattern: /\[ -[nz] /g, replace: (m) => m === "[ -n " ? "[ -z " : "[ -n " },
];
const DELETABLE = /^(?:rm -rf "\$dir"|voice_unlock|kill -TERM \$pids 2>\/dev\/null|echo "\$\$" >"\$dir\/pid"|disown|continue|for which in stt mlx tts; do .*|voice_stop_all \|\| rc=1|voice_lock \|\| return 1)$/;

function enumerateShellMutants(): Mutant[] {
	const lines = readFileSync(LIB, "utf8").split("\n");
	const mutants: Mutant[] = [];
	const seen = new Set<string>();
	lines.forEach((before, index) => {
		const code = before.trim();
		if (!code || code.startsWith("#")) return;
		const add = (operator: string, occurrence: number, after: string) => {
			const id = `${FILE}#${operator}#${occurrence}#${code}`;
			if (after === before || seen.has(id)) return;
			seen.add(id);
			mutants.push({ id, file: FILE, line: index + 1, operator, before, after });
		};
		for (const { operator, pattern, replace, line } of SHELL_OPERATORS) {
			if (line && !line.test(code)) continue;
			let occurrence = 0;
			for (const match of before.matchAll(pattern)) {
				const at = match.index!;
				add(operator, occurrence++, before.slice(0, at) + replace(match[0]) + before.slice(at + match[0].length));
			}
		}
		if (DELETABLE.test(code)) add("statement-deletion", 0, before.replace(code, ":"));
	});
	// Bug 752: an operator whose code is gone fails here instead of dropping out of the candidates.
	requireOperators(SHELL_OPERATORS.map(({ operator }) => ({ name: operator })), mutants);
	return mutants;
}

async function runShellMutant(mutant: Mutant): Promise<MutantResult> {
	const lines = readFileSync(LIB, "utf8").split("\n");
	if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
	lines[mutant.line - 1] = mutant.after;
	const script = join(LIB, "..", `.lib-mutant-${process.pid}.sh`);
	writeFileSync(script, lines.join("\n"));
	try {
		for (const guard of GUARDS) {
			try {
				await guard.run(script);
			} catch (error) {
				return { ...mutant, killedBy: `${guard.name}: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}` };
			}
		}
		return { ...mutant, killedBy: null };
	} finally {
		rmSync(script, { force: true });
	}
}

// Each mutant runs the guards in order until one fails, so one mutant costs at most one full guard pass (about 15 s on
// average under load in the Wave 2 gate, 30-40 s for the full pass). The run budget scales with the sample: a full run
// (ZGW_MUTATION_COUNT at or above the candidate count) samples every candidate, which a fixed 330 s budget never fit.
const MUTANT_LIMIT_MS = Number(process.env.ZGW_MUTATION_MUTANT_MS ?? 90_000);
const MUTANT_AVERAGE_MS = 25_000;
const COUNT = Number(process.env.ZGW_MUTATION_COUNT ?? 12);
const SAMPLE_SIZE = Math.min(COUNT, enumerateShellMutants().length - Object.keys(EQUIVALENT).length);
const BUDGET_MS = Number(process.env.ZGW_MUTATION_BUDGET_MS ?? (SAMPLE_SIZE + 1) * MUTANT_AVERAGE_MS);

test("improvement 71 guard tests kill a seeded sample of shell mutants of host/voice/lib.sh", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = COUNT;
	const budgetMs = BUDGET_MS;
	const all = enumerateShellMutants();
	for (const id of Object.keys(EQUIVALENT)) expect(all.some((mutant) => mutant.id === id)).toBe(true);
	const candidates = all.filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length} budgetMs=${budgetMs} mutantLimitMs=${MUTANT_LIMIT_MS}`);
	const started = performance.now();
	const control = await runShellMutant({ ...sample[0]!, id: "control", after: sample[0]!.before });
	expect(control.killedBy).toBeNull();
	console.log(`MUTATION_CONTROL ms=${Math.round(performance.now() - started)}`);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const mutantStarted = performance.now();
		const result = await runShellMutant(mutant);
		const mutantMs = Math.round(performance.now() - mutantStarted);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy, ms: mutantMs })}`);
		if (mutantMs > MUTANT_LIMIT_MS) throw new Error(`mutation_mutant_timeout ${mutantMs} ms > ${MUTANT_LIMIT_MS} ms: ${mutant.id} (seed ${seed})`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-voice-host-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "improvement 71 host voice library (host/voice/lib.sh)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, BUDGET_MS + MUTANT_LIMIT_MS + 60_000);
