import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, totalmem } from "node:os";
import { dirname, join } from "node:path";
import type * as MemoryModule from "../fixtures/mutation-memory.ts";
import type * as MutationModule from "../fixtures/mutation.ts";
import type { Guard, Mutant, MutantResult, MutationRegion } from "../fixtures/mutation.ts";

// Bug 121 guard tests for the mutation runners: test/fixtures/mutation.ts runs each mutant's guards in a child process
// with a SIGKILL limit, and scripts/mutation-run.ts runs each suite file in its own process with a limit inside a
// mutation heavy slot (improvement 514 E). Each guard builds a throwaway tree, so the same guards run against the real
// modules (test/unit) and against mutated copies (test/mutation/mutation-runner.test.ts).

export interface Modules {
	readonly mutation: typeof MutationModule;
	readonly memory: typeof MemoryModule;
	readonly mutationFile: string;
	readonly runScript: string;
}

export const CHILD_REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/mutation.ts", anchor: "async function legacyVerdictInChild" },
	{ file: "test/fixtures/mutation.ts", anchor: "async function verdictWithTemp" },
];
/**
 * Bug 133: how the runners call the supervisor and pick the child temp dir. The supervisor (mutation-supervisor.pl) and the
 * temp removal (mutation-safe.ts) are never mutated (bug 137): they are the safety boundary.
 */
export const SUPERVISOR_REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/mutation.ts", anchor: "export function supervised" },
	{ file: "test/fixtures/mutation.ts", anchor: "export function childTemp" },
];
export const TREE_REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/mutation.ts", anchor: "export async function runMutant" },
];
export const CONTROL_REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/mutation.ts", anchor: "export function mutantLimitMs" },
	{ file: "test/fixtures/mutation.ts", anchor: "export function controlTooSlow" },
];
/**
 * Improvement 514 E: the limit calibrated from the measured control and the suite budget that follows it. runControl moved
 * here from CONTROL_REGIONS: its calibration is what TIMING_GUARDS check, with injected controls that take no wall time.
 */
export const TIMING_REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/mutation.ts", anchor: "function limitKey" },
	{ file: "test/fixtures/mutation.ts", anchor: "export function calibratedLimitMs" },
	{ file: "test/fixtures/mutation.ts", anchor: "export function overBudget" },
	{ file: "test/fixtures/mutation.ts", anchor: "export async function runControl" },
];
/** Bug 990: the memory limit of a mutant and the readings that find a mutant over it. */
export const MEMORY_REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/mutation-memory.ts", anchor: "export function watchMemory" },
	{ file: "test/fixtures/mutation.ts", anchor: "export function mutantLimitBytes" },
	{ file: "test/fixtures/mutation.ts", anchor: "export function calibratedLimitBytes" },
];
/** Improvement 514 E: the run script's slot run (it replaced the /tmp lock of bug 446). */
export const SLOT_REGIONS: readonly MutationRegion[] = [
	{ file: "scripts/mutation-run.ts", anchor: "async function runInSlot" },
	{ file: "scripts/mutation-run.ts", anchor: "async function runPlanned" },
];
export const RUN_REGIONS: readonly MutationRegion[] = [
	{ file: "scripts/mutation-run.ts", anchor: "async function runFile(" },
	{ file: "scripts/mutation-run.ts", anchor: "async function runFiles" },
	{ file: "scripts/mutation-run.ts", anchor: "async function main" },
];

export const COPY = ["test/fixtures/mutation.ts", "test/fixtures/mutation-child.ts", "test/fixtures/mutation-supervisor.pl",
	"test/fixtures/mutation-safe.ts", "scripts/mutation-run.ts", "src/security/repo-scan.ts", "src/security/code-pieces.ts",
	"src/security/dex-strings.ts", "src/security/image-text.ts", "src/security/terms.ts", "src/security/baseline.ts", "src/runtime/paths.ts",
	"src/security-allow.ts", "src/security/secret-rules.ts", "src/security/secret-scan.rules.json", "src/security/secret-scan.allow.json",
	"host/omo-check/source/series.json"] as const;

/** Bug 137: the bun the guards start; under the runner's own mutation suite a link in a sandbox, never the real path. */
const BUN = process.env.ZGW_MUTATION_BUN ?? process.execPath;

export const load = async (_src: string, root: string): Promise<Modules> => ({
	mutation: await import(join(root, "test/fixtures/mutation.ts")) as Modules["mutation"],
	memory: await import(join(root, "test/fixtures/mutation-memory.ts")) as Modules["memory"],
	mutationFile: join(root, "test/fixtures/mutation.ts"),
	runScript: join(root, "scripts/mutation-run.ts"),
});

const SPIN_SOURCE = [
	"export function settle(): number {",
	"\tlet tries = 0;",
	"\tfor (;;) {",
	"\t\ttries++;",
	"\t\tif (tries > 2) return tries;",
	"\t}",
	"}",
	"",
].join("\n");

/**
 * A guards module for the fake tree: GUARDS check settle(), SLOW guards take `delay` ms, SPAWN leaves a grandchild. HOG and
 * HOG_GRANDCHILD stand for a mutant that fills the memory without end: they stop at 300 MiB and hold it, so a runner that does not
 * stop them does no harm.
 */
const GUARDS_SOURCE = (marker: string) => `
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
export const load = async (src) => Object.assign({}, await import(join(src, "spin.ts")), { src });
export const GUARDS = [{ name: "settles", run: (m) => { if (m.settle() !== 3) throw new Error("settle_changed"); } }];
export const OTHER = [{ name: "other-never-fails", run: () => {} }];
export const CRASH = [{ name: "exits-without-verdict", run: () => { process.stderr.write("first-line\\nlast-line\\n"); process.exit(3); } }];
export const SPAWN_DETACHED = [{ name: "spawn-own-group-then-check", run: (m) => {
	Bun.spawn(["/usr/bin/perl", "-e", "if (fork) { sleep 30 } else { setpgrp(0, 0); sleep 30 }", ${JSON.stringify(marker)}], { stdout: "ignore", stderr: "ignore" });
	if (m.settle() !== 3) throw new Error("settle_changed");
} }];
export const LEAVE = [{ name: "leaves-a-background-process", run: () => {
	Bun.spawn(["/usr/bin/perl", "-e", "sleep 30", ${JSON.stringify(marker)}], { stdout: "ignore", stderr: "ignore" });
} }];
export const ORPHAN = [{ name: "orphan-naming-the-tree", run: async (m) => {
	const parent = Bun.spawn(["/usr/bin/perl", "-e", "if (fork) { exit } else { setpgrp(0, 0); sleep 30 }", ${JSON.stringify(marker)}, m.src], { stdout: "ignore", stderr: "ignore" });
	await parent.exited;
} }];
export const TMP_SPIN = [{ name: "temp-dir-then-check", run: (m) => {
	mkdtempSync(join(tmpdir(), "zgw-guard-left-"));
	Bun.spawn(["/usr/bin/perl", "-e", "if (fork) { sleep 30 } else { setpgrp(0, 0); sleep 30 }", ${JSON.stringify(marker)}], { stdout: "ignore", stderr: "ignore" });
	if (m.settle() !== 3) throw new Error("settle_changed");
} }];
export const HOG = [{ name: "grows-without-end", run: async (m) => {
	if (m.settle() === 3) return;
	const kept = [];
	while (kept.length < 30) kept.push(new Uint8Array(10 << 20).fill(1));
	await new Promise((done) => setTimeout(done, 600_000, kept));
} }];
export const HOG_GRANDCHILD = [{ name: "grandchild-in-its-own-group-grows", run: async () => {
	await Bun.spawn(["/usr/bin/perl", "-e", "if (fork) { sleep 30 } else { setpgrp(0, 0); my $kept = 1; $kept x= 300 << 20; sleep 30 }", ${JSON.stringify(marker)}], { stdout: "ignore", stderr: "ignore" }).exited;
} }];
export const ENDED = [{ name: "ended-from-outside", run: () => { process.kill(process.pid, "SIGKILL"); } }];
export const BROKEN = [{ name: "always-fails", run: () => { throw new Error("broken_guard"); } }];
export const SLOW = [{ name: "slow", run: async () => { await Bun.sleep(Number(process.env.ZGW_TEST_GUARD_DELAY_MS ?? 0)); } }];
export const SPAWN = [{ name: "spawn-then-check", run: (m) => {
	mkdtempSync(join(tmpdir(), "zgw-guard-left-"));
	Bun.spawn(["/usr/bin/perl", "-e", "sleep 30", ${JSON.stringify(marker)}], { stdout: "ignore", stderr: "ignore" });
	if (m.settle() !== 3) throw new Error("settle_changed");
} }];
`;

