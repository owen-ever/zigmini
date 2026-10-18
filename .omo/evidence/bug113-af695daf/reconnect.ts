// usage: bun reconnect.ts <label> <code dir> <snapshot> <work root>
// Gateway only, no bridge, OMO port refused: the gateway keeps reconnecting, and every failed attempt is an OMO status
// change. Samples /api/health one request at a time for 40 s and counts the status changes in the log.
import { cpSync, mkdirSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
const [label, code, snapshot, root] = process.argv.slice(2) as [string, string, string, string];
const home = join(root, `h-${label}`);
rmSync(home, { recursive: true, force: true });
for (const d of ["data", "sessions", "secrets", "run", "logs", "omo", "agent"]) mkdirSync(join(home, d), { recursive: true });
cpSync(snapshot, join(home, "data/gateway.sqlite"));
await Bun.write(join(home, "secrets/omo-ws-token"), crypto.randomUUID());
for (const f of ["consent.json", "access.json"]) cpSync(join(process.env.HOME!, ".zigmini", f), join(home, f));
const port = 18960;
const env = { HOME: process.env.HOME!, PATH: process.env.PATH!, BUN_INSTALL: `${process.env.HOME}/.bun`, ZIGMINI_HOME: home,
	ZIGMINI_LAUNCHD_PREFIX: "test.zgwaf69", ZGW_OMO_AGENT_DIR: join(home, "agent"), ZGW_PORT: String(port), ZGW_LAN_PORT: "0",
	ZGW_OMO_PORT: "18969", ZGW_OMO_URL: "ws://127.0.0.1:18969", ZGW_STT_PORT: "18967", ZGW_TTS_PORT: "18968",
	ZGW_OMO_PERMISSION_PRESET: "read-only", ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9" };
const logPath = join(home, "logs/gw.log");
const gw = Bun.spawn(["bun", join(code, "src/main.ts")], { env, stdout: Bun.file(logPath), stderr: Bun.file(logPath) });
const cpuMs = () => {
	const out = Bun.spawnSync(["ps", "-o", "time=", "-p", String(gw.pid)]).stdout.toString().trim();
	const [m, s] = out.split(":");
	return Math.round((Number(m) * 60 + Number(s)) * 1000);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
try {
	const started = performance.now();
	for (;;) {
		try { const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(60_000) }); if (r.ok) break; } catch {}
		if (performance.now() - started > 180_000) throw new Error("gateway did not start");
		await sleep(250);
	}
	const readyMs = Math.round(performance.now() - started);
	const statusLines = () => readFileSync(logPath, "utf8").split("\n").filter((l) => /native_lifecycle|omo (status|disconnected|connecting)/i.test(l)).length;
	const c0 = cpuMs(), s0 = statusLines();
	const samples: number[] = [];
	const windowStart = performance.now();
	while (performance.now() - windowStart < 40_000) {
		const t = performance.now();
		await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(60_000) });
		samples.push(Math.round(performance.now() - t));
		await sleep(500);
	}
	const sorted = [...samples].sort((a, b) => a - b);
	console.log(JSON.stringify({ label, readyMs, windowCpuMs: cpuMs() - c0, statusLogLines: statusLines() - s0, healthN: samples.length,
		healthMedianMs: sorted[Math.floor(sorted.length / 2)], healthP90Ms: sorted[Math.floor(sorted.length * 0.9)], healthMaxMs: sorted.at(-1), over1s: samples.filter((s) => s > 1000).length }));
	console.log(JSON.stringify({ label, samples }));
} finally {
	gw.kill("SIGINT");
	await Promise.race([gw.exited, sleep(60_000)]);
	if (gw.exitCode === null) gw.kill("SIGKILL");
	await gw.exited;
	cpSync(logPath, join(root, `gw-${label}.log`));
	rmSync(home, { recursive: true, force: true });
}
