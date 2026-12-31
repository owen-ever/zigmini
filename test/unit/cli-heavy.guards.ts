import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for improvement 514 todo 12 (src/cli/heavy.ts, `zigmini heavy`). They take the module as a
// parameter so the mutation run can execute them against a mutated copy of src/. Every home is a fresh temp dir; the
// engine entry is a recording fake, and the unslotted path starts real short commands. No real slot folder is used.

export interface Modules { readonly heavy: typeof import("../../src/cli/heavy.ts") }

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/cli/heavy.ts", anchor: "export async function heavyCommand" },
];

const BASE_ENV = { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: process.env.HOME ?? "/tmp", LANG: "en_US.UTF-8" };

/**
 * Improvement 741: with the switch off a measured run leaves its history line in a folder that says off, so nothing turns on by
 * itself. A system that cannot measure leaves nothing.
 */
export function onlyHistoryOf(slots: string): void {
	if (process.platform !== "darwin") return strictEqual(existsSync(slots), false);
	deepStrictEqual(readdirSync(slots).sort(), [".durations.jsonl", ".switch"]);
	strictEqual(readFileSync(join(slots, ".switch"), "utf8"), "off\n");
}

/** A temp runtime home; `slots` is where the slot folder would be. The env never carries a bypass or a slot marker. */
async function withHome(run: (home: string, slots: string, env: Record<string, string>) => Promise<void>): Promise<void> {
	const home = mkdtempSync(join(tmpdir(), "zgw-cli-heavy-"));
	try {
		await run(home, join(home, "heavy-slots"), { ...BASE_ENV, ZIGMINI_HOME: home, ZGW_HOME: home });
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}

function recordingEngine(status: number): { calls: string[][]; engine: (args: readonly string[]) => Promise<number> } {
	const calls: string[][] = [];
	return { calls, engine: async (args) => { calls.push([...args]); return status; } };
}

async function captureErrors<T>(run: () => Promise<T>): Promise<{ value: T; lines: string[] }> {
	const lines: string[] = [];
	const original = console.error;
	console.error = (...args: unknown[]) => { lines.push(args.join(" ")); };
	try {
		return { value: await run(), lines };
	} finally {
		console.error = original;
	}
}

function slotsOn(slots: string, text: string): void {
	mkdirSync(slots, { recursive: true });
	writeFileSync(join(slots, ".switch"), text);
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "switch-on-hands-run-and-the-arguments-to-the-engine-entry-and-returns-its-status", run: async ({ heavy }) => withHome(async (_home, slots, env) => {
		slotsOn(slots, "on\n");
		const fake = recordingEngine(9);
		const args = ["test", "--clean-env", "--limit", "5", "--", "sh", "-c", "exit 7"];
		strictEqual(await heavy.heavyCommand(args, env, fake.engine), 9);
		deepStrictEqual(fake.calls, [["run", ...args]]);
	}) },
	{ name: "a-folder-without-a-switch-file-counts-as-on", run: async ({ heavy }) => withHome(async (_home, slots, env) => {
		mkdirSync(slots);
		const fake = recordingEngine(0);
		await heavy.heavyCommand(["build", "--", "true"], env, fake.engine);
		deepStrictEqual(fake.calls, [["run", "build", "--", "true"]]);
	}) },
	{ name: "cancel-and-check-go-to-the-engine-entry-with-their-own-word-whether-the-switch-is-on-or-off", run: async ({ heavy }) => withHome(async (_home, slots, env) => {
		const fake = recordingEngine(4);
		strictEqual(await heavy.heavyCommand(["cancel", "123"], env, fake.engine), 4);
		slotsOn(slots, "off\n");
		await heavy.heavyCommand(["cancel"], env, fake.engine);
		await heavy.heavyCommand(["check", "--", "true"], env, fake.engine);
		deepStrictEqual(fake.calls, [["cancel", "123"], ["cancel"], ["check", "--", "true"]]);
	}) },
	{ name: "switch-off-runs-the-command-at-once-keeps-its-status-and-leaves-only-its-history", run: async ({ heavy }) => withHome(async (home, slots, env) => {
		const fake = recordingEngine(99);
		strictEqual(await heavy.heavyCommand(["test", "--", "sh", "-c", "exit 7"], env, fake.engine), 7);
		strictEqual(await heavy.heavyCommand(["test", "sh", "-c", "exit 0"], env, fake.engine), 0);
		deepStrictEqual(fake.calls, []);
		onlyHistoryOf(slots);
		deepStrictEqual(readdirSync(home), process.platform === "darwin" ? ["heavy-slots"] : []);
	}) },
	{ name: "switch-off-with-a-folder-adds-only-the-history-to-the-folder", run: async ({ heavy }) => withHome(async (_home, slots, env) => {
		slotsOn(slots, "off\n");
		const fake = recordingEngine(99);
		strictEqual(await heavy.heavyCommand(["android", "--", "sh", "-c", "exit 3"], env, fake.engine), 3);
		deepStrictEqual(fake.calls, []);
		if (process.platform === "darwin") onlyHistoryOf(slots);
		else deepStrictEqual(readdirSync(slots), [".switch"]);
	}) },
	{ name: "switch-off-a-command-named-cancel-after-the-kind-runs-as-the-command", run: async ({ heavy }) => withHome(async (home, slots, env) => {
		const bin = join(home, "bin");
		mkdirSync(bin);
		writeFileSync(join(bin, "cancel"), "#!/bin/sh\nexit 5\n");
		chmodSync(join(bin, "cancel"), 0o755);
		const fake = recordingEngine(99);
		strictEqual(await heavy.heavyCommand(["build", "cancel"], { ...env, PATH: `${bin}:${env.PATH}` }, fake.engine), 5);
		deepStrictEqual(fake.calls, []);
		onlyHistoryOf(slots);
	}) },
	{ name: "a-command-killed-by-a-signal-gives-128-plus-the-signal-in-both-modes", run: async ({ heavy }) => withHome(async (_home, _slots, env) => {
		strictEqual(await heavy.heavyCommand(["test", "--", "sh", "-c", "kill -9 $$"], env, recordingEngine(99).engine), 137);
	}) },
	{ name: "unslotted-env-is-the-callers-env-plus-the-slot-kind-and-clean-env-keeps-only-the-bug-97-keys", run: async ({ heavy }) => withHome(async (home, _slots, env) => {
		const out = join(home, "env.txt");
		const dump = ["sh", "-c", `env > "${out}"`];
		const sampled = { ...env, SECRET_PROBE: "1", USER: "u", LOGNAME: "l", SHELL: "/bin/sh", TMPDIR: "/tmp" };
		const lines = (): string[] => readFileSync(out, "utf8").split("\n");
		await heavy.heavyCommand(["build", "--", ...dump], sampled, recordingEngine(0).engine);
		ok(lines().includes("SECRET_PROBE=1"));
		ok(lines().includes("ZGW_HEAVY_SLOT=build"));
		await heavy.heavyCommand(["test", "--clean-env", "--", ...dump], sampled, recordingEngine(0).engine);
		ok(lines().includes("ZGW_HEAVY_SLOT=test"));
		ok(lines().includes("LANG=en_US.UTF-8"));
		ok(!lines().includes("SECRET_PROBE=1"));
		ok(!lines().some((line) => line.startsWith("ZIGMINI_HOME=")));
		for (const key of ["HOME", "PATH", "USER", "LOGNAME", "SHELL", "TMPDIR"]) ok(lines().some((line) => line.startsWith(`${key}=`)), key);
	}) },
	{ name: "switch-off-refuses-bad-arguments-like-the-engine-without-running-anything", run: async ({ heavy }) => withHome(async (home, slots, env) => {
		const marker = join(home, "ran");
		const touch = ["sh", "-c", `touch "${marker}"`];
		const bad: string[][] = [[], ["prioritize", "--", ...touch], ["test"], ["test", "--"], ["test", "--limit", "x", "--", ...touch], ["test", "--limit"]];
		for (const args of bad) {
			const { value, lines } = await captureErrors(() => heavy.heavyCommand(args, env, recordingEngine(99).engine));
			strictEqual(value, 2, args.join(" "));
			ok(lines.join("\n").includes("zigmini heavy <") && !lines.join("\n").includes("bun run heavy"), `usage of zigmini heavy printed for: ${args.join(" ")}`);
		}
		strictEqual(existsSync(marker), false);
		strictEqual(existsSync(slots), false);
	}) },
	{ name: "prioritize-is-an-unknown-kind-with-the-switch-on-too", run: async ({ heavy }) => withHome(async (_home, slots, env) => {
		slotsOn(slots, "on\n");
		const { value, lines } = await captureErrors(() => heavy.heavyCommand(["prioritize", "--", "true"], env));
		strictEqual(value, 2);
		ok(lines.join("\n").includes("prioritize") && lines.join("\n").includes("zigmini heavy <"), lines.join("\n"));
		deepStrictEqual(readdirSync(slots), [".switch"]);
	}) },
	{ name: "switch-off-keeps-the-time-limit-of-the-command", run: async ({ heavy }) => withHome(async (_home, slots, env) => {
		const { value, lines } = await captureErrors(() => heavy.heavyCommand(["test", "--limit", "0.005", "--", "sh", "-c", "sleep 30"], env, recordingEngine(99).engine));
		strictEqual(value, 124, lines.join("\n"));
		ok(lines.join("\n").includes("--limit"), lines.join("\n"));
		strictEqual(existsSync(slots), false);
	}) },
	{ name: "991-switch-off-takes-a-memory-limit-that-does-not-stop-a-small-command", run: async ({ heavy }) => withHome(async (_home, slots, env) => {
		for (const limit of ["64", "off"]) strictEqual(await heavy.heavyCommand(["test", "--memory-limit", limit, "--", "sh", "-c", "exit 7"], env, recordingEngine(99).engine), 7);
		onlyHistoryOf(slots);
	}) },
	{ name: "stop-signals-reach-the-unslotted-command-and-the-status-is-128-plus-the-first-signal", run: async ({ heavy }) => withHome(async (home, _slots, env) => {
		const pidFile = join(home, "pid");
		const written = new Promise<void>((resolve) => {
			const watcher = watch(home, (_event, name) => { if (name === "pid") { watcher.close(); resolve(); } });
		});
		const run = heavy.heavyCommand(["test", "--", "sh", "-c", `echo $$ > "${pidFile}.tmp"; mv "${pidFile}.tmp" "${pidFile}"; exec sleep 600`], env, recordingEngine(99).engine);
		await written;
		const pid = Number(readFileSync(pidFile, "utf8"));
		process.kill(process.pid, "SIGTERM");
		process.kill(process.pid, "SIGINT");
		strictEqual(await run, 143);
		let alive = true;
		try { process.kill(pid, 0); } catch { alive = false; }
		strictEqual(alive, false);
	}) },
];

/** Imports the module the guards test from a mutant tree's src/ (runMutant runs it in the child process); the unit test uses it too. */
export const load = async (src: string, _root: string): Promise<Modules> => ({ heavy: await import(`${src}/cli/heavy.ts`) });