export interface Tree { readonly root: string; readonly guards: string; readonly marker: string; readonly done: () => void }

function tree(): Tree {
	const root = mkdtempSync(join(tmpdir(), "zgw-mutation-runner-guard-"));
	const marker = `zgw-runner-marker-${Math.random().toString(36).slice(2)}`;
	mkdirSync(join(root, "src"));
	writeFileSync(join(root, "src/spin.ts"), SPIN_SOURCE);
	const guards = join(root, "guards.ts");
	writeFileSync(guards, GUARDS_SOURCE(marker));
	return { root, guards, marker, done: () => rmSync(root, { recursive: true, force: true }) };
}

const LINE = 5;
const BASE = { file: "src/spin.ts", line: LINE, operator: "statement-deletion", before: "\t\tif (tries > 2) return tries;" } as const;
const SPIN = { ...BASE, id: "spin", after: "" };
const FLIP = { ...BASE, id: "flip", operator: "relational-flip", after: "\t\tif (tries > 3) return tries;" };
const SAME = { ...BASE, id: "same", after: BASE.before };

async function alive(marker: string): Promise<boolean> {
	const out = await Bun.$`/bin/ps -axo command`.quiet().text();
	return out.split("\n").some((line) => line.includes(marker));
}

/** Bug 133: polls a condition until it holds or the bound passes; returns the last value. */
async function until(check: () => Promise<boolean> | boolean, boundMs = 10_000): Promise<boolean> {
	const deadline = performance.now() + boundMs;
	for (;;) {
		if (await check()) return true;
		if (performance.now() > deadline) return false;
		await Bun.sleep(50);
	}
}

/**
 * Bug 133: SIGKILLs every process whose command line names the guard tree or its marker. The guards module itself is never
 * mutated, so a guard that already failed because a mutated runner left processes behind still leaves nothing running.
 */
async function reap(t: Tree): Promise<void> {
	for (const line of (await Bun.$`/bin/ps -axo pid=,command=`.quiet().text()).split("\n")) {
		const match = /^\s*(\d+)\s(.*)$/.exec(line);
		if (!match || Number(match[1]) === process.pid) continue;
		if (!match[2]!.includes(t.root) && !match[2]!.includes(t.marker)) continue;
		try {
			process.kill(Number(match[1]), "SIGKILL");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
		}
	}
}

export async function within<T>(fn: (t: Tree) => Promise<T>): Promise<T> {
	const t = tree();
	try {
		return await fn(t);
	} finally {
		await reap(t);
		t.done();
	}
}

export function suites(root: string, names: readonly ("pass" | "fail" | "spin" | "orphan" | "leave" | "silent" | "tmpspin" | "tmpenv")[], marker = "none"): string {
	const dir = join(root, "suites");
	mkdirSync(dir, { recursive: true });
	const body = {
		pass: `test("ok", () => { console.log("MUTATION_SEED seed=11 sample=0"); expect(1).toBe(1); });`,
		fail: `test("bad", () => { console.log("MUTATION_SEED seed=22 sample=0"); expect(1).toBe(2); });`,
		spin: `test("spin", () => { console.log("MUTATION_SEED seed=33 sample=0"); for (;;) {} }, 600_000);`,
		leave: `test("leave", () => { Bun.spawn(["/usr/bin/perl", "-e", "sleep 30", ${JSON.stringify(marker)}], { stdout: "ignore", stderr: "ignore" }); console.log("MUTATION_SEED seed=44 sample=0"); });`,
		silent: `test("silent", () => { expect(1).toBe(2); });`,
		tmpenv: `import { statSync } from "node:fs";
test("tmpenv", () => { console.log("MUTATION_SEED seed=55 sample=0"); console.log("SUITE_TMPDIR=" + process.env.TMPDIR); console.log("SUITE_TMP_GID_MINE=" + (statSync(process.env.TMPDIR).gid === process.getgid())); });`,
		orphan: `test("orphan", () => { Bun.spawn(["/usr/bin/perl", "-e", "if (fork) { sleep 30 } else { setpgrp(0, 0); sleep 30 }", ${JSON.stringify(marker)}], { stdout: "ignore", stderr: "ignore" }); for (;;) {} }, 600_000);`,
		tmpspin: `import { mkdtempSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
test("tmpspin", () => { mkdtempSync(join(tmpdir(), "zgw-suite-left-")); Bun.spawn(["/usr/bin/perl", "-e", "if (fork) { sleep 30 } else { setpgrp(0, 0); sleep 30 }", ${JSON.stringify(marker)}], { stdout: "ignore", stderr: "ignore" }); for (;;) {} }, 600_000);`,
	};
	names.forEach((name, index) => writeFileSync(join(dir, `${String(index).padStart(2, "0")}-${name}.test.ts`),
		`import { expect, test } from "bun:test";\n${body[name]}\n`));
	return dir;
}

/**
 * Improvement 514 E: the run script takes a real mutation slot, so every guard run gets the tree's own runtime home and the
 * caller's slot variables are left out. Inside the gate's test slot (ZGW_HEAVY_SLOT=test) the script would otherwise refuse
 * with exit 2 (bug 608), and outside a slot it would claim in the real slot folder. `env` may set them again on purpose.
 */
