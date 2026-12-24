import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Bug 53 guards for the host-side Gradle volume lock in android/build.sh. Each guard copies the given build.sh into a
 * temporary android/ directory and puts a fake `docker` first on PATH, so no container or Gradle runs. The fake prints
 * STARTED, appends start/end to a log, and blocks on a FIFO until the test releases it.
 *
 * Bug 65: build.sh runs docker as a child, so a fake docker blocked on its FIFO outlived a SIGKILL sent to bash alone.
 * Each build.sh therefore runs in its own process group; cleanup signals the group and waits until no process holds the
 * run's output pipes. `onSandbox` receives the sandbox directory so a caller can look for leftover processes.
 *
 * Bug 67: a fake container counts as running from its "start" log line until its "end" line; the fake answers
 * `docker ps --filter volume=zigmini-android-gradle` with those ids (FAKE_PS_FAIL makes `docker ps` fail).
 *
 * Bug 141: the bug 65 cleanup runs only while the test process lives. Each sandbox therefore has a reaper
 * (test/fixtures/build-lock-reaper.pl) whose stdin is a pipe from the test process: when cleanup closes it, or the test
 * process dies (SIGKILL, a time limit), the reaper kills every process that names the sandbox and removes the sandbox.
 */
export interface Guard {
	readonly name: string;
	readonly run: (script: string, onSandbox?: (dir: string) => void) => Promise<void>;
}

export const REPO_SCRIPT = join(import.meta.dir, "../../android/build.sh");
const REAPER = join(import.meta.dir, "../fixtures/build-lock-reaper.pl");

const FAKE_DOCKER = `#!/bin/sh
[ "$1" = info ] && exit 0
[ "$1" = image ] && { echo fake-image-id; exit 0; }
if [ "$1" = ps ]; then
	[ -n "$FAKE_PS_FAIL" ] && exit 1
	case "$*" in *"--filter volume=zigmini-android-gradle"*) ;; *) exit 0 ;; esac
	[ -f "$FAKE_DIR/log" ] && awk '$1 == "start" { up[$2] = 1 } $1 == "end" { delete up[$2] } END { for (id in up) print id }' "$FAKE_DIR/log"
	exit 0
fi
echo "STARTED $FAKE_ID"
echo "start $FAKE_ID" >>"$FAKE_DIR/log"
if [ -n "$FAKE_RELEASE" ]; then read _ <"$FAKE_RELEASE"; fi
echo "end $FAKE_ID" >>"$FAKE_DIR/log"
exit "\${FAKE_EXIT:-0}"
`;

interface Run {
	readonly proc: Bun.Subprocess<"ignore", "pipe", "pipe">;
	readonly out: { stdout: string; stderr: string };
	/** Settles when both output pipes reach EOF: every process that inherited them (build.sh, fake docker) is gone. */
	readonly closed: Promise<unknown>;
	waitFor(stream: "stdout" | "stderr", text: string, ms?: number): Promise<void>;
}

async function within<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
	let timer: Timer | undefined;
	try {
		return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(what)), ms); })]);
	} finally {
		clearTimeout(timer);
	}
}

