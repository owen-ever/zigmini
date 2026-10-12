import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Bug 53 guards for the host-side Gradle volume lock in android/build.sh. Each guard copies the given build.sh into a
 * temporary android/ directory and puts a fake `docker` first on PATH, so no container or Gradle runs. The fake prints
 * STARTED, appends start/end to a log, and blocks on a FIFO until the test releases it.
 */
export interface Guard {
	readonly name: string;
	readonly run: (script: string) => Promise<void>;
}

export const REPO_SCRIPT = join(import.meta.dir, "../../android/build.sh");

const FAKE_DOCKER = `#!/bin/sh
[ "$1" = image ] && exit 0
echo "STARTED $FAKE_ID"
echo "start $FAKE_ID" >>"$FAKE_DIR/log"
if [ -n "$FAKE_RELEASE" ]; then read _ <"$FAKE_RELEASE"; fi
echo "end $FAKE_ID" >>"$FAKE_DIR/log"
exit "\${FAKE_EXIT:-0}"
`;

interface Run {
	readonly proc: Bun.Subprocess<"ignore", "pipe", "pipe">;
	readonly out: { stdout: string; stderr: string };
	waitFor(stream: "stdout" | "stderr", text: string, ms?: number): Promise<void>;
}

function sandbox(script: string) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-build-lock-"));
	mkdirSync(join(dir, "android"));
	mkdirSync(join(dir, "bin"));
	copyFileSync(script, join(dir, "android/build.sh"));
	chmodSync(join(dir, "android/build.sh"), 0o755);
	writeFileSync(join(dir, "bin/docker"), FAKE_DOCKER);
	chmodSync(join(dir, "bin/docker"), 0o755);
	const lock = join(dir, "gradle.lock");
	const runs: Run[] = [];
	const start = (id: string, env: Record<string, string> = {}): Run => {
		const proc = Bun.spawn(["bash", join(dir, "android/build.sh"), "test"], {
			env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, FAKE_ID: id, FAKE_DIR: dir,
				ZGW_ANDROID_LOCK: lock, ZGW_ANDROID_LOCK_TIMEOUT: "20", ...env },
			stdin: "ignore", stdout: "pipe", stderr: "pipe",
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
		const run = { proc, out, waitFor };
		runs.push(run);
		return run;
	};
	const fifo = (name: string) => {
		const path = join(dir, name);
		Bun.spawnSync(["mkfifo", path]);
		return path;
	};
	const finish = async (run: Run, ms = 10_000) => {
		const timer = setTimeout(() => run.proc.kill(), ms);
		const code = await run.proc.exited;
		clearTimeout(timer);
		return code;
	};
	const log = () => existsSync(join(dir, "log")) ? readFileSync(join(dir, "log"), "utf8").trim().split("\n") : [];
	const cleanup = async () => {
		for (const run of runs) run.proc.kill("SIGKILL");
		await Promise.all(runs.map((run) => run.proc.exited));
		rmSync(dir, { recursive: true, force: true });
	};
	return { dir, lock, start, fifo, finish, log, cleanup };
}

function expectEqual(actual: unknown, expected: unknown, what: string) {
	if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

async function guarded(script: string, body: (s: ReturnType<typeof sandbox>) => Promise<void>) {
	const s = sandbox(script);
	try { await body(s); } finally { await s.cleanup(); }
}

export const GUARDS: readonly Guard[] = [
	{
		name: "concurrent builds run their containers one after another",
		run: (script) => guarded(script, async (s) => {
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
		run: (script) => guarded(script, async (s) => {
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
		run: (script) => guarded(script, async (s) => {
			const run = s.start("F", { FAKE_EXIT: "3" });
			expectEqual(await s.finish(run), 3, "exit code");
			expectEqual(existsSync(s.lock), false, "lock left after failure");
		}),
	},
	{
		name: "a live owner is never displaced; the wait is bounded and named",
		run: (script) => guarded(script, async (s) => {
			mkdirSync(s.lock);
			writeFileSync(join(s.lock, "pid"), `${process.pid}\n`);
			const run = s.start("T", { ZGW_ANDROID_LOCK_TIMEOUT: "0" });
			expectEqual(await s.finish(run), 75, "exit code");
			expectEqual(run.out.stderr.includes("Gradle 볼륨을 쓰고 있습니다"), true, "timeout message");
			expectEqual(s.log(), [], "container must not run");
			expectEqual(readFileSync(join(s.lock, "pid"), "utf8").trim(), String(process.pid), "live owner's lock");
		}),
	},
];

/** The lock code in android/build.sh that the mutation run targets: acquire_lock() and run(). */
export const MUTATION_REGION = { file: "android/build.sh", from: "acquire_lock() {", to: "docker_run() {" };