export function runnerEnv(t: Tree, env: Record<string, string>): Record<string, string | undefined> {
	const home = join(t.root, "home");
	const base: Record<string, string | undefined> = { ...process.env, ZIGMINI_HOME: home, ZGW_HOME: home };
	for (const key of ["ZGW_HEAVY_SLOT", "CI", "ZGW_HEAVY_SLOTS", "ZGW_ENGINE_SOURCE"]) delete base[key];
	return { ...base, ...env };
}

/** The slot folder of the tree's runtime home (see runnerEnv). */
export const slotFolder = (t: Tree): string => join(t.root, "home", "heavy-slots");

/** The end records runHeavy left in the tree's slot folder for the run script with `pid`. */
function endRecords(t: Tree, pid: number): { kind: string; exitCode: number | null; signal: string | null }[] {
	const dir = slotFolder(t);
	if (!existsSync(dir)) return [];
	return readdirSync(dir).filter((name) => new RegExp(`^\\.end-\\d+-${pid}\\.json$`).test(name))
		.map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")) as { kind: string; exitCode: number | null; signal: string | null });
}

/** Slot names (total-1, mutation-1, ...) still held in the tree's slot folder. */
function heldSlots(t: Tree): string[] {
	const dir = slotFolder(t);
	return existsSync(dir) ? readdirSync(dir).filter((name) => !name.startsWith(".")) : [];
}

// Work 85c771dd: these guards run every suite, so they pass --all (no argument now selects files from a git diff).
export async function runScript(m: Modules, t: Tree, env: Record<string, string>, signalAfterMs?: number, args: readonly string[] = ["--all"], bunArgs: readonly string[] = []) {
	const started = performance.now();
	const child = Bun.spawn([BUN, ...bunArgs, m.runScript, ...args], { env: runnerEnv(t, env), stdout: "pipe", stderr: "pipe" });
	const out = new Response(child.stdout).text();
	const err = new Response(child.stderr).text();
	if (signalAfterMs !== undefined) setTimeout(() => child.kill("SIGTERM"), signalAfterMs);
	const code = await child.exited;
	return { code, out: `${await out}${await err}`, ms: performance.now() - started, pid: child.pid };
}

export const VERDICT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "sync-spin-mutant-ends-as-timeout-within-limit",
		run: (m) => within(async (t) => {
			const started = performance.now();
			const result = await m.mutation.runMutant(SPIN, { module: t.guards, root: t.root, timeoutMs: 1_500 });
			const ms = performance.now() - started;
			strictEqual(result.verdict, "timeout");
			ok(result.killedBy?.startsWith("timeout:"), `killedBy ${result.killedBy}`);
			ok(ms < 6_000, `took ${Math.round(ms)} ms for a 1500 ms limit`);
		}),
	},
	{
		name: "killed-and-survived-verdicts-name-the-guard",
		run: (m) => within(async (t) => {
			const killed = await m.mutation.runMutant(FLIP, { module: t.guards, root: t.root, timeoutMs: 10_000 });
			strictEqual(killed.verdict, "killed");
			strictEqual(killed.killedBy, "settles: settle_changed");
			const survived = await m.mutation.runMutant(FLIP, { module: t.guards, guards: ["OTHER"], root: t.root, timeoutMs: 10_000 });
			strictEqual(survived.verdict, "survived");
			strictEqual(survived.killedBy, null);
		}),
	},
	{
		name: "load-failure-kills-and-only-filters-guards",
		run: (m) => within(async (t) => {
			const broken = await m.mutation.runMutant({ ...FLIP, id: "broken", after: "\t\tif (tries > ) return tries;" },
				{ module: t.guards, root: t.root, timeoutMs: 10_000 });
			strictEqual(broken.verdict, "killed");
			ok(broken.killedBy?.startsWith("load: "), `killedBy ${broken.killedBy}`);
			const none = m.mutation.runMutant(FLIP, { module: t.guards, only: "no-such-guard", root: t.root, timeoutMs: 10_000 });
			let error = "";
			await none.catch((caught: unknown) => { error = String(caught); });
			ok(error.includes("mutation_guards_missing"), `error ${error}`);
		}),
	},
	{
		name: "child-exit-without-verdict-is-a-crash-kill-with-the-last-stderr-line",
		run: (m) => within(async (t) => {
			const result = await m.mutation.runMutant(FLIP, { module: t.guards, guards: ["CRASH"], root: t.root, timeoutMs: 10_000 });
			strictEqual(result.verdict, "killed");
			strictEqual(result.killedBy, "crash: exit 3 last-line");
		}),
	},
	{
		name: "finished-child-leaves-no-process-in-its-group-and-a-moved-line-is-refused",
		run: (m) => within(async (t) => {
			const result = await m.mutation.runMutant(FLIP, { module: t.guards, guards: ["LEAVE"], root: t.root, timeoutMs: 10_000 });
			strictEqual(result.verdict, "survived");
			strictEqual(await alive(t.marker), false, "a process left by the finished child still running");
			let moved = "";
			await m.mutation.runMutant({ ...FLIP, before: "\t\tif (tries > 9) return tries;" }, { module: t.guards, root: t.root, timeoutMs: 10_000 })
				.catch((caught: unknown) => { moved = String(caught); });
			ok(moved.includes("mutation_line_moved"), `error ${moved}`);
		}),
	},
	{
		name: "timeout-kills-the-grandchildren-and-removes-the-tree",
		run: (m) => within(async (t) => {
			const temp = join(t.root, "tmp");
			mkdirSync(temp);
			const saved = process.env.TMPDIR;
			process.env.TMPDIR = temp;
			try {
				const result = await m.mutation.runMutant(SPIN, { module: t.guards, guards: ["SPAWN"], root: t.root, timeoutMs: 1_500 });
				strictEqual(result.verdict, "timeout");
			} finally {
				if (saved === undefined) delete process.env.TMPDIR;
				else process.env.TMPDIR = saved;
			}
			strictEqual(await alive(t.marker), false, "grandchild sleep still running");
			deepStrictEqual(readdirSync(temp), [], "mutant tree left behind");
			const detached = await m.mutation.runMutant(SPIN, { module: t.guards, guards: ["SPAWN_DETACHED"], root: t.root, timeoutMs: 1_500 });
			strictEqual(detached.verdict, "timeout");
			strictEqual(await alive(t.marker), false, "grandchild in its own process group still running");
		}),
	},
	{
		name: "bug133-a-verdict-removes-the-temp-dirs-the-guards-made",
		run: (m) => within(async (t) => {
			const temp = join(t.root, "tmp");
			mkdirSync(temp);
			const saved = process.env.TMPDIR;
			const savedRun = process.env.ZGW_MUTATION_TMP;
			delete process.env.ZGW_MUTATION_TMP;
			process.env.TMPDIR = temp;
			try {
				const killed = await m.mutation.runMutant(FLIP, { module: t.guards, guards: ["TMP_SPIN"], root: t.root, timeoutMs: 10_000 });
				strictEqual(killed.verdict, "killed");
				deepStrictEqual(readdirSync(temp), [], "temp dirs left after a verdict");
				process.env.ZGW_MUTATION_TMP = temp;
				strictEqual(m.mutation.childTemp(), null, "a test:mutation file's own temp dir got a nested one");
				process.env.ZGW_MUTATION_TMP = join(temp, "other");
				const own = m.mutation.childTemp();
				ok(own?.startsWith(join(temp, "zgw-mutant-tmp-")), `child temp ${own}`);
				deepStrictEqual(readdirSync(own!), []);
				rmSync(own!, { recursive: true });
				mkdirSync(join(temp, "zgw-mutant-gone"));
				mkdirSync(join(temp, "keep"));
				writeFileSync(join(temp, "victim"), "");
				const supervisor = Bun.spawn(m.mutation.supervised(["/usr/bin/true"], [join(temp, "zgw-mutant-gone"), join(temp, "keep"), join(temp, "victim")]),
					{ stdin: "pipe", stdout: "ignore", stderr: "ignore" });
				strictEqual(await supervisor.exited, 0);
				deepStrictEqual(readdirSync(temp).sort(), ["keep", "victim"], "the supervisor removed a path not named zgw-mutant-*");
			} finally {
				if (saved === undefined) delete process.env.TMPDIR;
				else process.env.TMPDIR = saved;
				if (savedRun === undefined) delete process.env.ZGW_MUTATION_TMP;
				else process.env.ZGW_MUTATION_TMP = savedRun;
			}
		}),
	},
	{
		name: "bug133-an-orphan-that-names-the-mutant-tree-is-ended-after-the-verdict",
		run: (m) => within(async (t) => {
			const result = await m.mutation.runMutant(FLIP, { module: t.guards, guards: ["ORPHAN"], root: t.root, timeoutMs: 10_000 });
			strictEqual(result.verdict, "survived");
			strictEqual(await alive(t.marker), false, "an orphan in its own group that names the mutant tree still running");
		}),
	},
	{
		name: "bug133-killed-parent-ends-the-mutant-child-tree-and-removes-its-temp-dirs",
		run: (m) => within(async (t) => {
			const temp = join(t.root, "tmp");
			mkdirSync(temp);
			const parent = join(t.root, "parent.ts");
			writeFileSync(parent, `import { runMutant } from ${JSON.stringify(m.mutationFile)};\n` +
				`await runMutant(${JSON.stringify(SPIN)}, ${JSON.stringify({ module: t.guards, guards: ["TMP_SPIN"], root: t.root, timeoutMs: 60_000 })});\n`);
			const child = Bun.spawn([BUN, parent], { env: { ...process.env, TMPDIR: temp }, stdout: "ignore", stderr: "ignore" });
			ok(await until(() => alive(t.marker)), "the mutant child never started its grandchild");
			child.kill("SIGKILL");
			await child.exited;
			ok(await until(async () => !(await alive(t.marker))), "the mutant child's tree outlived its killed parent");
			ok(await until(() => readdirSync(temp).length === 0), `temp dirs left after the parent died: ${readdirSync(temp).join(",")}`);
		}),
	},
];

