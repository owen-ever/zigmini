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
	readonly runScript: string;
}

export const CHILD_REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/mutation.ts", anchor: "export function killGroup" },
	{ file: "test/fixtures/mutation.ts", anchor: "export async function killTree" },
	{ file: "test/fixtures/mutation.ts", anchor: "async function verdictInChild" },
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

export const COPY = ["test/fixtures/mutation.ts", "test/fixtures/mutation-child.ts", "scripts/mutation-run.ts"] as const;

export const load = async (_src: string, root: string): Promise<Modules> => ({
	mutation: await import(join(root, "test/fixtures/mutation.ts")) as Modules["mutation"],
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
import { join } from "node:path";
export const load = async (src) => await import(join(src, "spin.ts"));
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
export const BROKEN = [{ name: "always-fails", run: () => { throw new Error("broken_guard"); } }];
export const SLOW = [{ name: "slow", run: async () => { await Bun.sleep(Number(process.env.ZGW_TEST_GUARD_DELAY_MS ?? 0)); } }];
export const SPAWN = [{ name: "spawn-then-check", run: (m) => {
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

async function within<T>(fn: (t: Tree) => Promise<T>): Promise<T> {
	const t = tree();
	try {
		return await fn(t);
	} finally {
		t.done();
	}
}

function suites(root: string, names: readonly ("pass" | "fail" | "spin" | "orphan" | "leave" | "silent")[], marker = "none"): string {
	const dir = join(root, "suites");
	mkdirSync(dir, { recursive: true });
	const body = {
		pass: `test("ok", () => { console.log("MUTATION_SEED seed=11 sample=0"); expect(1).toBe(1); });`,
		fail: `test("bad", () => { console.log("MUTATION_SEED seed=22 sample=0"); expect(1).toBe(2); });`,
		spin: `test("spin", () => { console.log("MUTATION_SEED seed=33 sample=0"); for (;;) {} }, 600_000);`,
		leave: `test("leave", () => { Bun.spawn(["/usr/bin/perl", "-e", "sleep 30", ${JSON.stringify(marker)}], { stdout: "ignore", stderr: "ignore" }); console.log("MUTATION_SEED seed=44 sample=0"); });`,
		silent: `test("silent", () => { expect(1).toBe(2); });`,
		orphan: `test("orphan", () => { Bun.spawn(["/usr/bin/perl", "-e", "if (fork) { sleep 30 } else { setpgrp(0, 0); sleep 30 }", ${JSON.stringify(marker)}], { stdout: "ignore", stderr: "ignore" }); for (;;) {} }, 600_000);`,
	};
	names.forEach((name, index) => writeFileSync(join(dir, `${String(index).padStart(2, "0")}-${name}.test.ts`),
		`import { expect, test } from "bun:test";\n${body[name]}\n`));
	return dir;
}

async function runScript(m: Modules, env: Record<string, string>, signalAfterMs?: number, args: readonly string[] = []) {
	const started = performance.now();
	const child = Bun.spawn([process.execPath, m.runScript, ...args], { env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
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
			const dir = suites(t.root, ["spin", "pass", "orphan"], t.marker);
			const run = await runScript(m, { ZGW_HEAVY_LOCK: lock, ZGW_MUTATION_DIR: dir, ZGW_MUTATION_FILE_S: "2" });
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
