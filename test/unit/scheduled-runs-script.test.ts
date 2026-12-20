import { afterAll, afterEach, beforeAll, expect, spyOn, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, open, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { resetScheduleScriptStopForTests, runScheduleContent, stopAllScheduleScripts, type ContentInput, type ScriptSpawn } from "../../src/schedule/script-runner.ts";

const SCHEDULE = { id: "sched-1", name: "Morning mail", dueAt: "2026-12-17T00:00:00.000Z", lastStartedAt: "" };
let cwd = "";

beforeAll(async () => { cwd = await mkdtemp(join(tmpdir(), "sched-test-cwd-")); });
// Several tests stop the scripts; the gateway's stop is final, so each test starts from a clean state.
afterEach(() => { resetScheduleScriptStopForTests(); });

function input(content: string, extra: Partial<ContentInput> = {}): ContentInput {
	return { contentKind: "script", content, cwd, timeoutS: 30, schedule: SCHEDULE, ...extra };
}

/** Makes a named pipe in the test cwd; a script that opens it for reading blocks until a writer opens it. */
async function fifo(name: string): Promise<string> {
	const path = join(cwd, name);
	const made = Bun.spawnSync(["mkfifo", path]);
	expect(made.exitCode).toBe(0);
	return path;
}

function alive(pid: number): boolean {
	try { process.kill(pid, 0); return true; } catch { return false; }
}

test("a printf script returns its trimmed output", async () => {
	expect(await runScheduleContent(input("printf 'Aside로 메일 확인 후 보고\\n'\n"))).toEqual({ kind: "output", text: "Aside로 메일 확인 후 보고" });
});

test("a script with a shebang line runs directly", async () => {
	expect(await runScheduleContent(input("#!/bin/sh\necho \"shebang $0\" | sed 's#.*/##'\n"))).toEqual({ kind: "output", text: "script" });
});

test("a script with no shebang runs under /bin/sh", async () => {
	expect(await runScheduleContent(input("echo \"$0\" | sed 's#.*/##'\n"))).toEqual({ kind: "output", text: "script" });
});

test("exit 0 with no output is empty", async () => {
	expect(await runScheduleContent(input("exit 0\n"))).toEqual({ kind: "empty" });
});

test("exit 0 with only whitespace output is empty", async () => {
	expect(await runScheduleContent(input("printf '  \\n\\t\\n  '\n"))).toEqual({ kind: "empty" });
});

test("the text kind returns its content without starting a process", async () => {
	let spawned = 0;
	const result = await runScheduleContent(
		{ contentKind: "text", content: "Check the inbox and report.", cwd: "/does-not-matter", timeoutS: 1, schedule: SCHEDULE },
		{ spawn: () => { spawned += 1; throw new Error("must not spawn"); } },
	);
	expect(result).toEqual({ kind: "output", text: "Check the inbox and report." });
	expect(spawned).toBe(0);
});

test("the script sees only the minimal environment plus ZGW_SCHEDULE_*", async () => {
	const preset = { ZGW_PORT: "18777", ZIGMINI_HOME: join(cwd, "home"), PI_SESSION_FILE: join(cwd, "s.jsonl") };
	const before = { ...process.env };
	Object.assign(process.env, preset);
	try {
		const result = await runScheduleContent(input("env | cut -d= -f1 | sort\necho \"ID=$ZGW_SCHEDULE_ID NAME=$ZGW_SCHEDULE_NAME TMP=${TMPDIR##*/}\"\n"));
		expect(result.kind).toBe("output");
		const lines = result.kind === "output" ? result.text.split("\n") : [];
		// /bin/sh adds PWD, SHLVL and _ itself. The test preload's spawn guard (test/fixtures/isolated-home.ts) adds
		// ZGW_TAILSCALE_ROOT to every child a test starts; a spawn outside the test harness does not get it.
		const names = lines.slice(0, -1).filter((name) => !["PWD", "SHLVL", "_", "ZGW_TAILSCALE_ROOT"].includes(name));
		expect(names).toContain("ZGW_SCHEDULE_ID");
		for (const leaked of Object.keys(preset)) expect(names).not.toContain(leaked);
		expect(names.sort()).toEqual([
			"HOME", "LANG", "LOGNAME", "PATH", "SHELL", "TMPDIR", "USER",
			"ZGW_SCHEDULE_DUE_AT", "ZGW_SCHEDULE_ID", "ZGW_SCHEDULE_LAST_STARTED_AT", "ZGW_SCHEDULE_NAME",
		].filter((name) => name.startsWith("ZGW_") || name === "TMPDIR" || before[name] !== undefined).sort());
		expect(lines.at(-1)).toMatch(/^ID=sched-1 NAME=Morning mail TMP=zgw-sched-/);
	} finally {
		for (const key of Object.keys(preset)) delete process.env[key];
	}
});

test("a non-zero exit fails with the code and the head of stderr", async () => {
	const result = await runScheduleContent(input("echo out\necho 'mail login failed' >&2\nexit 3\n"));
	expect(result).toEqual({ kind: "failed", reason: "script_exit:3", stderrHead: "mail login failed\n" });
});

test("a secret in stderr is not returned: stderrHead is null and only kinds and counts remain", async () => {
	const fake = ["gh", "p_", "Rk2".repeat(12)].join("");
	const result = await runScheduleContent(input(`printf 'auth with ${fake} failed\\n' >&2\nexit 2\n`));
	expect(result).toEqual({ kind: "failed", reason: "script_exit:2", stderrHead: null, stderrFindings: [{ kind: "token", label: expect.any(String), count: 1 }] });
	expect(JSON.stringify(result)).not.toContain(fake);
});

test("stderrHead keeps only the first 4 KiB", async () => {
	const result = await runScheduleContent(input("head -c 9000 /dev/zero | tr '\\0' e >&2\nexit 1\n"));
	expect(result.kind === "failed" && result.stderrHead).toBe("e".repeat(4096));
});

test("a script blocked on a named pipe times out and leaves no process, children included", async () => {
	await fifo("never");
	const script = "if [ \"$1\" = child ]; then cat \"$PWD/never\"; exit; fi\n/bin/sh \"$0\" child &\necho $! > \"$PWD/child.pid\"\ncat \"$PWD/never\"\n";
	const result = await runScheduleContent(input(script, { timeoutS: 1 }));
	expect(result).toEqual({ kind: "failed", reason: "script_timeout" });
	const child = Number((await readFile(join(cwd, "child.pid"), "utf8")).trim());
	expect(child).toBeGreaterThan(0);
	expect(alive(child)).toBe(false);
});

test("a script that ignores SIGTERM is killed with SIGKILL after the grace period", async () => {
	await fifo("stubborn");
	const result = await runScheduleContent(input("trap '' TERM\ncat \"$PWD/stubborn\"\n", { timeoutS: 1 }), { limits: { killGraceMs: 200 } });
	expect(result).toEqual({ kind: "failed", reason: "script_timeout" });
});

/** Starts a grandchild that ignores SIGTERM and leaves the pipes, records its pid, then runs `tail`. */
function detachedGrandchild(tail: string): string {
	return `(trap '' TERM; exec sleep 1000) >/dev/null 2>&1 </dev/null &\necho $! > "$PWD/gc.pid"\n${tail}`;
}

async function grandchildPid(): Promise<number> {
	const pid = Number((await readFile(join(cwd, "gc.pid"), "utf8")).trim());
	expect(pid).toBeGreaterThan(0);
	return pid;
}

function reap(pid: number): void {
	try { process.kill(pid, "SIGKILL"); } catch {}
}

test("after a timeout the whole group gets SIGKILL, even a grandchild that ignores SIGTERM and left the pipes", async () => {
	await fifo("gc-timeout");
	const result = await runScheduleContent(input(detachedGrandchild("cat \"$PWD/gc-timeout\"\n"), { timeoutS: 1 }), { limits: { killGraceMs: 200 } });
	const pid = await grandchildPid();
	try {
		expect(result).toEqual({ kind: "failed", reason: "script_timeout" });
		expect(alive(pid)).toBe(false);
	} finally { reap(pid); }
});

test("after output_too_large the same grandchild is killed too", async () => {
	const result = await runScheduleContent(input(detachedGrandchild("head -c 17408 /dev/zero | tr '\\0' a\n")), { limits: { killGraceMs: 200 } });
	const pid = await grandchildPid();
	try {
		expect(result).toEqual({ kind: "failed", reason: "output_too_large" });
		expect(alive(pid)).toBe(false);
	} finally { reap(pid); }
});

test("after stopAllScheduleScripts the same grandchild is killed too", async () => {
	const path = await fifo("gc-stop");
	const running = runScheduleContent(input(detachedGrandchild("cat \"$PWD/gc-stop\"\n")), { limits: { killGraceMs: 200 } });
	const writer = await open(path, "w");
	try {
		stopAllScheduleScripts();
		const result = await running;
		const pid = await grandchildPid();
		try {
			expect(result).toEqual({ kind: "failed", reason: "script_stopped" });
			expect(alive(pid)).toBe(false);
		} finally { reap(pid); }
	} finally {
		await writer.close();
	}
});

function eperm(): Error {
	return Object.assign(new Error("operation not permitted"), { code: "EPERM" });
}

test("a signal error is the failure reason only when the group really stays alive, and the result does not wait for its pipes", async () => {
	await fifo("eperm");
	let spawned: Bun.Subprocess<"ignore", "pipe", "pipe"> | undefined;
	const spawn: ScriptSpawn = (cmd, options) => (spawned = Bun.spawn(cmd, options));
	const kill = (pid: number, signal: NodeJS.Signals | 0) => {
		if (signal !== 0) throw eperm();
		process.kill(pid, signal);
	};
	const result = await runScheduleContent(input("cat \"$PWD/eperm\"\n", { timeoutS: 1 }), { spawn, kill, limits: { killGraceMs: 100, reapWaitMs: 100 } });
	if (!spawned) throw new Error("the runner did not spawn the script");
	const leader = spawned;
	try {
		expect(result).toEqual({ kind: "failed", reason: "script_kill:EPERM" });
	} finally {
		process.kill(-leader.pid, "SIGKILL");
		await leader.exited;
	}
});

test("a pipe error after the script_kill early return is logged once, not an unhandled rejection", async () => {
	let breakStdout: ((error: Error) => void) | undefined;
	const stdout = new ReadableStream<Uint8Array>({ start(controller) {
		controller.enqueue(new Uint8Array(17 * 1024));
		breakStdout = (error) => controller.error(error);
	} });
	const stderr = new ReadableStream<Uint8Array>({ start(controller) { controller.close(); } });
	const spawn: ScriptSpawn = () => ({ pid: 424242, stdout, stderr, exited: new Promise<number>(() => {}), exitCode: null, signalCode: null });
	const kill = (_pid: number, signal: NodeJS.Signals | 0) => { if (signal !== 0) throw eperm(); };
	const unhandled = Promise.withResolvers<unknown>();
	const onUnhandled = (reason: unknown) => unhandled.resolve(reason);
	const logged = Promise.withResolvers<string>();
	const log = spyOn(console, "error").mockImplementation((...args: unknown[]) => logged.resolve(args.map(String).join(" ")));
	process.on("unhandledRejection", onUnhandled);
	try {
		const result = await runScheduleContent(input("unused\n"), { spawn, kill, limits: { killGraceMs: 20, reapWaitMs: 20 } });
		expect(result).toEqual({ kind: "failed", reason: "script_kill:EPERM" });
		if (!breakStdout) throw new Error("stdout stream did not start");
		breakStdout(new Error("pipe broke"));
		const first = await Promise.race([logged.promise.then((line) => ({ line })), unhandled.promise.then((reason) => ({ reason }))]);
		expect(first).toEqual({ line: expect.stringMatching(/^scheduled runs: /) });
		expect(log).toHaveBeenCalledTimes(1);
	} finally {
		process.off("unhandledRejection", onUnhandled);
		log.mockRestore();
	}
});

test("an exited but unreaped group that answers EPERM keeps the limit reason (output_too_large)", async () => {
	// macOS answers EPERM to kill(-pgid, sig) while every member is a zombie; the real signal is still sent here.
	const kill = (pid: number, signal: NodeJS.Signals | 0) => {
		process.kill(pid, signal);
		if (signal !== 0) throw eperm();
	};
	const result = await runScheduleContent(input("head -c 17408 /dev/zero | tr '\\0' a\n"), { kill, limits: { killGraceMs: 100 } });
	expect(result).toEqual({ kind: "failed", reason: "output_too_large" });
});

test("an exited but unreaped group that answers EPERM keeps the limit reason (script_timeout)", async () => {
	await fifo("zombie-timeout");
	const kill = (pid: number, signal: NodeJS.Signals | 0) => {
		process.kill(pid, signal);
		if (signal !== 0) throw eperm();
	};
	const result = await runScheduleContent(input("cat \"$PWD/zombie-timeout\"\n", { timeoutS: 1 }), { kill, limits: { killGraceMs: 100 } });
	expect(result).toEqual({ kind: "failed", reason: "script_timeout" });
});

test("more than 16 KiB of output fails as output_too_large", async () => {
	expect(await runScheduleContent(input("head -c 17408 /dev/zero | tr '\\0' a\n"))).toEqual({ kind: "failed", reason: "output_too_large" });
});

test("exactly 16 KiB of output is allowed", async () => {
	const result = await runScheduleContent(input("head -c 16384 /dev/zero | tr '\\0' a\n"));
	expect(result).toEqual({ kind: "output", text: "a".repeat(16384) });
});

test("a secret in the output fails as secret_found with counts and no value", async () => {
	const fake = ["gh", "p_", "Zq7".repeat(12)].join("");
	const result = await runScheduleContent(input(`printf 'token is ${fake}\\n'\n`));
	expect(result.kind).toBe("failed");
	expect(result.kind === "failed" && result.reason).toBe("secret_found");
	expect(result.kind === "failed" && result.findings?.map((f) => [f.kind, f.count])).toEqual([["token", 1]]);
	expect(JSON.stringify(result)).not.toContain(fake);
});

test("a secret in text content is caught too", async () => {
	const fake = ["gh", "p_", "Wx4".repeat(12)].join("");
	const result = await runScheduleContent({ contentKind: "text", content: `use ${fake}`, cwd, timeoutS: 1, schedule: SCHEDULE });
	expect(result.kind === "failed" && result.reason).toBe("secret_found");
	expect(JSON.stringify(result)).not.toContain(fake);
});

test("a missing cwd fails as script_spawn with the error code", async () => {
	expect(await runScheduleContent(input("echo hi\n", { cwd: join(cwd, "missing") }))).toEqual({ kind: "failed", reason: "script_spawn:ENOENT" });
});

test("a missing shebang interpreter fails as script_spawn", async () => {
	const result = await runScheduleContent(input("#!/nonexistent/interpreter\necho hi\n"));
	expect(result.kind === "failed" && result.reason).toMatch(/^script_spawn:/);
});

test("stopAllScheduleScripts ends a running script", async () => {
	const path = await fifo("stop-me");
	const running = runScheduleContent(input("cat \"$PWD/stop-me\"\n"));
	// Opening the write end resolves only once the script has opened the read end: it is running.
	const writer = await open(path, "w");
	try {
		stopAllScheduleScripts();
		expect(await running).toEqual({ kind: "failed", reason: "script_stopped" });
	} finally {
		await writer.close();
	}
});

test("gateway shutdown: stopAllScheduleScripts returns only after a SIGTERM-ignoring group is gone and its temp folder is removed", async () => {
	const path = await fifo("shutdown");
	const running = runScheduleContent(input("trap '' TERM\necho $$ > \"$PWD/shutdown.pgid\"\necho \"$TMPDIR\" > \"$PWD/shutdown.dir\"\ncat \"$PWD/shutdown\"\n"), { limits: { killGraceMs: 200 } });
	// The write end opens only once the script has opened the read end, so both files are written by then.
	const writer = await open(path, "w");
	try {
		await stopAllScheduleScripts();
		const pgid = Number((await readFile(join(cwd, "shutdown.pgid"), "utf8")).trim());
		const dir = (await readFile(join(cwd, "shutdown.dir"), "utf8")).trim();
		expect(pgid).toBeGreaterThan(0);
		expect(dir).toContain("zgw-sched-");
		expect(existsSync(dir)).toBe(false);
		expect(alive(-pgid)).toBe(false);
		expect(await running).toEqual({ kind: "failed", reason: "script_stopped" });
	} finally {
		await writer.close();
	}
});

test("gateway shutdown: a run that reaches its spawn while the gateway stops is refused and starts no process", async () => {
	let spawned = 0;
	const spawn: ScriptSpawn = (cmd, options) => { spawned += 1; return Bun.spawn(cmd, options); };
	const running = runScheduleContent(input("echo hi\n"), { spawn });
	await stopAllScheduleScripts();
	expect(await running).toEqual({ kind: "failed", reason: "script_stopped" });
	expect(spawned).toBe(0);
});

test("gateway shutdown: the wait is bounded; a run that does not end is reported with one line and the stop returns", async () => {
	const ends = Promise.withResolvers<void>();
	const started = Promise.withResolvers<void>();
	const stream = () => new ReadableStream<Uint8Array>({ start(controller) { void ends.promise.then(() => controller.close()); } });
	const spawn: ScriptSpawn = () => {
		started.resolve();
		return { pid: 434343, stdout: stream(), stderr: stream(), exited: ends.promise.then(() => 0), exitCode: 0, signalCode: null };
	};
	const kill = () => { throw Object.assign(new Error("no such process"), { code: "ESRCH" }); };
	const lines: string[] = [];
	const log = spyOn(console, "error").mockImplementation((...args: unknown[]) => { lines.push(args.map(String).join(" ")); });
	try {
		const running = runScheduleContent(input("unused\n"), { spawn, kill });
		await started.promise;
		await stopAllScheduleScripts(50);
		expect(lines).toHaveLength(1);
		expect(lines[0]).toMatch(/^scheduled runs: /);
		ends.resolve();
		expect(await running).toEqual({ kind: "failed", reason: "script_stopped" });
	} finally {
		log.mockRestore();
	}
});

test("once shutdown has begun, runs started during and after its wait are refused with no folder and no process", async () => {
	const stopped = { kind: "failed", reason: "script_stopped" } as const;
	const path = await fifo("shutdown-late");
	const running = runScheduleContent(input("trap '' TERM\ncat \"$PWD/shutdown-late\"\n"), { limits: { killGraceMs: 300 } });
	const writer = await open(path, "w");
	let spawned = 0;
	const spawn: ScriptSpawn = (cmd, options) => { spawned += 1; return Bun.spawn(cmd, options); };
	try {
		const stop = stopAllScheduleScripts();
		const during = runScheduleContent(input("echo during\n"), { spawn });
		await stop;
		const leftover = (await readdir(tmpdir())).filter((name) => name.startsWith("zgw-sched-"));
		const after = await runScheduleContent(input("echo after\n"), { spawn });
		expect({ during: await during, after, spawned, leftover }).toEqual({ during: stopped, after: stopped, spawned: 0, leftover: [] });
		expect(await running).toEqual(stopped);
	} finally {
		await writer.close();
	}
});

afterAll(async () => {
	// Only this run's scripts: they run as <this run's TMPDIR>/zgw-sched-*/script, so another test run on the
	// same Mac (two heavy test slots) never shows up here.
	const ours = join(tmpdir(), "zgw-sched-");
	const ps = Bun.spawnSync(["ps", "-axww", "-o", "pid=,command="]);
	expect(ps.exitCode).toBe(0);
	expect(ps.stdout.toString().split("\n").filter((line) => line.includes(ours))).toEqual([]);
	expect((await readdir(tmpdir())).filter((name) => name.startsWith("zgw-sched-"))).toEqual([]);
	// resolve() drops the '//' a TMPDIR like '<dir>//run' keeps in tmpdir(), so the check matches the mkdtemp path.
	if (cwd && resolve(cwd).startsWith(resolve(tmpdir()) + sep)) await rm(cwd, { recursive: true, force: true });
});