export const CONTROL_GUARDS: readonly Guard<Modules>[] = [
	{
		// Improvement 514 E: a control is too slow only past a tenth of four times the base limit (1200 ms of 3000 ms).
		name: "slow-control-fails-the-run-and-fast-control-passes",
		run: (m) => within(async (t) => {
			process.env.ZGW_TEST_GUARD_DELAY_MS = "1300";
			try {
				let error = "";
				await m.mutation.runControl(SAME, { module: t.guards, guards: ["SLOW"], root: t.root, timeoutMs: 3_000 })
					.catch((caught: unknown) => { error = String(caught); });
				ok(error.includes("mutation_control_slow"), `error ${error}`);
			} finally {
				delete process.env.ZGW_TEST_GUARD_DELAY_MS;
			}
			const control = await m.mutation.runControl(SAME, { module: t.guards, root: t.root, timeoutMs: 10_000 });
			strictEqual(control.verdict, "survived");
			let killed = "";
			await m.mutation.runControl(FLIP, { module: t.guards, guards: ["BROKEN"], root: t.root, timeoutMs: 10_000 })
				.catch((caught: unknown) => { killed = String(caught); });
			ok(killed.includes("mutation_control_killed"), `error ${killed}`);
		}),
	},
	{
		name: "limit-follows-env-then-spec-then-default",
		run: (m) => {
			const saved = process.env.ZGW_MUTATION_MUTANT_MS;
			try {
				delete process.env.ZGW_MUTATION_MUTANT_MS;
				strictEqual(m.mutation.mutantLimitMs({ module: "x" }), m.mutation.MUTANT_TIMEOUT_MS);
				strictEqual(m.mutation.controlTooSlow(1_000, 10_000), false);
				strictEqual(m.mutation.controlTooSlow(1_001, 10_000), true);
				strictEqual(m.mutation.mutantLimitMs({ module: "x", timeoutMs: 4_000 }), 4_000);
				process.env.ZGW_MUTATION_MUTANT_MS = "0";
				strictEqual(m.mutation.mutantLimitMs({ module: "x", timeoutMs: 4_000 }), 4_000);
				process.env.ZGW_MUTATION_MUTANT_MS = "1";
				strictEqual(m.mutation.mutantLimitMs({ module: "x", timeoutMs: 4_000 }), 1);
				process.env.ZGW_MUTATION_MUTANT_MS = "2500";
				strictEqual(m.mutation.mutantLimitMs({ module: "x", timeoutMs: 4_000 }), 2_500);
			} finally {
				if (saved === undefined) delete process.env.ZGW_MUTATION_MUTANT_MS;
				else process.env.ZGW_MUTATION_MUTANT_MS = saved;
			}
		},
	},
];

/** Improvement 514 E: an injected control runner whose control takes `ms` (the measured wall time of constant work). */
const controlTaking = (ms: number) => async (mutant: Mutant): Promise<MutantResult> => ({ ...mutant, killedBy: null, verdict: "survived", ms });

/** Runs `fn` with the fixed limit `name` set to `value` (or unset), and restores the caller's value. */
async function withEnv<T>(name: "ZGW_MUTATION_MUTANT_MS" | "ZGW_MUTATION_MUTANT_MB", value: string | undefined, fn: () => Promise<T> | T): Promise<T> {
	const saved = process.env[name];
	if (value === undefined) delete process.env[name];
	else process.env[name] = value;
	try {
		return await fn();
	} finally {
		if (saved === undefined) delete process.env[name];
		else process.env[name] = saved;
	}
}
const withFixedLimit = <T>(value: string | undefined, fn: () => Promise<T> | T) => withEnv("ZGW_MUTATION_MUTANT_MS", value, fn);
const withFixedMemory = <T>(value: string | undefined, fn: () => Promise<T> | T) => withEnv("ZGW_MUTATION_MUTANT_MB", value, fn);

async function slowError(run: Promise<unknown>): Promise<string> {
	let error = "";
	await run.catch((caught: unknown) => { error = String(caught); });
	return error;
}

