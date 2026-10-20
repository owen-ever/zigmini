// Isolated real check of `zigmini rotate-main` (improvement 162). Everything runs in a temp root with its own home,
// agent dir, ports and launchd label prefix; the real installation (~/.zigmini, ~/.omo/agent) is never used.
// Run: bun .omo/evidence/rotate-main-eb40bb4f/isolated-check.ts <engine version folder>. The engine folder is cloned into
// the temp home (omo/<version>, omo/current) like an installed gateway, so stop treats its processes as this install's.
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

const W = join(import.meta.dir, "../../..");
const OUT = import.meta.dir;
const REPORT = join(OUT, "isolated-check.log");
const omoSource = process.argv[2]!;
const say = (line: string) => { const text = `${new Date().toISOString()} ${line}\n`; appendFileSync(REPORT, text); process.stdout.write(text); };

function freePort(): number {
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("") });
	const port = server.port!;
	server.stop(true);
	return port;
}

const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-rotiso-")));
const home = join(root, "zh");
const user = join(root, "home");
const agent = join(root, "agent");
const work = join(root, "work");
for (const dir of [home, join(home, "omo"), user, agent, work, join(user, "Library", "LaunchAgents")]) mkdirSync(dir, { recursive: true });
const ports = { web: freePort(), bridge: freePort(), stt: freePort(), tts: freePort(), model: freePort() };
const engineDir = join(home, "omo", basename(omoSource));
Bun.spawnSync(["cp", "-cR", omoSource, engineDir]);
symlinkSync(basename(omoSource), join(home, "omo", "current"));
const omoBin = join(engineDir, "node_modules", ".bin", "omo");
const prefix = `com.zgwtest.rot${Math.floor(Math.random() * 1e6)}`;
const env: Record<string, string> = {
	PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: user, ZIGMINI_HOME: home, ZIGMINI_LAUNCHD_PREFIX: prefix,
	ZGW_PORT: String(ports.web), ZGW_OMO_PORT: String(ports.bridge), ZGW_STT_PORT: String(ports.stt), ZGW_TTS_PORT: String(ports.tts),
};
writeFileSync(join(home, "config.env"), [
	`HOME=${user}`, `PATH=${process.env.ZGW_CHECK_PATH}`, `ZGW_OMO_AGENT_DIR=${agent}`, `ZGW_OMO_BIN=${omoBin}`, `OMO_MEMORY_HOME=${join(root, "omo-memory")}`,
	`ZGW_OMO_CWD=${work}`, "ZGW_OMO_PERMISSION_PRESET=read-only", "",
].join("\n"));
writeFileSync(join(agent, "models.json"), JSON.stringify({ providers: { fake: { baseUrl: `http://127.0.0.1:${ports.model}/v1`, api: "openai-completions", apiKey: "fake", models: [{ id: "fake-1", reasoning: true }] } } }));
writeFileSync(join(agent, "settings.json"), JSON.stringify({ defaultProvider: "fake", defaultModel: "fake-1", permissionPreset: "read-only", disabledBuiltinExtensions: ["mcp"] }));
writeFileSync(join(agent, "auth.json"), JSON.stringify({ fake: { type: "api_key", key: "k" } }));
const logFile = join(home, "logs", "rotate-main.log");

async function cli(args: string[], limitMs: number): Promise<{ code: number | null; out: string }> {
	const proc = Bun.spawn(["bun", join(W, "src/cli/main.ts"), ...args], { cwd: root, env, stdout: "pipe", stderr: "pipe" });
	const timer = setTimeout(() => proc.kill("SIGKILL"), limitMs);
	const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	await proc.exited;
	clearTimeout(timer);
	const text = `${out}${err}`.trim().replace(/\n/g, " | ");
	say(`cli ${args.join(" ")} exit=${proc.exitCode} ${text.slice(0, 600)}`);
	return { code: proc.exitCode, out: text };
}

async function chatOnce(text: string): Promise<void> {
	const ws = new WebSocket(`ws://127.0.0.1:${ports.web}/ws`);
	const done = Promise.withResolvers<void>();
	const timer = setTimeout(() => done.reject(new Error("main turn did not complete in 90s")), 90_000);
	ws.onopen = () => ws.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
	ws.onmessage = (event) => {
		const message = JSON.parse(String(event.data)) as { type: string; conv?: string };
		if (message.type === "state.snapshot") ws.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
		if (message.type === "turn.completed" && message.conv === "main") done.resolve();
	};
	try { await done.promise; } finally { clearTimeout(timer); ws.close(); }
	say(`main turn completed: ${text}`);
}

async function health(): Promise<Record<string, unknown>> {
	return await (await fetch(`http://127.0.0.1:${ports.web}/api/health`)).json() as Record<string, unknown>;
}

function results(): string[] {
	return existsSync(logFile) ? readFileSync(logFile, "utf8").split("\n").filter((line) => line.includes("] result: ")) : [];
}

async function waitResult(count: number, limitMs: number): Promise<string> {
	const deadline = Date.now() + limitMs;
	while (Date.now() < deadline) {
		const lines = results();
		if (lines.length >= count) return lines[count - 1]!;
		await Bun.sleep(1000);
	}
	throw new Error(`no result line ${count} in ${limitMs} ms`);
}

