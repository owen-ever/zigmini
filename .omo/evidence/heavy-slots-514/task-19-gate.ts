#!/usr/bin/env bun
/**
 * Improvement 514 todo 19: the final test:all with real heavy commands beside it, at a published total of 4.
 *
 * Runs inside ONE exclusive mutation slot of the known-good launcher, so the limit of the whole Mac holds. Everything it starts
 * takes its slot from the engine of this branch in an isolated runtime home whose capacity file says 4. The commands get the
 * clean environment without that home, so test:all reads the real security baseline by its default lookup.
 *   bun .omo/evidence/heavy-slots-514/task-19-gate.ts --out <folder> --beside <second worktree at the same commit> [--lanes 2] [--seed <n>] [--dry]
 * - test:all runs in the current worktree.
 * - --lanes N mutation runs at once work through every suite that the branch selects, in pieces, in the second worktree.
 *   0 when the overlap check of todo 6 failed: mutation then runs alone in slots of its own.
 * - --seed replays the final mutation run of that seed, so the verdicts beside test:all must be those of the run alone.
 * - A unit split runs again and again in the second worktree, so that four commands are there, until test:all has ended.
 * --dry replaces the commands by short ones and checks only the slots. Exit 0 when every command passed and the slot folder
 * showed what was asked for.
 */
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { type HeavySnapshot, isAlive, readHeavySlots } from "../../../src/heavy-slots.ts";

const TOTAL = 4;
const PIECE = 32;
const { values } = parseArgs({
	options: { out: { type: "string" }, beside: { type: "string" }, lanes: { type: "string", default: "2" }, seed: { type: "string" }, dry: { type: "boolean", default: false } },
});
if (!values.out || !values.beside) throw new Error("usage: task-19-gate.ts --out <folder> --beside <worktree> [--lanes 0|1|2] [--dry]");
const { out, dry } = values as { out: string; dry: boolean };
const main = process.cwd(), beside = realpathSync(values.beside), lanes = Number(values.lanes);
if (![0, 1, 2].includes(lanes)) throw new Error("--lanes is 0, 1 or 2");
if (values.seed !== undefined && !/^\d+$/.test(values.seed)) throw new Error("--seed is a number");
if (!dry && process.env.ZGW_HEAVY_SLOT !== "mutation") throw new Error("run it inside an exclusive mutation slot of the known-good launcher");
const commit = (dir: string) => Bun.spawnSync(["git", "-C", dir, "rev-parse", "HEAD"]).stdout.toString().trim();
if (beside === realpathSync(main) || commit(main) !== commit(beside)) throw new Error("the second worktree must be another folder at the same commit");
mkdirSync(join(out, "mutation"), { recursive: true });

const home = realpathSync(mkdtempSync("/tmp/zgw-gate514-"));
const slots = join(home, "heavy-slots");
mkdirSync(slots);
const env = Object.fromEntries(["HOME", "PATH", "USER", "LOGNAME", "SHELL", "TMPDIR"].flatMap((name) => process.env[name] ? [[name, process.env[name]!]] : []));
const engineEnv = { ...env, LANG: "en_US.UTF-8", ZIGMINI_HOME: home, ZGW_HOME: home };

function publish(): void {
	const temp = join(slots, ".capacity.json.tmp");
	writeFileSync(temp, JSON.stringify({ v: 1, rules: 1, total: TOTAL, ceiling: 8, reason: "normal", at: new Date().toISOString(), pid: process.pid }));
	renameSync(temp, join(slots, ".capacity.json"));
}
publish();
const publisher = setInterval(publish, 15_000);

interface Run { readonly name: string; readonly kind: string; exit: number | null; signal: string | null; seconds: number | null; lines: string[]; stopped: boolean; readonly proc: Bun.Subprocess }
const runs: Run[] = [];
const text = (name: string) => readFileSync(join(out, `${name}.log`), "utf8");

/** One heavy command of the branch engine in the isolated slot folder; its output goes to <out>/<name>.log. */
function heavy(name: string, kind: string, cwd: string, command: readonly string[], minutes: number): Run & { readonly done: Promise<Run> } {
	const log = openSync(join(out, `${name}.log`), "w");
	const started = performance.now();
	const proc = Bun.spawn(["bun", "host/heavy-slot.ts", "run", kind, "--clean-env", "--limit", String(minutes), "--", ...command],
		{ cwd, env: engineEnv, stdin: "ignore", stdout: log, stderr: log });
	const run: Run = { name, kind, exit: null, signal: null, seconds: null, lines: [], stopped: false, proc };
	runs.push(run);
	const done = proc.exited.then(() => {
		closeSync(log);
		run.exit = proc.exitCode;
		run.signal = proc.signalCode;
		run.seconds = Math.round((performance.now() - started) / 1000);
		run.lines = text(name).split("\n").filter((line) => /^MUTATION_(RUN files|FILE_FAILED|FILE_TIMEOUT|TOTAL_TIMEOUT|INTERRUPTED)|^\s*\d+ (pass|fail)$|^\(fail\)|TREE_CHECK|error TS/.test(line)).slice(-60); // the totals of a mutation run are its last line
		return run;
	});
	return Object.assign(run, { done });
}

function suites(): string[] {
	if (dry) return Array.from({ length: PIECE * 4 }, (_, i) => `dry-${i}.test.ts`);
	const list = Bun.spawnSync(["bun", "scripts/mutation-run.ts", "--list"], { cwd: beside, env: { ...env, LANG: "en_US.UTF-8", ZGW_MUTATION_EVIDENCE_DIR: join(out, "mutation") } });
	const names = [...list.stdout.toString().matchAll(/^MUTATION_SELECTED (\S+) <- /gm)].map((match) => match[1]!);
	if (list.exitCode !== 0 || names.length === 0) throw new Error(`no selection: exit ${list.exitCode}`);
	return names;
}