/**
 * Improvement 514 E (bug 461): the per-mutant limit is calibrated to the measured control, `max(base, min(10 x control,
 * 4 x base))`, so a Mac loaded by other work stretches the limit with the control instead of failing the run; a control
 * over a tenth of 4 x base still fails, ZGW_MUTATION_MUTANT_MS stays a fixed limit, and suite budgets scale the same way.
 * Each case uses its own spec module, so one case's calibration cannot reach another's.
 */
export const TIMING_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "control-over-a-tenth-of-the-base-calibrates-the-limit-to-ten-times-the-control",
		run: (m) => withFixedLimit(undefined, async () => {
			const spec = { module: "timing-a", timeoutMs: 10_000 };
			const control = await m.mutation.runControl(SAME, spec, controlTaking(1_001));
			strictEqual(control.verdict, "survived");
			strictEqual(m.mutation.mutantLimitMs(spec), 10_010);
			strictEqual(m.mutation.mutantLimitMs({ ...spec }), 10_010, "a copy of the spec (runGuardsInChild with a spread SPEC) lost the calibration");
			strictEqual(m.mutation.mutantLimitMs({ ...spec, only: "x" }), 10_000, "another guard set took this calibration");
			strictEqual(m.mutation.mutantLimitMs({ module: "timing-a-other", timeoutMs: 10_000 }), 10_000);
			const killed = await slowError(m.mutation.runControl(SAME, { module: "timing-a-killed", timeoutMs: 10_000 },
				async (mutant) => ({ ...mutant, killedBy: "settles: settle_changed", verdict: "killed", ms: 5 })));
			ok(killed.includes("mutation_control_killed: settles: settle_changed"), `error ${killed}`);
		}),
	},
	{
		name: "three-times-wall-inflation-at-constant-work-passes-and-scales-the-suite-budget",
		run: (m) => withFixedLimit(undefined, async () => {
			const workMs = 900;
			const clock = { now: 0 };
			const inflated = async (mutant: Mutant): Promise<MutantResult> => {
				const start = clock.now;
				clock.now += workMs * 3;
				return { ...mutant, killedBy: null, verdict: "survived", ms: clock.now - start };
			};
			const spec = { module: "timing-b", timeoutMs: 10_000 };
			await m.mutation.runControl(SAME, spec, inflated);
			strictEqual(m.mutation.mutantLimitMs(spec), 27_000);
			const now = performance.now();
			strictEqual(m.mutation.overBudget(now - 2_000, 1_000), false, "a 1000 ms budget did not stretch by 2.7");
			strictEqual(m.mutation.overBudget(now - 3_000, 1_000), true, "a 1000 ms budget stretched past 2.7");
		}),
	},
	{
		name: "control-over-a-tenth-of-four-times-the-base-still-fails-slow",
		run: (m) => withFixedLimit(undefined, async () => {
			const error = await slowError(m.mutation.runControl(SAME, { module: "timing-c", timeoutMs: 10_000 }, controlTaking(4_001)));
			ok(error.includes("mutation_control_slow"), `error ${error}`);
			const spec = { module: "timing-c-edge", timeoutMs: 10_000 };
			await m.mutation.runControl(SAME, spec, controlTaking(4_000));
			strictEqual(m.mutation.mutantLimitMs(spec), 40_000);
			strictEqual(m.mutation.calibratedLimitMs(5_000, 10_000), 40_000, "the limit grew past four times the base");
		}),
	},
	{
		name: "fast-control-keeps-the-base-limit-and-budget",
		run: (m) => withFixedLimit(undefined, async () => {
			for (const ms of [999, 1_000]) {
				const spec = { module: `timing-d-${ms}`, timeoutMs: 10_000 };
				await m.mutation.runControl(SAME, spec, controlTaking(ms));
				strictEqual(m.mutation.mutantLimitMs(spec), 10_000);
			}
			strictEqual(m.mutation.overBudget(performance.now() - 1_500, 1_000), true, "a fast control stretched the suite budget");
			strictEqual(m.mutation.overBudget(performance.now() - 500, 1_000), false);
			strictEqual(m.mutation.overBudget(-Infinity, Infinity), false, "an unbounded budget ran out");
		}),
	},
	{
		name: "fixed-env-limit-does-not-adapt",
		run: (m) => withFixedLimit("2000", async () => {
			const error = await slowError(m.mutation.runControl(SAME, { module: "timing-e", timeoutMs: 10_000 }, controlTaking(201)));
			ok(error.includes("mutation_control_slow"), `error ${error}`);
			const spec = { module: "timing-e-edge", timeoutMs: 10_000 };
			await m.mutation.runControl(SAME, spec, controlTaking(200));
			strictEqual(m.mutation.mutantLimitMs(spec), 2_000);
			strictEqual(m.mutation.overBudget(performance.now() - 1_500, 1_000), true, "a fixed limit stretched the suite budget");
			const calibrated = { module: "timing-e-calibrated", timeoutMs: 10_000 };
			await withFixedLimit(undefined, () => m.mutation.runControl(SAME, calibrated, controlTaking(3_000)));
			strictEqual(m.mutation.mutantLimitMs(calibrated), 2_000, "a calibration outranked ZGW_MUTATION_MUTANT_MS");
			const tiny = await withFixedLimit("1", () => slowError(m.mutation.runControl(SAME, { module: "timing-e-one", timeoutMs: 10_000 }, controlTaking(0.3))));
			ok(tiny.includes("mutation_control_slow"), `a 1 ms fixed limit adapted: ${tiny}`);
			const zero = { module: "timing-e-zero", timeoutMs: 10_000 };
			await withFixedLimit("0", () => m.mutation.runControl(SAME, zero, controlTaking(1_001)));
			strictEqual(await withFixedLimit("0", () => m.mutation.mutantLimitMs(zero)), 10_010, "ZGW_MUTATION_MUTANT_MS=0 (unset) stopped the calibration");
		}),
	},
	{
		name: "mutant-ending-between-the-base-and-the-calibrated-limit-keeps-its-real-verdict",
		run: (m) => withFixedLimit(undefined, () => within(async (t) => {
			const spec = { module: t.guards, guards: ["SLOW"], root: t.root, timeoutMs: 600 };
			await m.mutation.runControl(SAME, spec, controlTaking(240));
			strictEqual(m.mutation.mutantLimitMs(spec), 2_400);
			process.env.ZGW_TEST_GUARD_DELAY_MS = "1000";
			try {
				const result = await m.mutation.runMutant(FLIP, spec);
				strictEqual(result.verdict, "survived", `a mutant past the 600 ms base got ${result.verdict} (${result.killedBy})`);
				ok(result.ms! >= 1_000, `took ${result.ms} ms`);
			} finally {
				delete process.env.ZGW_TEST_GUARD_DELAY_MS;
			}
		})),
	},
	{
		name: "spinning-mutant-is-still-killed-at-the-calibrated-limit",
		run: (m) => withFixedLimit(undefined, () => within(async (t) => {
			const spec = { module: t.guards, root: t.root, timeoutMs: 600 };
			await m.mutation.runControl(SAME, spec, controlTaking(240));
			const result = await m.mutation.runMutant(SPIN, spec);
			strictEqual(result.verdict, "timeout");
			ok(result.killedBy?.startsWith("timeout: no verdict in 2400 ms"), `killedBy ${result.killedBy}`);
			ok(result.ms! >= 2_400 && result.ms! < 8_400, `took ${result.ms} ms for a 2400 ms limit`);
		})),
	},
];