const checks: [string, boolean, string][] = [];
const check = (name: string, pass: boolean, detail: string) => { checks.push([name, pass, detail]); say(`CHECK ${pass ? "PASS" : "FAIL"} ${name}: ${detail}`); };
let fake: ReturnType<typeof Bun.spawn> | undefined;
say(`root=${root} prefix=${prefix} ports=${JSON.stringify(ports)} omo=${omoBin}`);
try {
	fake = Bun.spawn(["bun", join(W, "test/fixtures/fake-model.ts")], { env: { ...process.env, FAKE_MODEL_PORT: String(ports.model) }, stdout: "ignore", stderr: "ignore", cwd: root });
	const started = await cli(["start"], 300_000);
	if (started.code !== 0) throw new Error("isolated gateway did not start");
	await chatOnce("hello before rotation");
	const h1 = await health();
	const thread1 = ((h1.rotation as Record<string, unknown>)?.main) !== undefined;
	check("main has a session in health.rotation", thread1, JSON.stringify((h1.rotation as Record<string, unknown>)?.main));

	const basic = await cli(["rotate-main", "--foreground", "--wait", "60"], 240_000);
	const r1 = results().at(-1) ?? "";
	check("basic mode exit 0 and ROTATED line", basic.code === 0 && r1.includes("result: ROTATED"), r1);
	const m1 = /이전 (\S+) → 새 (\S+)/.exec(r1);
	check("basic mode old session file kept, new file differs", !!m1 && existsSync(m1[1]!) && m1[1] !== m1[2], `${m1?.[1]} -> ${m1?.[2]}`);

	await chatOnce("hello after the first rotation");
	const pidBefore = (await cli(["status"], 60_000)).out;
	const detached = await cli(["rotate-main", "--restart", "--wait", "120"], 30_000);
	const runner = Number(/pid (\d+)/.exec(detached.out)?.[1]);
	const ps = Bun.spawnSync(["ps", "-o", "pid=,pgid=,sess=,ppid=", "-p", String(runner)]).stdout.toString().trim();
	const own = Bun.spawnSync(["ps", "-o", "pgid=", "-p", String(process.pid)]).stdout.toString().trim();
	check("restart mode returns at once with a detached runner", detached.code === 0 && runner > 0 && ps !== "" && ps.split(/\s+/)[1] === String(runner) && ps.split(/\s+/)[1] !== own,
		`runner ps=[${ps}] checker pgid=${own}`);
	const r2 = await waitResult(2, 600_000);
	check("restart mode ROTATED after stop/start", r2.includes("result: ROTATED"), r2);
	const log = readFileSync(logFile, "utf8");
	check("restart log has every step", ["precheck: active=", "stop: zigmini stop exit=0", "모두 꺼짐", "멈춘 뒤 parked-main=0", "start: zigmini start exit=0", "ready: omo=ready"].every((part) => log.includes(part)), "steps");
	check("gateway ready after restart", (await health()).omo === "ready", pidBefore.slice(0, 200));
	await chatOnce("hello after the restart rotation");
} catch (error) {
	check("run", false, error instanceof Error ? error.stack ?? error.message : String(error));
} finally {
	await cli(["stop", "--uninstall"], 120_000).catch((error) => say(`stop failed ${error}`));
	fake?.kill();
	await fake?.exited;
	const owners = Bun.spawnSync(["bash", "-c", `lsof -a -u $(id -u) -d cwd -Fpn 2>/dev/null || true`]).stdout.toString().split("\n");
	const ownedPids: number[] = [];
	for (let i = 1; i < owners.length; i++) if (owners[i]!.startsWith(`n${root}`) && owners[i - 1]!.startsWith("p")) ownedPids.push(Number(owners[i - 1]!.slice(1)));
	for (const pid of ownedPids) { try { process.kill(pid, "SIGTERM"); } catch { /* gone */ } }
	if (ownedPids.length > 0) await Bun.sleep(3000);
	for (const pid of ownedPids) { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } }
	say(`processes with cwd in root signaled by cleanup: ${ownedPids.join(",") || "none"}`);
	const cwdLeft = Bun.spawnSync(["bash", "-c", `lsof -a -u $(id -u) -d cwd -Fpn 2>/dev/null | grep -F '${root}' || true`]).stdout.toString().trim();
	say(`processes left with cwd in root: ${cwdLeft === "" ? "none" : cwdLeft}`);
	const left = [Bun.spawnSync(["bash", "-c", `ps -axww -o pid=,command= | grep -F '${root}' | grep -v grep || true`]).stdout.toString().trim(), cwdLeft].filter(Boolean).join("\n");
	say(`processes left with root in command: ${left === "" ? "none" : left}`);
	const loaded = Bun.spawnSync(["bash", "-c", `launchctl list | grep -F '${prefix}' || true`]).stdout.toString().trim();
	say(`launchd jobs left with ${prefix}: ${loaded === "" ? "none" : loaded}`);
	if (existsSync(join(home, "logs"))) cpSync(join(home, "logs"), join(OUT, "isolated-logs"), { recursive: true });
	rmSync(root, { recursive: true, force: true });
	say(`root removed: ${!existsSync(root)}`);
	const failed = checks.filter(([, pass]) => !pass);
	say(`SUMMARY ${checks.length - failed.length}/${checks.length} pass`);
	process.exit(failed.length === 0 && left === "" && loaded === "" ? 0 : 1);
}
