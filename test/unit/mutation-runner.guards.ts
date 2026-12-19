import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as MutationModule from "../fixtures/mutation.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 121 guard tests for the mutation runners: test/fixtures/mutation.ts runs each mutant's guards in a child process
// with a SIGKILL limit, and scripts/mutation-run.ts runs each suite file in its own process with a limit and releases
// the shared heavy lock on every exit. Each guard builds a throwaway tree, so the same guards run against the real
// modules (test/unit) and against mutated copies (test/mutation/mutation-runner.test.ts).

export interface Modules {
	readonly mutation: typeof MutationModule;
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
	{ file: "test/fixtures/mutation.ts", anchor: "export async function runControl" },
];
export const LOCK_REGIONS: readonly MutationRegion[] = [
	{ file: "scripts/mutation-run.ts", anchor: "async function acquireLock" },
	{ file: "scripts/mutation-run.ts", anchor: "function releaseLock" },
];
export const RUN_REGIONS: readonly MutationRegion[] = [
	{ file: "scripts/mutation-run.ts", anchor: "async function runFile" },
	{ file: "scripts/mutation-run.ts", anchor: "async function main" },
];

export const COPY = ["test/fixtures/mutation.ts", "test/fixtures/mutation-child.ts", "test/fixtures/mutation-supervisor.pl",
	"test/fixtures/mutation-safe.ts", "scripts/mutation-run.ts", "src/security/repo-scan.ts",
	"src/security/dex-strings.ts", "src/security/image-text.ts", "src/security/terms.ts", "src/security/baseline.ts", "src/runtime/paths.ts",
	"src/security-allow.ts", "src/security/secret-rules.ts", "src/security/secret-scan.rules.json", "src/security/secret-scan.allow.json"] as const;

/** Bug 137: the bun the guards start; under the runner's own mutation suite a link in a sandbox, never the real path. */
const BUN = process.env.ZGW_MUTATION_BUN ?? process.execPath;

