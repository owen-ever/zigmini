// args: <worktree>. Real gateway, bridge and engine in a home of their own on the fake model.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
const wt = process.argv[2]!;
const { freePort, isolatedBridgeEnvironment, startHarness, waitForLine, within } = await import(join(wt, "test/contract/harness.ts"));
const { connectSocket } = await import(join(wt, "test/contract/question-notifications.harness.ts"));
const { bridgeStatus } = await import(join(wt, "src/omo/generations.ts"));
const { freezeTree } = await import(join(wt, "test/fixtures/freeze-tree.ts"));
const { testTrashEnv } = await import(join(wt, "test/fixtures/owned-temp.ts"));
const h = await startHarness();
const root = dirname(h.home), home = join(root, "gateway-home"), flip = join(root, "switch"), port = freePort(), lan = freePort();
for (const dir of ["data", "transcripts", "media", "run"]) mkdirSync(join(home, dir), { recursive: true });
const env = { ...Object.fromEntries(Object.entries(isolatedBridgeEnvironment(process.env)).filter(([key]) => !/^(?:ZGW|ZIGMINI)_/.test(key))),
	HOME: join(root, "home"), ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(port), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(lan),
	ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.memlog", BUN_INSTALL: join(root, "bun"), SCRATCH_SWITCH: flip,
	ZGW_WEB_DIR: join(wt, "web"), ZGW_OMO_URL: h.url, ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"), ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir,
	ZGW_OMO_AGENT_DIR: h.agentDir, ZGW_SESSION_SWEEP_MS: "600000", ZGW_REMINDER_TICK_MS: "600000", ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9", ...testTrashEnv(join(root, "test-trash")) };
if (home.includes("/.zigmini") || port === 8700) throw new Error("same as production");
console.log(`ISOLATION port=${port} launchd=com.zigmini.memlog home=<temp> bun=<temp>`);
const file = join(home, "logs", "engine-memory.jsonl");
const lines = () => existsSync(file) ? readFileSync(file, "utf8").trimEnd().split("\n") : [];
const gateway = Bun.spawn(["bun", "--preload", join(import.meta.dir, "fast.ts"), "src/main.ts"], { cwd: wt, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
let output = "";
const watched = waitForLine(gateway, /zigmini-gateway listening on/, "gateway", 120_000, (text: string) => { output += text; });
let frozen: number[] = [];
try {
	await watched.ready;
	const web = await connectSocket(`ws://127.0.0.1:${port}/ws`);
	web.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
	const ready = (e: any) => (e.type === "state.snapshot" && e.data.omo === "ready") || (e.type === "omo.status" && e.data.status === "ready");
	await web.wait("omo ready", ready);
	web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "hello" } }));
	await web.wait("main turn", (e: any) => e.type === "turn.completed" && e.conv === "main");
	const phase = async (name: string, on: boolean) => {
		if (on) writeFileSync(flip, ""); else rmSync(flip, { force: true });
		const from = lines().length, times: number[] = [], end = performance.now() + 7_000;
		while (performance.now() < end) {
			const started = performance.now();
			const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(10_000) });
			await res.arrayBuffer();
			if (!res.ok) throw new Error(`health ${res.status}`);
			times.push(performance.now() - started);
			await Bun.sleep(10);
		}
		times.sort((a, b) => a - b);
		const at = (share: number) => times[Math.min(times.length - 1, Math.floor(times.length * share))]!.toFixed(1);
		console.log(`PHASE ${name} requests=${times.length} median=${at(0.5)}ms p95=${at(0.95)}ms p99=${at(0.99)}ms max=${at(1)}ms lines=${lines().length - from}`);
	};
	await phase("record off", false);
	await phase("record every second", true);
	await phase("record off again", false);
	const { omoPid } = await bridgeStatus(h.url, h.token);
	const sessions = lines().length;
	frozen = freezeTree(omoPid);
	await phase("engine frozen, record off", false);
	await phase("engine frozen, record every second", true);
	for (const pid of frozen) process.kill(pid, "SIGCONT");
	frozen = [];
	await phase("engine goes on, record every second", true);
	rmSync(flip, { force: true });
	web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "again" } }));
	await web.wait("second main turn", (e: any) => e.type === "turn.completed" && e.conv === "main", web.events.length);
	const all = lines();
	console.log(["FIRST", all[0], "WITH_SESSION", all[1], "FROZEN", all.find((line, i) => i >= sessions && JSON.parse(line).sessions === null), "LAST", all.at(-1)].join("\n"));
	console.log(`LINE_BYTES max=${Math.max(...all.map((line) => line.length + 1))} per_day=${Math.max(...all.map((line) => line.length + 1)) * 288}`);
	console.log(`PRIVATE ${/sess|path|\/|hello/.test(all.join("").replaceAll('"sessions"', "")) ? "FOUND" : "none"} ERRORS ${output.match(/engine memory: [^\n]*/g)?.length ?? 0}`);
	await web.close();
} finally {
	for (const pid of frozen) process.kill(pid, "SIGCONT");
	gateway.kill("SIGTERM");
	await within(gateway.exited, "gateway exit", 30_000);
	await h.stop();
}