const MIB = 1024 ** 2;
const GIB = 1024 ** 3;

/** Bug 990: guards that need the memory of a real process, which src/runtime/tree-use.ts cannot read on Linux. */
export const MEMORY_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "bug990-a-mutant-over-the-memory-limit-is-stopped-and-does-not-count-as-killed",
		run: (m) => withFixedMemory("200", () => within(async (t) => {
			const spec = { module: t.guards, guards: ["HOG"], root: t.root, timeoutMs: 10_000 };
			const control = await m.mutation.runControl(SAME, spec);
			ok(control.peakBytes! > MIB && control.peakBytes! < 200 * MIB, `the control used ${control.peakBytes} bytes`);
			const result = await m.mutation.runMutant(FLIP, spec);
			deepStrictEqual([result.verdict, result.killedBy], ["memory", null]);
			ok(result.peakBytes! > 200 * MIB && result.peakBytes! < 400 * MIB, `the mutant used ${result.peakBytes} bytes`);
			strictEqual(await alive(t.root), false, "the stopped mutant still running");
			const below = await withFixedMemory("600", () => m.mutation.runMutant(FLIP, { ...spec, timeoutMs: 1_500 }));
			strictEqual(below.verdict, "timeout", "a mutant below the memory limit did not reach its time limit");
		})),
	},
	{
		name: "bug990-the-memory-of-a-grandchild-in-its-own-group-counts",
		run: (m) => withFixedMemory("200", () => within(async (t) => {
			const result = await m.mutation.runMutant(FLIP, { module: t.guards, guards: ["HOG_GRANDCHILD"], root: t.root, timeoutMs: 10_000 });
			deepStrictEqual([result.verdict, result.killedBy], ["memory", null]);
			strictEqual(await alive(t.marker), false, "the grandchild over the limit still running");
		})),
	},
];

/** Bug 990: what the runner makes of the readings, of a measured control and of a child it did not end itself. */
export const MEMORY_LIMIT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "bug990-the-first-reading-over-the-limit-stops-the-mutant-and-one-at-the-limit-does-not",
		run: async (m) => {
			let readings = 0;
			const reader = {
				children: () => [], group: () => [], name: () => "bun", availableBytes: () => 0,
				use: () => ({ start: 1n, bytes: ++readings < 3 ? 1_000 : 1_001, peakBytes: 0, cpuMs: 0 }),
			};
			const over = Promise.withResolvers<number>();
			const watch = m.memory.watchMemory(10, 1_000, () => over.resolve(readings), reader);
			strictEqual(await over.promise, 3, "stopped at another reading than the first one over the limit");
			deepStrictEqual([watch.end(5), watch.end(2_000)], [1_001, 2_000]);
			strictEqual(m.memory.watchMemory(10, 1_000, () => {}, null).end(5), undefined, "a system without a reader named a peak");
		},
	},
	{
		name: "bug990-a-child-that-something-else-killed-gets-no-verdict",
		run: (m) => within(async (t) => {
			const error = await slowError(m.mutation.runMutant(FLIP, { module: t.guards, guards: ["ENDED"], root: t.root, timeoutMs: 10_000 }));
			ok(error.includes("mutation_undecided"), `error ${error}`);
		}),
	},
	{
		name: "bug990-the-memory-limit-is-four-controls-within-2-gib-and-half-the-computer",
		run: (m) => {
			const limit = m.mutation.calibratedLimitBytes;
			deepStrictEqual([0, 512 * MIB, 513 * MIB, 3 * GIB, 4 * GIB].map((control) => limit(control, 24 * GIB)), [2 * GIB, 2 * GIB, 2052 * MIB, 12 * GIB, 12 * GIB]);
			strictEqual(limit(0, 3 * GIB), 1.5 * GIB, "the floor went over half of a small computer");
		},
	},
	{
		name: "bug990-the-line-of-the-control-names-its-memory-or-says-that-it-is-unknown",
		run: (m) => withFixedMemory(undefined, async () => {
			const lines: string[] = [];
			const log = console.log;
			console.log = (line: string) => { lines.push(line); };
			try {
				for (const peakBytes of [600 * MIB, undefined]) await m.mutation.runControl(SAME, { module: `memory-line-${peakBytes}`, timeoutMs: 10_000 },
					async (mutant) => ({ ...mutant, killedBy: null, verdict: "survived", ms: 1, peakBytes }));
			} finally { console.log = log; }
			deepStrictEqual(lines.map((line) => / bytes=(\S+)/.exec(line)?.[1]), [String(600 * MIB), "unknown"]);
		}),
	},
	{
		name: "bug990-the-control-sets-the-memory-limit-of-its-mutants",
		run: (m) => withFixedMemory(undefined, async () => {
			const half = totalmem() / 2;
			const spec = { module: "memory-a", timeoutMs: 10_000 };
			strictEqual(m.mutation.mutantLimitBytes(spec), Math.min(2 * GIB, half));
			let during = 0;
			const control = async (mutant: Mutant): Promise<MutantResult> => {
				during = m.mutation.mutantLimitBytes(spec);
				return { ...mutant, killedBy: null, verdict: "survived", ms: 1, peakBytes: 600 * MIB };
			};
			await m.mutation.runControl(SAME, spec, control);
			strictEqual(during, half, "the control ran under the limit of a mutant");
			strictEqual(m.mutation.mutantLimitBytes({ ...spec }), Math.min(2400 * MIB, half));
			strictEqual(m.mutation.mutantLimitBytes({ ...spec, only: "x" }), Math.min(2 * GIB, half), "another guard set took this limit");
			deepStrictEqual(["0", "1", "300"].map((value) => {
				process.env.ZGW_MUTATION_MUTANT_MB = value;
				return m.mutation.mutantLimitBytes(spec);
			}), [Math.min(2400 * MIB, half), MIB, 300 * MIB]);
			const over = await slowError(m.mutation.runControl(SAME, { module: "memory-b", timeoutMs: 10_000 },
				async (mutant) => ({ ...mutant, killedBy: null, verdict: "memory", ms: 1, peakBytes: half + 1 })));
			ok(over.includes("mutation_control_memory"), `error ${over}`);
		}),
	},
];

