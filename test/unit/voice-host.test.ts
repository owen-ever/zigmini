import { afterEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	bash, cleanup, GUARDS, healthy, LIB, listeners, markerFile, PRODUCTION_PORTS, readFile, ROOT, sandbox, settingFile,
	startFake, waitUntil, writeSetting, type Sandbox,
} from "./voice-host.guards.ts";

// Improvement 71 host side: the real scripts run with bash against fake servers on temp ports and a temp ZGW_HOME.

const boxes: Sandbox[] = [];
const box = (extra: Record<string, string> = {}) => {
	const created = sandbox(extra);
	for (const port of Object.values(created.ports)) expect(PRODUCTION_PORTS.has(port)).toBe(false);
	boxes.push(created);
	return created;
};

afterEach(async () => {
	for (const created of boxes.splice(0)) {
		expect(readFile(created.launchctlCalls)).toBeNull();
		await cleanup(created);
	}
});

const allHealthy = async (b: Sandbox) => (await Promise.all(Object.values(b.ports).map(healthy))).every(Boolean);
const allFree = (b: Sandbox) => Object.values(b.ports).every((port) => listeners(port).length === 0);

for (const guard of GUARDS) test(`improvement 71 guard: ${guard.name}`, () => guard.run(LIB), 60_000);

test("cleanup leaves a listener it did not start on one of its ports alone (Todo 47)", async () => {
	const created = sandbox();
	const elsewhere = mkdtempSync(join(tmpdir(), "zgw-voice-other-"));
	const other = Bun.spawn(["python3", "-m", "http.server", String(created.ports.mlx), "--bind", "127.0.0.1", "--directory", elsewhere],
		{ stdout: "ignore", stderr: "ignore" });
	try {
		await waitUntil("the other listener", () => listeners(created.ports.mlx).length > 0);
		const before = listeners(created.ports.mlx);
		await cleanup(created);
		expect(other.exitCode).toBeNull();
		expect(other.signalCode).toBeNull();
		expect(listeners(created.ports.mlx)).toEqual(before);
	} finally {
		other.kill(9);
		await other.exited;
		rmSync(elsewhere, { recursive: true, force: true });
	}
}, 60_000);

test("voice.sh off stops the three servers, then on starts them again, and status names each state", async () => {
	const b = box();
	expect(bash(b, [join(ROOT, "voice.sh"), "on"]).exit).toBe(0);
	expect(await allHealthy(b)).toBe(true);
	const running = bash(b, [join(ROOT, "voice.sh"), "status"]);
	expect(running.exit).toBe(0);
	expect(running.out).toContain("음성 설정      on");
	expect(running.out.match(/실행 중/g)?.length).toBe(3);
	expect(running.out).toContain("감시           com.zigmini.voice-watch 설치 안 됨, 로드 확인 안 함");

	const off = bash(b, [join(ROOT, "voice.sh"), "off"]);
	expect(off.exit).toBe(0);
	expect(off.out).toContain("Hermes");
	expect(allFree(b)).toBe(true);
	expect(readFile(settingFile(b))).toBe("off\n");
	expect(readFile(markerFile(b))).toBe("off\n");
	const stopped = bash(b, [join(ROOT, "voice.sh"), "status"]);
	expect(stopped.out).toContain("음성 설정      off");
	expect(stopped.out.match(/멈춤/g)?.length).toBe(3);

	expect(bash(b, [join(ROOT, "voice.sh"), "on"]).exit).toBe(0);
	expect(await allHealthy(b)).toBe(true);
	expect(readFile(markerFile(b))).toBe("on\n");
}, 60_000);

test("voice.sh rejects bad arguments with the usage text and exit 2", () => {
	const b = box();
	for (const args of [[], ["maybe"], ["on", "off"]]) {
		const run = bash(b, [join(ROOT, "voice.sh"), ...args]);
		expect(run.exit).toBe(2);
		expect(run.err).toContain("사용법: ./voice.sh on | off | status | apply");
	}
	expect(existsSync(settingFile(b))).toBe(false);
	expect(statSync(join(ROOT, "voice.sh")).mode & 0o111).not.toBe(0);
});

