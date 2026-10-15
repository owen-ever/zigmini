import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";

// Mutation guard tests for improvement 71 (host/voice/lib.sh). They take the library path as a parameter so the mutation
// run can source a mutated copy. Every run uses a temp ZGW_HOME, temp HOME and three free ports in 30000-60000; the
// fake servers are copied into the temp dir so cleanup can find every process by that path.

export const ROOT = join(import.meta.dir, "..", "..");
export const LIB = join(ROOT, "host", "voice", "lib.sh");
const FAKES = join(ROOT, "test", "fixtures", "voice-fakes");
export const PRODUCTION_PORTS: ReadonlySet<number> = new Set([8787, 23244, 23245, 18990, 8700, 8701]);

export interface Ports { readonly stt: number; readonly mlx: number; readonly tts: number }

export interface Sandbox {
	readonly dir: string;
	readonly home: string;
	readonly ports: Ports;
	readonly fakes: string;
	readonly env: Record<string, string>;
	readonly launchctlCalls: string;
	readonly children: { kill: (signal?: number) => void }[];
}

export interface Run { readonly exit: number; readonly out: string; readonly err: string }

const sleepMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function portIsFree(port: number): boolean {
	try {
		const server = Bun.listen({ hostname: "127.0.0.1", port, socket: { data() {} } });
		server.stop(true);
		return true;
	} catch {
		return false;
	}
}

export function freePorts(count: number): number[] {
	const ports: number[] = [];
	for (let attempt = 0; ports.length < count && attempt < 500; attempt++) {
		const port = 30000 + Math.floor(Math.random() * 30001);
		if (PRODUCTION_PORTS.has(port) || ports.includes(port) || !portIsFree(port)) continue;
		ports.push(port);
	}
	if (ports.length < count) throw new Error("no_free_test_ports");
	for (const port of ports) ok(port >= 30000 && port <= 60000 && !PRODUCTION_PORTS.has(port), `unsafe test port ${port}`);
	return ports;
}

export function sandbox(extra: Record<string, string> = {}): Sandbox {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-voice-")));
	const home = join(dir, "zgw");
	ok(home !== join(homedir(), ".zigmini-gateway"), "ZGW_HOME must be a temp dir");
	const [stt, mlx, tts] = freePorts(3) as [number, number, number];
	const fakes = join(dir, "voice-fakes");
	mkdirSync(fakes);
	for (const name of ["server.py", "mlx-serve"]) copyFileSync(join(FAKES, name), join(fakes, name));
	chmodSync(join(fakes, "mlx-serve"), 0o755);
	const bin = join(dir, "bin");
	mkdirSync(bin);
	const launchctlCalls = join(dir, "launchctl-calls");
	// Any launchctl call is a test failure; the stub only records it.
	writeFileSync(join(bin, "launchctl"), `#!/bin/sh\necho "$*" >> "${launchctlCalls}"\nexit 1\n`);
	chmodSync(join(bin, "launchctl"), 0o755);
	const env: Record<string, string> = {
		PATH: `${bin}:${process.env.PATH ?? "/usr/bin:/bin"}`,
		HOME: join(dir, "home"),
		ZGW_HOME: home,
		ZGW_STT_PORT: String(stt),
		ZGW_MLX_PORT: String(mlx),
		ZGW_TTS_PORT: String(tts),
		ZGW_STT_CMD: `python3 ${join(fakes, "server.py")}`,
		ZGW_TTS_CMD: `python3 ${join(fakes, "server.py")}`,
		MLX_SERVE_BIN: join(fakes, "mlx-serve"),
		ZGW_STT_WAIT: "15",
		ZGW_MLX_WAIT: "15",
		ZGW_TTS_WAIT: "15",
		ZGW_VOICE_STOP_WAIT: "5",
		ZGW_VOICE_LOCK_WAIT: "30",
		ZGW_LAUNCHD_DIR: join(dir, "LaunchAgents"),
		ZGW_LAUNCHD_NO_LOAD: "1",
		...extra,
	};
	mkdirSync(env.HOME!, { recursive: true });
	return { dir, home, ports: { stt, mlx, tts }, fakes, env, launchctlCalls, children: [] };
}

function pidsOn(port: number): number[] {
	ok(!PRODUCTION_PORTS.has(port), `refusing to inspect production port ${port}`);
	const out = Bun.spawnSync(["lsof", "-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"]).stdout.toString().trim();
	return out ? out.split("\n").map(Number) : [];
}