export const SCRIPT_GUARDS: readonly Guard<Modules>[] = [
	{
		// Work 0d5f1d7d: the suites of the engine patches need a checkout of the engine's source; the others must not wait for one.
		name: "run-script-gives-the-engine-source-to-the-suites-that-run-it",
		run: (m) => within(async (t) => {
			const bin = join(t.root, "bin"), cache = join(t.root, "cache"), dir = join(t.root, "source-suites");
			const { sources } = JSON.parse(readFileSync(join(dirname(m.runScript), "../host/omo-check/source/series.json"), "utf8")) as { sources: Record<"senpi" | "omo", { commit: string }> };
			const checkout = join(cache, "zgw-engine-source", `${sources.senpi.commit.slice(0, 12)}-${sources.omo.commit.slice(0, 12)}`);
			for (const folder of [bin, checkout, dir]) mkdirSync(folder, { recursive: true });
			writeFileSync(join(checkout, "last-used"), "");
			// The cache folder of the user: getconf on macOS, the temp folder elsewhere.
			writeFileSync(join(bin, "getconf"), `#!/bin/sh\necho '${cache}'\n`);
			chmodSync(join(bin, "getconf"), 0o755);
			// These suites start no engine; without a named one the run would install the pinned engine into this cache.
			const env = { PATH: `${bin}:${process.env.PATH}`, TMPDIR: cache, ZGW_MUTATION_DIR: dir, ZGW_OMO_BIN: join(bin, "no-engine") };
			const suite = (name: string) => writeFileSync(join(dir, name), `import { test } from "bun:test";\ntest("shows", () => { console.log("SUITE_SOURCE=" + (process.env.ZGW_ENGINE_SOURCE ?? "none")); });\n`);
			suite("other.test.ts");
			const without = await runScript(m, t, env);
			strictEqual(without.code, 0, without.out);
			ok(without.out.includes("SUITE_SOURCE=none"), without.out);
			suite("engine-source-one.test.ts");
			const given = await runScript(m, t, env);
			strictEqual(given.code, 0, given.out);
			ok(given.out.includes(`SUITE_SOURCE=${checkout}\n`), given.out);
		}),
	},
	{
		name: "run-script-runs-in-a-mutation-slot-and-releases-it-after-a-failing-suite",
		run: (m) => within(async (t) => {
			const run = await runScript(m, t, { ZGW_MUTATION_DIR: suites(t.root, ["pass", "fail"]) });
			strictEqual(run.code, 1, run.out);
			ok(run.out.includes("MUTATION_FILE_FAILED file=01-fail.test.ts"), run.out);
			ok(run.out.includes("MUTATION_RUN files=2 passed=1 failed=1 timedOut=0 notRun=0"), run.out);
			deepStrictEqual(endRecords(t, run.pid).map(({ kind, exitCode }) => [kind, exitCode]), [["mutation", 1]], "no mutation slot run ended");
			deepStrictEqual(heldSlots(t), [], "slot left behind");
		}),
	},
	{
		name: "run-script-limits-a-spinning-suite-and-keeps-going",
		run: (m) => within(async (t) => {
			const dir = suites(t.root, ["spin", "pass", "tmpspin"], t.marker);
			const temp = join(t.root, "tmp");
			mkdirSync(temp);
			const run = await runScript(m, t, { TMPDIR: temp, ZGW_MUTATION_TMP_BASE: temp, ZGW_MUTATION_DIR: dir, ZGW_MUTATION_FILE_S: "2" });
			deepStrictEqual(readdirSync(temp), [], "bug 133: temp dirs left after the run");
			strictEqual(run.code, 1, run.out);
			ok(run.out.includes("MUTATION_FILE_TIMEOUT file=00-spin.test.ts limit=2s seed=33"), run.out);
			ok(run.out.includes("MUTATION_RUN files=3 passed=1 failed=0 timedOut=2 notRun=0"), run.out);
			ok(run.ms < 20_000, `took ${Math.round(run.ms)} ms`);
			strictEqual(await alive(join(dir, "00-spin.test.ts")), false, "spinning suite still running");
			strictEqual(await alive(t.marker), false, "a suite's process in its own group still running");
			deepStrictEqual(heldSlots(t), [], "slot left behind");
		}),
	},
	{
		name: "bug133-killed-run-script-ends-the-file-tree-and-removes-its-temp-dirs",
		run: (m) => within(async (t) => {
			const temp = join(t.root, "tmp");
			mkdirSync(temp);
			const dir = suites(t.root, ["tmpspin"], t.marker);
			const child = Bun.spawn([BUN, m.runScript, "--all"], { env: runnerEnv(t, { TMPDIR: temp, ZGW_MUTATION_TMP_BASE: temp, ZGW_MUTATION_DIR: dir }),
				stdout: "ignore", stderr: "ignore" });
			ok(await until(() => alive(t.marker)), "the suite never started its grandchild");
			child.kill("SIGKILL");
			await child.exited;
			ok(await until(async () => !(await alive(join(dir, "00-tmpspin.test.ts")))), "the spinning suite outlived its killed run script");
			ok(await until(async () => !(await alive(t.marker))), "the suite's own-group process outlived its killed run script");
			ok(await until(() => readdirSync(temp).length === 0), `temp dirs left after the run script died: ${readdirSync(temp).join(",")}`);
		}),
	},
	{
		// Bug 228: the contract harness builds a gateway home (and a 103-byte-limited socket path) under the file's TMPDIR,
		// so the file temp dir sits under the short base, never under the caller's (long, macOS per-user) TMPDIR.
		name: "bug228-file-temp-dir-sits-under-the-short-base",
		run: (m) => within(async (t) => {
			const long = join(t.root, "long-caller-tmp");
			const base = join(t.root, "b");
			mkdirSync(long);
			mkdirSync(base);
			const seen = (out: string) => /SUITE_TMPDIR=(\S+)/.exec(out)?.[1] ?? "";
			const set = await runScript(m, t, { TMPDIR: long, ZGW_MUTATION_TMP_BASE: base, ZGW_MUTATION_DIR: suites(t.root, ["tmpenv"]) });
			strictEqual(set.code, 0, set.out);
			ok(seen(set.out).startsWith(join(base, "zgw-mutant-run-")), `file TMPDIR ${seen(set.out)} is not under ${base}`);
			deepStrictEqual(readdirSync(base), [], "file temp dir left under the base");
			deepStrictEqual(readdirSync(long), [], "file temp dir made under the caller's TMPDIR");
			const defaults = await runScript(m, t, { TMPDIR: long, ZGW_MUTATION_DIR: join(t.root, "suites") });
			strictEqual(defaults.code, 0, defaults.out);
			ok(seen(defaults.out).startsWith("/tmp/zgw-mutant-run-"), `default file TMPDIR ${seen(defaults.out)} is not under /tmp`);
			// The /tmp dir would get the group wheel; it must carry the user's own group like a dir under os.tmpdir().
			ok(defaults.out.includes("SUITE_TMP_GID_MINE=true"), defaults.out);
			strictEqual(existsSync(seen(defaults.out)), false, "default file temp dir left behind");
		}),
	},
	{
		// Bug 510: without a POSIX user or group ID the script stops before it makes a file temp dir (bug 497), not after it.
		// Improvement 514 E: the slot run gets the same bun options (--preload), so it is the run that stops.
		name: "bug510-run-script-stops-without-posix-ids-before-a-temp-dir",
		run: (m) => within(async (t) => {
			const base = join(t.root, "b");
			mkdirSync(base);
			const dir = suites(t.root, ["pass"]);
			for (const id of ["getuid", "getgid"]) {
				const preload = join(t.root, `no-${id}.ts`);
				writeFileSync(preload, `Object.defineProperty(process, ${JSON.stringify(id)}, { value: undefined });\n`);
				const run = await runScript(m, t, { ZGW_MUTATION_TMP_BASE: base, ZGW_MUTATION_DIR: dir }, undefined, ["--all"], ["--preload", preload]);
				ok(run.code !== 0 && run.code !== 143, run.out);
				ok(run.out.includes("mutation_posix_ids_unavailable"), run.out);
				deepStrictEqual(readdirSync(base), [], `${id}: file temp dir made without POSIX ids`);
				deepStrictEqual(heldSlots(t), [], `${id}: slot left behind`);
			}
		}),
	},
	{
		name: "run-script-takes-no-slot-for-a-list-or-when-no-file-matches",
		run: (m) => within(async (t) => {
			const dir = suites(t.root, ["pass"]);
			const none = await runScript(m, t, { ZGW_MUTATION_DIR: dir }, undefined, ["no-such-suite"]);
			strictEqual(none.code, 1, none.out);
			ok(none.out.includes("MUTATION_RUN no test files in"), none.out);
			const list = await runScript(m, t, { ZGW_MUTATION_DIR: dir }, undefined, ["pass", "--list"]);
			strictEqual(list.code, 0, list.out);
			ok(list.out.includes("MUTATION_SELECTED 00-pass.test.ts <- name"), list.out);
			ok(!list.out.includes("MUTATION_RUN files="), list.out);
			strictEqual(existsSync(slotFolder(t)), false, "a slot was taken without files to run");
		}),
	},
	{
		name: "run-script-cleans-a-finished-file-group-and-reports-an-unknown-seed",
		run: (m) => within(async (t) => {
			const run = await runScript(m, t, { ZGW_MUTATION_DIR: suites(t.root, ["leave", "silent"], t.marker) });
			strictEqual(run.code, 1, run.out);
			ok(run.out.includes("MUTATION_FILE_FAILED file=01-silent.test.ts seed=unknown"), run.out);
			strictEqual(await alive(t.marker), false, "a process left by a finished suite still running");
		}),
	},
	{
		name: "run-script-total-limit-stops-the-rest",
		run: (m) => within(async (t) => {
			const run = await runScript(m, t, { ZGW_MUTATION_DIR: suites(t.root, ["spin", "pass"]), ZGW_MUTATION_TOTAL_S: "2" });
			strictEqual(run.code, 1, run.out);
			ok(run.out.includes("MUTATION_TOTAL_TIMEOUT limit=2s notRun=01-pass.test.ts"), run.out);
			ok(run.out.includes("MUTATION_RUN files=2 passed=0 failed=0 timedOut=1 notRun=1"), run.out);
			deepStrictEqual(heldSlots(t), [], "slot left behind");
		}),
	},
	{
		name: "run-script-sigterm-ends-the-file-and-releases-the-slot-with-an-end-record",
		run: (m) => within(async (t) => {
			const dir = suites(t.root, ["orphan"], t.marker);
			const run = await runScript(m, t, { ZGW_MUTATION_DIR: dir }, 3_000);
			ok(run.out.includes("MUTATION_INTERRUPTED signal=SIGTERM"), run.out);
			strictEqual(run.code, 143, run.out);
			deepStrictEqual(heldSlots(t), [], "slot left behind");
			deepStrictEqual(endRecords(t, run.pid).map(({ kind, signal }) => [kind, signal]), [["mutation", "SIGTERM"]], "no end record of the stopped run");
			strictEqual(await alive(join(dir, "00-orphan.test.ts")), false, "spinning suite still running");
			strictEqual(await alive(t.marker), false, "a suite's process in its own group still running");
		}),
	},
	{
		name: "run-script-waits-for-a-held-slot-and-a-signal-during-the-wait-ends-it",
		run: (m) => within(async (t) => {
			const holder = Bun.spawn(["/bin/sleep", "30"], { stdout: "ignore", stderr: "ignore" });
			try {
				// Improvement 514 E: a mutation run waits for its kind cap (1 at the total of 2), not for an empty Mac.
				for (const name of ["total-1", "mutation-1"]) {
					mkdirSync(join(slotFolder(t), name), { recursive: true });
					writeFileSync(join(slotFolder(t), name, "pid"), `${holder.pid}\n`);
				}
				const run = await runScript(m, t, { ZGW_MUTATION_DIR: suites(t.root, ["pass"]) }, 1_500);
				strictEqual(run.code, 143, run.out);
				// Improvement 514 todo 16: the wait line gives the run's position and the slots in use, not the holder pids, in the
				// caller's language (no LANG here: English).
				ok(run.out.includes("Heavy slot wait: mutation, position 1 (in use 1/2, default, no estimate)"), run.out);
				ok(!run.out.includes("MUTATION_RUN files="), run.out);
				strictEqual(readFileSync(join(slotFolder(t), "total-1", "pid"), "utf8").trim(), String(holder.pid), "a live holder's slot was taken over");
				// Bug 571: a stop signal before the claim ends the wait at once and leaves nothing of the waiting run.
				deepStrictEqual(heldSlots(t), ["total-1", "mutation-1"], "the waiting run kept a slot");
			} finally {
				holder.kill("SIGKILL");
			}
		}),
	},
	{
		name: "run-script-refuses-inside-another-slot-and-runs-at-once-inside-a-mutation-slot",
		run: (m) => within(async (t) => {
			const dir = suites(t.root, ["pass"]);
			const nested = await runScript(m, t, { ZGW_MUTATION_DIR: dir, ZGW_HEAVY_SLOT: "test", LANG: "ko_KR.UTF-8" });
			strictEqual(nested.code, 2, nested.out);
			ok(nested.out.includes("버그 608"), nested.out);
			ok(!nested.out.includes("MUTATION_RUN files="), nested.out);
			const inside = await runScript(m, t, { ZGW_MUTATION_DIR: dir, ZGW_HEAVY_SLOT: "mutation" });
			strictEqual(inside.code, 0, inside.out);
			ok(inside.out.includes("MUTATION_RUN files=1 passed=1"), inside.out);
			const failing = await runScript(m, t, { ZGW_MUTATION_DIR: suites(t.root, ["fail"]), ZGW_HEAVY_SLOT: "mutation" });
			strictEqual(failing.code, 1, failing.out);
			strictEqual(existsSync(slotFolder(t)), false, "a run inside a slot took another slot");
		}),
	},
];

export const GUARDS: readonly Guard<Modules>[] = [...VERDICT_GUARDS, ...CONTROL_GUARDS, ...MEMORY_LIMIT_GUARDS, ...SCRIPT_GUARDS];