test("voice.sh status shows a running server whose /health fails as not answering", async () => {
	const b = box();
	Bun.spawn(["python3", "-m", "http.server", String(b.ports.tts), "--bind", "127.0.0.1", "--directory", b.dir], { stdout: "ignore", stderr: "ignore" });
	await waitUntil("listener", () => listeners(b.ports.tts).length > 0);
	expect(bash(b, [join(ROOT, "voice.sh"), "status"]).out).toContain("지그 음성 서버 응답 없음(포트만 열림)");
});

test("start.sh calls the library boot step and no longer launches the voice servers inline", () => {
	const start = readFileSync(join(ROOT, "start.sh"), "utf8");
	expect(start).toContain('source "$ROOT/host/voice/lib.sh"');
	expect(start.match(/^voice_apply boot$/gm)?.length).toBe(1);
	expect(start).not.toContain("uv run server.py");
	expect(start).not.toContain("--serve --port");
	expect(start).not.toContain("wait_for \"STT 서버\"");
	expect(start.indexOf("voice_apply boot")).toBeLessThan(start.indexOf('echo "[4/6] omo 브리지'));
	expect(start.indexOf('echo "[1/6] Docker Desktop"')).toBeLessThan(start.indexOf("voice_apply boot"));
});

function doctor(b: Sandbox) {
	const bin = join(b.dir, "bin");
	for (const [name, body] of [["docker", "exit 0"], ["npm", "exit 1"], ["omo", "exit 1"], ["fake-bun", "echo '  (없음)'"]] as const) {
		writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
		chmodSync(join(bin, name), 0o755);
	}
	return bash({ ...b, env: { ...b.env, BUN: join(bin, "fake-bun") } }, [join(ROOT, "doctor.sh")]);
}

test("doctor.sh shows the three voice rows as off by setting and does not count them as problems", () => {
	const b = box();
	writeSetting(b, "off\n");
	const run = doctor(b);
	for (const name of ["STT", "TTS", "지그 음성"]) expect(run.out).toContain(`  [꺼짐(설정)] ${name}\n`);
	expect(run.out).not.toMatch(/\[이상\] (STT|TTS|지그 음성)/);
	expect(run.out).toContain("  (정보) 음성 설정 off, 감시 com.zigmini.voice-watch 설치 안 됨, 로드 확인 안 함");
	const problems = run.out.split("\n").find((line) => line.startsWith("이상: ")) ?? "";
	expect(problems).not.toMatch(/STT|TTS|지그 음성/);
});

test("doctor.sh with the setting on reports the stopped voice servers as problems, as before", () => {
	const b = box();
	const run = doctor(b);
	expect(run.out).toContain("  [이상] STT  실행 중 아님");
	expect(run.out).toContain("  [이상] TTS  실행 중 아님");
	expect(run.out).toContain("  [이상] 지그 음성  실행 중 아님");
	expect(run.out).toContain("  (정보) 음성 설정 on");
	expect(run.out).toMatch(/^이상: .*STT TTS 지그 음성/m);
	expect(run.exit).toBe(1);
});

test("watch.sh records a missing marker without acting, then applies each setting change within the tick bound", async () => {
	const b = box({ ZGW_VOICE_WATCH_INTERVAL: "0.2", ZGW_VOICE_WATCH_MAX_TICKS: "100" });
	writeSetting(b, "off\n");
	const watcher = Bun.spawn(["bash", join(ROOT, "host", "voice", "watch.sh")], { cwd: ROOT, env: b.env, stdout: "pipe", stderr: "pipe" });
	b.children.push(watcher);
	await waitUntil("marker written", () => readFile(markerFile(b)) === "off\n", 5_000);
	expect(allFree(b)).toBe(true);
	writeSetting(b, "on\n");
	await waitUntil("servers started by the watcher", () => allHealthy(b), 20_000);
	await waitUntil("marker on", () => readFile(markerFile(b)) === "on\n", 5_000);
	writeSetting(b, "off\n");
	await waitUntil("servers stopped by the watcher", () => allFree(b), 20_000);
	await waitUntil("marker off", () => readFile(markerFile(b)) === "off\n", 5_000);
	expect(watcher.exitCode).toBeNull();
	watcher.kill();
	await watcher.exited;
}, 60_000);