/** What the slot folder showed: the largest number at once, and the seconds with two mutation runs beside test:all. */
const seen = { samples: 0, most: 0, mostMutation: 0, mostTest: 0, over: 0, secondsAtTotal: 0, secondsTwoMutation: 0, load1: [] as number[] };
function look(): void {
	const { holders }: HeavySnapshot = readHeavySlots(slots, isAlive);
	const of = (kind: string) => holders.filter((holder) => holder.kind === kind).length;
	seen.samples++;
	seen.most = Math.max(seen.most, holders.length);
	seen.mostMutation = Math.max(seen.mostMutation, of("mutation"));
	seen.mostTest = Math.max(seen.mostTest, of("test"));
	if (holders.length > TOTAL || of("mutation") > TOTAL / 2) seen.over++;
	if (holders.length === TOTAL) seen.secondsAtTotal += LOOK_S;
	if (of("mutation") === 2 && of("test") > 0) seen.secondsTwoMutation += LOOK_S;
	seen.load1.push(Number(Bun.spawnSync(["/usr/sbin/sysctl", "-n", "vm.loadavg"]).stdout.toString().replace(/[{}]/g, "").trim().split(/\s+/)[0]));
}
const LOOK_S = dry ? 0.25 : 5;

const result: Record<string, unknown> = { task: "improvement 514 todo 19", commit: commit(main), dry, lanes, seed: values.seed ?? "fresh", total: TOTAL, startedAt: new Date().toISOString() };
let ok = false;
const stopAll = () => { for (const run of runs) if (run.exit === null && run.signal === null) run.proc.kill("SIGTERM"); };
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, stopAll);
const looker = setInterval(look, LOOK_S * 1000);
try {
	const all = lanes > 0 ? suites() : [];
	const pieces = Array.from({ length: Math.ceil(all.length / PIECE) }, (_, piece, count = Math.ceil(all.length / PIECE)) => all.filter((_name, i) => i % count === piece));
	const testAll = heavy("test-all", "test", main, dry ? ["sh", "-c", "sleep 6"] : ["bun", "run", "test:all"], 115);
	const queue = [...pieces.entries()];
	const lane = async () => {
		for (let next = queue.shift(); next; next = queue.shift()) {
			const [i, names] = next;
			await heavy(`mutation-${i + 1}`, "mutation", beside, dry ? ["sh", "-c", "sleep 1"]
				: ["env", `ZGW_MUTATION_EVIDENCE_DIR=${join(out, "mutation")}`, ...(values.seed ? [`ZGW_MUTATION_SEED=${values.seed}`] : []), "bun", "scripts/mutation-run.ts", ...names], 60).done;
		}
	};
	let testing = true;
	const fill = async () => {
		for (let round = 1; testing; round++) {
			const run = heavy(`unit-${round}`, "test", beside, dry ? ["sh", "-c", "sleep 1"] : ["bun", "scripts/test-split.ts", "unit"], 60);
			await Promise.race([run.done, testAll.done]);
			if (run.seconds === null) {
				run.stopped = true;
				run.proc.kill("SIGTERM");
				await run.done;
				return;
			}
		}
	};
	const others = [...Array.from({ length: lanes }, lane), fill()];
	await testAll.done;
	testing = false;
	await Promise.all(others);
	const failed = runs.filter((run) => !run.stopped && run.exit !== 0);
	const mutants = runs.filter((run) => run.kind === "mutation").flatMap((run) => run.lines).filter((line) => line.startsWith("MUTATION_RUN files"));
	const count = (name: string) => mutants.reduce((sum, line) => sum + Number(new RegExp(`${name}=(\\d+)`).exec(line)?.[1] ?? 0), 0);
	Object.assign(result, { suitesSelected: all.length, pieces: pieces.length, suiteRuns: { files: count("files"), passed: count("passed"), failed: count("failed"), timedOut: count("timedOut"), notRun: count("notRun") },
		failed: failed.map(({ name, exit, signal, lines }) => ({ name, exit, signal, lines })) });
	const mutationComplete = lanes === 0 || dry || (count("passed") >= all.length && count("failed") + count("timedOut") + count("notRun") === 0);
	ok = failed.length === 0 && mutationComplete && seen.over === 0 && seen.most === (lanes === 2 ? TOTAL : lanes + 2) && seen.mostMutation === lanes;
} catch (error) {
	result.error = String(error);
} finally {
	stopAll();
	await Promise.all(runs.map((run) => run.proc.exited));
	clearInterval(looker);
	clearInterval(publisher);
	const load = seen.load1.sort((a, b) => a - b);
	Object.assign(result, {
		ok, endedAt: new Date().toISOString(), seen: { ...seen, load1: { median: load[Math.floor(load.length / 2)] ?? null, max: load.at(-1) ?? null } },
		runs: runs.map(({ name, kind, exit, signal, seconds, stopped, lines }) => ({ name, kind, exit, signal, seconds, stopped, lines: lines.filter((line) => /MUTATION_RUN|pass|fail/.test(line)).slice(0, 8) })),
	});
	const left = readHeavySlots(slots, isAlive);
	if (!/^\/private\/tmp\/zgw-gate514-[A-Za-z0-9]+$/.test(home)) throw new Error(`unexpected home ${home}`);
	rmSync(home, { recursive: true, force: true });
	result.cleanup = { holdersLeft: left.holders.length, waitersLeft: left.waiting.length, homeRemoved: !existsSync(home) };
	writeFileSync(join(out, "result.json"), `${JSON.stringify(result, null, "\t")}\n`);
	const { runs: _runs, ...line } = result;
	console.log(JSON.stringify(line));
}
process.exit(ok ? 0 : 1);