export const load = async (_src: string, root: string): Promise<Modules> => ({
	mutation: await import(join(root, "test/fixtures/mutation.ts")) as Modules["mutation"],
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

/** A guards module for the fake tree: GUARDS check settle(), SLOW guards take `delay` ms, SPAWN leaves a grandchild. */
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
export const BROKEN = [{ name: "always-fails", run: () => { throw new Error("broken_guard"); } }];
export const SLOW = [{ name: "slow", run: async () => { await Bun.sleep(Number(process.env.ZGW_TEST_GUARD_DELAY_MS ?? 0)); } }];
export const SPAWN = [{ name: "spawn-then-check", run: (m) => {
	mkdtempSync(join(tmpdir(), "zgw-guard-left-"));
	Bun.spawn(["/usr/bin/perl", "-e", "sleep 30", ${JSON.stringify(marker)}], { stdout: "ignore", stderr: "ignore" });
	if (m.settle() !== 3) throw new Error("settle_changed");
} }];
`;

interface Tree { readonly root: string; readonly guards: string; readonly marker: string; readonly done: () => void }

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

async function within<T>(fn: (t: Tree) => Promise<T>): Promise<T> {
	const t = tree();
	try {
		return await fn(t);
	} finally {
		await reap(t);
		t.done();
	}
}

function suites(root: string, names: readonly ("pass" | "fail" | "spin" | "orphan" | "leave" | "silent" | "tmpspin" | "tmpenv")[], marker = "none"): string {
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

// Work 85c771dd: these guards run every suite, so they pass --all (no argument now selects files from a git diff).
async function runScript(m: Modules, env: Record<string, string>, signalAfterMs?: number, args: readonly string[] = ["--all"], bunArgs: readonly string[] = []) {
	const started = performance.now();
	const child = Bun.spawn([BUN, ...bunArgs, m.runScript, ...args], { env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
	const out = new Response(child.stdout).text();
	const err = new Response(child.stderr).text();
	if (signalAfterMs !== undefined) setTimeout(() => child.kill("SIGTERM"), signalAfterMs);
	const code = await child.exited;
	return { code, out: `${await out}${await err}`, ms: performance.now() - started };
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
		name: "slow-control-fails-the-run-and-fast-control-passes",
		run: (m) => within(async (t) => {
			process.env.ZGW_TEST_GUARD_DELAY_MS = "700";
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

export const SCRIPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "run-script-releases-the-lock-after-a-failing-suite",
		run: (m) => within(async (t) => {
			const lock = join(t.root, "heavy.lock");
			const run = await runScript(m, { ZGW_HEAVY_LOCK: lock, ZGW_MUTATION_DIR: suites(t.root, ["pass", "fail"]) });
			strictEqual(run.code, 1, run.out);
			ok(run.out.includes("MUTATION_FILE_FAILED file=01-fail.test.ts"), run.out);
			ok(run.out.includes("MUTATION_RUN files=2 passed=1 failed=1 timedOut=0 notRun=0"), run.out);
			strictEqual(existsSync(lock), false, "lock left behind");
		}),
	},
	{
		name: "run-script-limits-a-spinning-suite-and-keeps-going",
		run: (m) => within(async (t) => {
			const lock = join(t.root, "heavy.lock");
			const dir = suites(t.root, ["spin", "pass", "tmpspin"], t.marker);
			const temp = join(t.root, "tmp");
			mkdirSync(temp);
			const run = await runScript(m, { TMPDIR: temp, ZGW_MUTATION_TMP_BASE: temp, ZGW_HEAVY_LOCK: lock, ZGW_MUTATION_DIR: dir, ZGW_MUTATION_FILE_S: "2" });
			deepStrictEqual(readdirSync(temp), [], "bug 133: temp dirs left after the run");
			strictEqual(run.code, 1, run.out);
			ok(run.out.includes("MUTATION_FILE_TIMEOUT file=00-spin.test.ts limit=2s seed=33"), run.out);
			ok(run.out.includes("MUTATION_RUN files=3 passed=1 failed=0 timedOut=2 notRun=0"), run.out);
			ok(run.ms < 20_000, `took ${Math.round(run.ms)} ms`);
			strictEqual(await alive(join(dir, "00-spin.test.ts")), false, "spinning suite still running");
			strictEqual(await alive(t.marker), false, "a suite's process in its own group still running");
			strictEqual(existsSync(lock), false, "lock left behind");
		}),
	},
	{
		name: "bug133-killed-run-script-ends-the-file-tree-and-removes-its-temp-dirs",
		run: (m) => within(async (t) => {
			const temp = join(t.root, "tmp");
			mkdirSync(temp);
			const dir = suites(t.root, ["tmpspin"], t.marker);
			const child = Bun.spawn([BUN, m.runScript, "--all"], { env: { ...process.env, TMPDIR: temp, ZGW_MUTATION_TMP_BASE: temp,
				ZGW_HEAVY_LOCK: join(t.root, "heavy.lock"), ZGW_MUTATION_DIR: dir }, stdout: "ignore", stderr: "ignore" });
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
			const set = await runScript(m, { TMPDIR: long, ZGW_MUTATION_TMP_BASE: base, ZGW_HEAVY_LOCK: join(t.root, "heavy.lock"),
				ZGW_MUTATION_DIR: suites(t.root, ["tmpenv"]) });
			strictEqual(set.code, 0, set.out);
			ok(seen(set.out).startsWith(join(base, "zgw-mutant-run-")), `file TMPDIR ${seen(set.out)} is not under ${base}`);
			deepStrictEqual(readdirSync(base), [], "file temp dir left under the base");
			deepStrictEqual(readdirSync(long), [], "file temp dir made under the caller's TMPDIR");
			const env: Record<string, string> = { TMPDIR: long, ZGW_HEAVY_LOCK: join(t.root, "heavy2.lock"), ZGW_MUTATION_DIR: join(t.root, "suites") };
			const defaults = await runScript(m, env);
			strictEqual(defaults.code, 0, defaults.out);
			ok(seen(defaults.out).startsWith("/tmp/zgw-mutant-run-"), `default file TMPDIR ${seen(defaults.out)} is not under /tmp`);
			// The /tmp dir would get the group wheel; it must carry the user's own group like a dir under os.tmpdir().
			ok(defaults.out.includes("SUITE_TMP_GID_MINE=true"), defaults.out);
			strictEqual(existsSync(seen(defaults.out)), false, "default file temp dir left behind");
		}),
	},
	{
		// Bug 510: without a POSIX user or group ID the script stops before it makes a file temp dir (bug 497), not after it.
		name: "bug510-run-script-stops-without-posix-ids-before-a-temp-dir",
		run: (m) => within(async (t) => {
			const base = join(t.root, "b");
			mkdirSync(base);
			const dir = suites(t.root, ["pass"]);
			for (const id of ["getuid", "getgid"]) {
				const preload = join(t.root, `no-${id}.ts`);
				writeFileSync(preload, `Object.defineProperty(process, ${JSON.stringify(id)}, { value: undefined });\n`);
				const lock = join(t.root, `${id}.lock`);
				const run = await runScript(m, { ZGW_MUTATION_TMP_BASE: base, ZGW_HEAVY_LOCK: lock, ZGW_MUTATION_DIR: dir }, undefined, ["--all"], ["--preload", preload]);
				ok(run.code !== 0 && run.code !== 143, run.out);
				ok(run.out.includes("mutation_posix_ids_unavailable"), run.out);
				deepStrictEqual(readdirSync(base), [], `${id}: file temp dir made without POSIX ids`);
				strictEqual(existsSync(lock), false, `${id}: lock left behind`);
			}
		}),
	},
	{
		name: "run-script-fails-when-no-file-matches-and-takes-no-lock",
		run: (m) => within(async (t) => {
			const lock = join(t.root, "heavy.lock");
			const run = await runScript(m, { ZGW_HEAVY_LOCK: lock, ZGW_MUTATION_DIR: suites(t.root, ["pass"]) }, undefined, ["no-such-suite"]);
			strictEqual(run.code, 1, run.out);
			ok(run.out.includes("MUTATION_RUN no test files in"), run.out);
			strictEqual(existsSync(lock), false, "lock taken without files");
		}),
	},
	{
		name: "run-script-cleans-a-finished-file-group-and-reports-an-unknown-seed",
		run: (m) => within(async (t) => {
			const lock = join(t.root, "heavy.lock");
			const run = await runScript(m, { ZGW_HEAVY_LOCK: lock, ZGW_MUTATION_DIR: suites(t.root, ["leave", "silent"], t.marker) });
			strictEqual(run.code, 1, run.out);
			ok(run.out.includes("MUTATION_FILE_FAILED file=01-silent.test.ts seed=unknown"), run.out);
			strictEqual(await alive(t.marker), false, "a process left by a finished suite still running");
		}),
	},
	{
		name: "run-script-total-limit-stops-the-rest",
		run: (m) => within(async (t) => {
			const lock = join(t.root, "heavy.lock");
			const run = await runScript(m, { ZGW_HEAVY_LOCK: lock, ZGW_MUTATION_DIR: suites(t.root, ["spin", "pass"]), ZGW_MUTATION_TOTAL_S: "2" });
			strictEqual(run.code, 1, run.out);
			ok(run.out.includes("MUTATION_TOTAL_TIMEOUT limit=2s notRun=01-pass.test.ts"), run.out);
			ok(run.out.includes("MUTATION_RUN files=2 passed=0 failed=0 timedOut=1 notRun=1"), run.out);
			strictEqual(existsSync(lock), false, "lock left behind");
		}),
	},
	{
		name: "run-script-releases-the-lock-on-sigterm-and-reclaims-a-dead-owner",
		run: (m) => within(async (t) => {
			const lock = join(t.root, "heavy.lock");
			mkdirSync(lock);
			writeFileSync(join(lock, "pid"), "999999\n");
			const dir = suites(t.root, ["orphan"], t.marker);
			const run = await runScript(m, { ZGW_HEAVY_LOCK: lock, ZGW_MUTATION_DIR: dir, ZGW_HEAVY_LOCK_POLL_MS: "100" }, 3_000);
			ok(run.out.includes("MUTATION_INTERRUPTED signal=SIGTERM"), run.out);
			strictEqual(run.code, 143, run.out);
			strictEqual(existsSync(lock), false, "lock left behind");
			strictEqual(await alive(join(dir, "00-orphan.test.ts")), false, "spinning suite still running");
			strictEqual(await alive(t.marker), false, "a suite's process in its own group still running");
		}),
	},
	{
		name: "run-script-waits-for-a-live-owner-announces-once-and-leaves-its-lock",
		run: (m) => within(async (t) => {
			const lock = join(t.root, "heavy.lock");
			const owner = Bun.spawn(["/bin/sleep", "30"], { stdout: "ignore", stderr: "ignore" });
			try {
				mkdirSync(lock);
				writeFileSync(join(lock, "pid"), `${owner.pid}\n`);
				const run = await runScript(m, { ZGW_HEAVY_LOCK: lock, ZGW_MUTATION_DIR: suites(t.root, ["pass"]), ZGW_HEAVY_LOCK_POLL_MS: "100" }, 1_500);
				strictEqual(run.code, 143, run.out);
				strictEqual(run.out.split("\n").filter((line) => line.startsWith("MUTATION_LOCK waiting")).length, 1, run.out);
				ok(run.out.includes(`MUTATION_LOCK waiting ${lock} owner=${owner.pid}`), run.out);
				ok(!run.out.includes("MUTATION_RUN files="), run.out);
				strictEqual(readFileSync(join(lock, "pid"), "utf8").trim(), String(owner.pid), "a live owner's lock was taken over");
			} finally {
				owner.kill("SIGKILL");
			}
		}),
	},
	{
		name: "run-script-names-an-unknown-owner-reuses-pid-1-and-stops-on-a-bad-lock-path",
		run: (m) => within(async (t) => {
			const dir = suites(t.root, ["pass"]);
			const lock = join(t.root, "heavy.lock");
			mkdirSync(lock);
			const unknown = await runScript(m, { ZGW_HEAVY_LOCK: lock, ZGW_MUTATION_DIR: dir, ZGW_HEAVY_LOCK_POLL_MS: "100" }, 1_500);
			ok(unknown.out.includes(`MUTATION_LOCK waiting ${lock} owner=unknown`), unknown.out);
			writeFileSync(join(lock, "pid"), "1\n");
			const launchd = await runScript(m, { ZGW_HEAVY_LOCK: lock, ZGW_MUTATION_DIR: dir });
			strictEqual(launchd.code, 0, launchd.out);
			ok(launchd.out.includes("MUTATION_LOCK reused=ancestor pid=1"), launchd.out);
			const bad = await runScript(m, { ZGW_HEAVY_LOCK: join(t.root, "missing", "heavy.lock"), ZGW_MUTATION_DIR: dir }, 5_000);
			ok(bad.code !== 0 && bad.code !== 143, bad.out);
			ok(bad.out.includes("ENOENT"), bad.out);
		}),
	},
	{
		name: "run-script-keeps-an-ancestor-lock",
		run: (m) => within(async (t) => {
			const lock = join(t.root, "heavy.lock");
			mkdirSync(lock);
			writeFileSync(join(lock, "pid"), `${process.pid}\n`);
			const dir = suites(t.root, ["pass"]);
			const run = await runScript(m, { ZGW_HEAVY_LOCK: lock, ZGW_MUTATION_DIR: dir });
			strictEqual(run.code, 0, run.out);
			ok(run.out.includes(`MUTATION_LOCK reused=ancestor pid=${process.pid}`), run.out);
			strictEqual(readFileSync(join(lock, "pid"), "utf8").trim(), String(process.pid), "ancestor lock was taken over");
			rmSync(lock, { recursive: true, force: true });
		}),
	},
];

export const GUARDS: readonly Guard<Modules>[] = [...VERDICT_GUARDS, ...CONTROL_GUARDS, ...SCRIPT_GUARDS];