test("watch.sh with a missing marker and the setting on starts nothing", async () => {
	const b = box({ ZGW_VOICE_WATCH_INTERVAL: "0.2", ZGW_VOICE_WATCH_MAX_TICKS: "3" });
	const run = bash(b, [join(ROOT, "host", "voice", "watch.sh")], 10_000);
	expect(run.exit).toBe(0);
	expect(readFile(markerFile(b))).toBe("on\n");
	expect(allFree(b)).toBe(true);
});

test("install-voice-watch.sh writes a lint-clean KeepAlive plist for watch.sh without calling launchctl", () => {
	const b = box();
	const script = join(ROOT, "host", "launchd", "install-voice-watch.sh");
	// The installer requires uv on PATH; the Linux CI runner has none, and the plist only needs it to exist.
	writeFileSync(join(b.dir, "bin", "uv"), "#!/bin/sh\nexit 0\n");
	chmodSync(join(b.dir, "bin", "uv"), 0o755);
	const run = bash(b, [script]);
	expect(run.exit).toBe(0);
	const plist = join(b.env.ZGW_LAUNCHD_DIR!, "com.zigmini.voice-watch.plist");
	const text = readFileSync(plist, "utf8");
	expect(text).toContain("<string>com.zigmini.voice-watch</string>");
	expect(text).toContain(`<string>${join(ROOT, "host", "voice", "watch.sh")}</string>`);
	expect(text).toMatch(/<key>KeepAlive<\/key>\s*<true\/>/);
	expect(text).toMatch(/<key>RunAtLoad<\/key>\s*<true\/>/);
	expect(text).toMatch(/<key>ThrottleInterval<\/key>\s*<integer>10<\/integer>/);
	expect(text).toContain(`<string>${b.home}</string>`);
	expect(text).toContain(`<string>${join(b.home, "logs", "voice-watch.log")}</string>`);
	if (process.platform === "darwin") expect(Bun.spawnSync(["plutil", "-lint", plist]).exitCode).toBe(0);
	expect(bash(b, [join(ROOT, "voice.sh"), "status"]).out).toContain("com.zigmini.voice-watch 설치됨, 로드 확인 안 함");
	expect(bash(b, [script, "--uninstall"]).exit).toBe(0);
	expect(existsSync(plist)).toBe(false);
});

test("two concurrent applies start one fake per port", async () => {
	const b = box();
	mkdirSync(join(b.home, "gateway-data"), { recursive: true });
	const spawnApply = () => Bun.spawn(["bash", join(ROOT, "voice.sh"), "apply"], { cwd: ROOT, env: b.env, stdout: "pipe", stderr: "pipe" });
	const runs = [spawnApply(), spawnApply()];
	b.children.push(...runs);
	const exits = await Promise.all(runs.map((run) => run.exited));
	expect(exits).toEqual([0, 0]);
	const outputs = await Promise.all(runs.map((run) => new Response(run.stdout).text()));
	expect(outputs.join("").match(/이미 실행 중/g)?.length).toBe(3);
	for (const port of Object.values(b.ports)) expect(listeners(port).length).toBe(1);
	expect(await allHealthy(b)).toBe(true);
}, 60_000);

test("a fake already running before apply is reused, not duplicated", async () => {
	const b = box();
	await startFake(b, "stt");
	const before = listeners(b.ports.stt);
	expect(bash(b, [join(ROOT, "voice.sh"), "apply"]).exit).toBe(0);
	expect(listeners(b.ports.stt)).toEqual(before);
}, 60_000);
