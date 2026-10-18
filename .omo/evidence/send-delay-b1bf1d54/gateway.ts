// usage: bun gateway.ts <label> <code dir> <snapshot> <work root>
// Gateway only, no bridge: OMO stays disconnected, so messages are accepted and stored but not sent.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
const [label, code, snapshot, root] = process.argv.slice(2) as [string, string, string, string];
const home = join(root, `h-${label}`);
rmSync(home, { recursive: true, force: true });
for (const d of ["data", "sessions", "secrets", "run", "logs", "omo", "agent"]) mkdirSync(join(home, d), { recursive: true });
cpSync(snapshot, join(home, "data/gateway.sqlite"));
await Bun.write(join(home, "secrets/omo-ws-token"), crypto.randomUUID());
for (const f of ["consent.json", "access.json"]) cpSync(join(process.env.HOME!, ".zigmini", f), join(home, f));
const port = 18970;
const env = { HOME: process.env.HOME!, PATH: process.env.PATH!, BUN_INSTALL: `${process.env.HOME}/.bun`, ZIGMINI_HOME: home,
	ZIGMINI_LAUNCHD_PREFIX: "test.zgwb1bf", ZGW_OMO_AGENT_DIR: join(home, "agent"), ZGW_PORT: String(port), ZGW_LAN_PORT: "0",
	ZGW_OMO_PORT: "18979", ZGW_OMO_URL: "ws://127.0.0.1:18979", ZGW_STT_PORT: "18977", ZGW_TTS_PORT: "18978",
	ZGW_OMO_PERMISSION_PRESET: "read-only", ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9" };
const silent = Bun.listen({ hostname: "127.0.0.1", port: 18979, socket: { data() {}, open() {} } });
const log = Bun.file(join(home, "logs/gw.log"));
const prof = process.env.MEASURE_PROF ? ["--cpu-prof", `--cpu-prof-dir=${process.env.MEASURE_PROF}`] : [];
const gw = Bun.spawn(["bun", ...prof, join(code, "src/main.ts")], { env, stdout: log, stderr: log });
const cpuMs = () => {
	const out = Bun.spawnSync(["ps", "-o", "time=", "-p", String(gw.pid)]).stdout.toString().trim();
	const [m, s] = out.split(":");
	return Math.round((Number(m) * 60 + Number(s)) * 1000);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
try {
	const started = performance.now();
	for (;;) {
		try { const r = await fetch(`http://127.0.0.1:${port}/api/health`); if (r.ok) break; } catch {}
		if (performance.now() - started > 120_000) throw new Error("gateway did not start");
		await sleep(250);
	}
	let last = -1;
	for (;;) { await sleep(2000); const now = cpuMs(); if (now - last < 50) break; last = now; }
	console.log(JSON.stringify({ label, startupCpuMs: cpuMs() }));
	const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
	const waits = new Map<string, () => void>();
	ws.onmessage = (ev) => { try { const e = JSON.parse(String(ev.data)); if (e.type === "message.user") for (const [k, r] of waits) if (String(e.data?.text ?? "").includes(k)) { r(); waits.delete(k); } } catch {} };
	await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
	for (let i = 0; i < 3; i++) {
		const mark = `measure-${label}-${i}-${Date.now()}`;
		const got = new Promise<void>((r) => waits.set(mark, r));
		const c0 = cpuMs();
		const t0 = performance.now();
		ws.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `[격리 측정] ${mark}` } }));
		await Promise.race([got, sleep(60_000).then(() => { throw new Error("no echo"); })]);
		const echoMs = Math.round(performance.now() - t0);
		await sleep(3000);
		const messageCpuMs = cpuMs() - c0;
		const c1 = cpuMs();
		const t1 = performance.now();
		await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(60_000) });
		const healthMs = Math.round(performance.now() - t1);
		await sleep(1000);
		console.log(JSON.stringify({ label, i, echoMs, messageCpuMs, healthMs, healthCpuMs: cpuMs() - c1 }));
	}
	ws.close();
} finally {
	gw.kill("SIGINT");
	await Promise.race([gw.exited, sleep(60_000)]);
	if (gw.exitCode === null) gw.kill("SIGKILL");
	await gw.exited;
	silent.stop(true);
	cpSync(join(home, "logs/gw.log"), join(root, `gw-${label}.log`));
	if (process.env.MEASURE_PROF) cpSync(join(home, "logs/gw.log"), join(process.env.MEASURE_PROF, `gw-${label}.log`));
	rmSync(home, { recursive: true, force: true });
}