export function listeners(port: number): number[] { return pidsOn(port); }

export function commandOf(pid: number): string {
	return Bun.spawnSync(["ps", "-o", "command=", "-p", String(pid)]).stdout.toString().trim();
}

/**
 * Kills every process this sandbox started: its spawned children and anything whose command line names its dir (every
 * fake runs from the dir's copy, the foreign listener serves the dir). A listener on one of its ports that it did not
 * start is left alone: another test process can pick a port this sandbox freed mid-test, and killing by port alone
 * SIGKILLed that process's fake (Todo 47, the Wave 2 gate failure of off-stops-only-matching-listeners).
 */
export async function cleanup(box: Sandbox): Promise<void> {
	for (const child of box.children) { try { child.kill(9); } catch { /* already gone */ } }
	const deadline = Date.now() + 5_000;
	for (;;) {
		const pids = new Set<number>();
		const found = Bun.spawnSync(["pgrep", "-f", box.dir]).stdout.toString().trim();
		if (found) for (const pid of found.split("\n").map(Number)) if (pid !== process.pid) pids.add(pid);
		if (pids.size === 0 || Date.now() > deadline) break;
		for (const pid of pids) { try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ } }
		await sleepMs(50);
	}
	rmSync(box.dir, { recursive: true, force: true });
}

export function bash(box: Sandbox, args: string[], timeout = 60_000): Run {
	const result = Bun.spawnSync(["bash", ...args], { cwd: ROOT, env: box.env, timeout });
	return { exit: result.exitCode ?? -1, out: result.stdout.toString(), err: result.stderr.toString() };
}

/** Sources the library at `lib` and runs `script` in the sandbox env. */
export function lib(box: Sandbox, libPath: string, script: string, env: Record<string, string> = {}, timeout = 60_000): Run {
	return bash({ ...box, env: { ...box.env, ...env } }, ["-c", `source "$1"; ${script}`, "voice-test", libPath], timeout);
}

export async function healthy(port: number): Promise<boolean> {
	ok(!PRODUCTION_PORTS.has(port), `refusing to probe production port ${port}`);
	try {
		const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(500) });
		return response.status === 200 && (await response.text()) === "ok";
	} catch {
		return false;
	}
}

export async function waitUntil(label: string, check: () => boolean | Promise<boolean>, ms = 30_000): Promise<void> {
	const deadline = Date.now() + ms;
	while (!(await check())) {
		if (Date.now() > deadline) throw new Error(`timeout waiting for ${label}`);
		await sleepMs(50);
	}
}

/** Starts one fake directly from the test (not through the library) and waits until it answers /health. */
export async function startFake(box: Sandbox, which: "stt" | "mlx" | "tts", env: Record<string, string> = {}): Promise<void> {
	const port = box.ports[which];
	const cmd = which === "mlx" ? [join(box.fakes, "mlx-serve"), "--port", String(port)] : ["python3", join(box.fakes, "server.py")];
	box.children.push(Bun.spawn(cmd, { env: { ...box.env, ...env, PORT: String(port) }, stdout: "ignore", stderr: "ignore" }));
	await waitUntil(`fake ${which}`, () => healthy(port));
}

/** A listener whose command line matches neither server.py nor mlx-serve. */
export async function startForeign(box: Sandbox, port: number): Promise<void> {
	box.children.push(Bun.spawn(["python3", "-m", "http.server", String(port), "--bind", "127.0.0.1", "--directory", box.dir],
		{ env: box.env, stdout: "ignore", stderr: "ignore" }));
	await waitUntil("foreign listener", () => listeners(port).length > 0);
}

export const readFile = (path: string) => existsSync(path) ? readFileSync(path, "utf8") : null;
export const settingFile = (box: Sandbox) => join(box.home, "gateway-data", "voice-setting");
export const markerFile = (box: Sandbox) => join(box.home, "run", "voice-applied");

export function writeSetting(box: Sandbox, value: string): void {
	mkdirSync(join(box.home, "gateway-data"), { recursive: true });
	writeFileSync(settingFile(box), value);
}

