#!/usr/bin/env bun
/**
 * Improvement 514 E, steps 5 and 6 (prepared by todo 6, run by the orchestrator): mutation suites beside a bounded test
 * load, with load sampling and one JSON result.
 *
 *   overlap (inside ONE mutation slot, so nested commands take no slot):
 *     env -u ZIGMINI_HOME -u ZGW_HOME bun ~/Developer/zigmini-gateway-wt/heavy-known-good-a094f6da/host/heavy-slot.ts \
 *       run mutation --limit 30 -- bun .omo/evidence/heavy-slots-514/task-6-overlap.ts overlap --out <dir outside the repo> \
 *       [--rounds 1] [--seed <n>] [--compare <solo result.json>] [--until <minutes>] [--base <load1>,<cpu share>]
 *     With --base no mutation run starts before load1 has reached that value (at most 10 minutes), and the check ends with exit 4
 *     when it is not reached or when a median taken beside the mutation runs is lower: such a load does not count.
 *     With --until no new run starts after that many minutes, and exit 3 says that runs are left: the same command in the next
 *     slot goes on with them from <out>/result.json, only at the same commit. A failed run stays failed and is never run again.
 *   solo (same, without load; the fixed-seed reference):   ... task-6-overlap.ts solo --out <dir> --seed <n>
 *   sample (inside a test slot, around a real test:all):   ... run test -- bun .omo/evidence/heavy-slots-514/task-6-overlap.ts \
 *       sample --out <dir> -- bun run test:all
 *
 * The load is a bounded part of test:all with two test process trees: unit files in batches of --batch (default 25) and
 * contract files one at a time (they start an engine), each tree in a loop over its files. Each tree checks <out>/stop
 * between batches and never stops a batch in the middle; the script writes the stop file when the mutation runs end
 * and waits for both trees. Creating <out>/stop by hand also ends the mutation loop between runs.
 * Every 15 s (overlap: every 5 s; only samples taken while the mutation runs go count, the others are kept as `outside`)
 * it samples load1 (sysctl vm.loadavg) and the CPU share of the measured process trees (sum of %cpu of their
 * descendants / (CPUs x 100)). Each mutation run is `bun scripts/mutation-run.ts <suite file>` with ZGW_MUTATION_SEED
 * (--seed, else a fresh random seed per run) and ZGW_MUTATION_EVIDENCE_DIR=<out>/mutation-evidence. <out>/result.json is
 * rewritten after every run: per run the seed, exit code, wall time, MUTATION_CONTROL, failure markers and the MUTANT
 * lines with their verdicts; the samples with their medians; with --compare, the per-mutant verdict differences against
 * a solo result of the same seed. Exit 0 only when every run passed without a failure marker (and, with --compare,
 * every verdict matched); 1 otherwise; 2 on a usage error or outside the expected slot.
 */
import { chownSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { join, relative, resolve } from "node:path";
import type { Subprocess } from "bun";
import { needsContractEngine, parseTimingList, plan, runEnv, suiteFiles, LIST_FILE } from "../../../scripts/test-split.ts";
import { removeOwnedTemp } from "../../../test/fixtures/owned-temp.ts";

const ROOT = resolve(import.meta.dir, "../../..");
const SUITES = ["engine-5179-restart-contract.test.ts", "engine-5179-settle-order.test.ts", "engine-5148-compaction.test.ts"] as const;
const MARKERS = ["mutation_control_slow", "mutation_budget_exceeded", "MUTATION_FILE_TIMEOUT", "MUTATION_TOTAL_TIMEOUT"] as const;
const SAMPLE_MS = 15_000;
const BESIDE_SAMPLE_MS = 5_000;
const WARM_LIMIT_MS = 600_000;

type Mode = "overlap" | "solo" | "sample";
interface Options { mode: Mode; out: string; rounds: number; seed: number | null; batch: number; compare: string | null; until: number | null; base: { load1: number; cpuShare: number } | null; command: string[] }
interface Mutant { readonly key: string; readonly verdict: string; readonly killedBy: string | null }
interface Run { round: number; suite: string; seed: number; exit: number; ms: number; control: string[]; markers: string[]; mutants: Mutant[]; result: string | null }
interface Sample { at: string; load1: number; cpuShare: number }

function usage(error: string): never {
	console.error(`task-6-overlap: ${error}\nusage: task-6-overlap.ts <overlap|solo|sample> --out <dir> [--rounds n] [--seed n] [--batch n] [--compare file] [-- command]`);
	process.exit(2);
}

function parse(argv: readonly string[]): Options {
	const mode = argv[0];
	if (mode !== "overlap" && mode !== "solo" && mode !== "sample") usage(`unknown mode ${mode ?? "(none)"}`);
	const options: Options = { mode, out: "", rounds: 1, seed: null, batch: 25, compare: null, until: null, base: null, command: [] };
	for (let i = 1; i < argv.length; i++) {
		const [arg, value] = [argv[i]!, argv[i + 1]];
		if (arg === "--") { options.command = argv.slice(i + 1); break; }
		if (value === undefined) usage(`${arg} needs a value`);
		if (arg === "--out") options.out = resolve(value);
		else if (arg === "--rounds") options.rounds = Number(value);
		else if (arg === "--seed") options.seed = Number(value);
		else if (arg === "--batch") options.batch = Number(value);
		else if (arg === "--compare") options.compare = resolve(value);
		else if (arg === "--until") options.until = Number(value);
		else if (arg === "--base") {
			const [load1, cpuShare] = value.split(",").map(Number);
			if (!(load1! > 0) || !(cpuShare! > 0)) usage("--base is <load1>,<cpu share>");
			options.base = { load1: load1!, cpuShare: cpuShare! };
		}
		else usage(`unknown option ${arg}`);
		i++;
	}
	if (!options.out) usage("--out is required");
	if (!relative(ROOT, options.out).startsWith("..")) usage("--out must be outside the repository (test:all's tree check)");
	if (!(options.rounds >= 1 && Number.isInteger(options.rounds)) || !(options.batch >= 1)) usage("--rounds and --batch must be positive integers");
	if (options.seed !== null && !Number.isInteger(options.seed)) usage("--seed must be an integer");
	if (options.until !== null && !(options.until > 0)) usage("--until must be a number of minutes");
	if (mode === "sample" ? options.command.length === 0 : process.env.ZGW_HEAVY_SLOT !== "mutation") {
		usage(mode === "sample" ? "sample needs a command after --" : "run it inside one mutation slot (ZGW_HEAVY_SLOT=mutation)");
	}
	return options;
}

const median = (values: readonly number[]): number | null => {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/** load1 and the CPU share of the descendants of `roots` (the roots included). */
async function sample(roots: readonly number[]): Promise<Sample> {
	const load1 = Number((await Bun.$`/usr/sbin/sysctl -n vm.loadavg`.quiet().text()).trim().replace(/[{}]/g, "").trim().split(/\s+/)[0]);
	const rows = (await Bun.$`/bin/ps -A -o pid=,ppid=,%cpu=`.quiet().text()).trim().split("\n").map((line) => line.trim().split(/\s+/).map(Number));
	const tree = new Set(roots);
	for (let grew = true; grew;) {
		grew = false;
		for (const [pid, ppid] of rows) if (!tree.has(pid!) && tree.has(ppid!)) { tree.add(pid!); grew = true; }
	}
	const cpu = rows.filter(([pid]) => tree.has(pid!)).reduce((sum, row) => sum + (row[2] ?? 0), 0);
	return { at: new Date().toISOString(), load1, cpuShare: Number((cpu / (cpus().length * 100)).toFixed(4)) };
}

/** Load files that failed beside the mutation runs: written down, they do not decide the check. */
const loadFailures: { tree: string; exit: number; files: readonly string[] }[] = [];

/** One load tree: runs `batches` in a loop, each as `bun test` in its own temp TMPDIR, until the stop file exists. */
async function loadTree(name: string, batches: readonly (readonly string[])[], stop: string, log: string, children: Set<Subprocess>): Promise<number> {
	let runs = 0;
	for (let i = 0; !existsSync(stop); i = (i + 1) % batches.length) {
		const tmp = mkdtempSync("/tmp/zgw-test-");
		chownSync(tmp, process.getuid!(), process.getgid!());
		const child = Bun.spawn([process.execPath, "test", ...batches[i]!.map((file) => `./${file}`)],
			{ cwd: ROOT, env: runEnv(process.env, tmp), stdout: Bun.file(`${log}.${runs}.out.log`), stderr: Bun.file(`${log}.${runs}.err.log`) });
		children.add(child);
		const code = await child.exited;
		children.delete(child);
		removeOwnedTemp(tmp);
		console.log(`OVERLAP_LOAD tree=${name} batch=${i} exit=${code}`);
		if (code !== 0) loadFailures.push({ tree: name, exit: code, files: batches[i]! });
		runs++;
	}
	return runs;
}

function mutantsOf(output: string): Mutant[] {
	return output.split("\n").filter((line) => line.startsWith("MUTANT ")).map((line) => {
		const item = JSON.parse(line.slice("MUTANT ".length)) as Record<string, unknown>;
		const killedBy = typeof item.killedBy === "string" ? item.killedBy : null;
		const verdict = typeof item.verdict === "string" ? item.verdict : killedBy === null ? "survived" : killedBy.startsWith("timeout:") ? "timeout" : "killed";
		return { key: JSON.stringify([item.file, item.line, item.operator, item.after]), verdict, killedBy };
	});
}

async function mutationRun(round: number, suite: string, options: Options): Promise<Run> {
	const seed = options.seed ?? Math.floor(Math.random() * 2 ** 31);
	const started = performance.now();
	const child = Bun.spawn([process.execPath, "scripts/mutation-run.ts", suite], { cwd: ROOT, stdout: "pipe", stderr: "pipe",
		env: { ...process.env, ZGW_MUTATION_SEED: String(seed), ZGW_MUTATION_EVIDENCE_DIR: join(options.out, "mutation-evidence") } });
	const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	const output = `${stdout}${stderr}`;
	writeFileSync(join(options.out, `run-${round}-${suite}.log`), output);
	return { round, suite, seed, exit, ms: Math.round(performance.now() - started),
		control: output.split("\n").filter((line) => line.startsWith("MUTATION_CONTROL ")),
		markers: MARKERS.filter((marker) => output.includes(marker)), mutants: mutantsOf(output),
		result: output.split("\n").find((line) => line.startsWith("MUTATION_RESULT ")) ?? null };
}

function differences(runs: readonly Run[], file: string): { suite: string; key: string; solo: string; loaded: string }[] {
	const solo = JSON.parse(readFileSync(file, "utf8")) as { runs: Run[] };
	const found: { suite: string; key: string; solo: string; loaded: string }[] = [];
	for (const run of runs) {
		const reference = solo.runs.find((item) => item.suite === run.suite && item.seed === run.seed);
		if (!reference) { found.push({ suite: run.suite, key: "(run)", solo: "missing", loaded: `seed ${run.seed}` }); continue; }
		const verdicts = new Map(reference.mutants.map((mutant) => [mutant.key, mutant.verdict]));
		for (const mutant of run.mutants) if (verdicts.get(mutant.key) !== mutant.verdict) found.push({ suite: run.suite, key: mutant.key, solo: verdicts.get(mutant.key) ?? "missing", loaded: mutant.verdict });
		const loaded = new Set(run.mutants.map((mutant) => mutant.key));
		for (const [key, verdict] of verdicts) if (!loaded.has(key)) found.push({ suite: run.suite, key, solo: verdict, loaded: "missing" });
	}
	return found;
}

const begun = performance.now();
const options = parse(process.argv.slice(2));
mkdirSync(options.out, { recursive: true });
const stop = join(options.out, "stop");
const seedPolicy = options.seed === null ? "fresh" : `fixed ${options.seed}`;
const commit = (await Bun.$`git -C ${ROOT} rev-parse HEAD`.quiet().text()).trim();
interface Earlier { mode: Mode; rounds: number; seedPolicy: string; commit: string; slot: number; runs: Run[]; samples: Sample[]; loadFailures: typeof loadFailures }
const earlier = existsSync(join(options.out, "result.json")) ? JSON.parse(readFileSync(join(options.out, "result.json"), "utf8")) as Earlier : null;
if (earlier && (earlier.mode !== options.mode || earlier.rounds !== options.rounds || earlier.seedPolicy !== seedPolicy || earlier.commit !== commit)) usage("--out holds the result of another run or commit");
const slot = (earlier?.slot ?? 0) + 1;
rmSync(stop, { force: true });
const children = new Set<Subprocess>();
loadFailures.push(...(earlier?.loadFailures ?? []));
const samples: Sample[] = earlier?.samples ?? [];
/** Samples before the first and after the last mutation run of a slot: shown, never counted. */
const outside: Sample[] = [];
let beside = options.mode !== "overlap";
const runs: Run[] = earlier?.runs ?? [];
const roots: number[] = [];
const extras: Record<string, unknown> = {};
const record = (extra: Record<string, unknown> = {}) => writeFileSync(join(options.out, "result.json"), `${JSON.stringify({
	mode: options.mode, rounds: options.rounds, seedPolicy, commit, slot, cpus: cpus().length, loadFailures,
	medianLoad1: median(samples.map((item) => item.load1)), medianCpuShare: median(samples.map((item) => item.cpuShare)), base: options.base, runs, samples, outside, ...Object.assign(extras, extra),
}, null, 2)}\n`);
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => {
	writeFileSync(stop, `${signal}\n`);
	record({ interrupted: signal });
	process.exit(signal === "SIGINT" ? 130 : signal === "SIGTERM" ? 143 : 129);
});
const sampler = setInterval(() => { void sample(roots).then((item) => (beside ? samples : outside).push(item)); }, options.mode === "overlap" ? BESIDE_SAMPLE_MS : SAMPLE_MS);

if (needsContractEngine(process.env) && options.mode !== "sample") {
	const { buildContractEngine } = await import("../../../test/fixtures/contract-engine.ts");
	process.env.ZGW_OMO_BIN = await buildContractEngine();
}
let exit = 0;
if (options.mode === "sample") {
	const child = Bun.spawn(options.command, { cwd: ROOT, stdio: ["inherit", "inherit", "inherit"] });
	roots.push(child.pid);
	exit = await child.exited;
} else {
	const timing = parseTimingList(readFileSync(join(ROOT, LIST_FILE), "utf8"));
	const unit = plan(suiteFiles(ROOT, "unit"), timing, "unit").shared;
	const contract = plan(suiteFiles(ROOT, "contract"), timing, "contract").shared;
	const unitBatches = Array.from({ length: Math.ceil(unit.length / options.batch) }, (_, i) => unit.slice(i * options.batch, (i + 1) * options.batch));
	const trees = options.mode === "overlap"
		? [loadTree("unit", unitBatches, stop, join(options.out, `load-${slot}-unit`), children), loadTree("contract", contract.map((file) => [file]), stop, join(options.out, `load-${slot}-contract`), children)]
		: [];
	const watch = setInterval(() => { roots.splice(0, roots.length, ...[...children].map((child) => child.pid)); }, 1_000);
	const warm = () => options.mode !== "overlap" || options.base === null || (outside.at(-1)?.load1 ?? 0) >= options.base.load1;
	const warmUntil = performance.now() + WARM_LIMIT_MS;
	while (!warm() && !existsSync(stop) && performance.now() < warmUntil) await Bun.sleep(1_000);
	const loaded = warm();
	console.log(`OVERLAP_WARM loaded=${loaded} load1=${outside.at(-1)?.load1 ?? "none"} seconds=${Math.round((performance.now() - begun) / 1000)}`);
	beside = loaded;
	let left = 0;
	for (let round = 1; round <= options.rounds; round++) {
		for (const suite of SUITES) {
			if (runs.some((run) => run.round === round && run.suite === suite)) continue;
			if (!loaded || existsSync(stop) || (options.until !== null && performance.now() - begun > options.until * 60_000)) { left++; continue; }
			const run = await mutationRun(round, suite, options);
			runs.push(run);
			console.log(`OVERLAP_RUN round=${round} suite=${suite} seed=${run.seed} exit=${run.exit} ms=${run.ms} markers=${run.markers.join(",") || "none"} mutants=${run.mutants.length}`);
			record();
		}
	}
	if (options.mode === "overlap") beside = false;
	writeFileSync(stop, "mutation runs ended\n");
	const loadRuns = await Promise.all(trees);
	clearInterval(watch);
	const diff = options.compare === null ? null : differences(runs, options.compare);
	exit = runs.some((run) => run.exit !== 0 || run.markers.length > 0) || (diff !== null && diff.length > 0) ? 1 : !loaded ? 4 : left > 0 ? 3 : 0;
	const { base } = options;
	if (exit === 0 && base !== null && ((median(samples.map((item) => item.load1)) ?? 0) < base.load1 || (median(samples.map((item) => item.cpuShare)) ?? 0) < base.cpuShare)) exit = 4;
	record({ loadRuns, verdictDifferences: diff, left });
}
clearInterval(sampler);
record();
console.log(`OVERLAP_RESULT mode=${options.mode} runs=${runs.length} exit=${exit} result=${join(options.out, "result.json").replace(process.env.HOME ?? "\u0000", "~")}`);
process.exit(exit);
