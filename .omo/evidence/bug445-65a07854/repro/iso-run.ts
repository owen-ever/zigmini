// Scratch (bug 445): one isolated gateway run on a seeded home; prints health latency percentiles under a decision-refresh load.
// Usage: ZGW_WT=<tree> bun iso-run.ts <home> <label> <out.json> [loadRequests=20]
import { writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";

const [home, label, out, loadArg] = process.argv.slice(2);
const WT = process.env.ZGW_WT!;
const LOAD = Number(loadArg ?? 20);
const freePort = () => new Promise<number>((resolve) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = (s.address() as { port: number }).port; s.close(() => resolve(p)); }); });
const [web, app, bridge, stt, tts] = [await freePort(), await freePort(), await freePort(), await freePort(), await freePort()];
const env = { HOME: process.env.HOME!, PATH: process.env.PATH!, USER: process.env.USER!, LOGNAME: process.env.LOGNAME!, TMPDIR: process.env.TMPDIR!, LANG: "en_US.UTF-8",
	ZIGMINI_HOME: home!, ZGW_PORT: String(web), ZGW_LAN_PORT: String(app), ZGW_OMO_PORT: String(bridge), ZGW_STT_PORT: String(stt), ZGW_TTS_PORT: String(tts) };
const gateway = Bun.spawn(["bun", ...(process.env.PRELOAD ? ["--preload", process.env.PRELOAD] : []), join(WT, "src/main.ts")], { cwd: WT, env: { ...env, ...(process.env.SQLTRACE_OUT ? { SQLTRACE_OUT: process.env.SQLTRACE_OUT } : {}) }, stdout: "pipe", stderr: "pipe" });
const logs: string[] = [];
void (async () => { for await (const chunk of gateway.stderr) logs.push(new TextDecoder().decode(chunk)); })();
void (async () => { for await (const chunk of gateway.stdout) logs.push(new TextDecoder().decode(chunk)); })();
const base = `http://127.0.0.1:${web}`;
const deadline = Date.now() + 60_000;
try {
	for (;;) {
		if (Date.now() > deadline || gateway.exitCode !== null) throw new Error(`gateway did not start: ${logs.join("").slice(-2000)}`);
		const ok = await fetch(`${base}/api/health`).then((r) => r.ok, () => false);
		if (ok) break;
		await Bun.sleep(200);
	}
	const health: number[] = [];
	let probing = true;
	const probe = (async () => {
		while (probing) {
			const started = performance.now();
			const tick = Bun.sleep(250);
			await fetch(`${base}/api/health`, { headers: { connection: "close" } }).then((r) => r.arrayBuffer());
			health.push(performance.now() - started);
			await tick;
		}
	})();
	await Bun.sleep(2000);
	const sampler = process.env.SAMPLE_OUT ? Bun.spawn(["/usr/bin/sample", String(gateway.pid), "6", "-file", process.env.SAMPLE_OUT], { stdout: "ignore", stderr: "ignore" }) : null;
	const load: { status: number; ms: number }[] = [];
	for (let i = 0; i < LOAD; i++) {
		const started = performance.now();
		const r = await fetch(`${base}/api/decisions?limit=50`);
		await r.arrayBuffer();
		load.push({ status: r.status, ms: Math.round(performance.now() - started) });
		await Bun.sleep(500);
	}
	await sampler?.exited;
	await Bun.sleep(2000);
	probing = false;
	await probe;
	const sorted = [...health].sort((a, b) => a - b);
	const q = (p: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!);
	const result = { label, health: { n: sorted.length, p50: q(0.5), p90: q(0.9), p99: q(0.99), max: Math.round(sorted.at(-1)!), over1s: sorted.filter((v) => v > 1000).length },
		load: { n: load.length, statuses: [...new Set(load.map((l) => l.status))], p50: load.map((l) => l.ms).sort((a, b) => a - b)[Math.floor(load.length / 2)], max: Math.max(...load.map((l) => l.ms)) } };
	writeFileSync(out!, `${JSON.stringify(result, null, 2)}\n`);
	console.log(JSON.stringify(result));
} finally {
	gateway.kill("SIGTERM");
	const exited = await Promise.race([gateway.exited.then(() => true), Bun.sleep(10_000).then(() => false)]);
	if (!exited) gateway.kill("SIGKILL");
	await gateway.exited;
	console.log(`GATEWAY_EXIT ${gateway.exitCode ?? gateway.signalCode}`);
}