export function sandbox(script: string) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-build-lock-"));
	mkdirSync(join(dir, "android"));
	mkdirSync(join(dir, "bin"));
	copyFileSync(script, join(dir, "android/build.sh"));
	chmodSync(join(dir, "android/build.sh"), 0o755);
	writeFileSync(join(dir, "bin/docker"), FAKE_DOCKER);
	chmodSync(join(dir, "bin/docker"), 0o755);
	const reaper = Bun.spawn(["/usr/bin/perl", REAPER, dir], { stdin: "pipe", stdout: "ignore", stderr: "inherit" });
	const releaseReaper = async () => {
		reaper.stdin.end();
		await reaper.exited;
	};
	const lock = join(dir, "gradle.lock");
	const runs: Run[] = [];
	const start = (id: string, env: Record<string, string> = {}): Run => {
		const proc = Bun.spawn(["bash", join(dir, "android/build.sh"), "test"], {
			env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, FAKE_ID: id, FAKE_DIR: dir,
				ZGW_ANDROID_LOCK: lock, ZGW_ANDROID_LOCK_TIMEOUT: "20", ZGW_HEAVY_SLOTS: "off", ...env },
			stdin: "ignore", stdout: "pipe", stderr: "pipe", detached: true,
		});
		const out = { stdout: "", stderr: "" };
		const waiters = new Set<() => void>();
		const pump = async (stream: "stdout" | "stderr") => {
			const decoder = new TextDecoder();
			for await (const chunk of proc[stream]) {
				out[stream] += decoder.decode(chunk, { stream: true });
				for (const wake of waiters) wake();
			}
		};
		const pumped = Promise.all([pump("stdout"), pump("stderr")]);
		const waitFor = (stream: "stdout" | "stderr", text: string, ms = 10_000) => new Promise<void>((resolve, reject) => {
			const check = () => {
				if (out[stream].includes(text)) { done(); resolve(); }
			};
			const timer = setTimeout(() => { done(); reject(new Error(`timeout waiting for ${stream} "${text}" from ${id}: ${JSON.stringify(out)}`)); }, ms);
			const done = () => { clearTimeout(timer); waiters.delete(check); };
			waiters.add(check);
			pumped.then(() => { if (waiters.has(check)) { done(); out[stream].includes(text) ? resolve() : reject(new Error(`${id} exited before ${stream} "${text}": ${JSON.stringify(out)}`)); } });
			check();
		});
		const run = { proc, out, closed: pumped, waitFor };
		runs.push(run);
		return run;
	};
	const fifo = (name: string) => {
		const path = join(dir, name);
		Bun.spawnSync(["mkfifo", path]);
		return path;
	};
	const signal = (run: Run, sig: NodeJS.Signals) => {
		try {
			process.kill(-run.proc.pid, sig);
		} catch (error) {
			// macOS answers EPERM when every member of the group is an unreaped zombie, i.e. the group has already ended.
			const code = (error as NodeJS.ErrnoException).code;
			if (code !== "ESRCH" && code !== "EPERM") throw error;
		}
	};
	const finish = async (run: Run, ms = 10_000) => {
		const timer = setTimeout(() => signal(run, "SIGTERM"), ms);
		const code = await run.proc.exited;
		clearTimeout(timer);
		return code;
	};
	const log = () => existsSync(join(dir, "log")) ? readFileSync(join(dir, "log"), "utf8").trim().split("\n") : [];
	const cleanup = async () => {
		try {
			for (const run of runs) signal(run, "SIGKILL");
			await Promise.all(runs.map((run) => run.proc.exited));
			await within(Promise.all(runs.map((run) => run.closed)), 5_000, `bug 65: a process of ${dir} still holds the build output pipes`);
		} finally {
			await releaseReaper();
			rmSync(dir, { recursive: true, force: true });
		}
	};
	return { dir, lock, start, fifo, finish, log, cleanup };
}