async function withBox(extra: Record<string, string>, body: (box: Sandbox) => Promise<void> | void): Promise<void> {
	const box = sandbox(extra);
	try {
		await body(box);
		strictEqual(readFile(box.launchctlCalls), null, "launchctl must never be called");
	} finally {
		await cleanup(box);
	}
}

export const GUARDS: readonly Guard<string>[] = [
	{ name: "only-off-reads-as-off-and-writes-are-atomic", run: (libPath) => withBox({}, (box) => {
		const read = () => lib(box, libPath, "voice_read_setting").out.trim();
		strictEqual(read(), "on", "missing file");
		for (const [content, value] of [["off\n", "off"], ["off", "off"], ["on\n", "on"], ["OFF\n", "on"], ["garbage\n", "on"], ["", "on"]] as const) {
			writeSetting(box, content);
			strictEqual(read(), value, JSON.stringify(content));
		}
		const bad = lib(box, libPath, "voice_write_setting maybe");
		strictEqual(bad.exit, 2);
		strictEqual(readFile(settingFile(box)), "", "a bad value writes nothing");
		strictEqual(lib(box, libPath, "voice_write_setting off").exit, 0);
		strictEqual(readFile(settingFile(box)), "off\n");
		strictEqual(read(), "off");
		deepStrictEqual(readdirSync(join(box.home, "gateway-data")), ["voice-setting"], "no temp files are left");
		chmodSync(join(box.home, "gateway-data"), 0o555);
		try {
			notStrictEqual(lib(box, libPath, "voice_write_setting on").exit, 0, "a failed write is reported");
		} finally {
			chmodSync(join(box.home, "gateway-data"), 0o755);
		}
		strictEqual(readFile(settingFile(box)), "off\n", "a failed write keeps the old value");
		strictEqual(lib(box, libPath, "voice_read_marker").out.trim(), "", "missing marker");
		strictEqual(lib(box, libPath, "voice_write_marker on && voice_read_marker").out.trim(), "on");
		writeFileSync(markerFile(box), "maybe\n");
		strictEqual(lib(box, libPath, "voice_read_marker").out.trim(), "");
		// Bug 78: the temp file is created but mv fails (the target is a read-only directory, so moving into it is
		// refused). The write must report the failure and remove its temp file.
		rmSync(settingFile(box));
		mkdirSync(settingFile(box), 0o555);
		try {
			notStrictEqual(lib(box, libPath, "voice_write_setting on").exit, 0, "a failed mv is reported");
			deepStrictEqual(readdirSync(join(box.home, "gateway-data")), ["voice-setting"], "a failed mv leaves no temp file");
			deepStrictEqual(readdirSync(settingFile(box)), [], "nothing is moved into the target");
		} finally {
			chmodSync(settingFile(box), 0o755);
		}
	}) },
	{ name: "boot-with-off-prints-off-rows-and-starts-nothing", run: (libPath) => withBox({}, (box) => {
		writeSetting(box, "off\n");
		const run = lib(box, libPath, "voice_apply boot");
		strictEqual(run.exit, 0, run.err);
		strictEqual(run.out, [
			`[2/6] STT 서버 (mlx-whisper, 포트 ${box.ports.stt})`, "  꺼짐(설정)",
			`[3/6] TTS 서버 (mlx-serve, 포트 ${box.ports.mlx})`, "  꺼짐(설정)",
			`  지그 음성 서버 (mlx-audio CustomVoice, 목소리 sohee, 포트 ${box.ports.tts})`, "  꺼짐(설정)", "",
		].join("\n"));
		for (const port of Object.values(box.ports)) deepStrictEqual(listeners(port), [], `port ${port} stays free`);
		strictEqual(readFile(markerFile(box)), "off\n");
		strictEqual(existsSync(join(box.home, "run", "voice.lock")), false, "lock released");
	}) },
	{ name: "boot-stops-at-the-first-server-that-never-becomes-ready", run: (libPath) => withBox({ ZGW_STT_CMD: "true", ZGW_STT_WAIT: "1" }, async (box) => {
		const run = lib(box, libPath, "voice_apply boot");
		strictEqual(run.exit, 1);
		ok(run.err.includes("STT 서버 가 1초 안에 준비되지 않았습니다"), run.err);
		ok(!run.out.includes("[3/6]"), "mlx-serve is not attempted after a failure");
		deepStrictEqual(listeners(box.ports.mlx), []);
		deepStrictEqual(listeners(box.ports.tts), []);
		strictEqual(existsSync(join(box.home, "run", "voice.lock")), false, "lock released after a failure");
		// The later stages need a ready STT server before they reach the failing one. Start it here and wait for its
		// /health (event-based, bounded) so the library skips it as already running: the stage result no longer depends on
		// how fast python starts inside the library's own 15 s polling budget under load.
		await startFake(box, "stt");
		const stt = { ZGW_STT_WAIT: "15" };
		const mlx = lib(box, libPath, "voice_apply boot", { ...stt, MLX_SERVE_BIN: "/usr/bin/true", ZGW_MLX_WAIT: "1" });
		strictEqual(mlx.exit, 1);
		ok(mlx.err.includes("TTS 서버 가 1초 안에 준비되지 않았습니다"), mlx.err);
		ok(!mlx.out.includes("지그 음성 서버 ("), "the TTS server is not attempted after a mlx-serve failure");
		deepStrictEqual(listeners(box.ports.tts), []);
		await startFake(box, "mlx");
		const tts = lib(box, libPath, "voice_apply boot", { ...stt, ZGW_TTS_CMD: "true", ZGW_TTS_WAIT: "1" });
		strictEqual(tts.exit, 1);
		ok(tts.err.includes("지그 음성 서버 가 1초 안에 준비되지 않았습니다"), tts.err);
	}) },
	{ name: "off-stops-only-matching-listeners", run: (libPath) => withBox({}, async (box) => {
		await startForeign(box, box.ports.stt);
		// Fakes that need 1 s to shut down on SIGTERM: the stop must send TERM and wait for it before any SIGKILL.
		const termLog = join(box.dir, "term.log");
		const graceful = { FAKE_TERM_LOG: termLog, FAKE_TERM_DELAY: "1" };
		await startFake(box, "mlx", graceful);
		await startFake(box, "tts", graceful);
		const foreign = listeners(box.ports.stt);
		// Both graceful fakes must still answer right before the stop, so a missing TERM line can only come from the stop.
		ok(await healthy(box.ports.mlx) && await healthy(box.ports.tts), "the graceful fakes answer /health before the stop");
		writeSetting(box, "off\n");
		const run = lib(box, libPath, "voice_apply apply");
		strictEqual(run.exit, 0, run.err);
		deepStrictEqual(listeners(box.ports.mlx), [], "mlx-serve stopped");
		deepStrictEqual(listeners(box.ports.tts), [], "tts stopped");
		deepStrictEqual(listeners(box.ports.stt), foreign, "the non-matching listener survives");
		ok(run.err.includes("다른 프로그램이 쓰고 있어 그대로 둠"), run.err);
		deepStrictEqual(readFile(termLog)?.trim().split("\n").sort(), [String(box.ports.mlx), String(box.ports.tts)].sort(), `both stopped gracefully by SIGTERM\n${run.out}${run.err}`);
		strictEqual(readFile(markerFile(box)), "off\n");
		await startForeign(box, box.ports.mlx);
		await startForeign(box, box.ports.tts);
		const others = [listeners(box.ports.mlx), listeners(box.ports.tts)];
		strictEqual(lib(box, libPath, "voice_apply apply").exit, 0);
		deepStrictEqual([listeners(box.ports.mlx), listeners(box.ports.tts)], others, "non-matching listeners on the mlx and TTS ports survive");
	}) },
	{ name: "on-starts-each-server-once-and-skips-running-ones", run: (libPath) => withBox({}, async (box) => {
		const first = lib(box, libPath, "voice_apply apply");
		strictEqual(first.exit, 0, first.err);
		for (const label of ["STT 서버 준비됨", "TTS 서버 준비됨", "지그 음성 서버 준비됨"]) ok(first.out.includes(label), first.out);
		ok(!first.out.includes("[2/6]"), "apply has no start.sh step numbers");
		for (const port of Object.values(box.ports)) strictEqual(await healthy(port), true, `port ${port}`);
		ok(commandOf(listeners(box.ports.mlx)[0]!).includes("--serve --port"), "mlx-serve gets the existing options");
		const second = lib(box, libPath, "voice_apply apply");
		strictEqual(second.exit, 0, second.err);
		strictEqual(second.out.split("이미 실행 중").length - 1, 3);
		for (const port of Object.values(box.ports)) strictEqual(listeners(port).length, 1, `one process on ${port}`);
		strictEqual(readFile(markerFile(box)), "on\n");
	}) },
	{ name: "missing-mlx-binary-is-skipped-and-start-continues", run: (libPath) => withBox({ MLX_SERVE_BIN: "/nonexistent/mlx-serve" }, async (box) => {
		const run = lib(box, libPath, "voice_apply apply");
		strictEqual(run.exit, 0, run.err);
		ok(run.err.includes("/nonexistent/mlx-serve 이 없어 건너뜀"), run.err);
		strictEqual(await healthy(box.ports.stt), true);
		strictEqual(await healthy(box.ports.tts), true);
		writeSetting(box, "off\n");
		strictEqual(lib(box, libPath, "voice_apply apply").exit, 0);
		deepStrictEqual(listeners(box.ports.stt), []);
		deepStrictEqual(listeners(box.ports.tts), []);
	}) },
	{ name: "a-live-lock-blocks-and-a-stale-lock-is-taken-over", run: (libPath) => withBox({ ZGW_VOICE_LOCK_WAIT: "1" }, (box) => {
		const lockDir = join(box.home, "run", "voice.lock");
		mkdirSync(lockDir, { recursive: true });
		writeFileSync(join(lockDir, "pid"), `${process.pid}\n`);
		writeSetting(box, "off\n");
		const blocked = lib(box, libPath, "voice_apply boot");
		strictEqual(blocked.exit, 1);
		ok(blocked.err.includes("잠금"), blocked.err);
		strictEqual(readFile(markerFile(box)), null, "nothing applied without the lock");
		strictEqual(readFile(join(lockDir, "pid")), `${process.pid}\n`, "another owner's lock is kept");
		const dead = Bun.spawnSync(["sh", "-c", "echo $$"]).stdout.toString().trim();
		notStrictEqual(dead, String(process.pid));
		writeFileSync(join(lockDir, "pid"), `${dead}\n`);
		const taken = lib(box, libPath, "voice_apply boot");
		strictEqual(taken.exit, 0, taken.err);
		strictEqual(readFile(markerFile(box)), "off\n");
		strictEqual(existsSync(lockDir), false);
	}) },
	{ name: "a-stop-that-never-frees-the-port-is-reported", run: (libPath) => withBox({ ZGW_VOICE_STOP_WAIT: "0" }, (box) => {
		// Stub lsof/ps so the STT port keeps reporting a matching server.py PID that does not exist (macOS PIDs stay
		// below 100000): kill fails silently and the port never frees, the only way to make a stop fail in a test.
		const stub = join(box.dir, "stub");
		mkdirSync(stub);
		writeFileSync(join(stub, "lsof"), `#!/bin/sh\ncase "$*" in *"-iTCP:${box.ports.stt} "*"-t"*) echo 999999; exit 0 ;; esac\nexec ${Bun.which("lsof")} "$@"\n`);
		writeFileSync(join(stub, "ps"), `#!/bin/sh\ncase "$*" in *999999*) echo "python3 server.py"; exit 0 ;; esac\nexec ${Bun.which("ps")} "$@"\n`);
		chmodSync(join(stub, "lsof"), 0o755);
		chmodSync(join(stub, "ps"), 0o755);
		writeSetting(box, "off\n");
		const run = lib(box, libPath, "voice_apply apply", { PATH: `${stub}:${box.env.PATH}` });
		strictEqual(run.exit, 1, run.out + run.err);
		ok(run.err.includes(`포트 ${box.ports.stt} 의 서버가 내려가지 않았습니다`), run.err);
		strictEqual(readFile(markerFile(box)), "off\n", "the requested value is still recorded");
		strictEqual(existsSync(join(box.home, "run", "voice.lock")), false, "lock released after a failed stop");
	}) },
	{ name: "a-lock-left-without-a-pid-is-taken-over-after-about-five-seconds", run: (libPath) => withBox({ ZGW_VOICE_LOCK_WAIT: "9" }, (box) => {
		mkdirSync(join(box.home, "run", "voice.lock"), { recursive: true });
		writeSetting(box, "off\n");
		const started = Date.now();
		const run = lib(box, libPath, "voice_apply boot");
		strictEqual(run.exit, 0, run.err);
		ok(Date.now() - started >= 4_000, "waits before taking over");
		strictEqual(readFile(markerFile(box)), "off\n");
	}) },
];