function expectEqual(actual: unknown, expected: unknown, what: string) {
	if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

async function guarded(script: string, onSandbox: ((dir: string) => void) | undefined, body: (s: ReturnType<typeof sandbox>) => Promise<void>) {
	const s = sandbox(script);
	onSandbox?.(s.dir);
	try { await body(s); } finally { await s.cleanup(); }
}

export const GUARDS: readonly Guard[] = [
	{
		name: "concurrent builds run their containers one after another",
		run: (script, onSandbox) => guarded(script, onSandbox, async (s) => {
			const releaseA = s.fifo("release-a");
			const releaseB = s.fifo("release-b");
			const a = s.start("A", { FAKE_RELEASE: releaseA });
			await a.waitFor("stdout", "STARTED A");
			expectEqual(readFileSync(join(s.lock, "pid"), "utf8").trim(), String(a.proc.pid), "lock owner pid while A runs");
			const b = s.start("B", { FAKE_RELEASE: releaseB });
			await b.waitFor("stderr", "끝나기를 기다립니다");
			expectEqual(b.out.stdout.includes("STARTED"), false, "B started while A held the lock");
			writeFileSync(releaseA, "go\n");
			expectEqual(await s.finish(a), 0, "A exit code");
			await b.waitFor("stdout", "STARTED B");
			writeFileSync(releaseB, "go\n");
			expectEqual(await s.finish(b), 0, "B exit code");
			expectEqual(s.log(), ["start A", "end A", "start B", "end B"], "container order");
			expectEqual(existsSync(s.lock), false, "lock left after both builds");
		}),
	},
	{
		name: "a lock whose owner process is gone is removed and the build runs",
		run: (script, onSandbox) => guarded(script, onSandbox, async (s) => {
			const dead = Bun.spawnSync(["true"]).pid;
			mkdirSync(s.lock);
			writeFileSync(join(s.lock, "pid"), `${dead}\n`);
			const run = s.start("S");
			expectEqual(await s.finish(run), 0, "exit code");
			expectEqual(run.out.stderr.includes("오래된 Android 빌드 잠금"), true, "stale-lock message");
			expectEqual(run.out.stderr.includes("끝나기를 기다립니다"), false, "waited on a dead owner");
			expectEqual(s.log(), ["start S", "end S"], "container ran");
			expectEqual([existsSync(s.lock), existsSync(`${s.lock}.reap`)], [false, false], "lock and reap guard removed");
		}),
	},
	{
		name: "a failing container keeps its exit code and releases the lock",
		run: (script, onSandbox) => guarded(script, onSandbox, async (s) => {
			const run = s.start("F", { FAKE_EXIT: "3" });
			expectEqual(await s.finish(run), 3, "exit code");
			expectEqual(existsSync(s.lock), false, "lock left after failure");
		}),
	},
	{
		name: "a live owner is never displaced; the wait is bounded and named",
		run: (script, onSandbox) => guarded(script, onSandbox, async (s) => {
			mkdirSync(s.lock);
			writeFileSync(join(s.lock, "pid"), `${process.pid}\n`);
			const run = s.start("T", { ZGW_ANDROID_LOCK_TIMEOUT: "0" });
			expectEqual(await s.finish(run), 75, "exit code");
			expectEqual(run.out.stderr.includes("Gradle 볼륨을 쓰고 있습니다"), true, "timeout message");
			expectEqual(s.log(), [], "container must not run");
			expectEqual(readFileSync(join(s.lock, "pid"), "utf8").trim(), String(process.pid), "live owner's lock");
		}),
	},
	{
		name: "a container left by a killed build keeps the volume; the next build waits for it (bug 67)",
		run: (script, onSandbox) => guarded(script, onSandbox, async (s) => {
			const releaseA = s.fifo("release-a");
			const releaseB = s.fifo("release-b");
			const a = s.start("A", { FAKE_RELEASE: releaseA });
			await a.waitFor("stdout", "STARTED A");
			// SIGKILL reaches build.sh only, as when a tool's time limit kills it; its container keeps running.
			process.kill(a.proc.pid, "SIGKILL");
			await a.proc.exited;
			const b = s.start("B", { FAKE_RELEASE: releaseB });
			await b.waitFor("stderr", "컨테이너(A)");
			expectEqual(b.out.stdout.includes("STARTED"), false, "B started while A's container ran");
			writeFileSync(releaseA, "go\n");
			await b.waitFor("stdout", "STARTED B");
			writeFileSync(releaseB, "go\n");
			expectEqual(await s.finish(b), 0, "B exit code");
			expectEqual(s.log(), ["start A", "end A", "start B", "end B"], "container order");
			expectEqual(existsSync(s.lock), false, "lock left after B");
		}),
	},
	{
		name: "no container starts while docker cannot list the volume's containers (bug 67)",
		run: (script, onSandbox) => guarded(script, onSandbox, async (s) => {
			const run = s.start("P", { FAKE_PS_FAIL: "1", ZGW_ANDROID_LOCK_TIMEOUT: "0" });
			expectEqual(await s.finish(run), 75, "exit code");
			expectEqual(run.out.stderr.includes("확인 실패"), true, "docker ps failure message");
			expectEqual(s.log(), [], "container must not run");
			expectEqual(existsSync(s.lock), false, "lock left after the bounded wait");
		}),
	},
];

/** The lock code in android/build.sh that the mutation run targets: acquire_lock() and run(). */
export const MUTATION_REGION = { file: "android/build.sh", from: "acquire_lock() {", to: "docker_run() {" };

/** Pids of processes whose command line contains `text` (pgrep exits 1 when nothing matches). */
export function processesOf(text: string): number[] {
	const result = Bun.spawnSync(["pgrep", "-f", "--", text]);
	if (result.exitCode !== 0 && result.exitCode !== 1) throw new Error(`pgrep failed (${result.exitCode}): ${result.stderr.toString()}`);
	return result.stdout.toString().split("\n").filter(Boolean).map(Number);
}

export interface LeakReport {
	readonly error: string;
	readonly sandbox: string;
	readonly leftovers: readonly number[];
	readonly sandboxLeft: boolean;
}

/**
 * Bug 65 regression check. Runs `guard` (guard 1) against `script` with the lock pid line removed, so the guard fails
 * while build A's fake docker still waits on its FIFO, then records the processes of that sandbox that remain. Any
 * leftover is killed after it is recorded, and the temporary files are removed.
 */
export async function leakCheck(guard: Guard, script: string): Promise<LeakReport> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-bug65-"));
	let sandboxDir = "";
	try {
		const source = readFileSync(script, "utf8");
		const failing = source.replace('\techo $$ >"$LOCK/pid"\n', "\t:\n");
		if (failing === source) throw new Error("bug65_lock_pid_line_missing");
		writeFileSync(join(dir, "build.sh"), failing);
		const settled = guard.run(join(dir, "build.sh"), (d) => { sandboxDir = d; }).then(() => "passed", (e: unknown) => e instanceof Error ? e.message : String(e));
		const error = await within(settled, 20_000, "bug 65: the guard did not settle within 20 s").catch((e: Error) => e.message);
		return { error, sandbox: sandboxDir, leftovers: sandboxDir ? processesOf(sandboxDir) : [], sandboxLeft: sandboxDir !== "" && existsSync(sandboxDir) };
	} finally {
		if (sandboxDir) {
			for (const pid of processesOf(sandboxDir)) {
				try { process.kill(pid, "SIGKILL"); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
			}
			rmSync(sandboxDir, { recursive: true, force: true });
		}
		rmSync(dir, { recursive: true, force: true });
	}
}
