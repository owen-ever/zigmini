#!/usr/bin/env bun
/**
 * Bug 1018 on the real launchd. usage: bun repro.ts <connecting | disconnected | dead> [doctor arguments, default --fix]
 *
 * The real `zigmini start` of this checkout registers a gateway and a bridge with their own launchd prefix, home, ports and
 * BUN_INSTALL. The engine is the contract engine and its model is the scripted one. The gateway reaches the bridge through a front
 * of this script, which holds the link: `connecting` takes the connection and answers nothing, `disconnected` closes it at once, and
 * `dead` is `connecting` that is let through only after the bridge was started again. While a run of work waits in the engine, the
 * gateway alone is restarted, health says so, and then the real `zigmini doctor --fix` runs.
 *
 * The folder stays when it holds conversations or token usage: those are never deleted.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { join } from "node:path";
import { omoUnderTest } from "../../../../test/fixtures/contract-engine.ts";
import { freePort, waitForLine, within } from "../../../../test/contract/harness.ts";
import { connectSocket, type SocketClient } from "../../../../test/contract/question-notifications.harness.ts";

const PACKAGE = realpathSync(join(import.meta.dir, "../../../.."));
const PREFIX = `dev.zgwtest.89140b4e.b1018-${process.pid}`;
const [mode, ...asked] = process.argv.slice(2);
if (mode !== "connecting" && mode !== "disconnected" && mode !== "dead") throw new Error("usage: repro.ts <connecting | disconnected | dead>");
const args = asked.length === 0 ? ["--fix"] : asked;
const uid = process.getuid!();
const realHome = process.env.HOME!;
const root = realpathSync(mkdtempSync("/tmp/zgwt-1018-"));
const [home, user, agent, work, bunRoot] = ["z", "u", "agent", "work", "bun"].map((name) => join(root, name)) as [string, string, string, string, string];
const ports = { web: freePort(), bridge: freePort(), stt: freePort(), tts: freePort(), model: freePort() };
const t0 = performance.now();
const clean = (text: string) => text.replaceAll(root, "<temp>").replaceAll(PACKAGE, "<package>").replaceAll(realHome, "~");
const say = (text: string) => console.log(clean(`T+${((performance.now() - t0) / 1000).toFixed(1)}s ${text}`));
const run = (...command: string[]) => Bun.spawnSync(command, { stdout: "pipe", stderr: "pipe" }).stdout.toString();
const jobs = (part: string) => run("launchctl", "list").split("\n").filter((line) => line.includes(part)).sort();
const pidOf = (name: string) => /^\tpid = (\d+)$/m.exec(run("launchctl", "print", `gui/${uid}/${PREFIX}.${name}`))?.[1] ?? "-";
const health = async () => await fetch(`http://127.0.0.1:${ports.web}/api/health`, { signal: AbortSignal.timeout(5000) })
	.then(async (res) => (await res.json() as { omo?: string }).omo ?? null, () => null);
async function until(label: string, look: () => boolean | Promise<boolean>, ms: number): Promise<void> {
	const end = performance.now() + ms;
	while (!await look()) {
		if (performance.now() > end) throw new Error(`timeout: ${label}`);
		await Bun.sleep(100);
	}
}

// The link between the gateway and the bridge.
let link: "open" | "connecting" | "disconnected" = "open";
const sockets = new Set<Socket>();
const waiting = new Set<Socket>();
function pass(from: Socket): void {
	const to = connect(ports.bridge, "127.0.0.1");
	sockets.add(to);
	for (const [one, other] of [[from, to], [to, from]] as const) {
		one.pipe(other);
		one.on("error", () => other.destroy());
		one.on("close", () => other.destroy());
	}
}
const front = createServer((socket) => {
	sockets.add(socket);
	socket.on("error", () => socket.destroy());
	if (link === "open") pass(socket);
	else if (link === "disconnected") socket.destroy();
	else waiting.add(socket);
});
function setLink(next: typeof link): void {
	link = next;
	if (next === "open") for (const socket of waiting) pass(socket);
	else for (const socket of sockets) socket.destroy();
	waiting.clear();
	say(`the link of the gateway to the bridge is now: ${next}`);
}

const env = { HOME: user, ZIGMINI_HOME: home, ZGW_HOME: home, ZIGMINI_LAUNCHD_PREFIX: PREFIX, ZGW_PORT: String(ports.web), BUN_INSTALL: bunRoot,
	LANG: "en_US.UTF-8", TMPDIR: "/tmp", PATH: `${join(process.execPath, "..")}:/usr/bin:/bin:/usr/sbin:/sbin` };
async function zigmini(argv: readonly string[], heard: (text: string) => void = () => {}): Promise<number> {
	const child = Bun.spawn([process.execPath, join(PACKAGE, "src/cli/main.ts"), ...argv], { env, cwd: root, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const timer = setTimeout(() => child.kill("SIGKILL"), 300_000);
	const read = async (stream: ReadableStream<Uint8Array>) => {
		const decoder = new TextDecoder();
		let all = "";
		for await (const bytes of stream) {
			const text = decoder.decode(bytes, { stream: true });
			all += text;
			heard(text);
		}
		return all;
	};
	const [out, err, code] = await Promise.all([read(child.stdout), read(child.stderr), child.exited]);
	clearTimeout(timer);
	say(`$ zigmini ${argv.join(" ")}   exit ${code}\n${(out + err).trimEnd().split("\n").map((line) => `    ${line}`).join("\n")}`);
	return code;
}

/** What the engine wrote of the run: the end of the waiting tool and the answer after it. */
function runState(): { ended: boolean; finished: boolean; lines: string[] } {
	const dir = join(home, "sessions");
	const entries = !existsSync(dir) ? [] : readdirSync(dir).filter((name) => name.endsWith(".jsonl")).flatMap((name) => readFileSync(join(dir, name), "utf8").split("\n").filter(Boolean)
		.map((line) => JSON.parse(line) as { message?: { role?: string; stopReason?: string; isError?: boolean; content?: unknown } }));
	const messages = entries.flatMap(({ message }) => message === undefined ? [] : [message]);
	const answer = messages.find((message) => message.role === "assistant" && JSON.stringify(message.content).includes("ZGW_TOOL_RESULT"));
	return { ended: answer !== undefined, finished: JSON.stringify(answer?.content ?? "").includes("RUN_FINISHED"),
		lines: messages.filter((message) => message.role === "assistant" || message.role === "toolResult")
			.map((message) => `${message.role} stop=${message.stopReason ?? "-"} error=${message.isError ?? "-"} ${JSON.stringify(message.content).slice(0, 110)}`) };
}

const production = jobs("com.zigmini.").join("\n");
let model: ReturnType<typeof Bun.spawn> | null = null;
let web: SocketClient | null = null;
try {
	for (const dir of [home, agent, work, bunRoot, join(root, "no-tailscale"), join(user, "Library/LaunchAgents")]) mkdirSync(dir, { recursive: true });
	await new Promise<void>((resolve) => front.listen(0, "127.0.0.1", resolve));
	const frontPort = (front.address() as { port: number }).port;
	say(`ISOLATION ZIGMINI_HOME=${env.ZIGMINI_HOME} ZGW_HOME=${env.ZGW_HOME} ZGW_PORT=${env.ZGW_PORT} ZIGMINI_LAUNCHD_PREFIX=${env.ZIGMINI_LAUNCHD_PREFIX} BUN_INSTALL=${env.BUN_INSTALL}`);
	if (home === join(realHome, ".zigmini") || Object.values(ports).some((port) => port >= 8700 && port <= 8710) || PREFIX.startsWith("com.zigmini") || bunRoot === join(realHome, ".bun")) throw new Error("same as production");
	writeFileSync(join(agent, "models.json"), JSON.stringify({ providers: { fake: { baseUrl: `http://127.0.0.1:${ports.model}/v1`, api: "openai-completions", apiKey: "fake", models: [{ id: "fake-1", reasoning: true }] } } }));
	writeFileSync(join(agent, "settings.json"), JSON.stringify({ defaultProvider: "fake", defaultModel: "fake-1", permissionPreset: "full-access", disabledBuiltinExtensions: ["mcp"] }));
	writeFileSync(join(agent, "auth.json"), JSON.stringify({ fake: { type: "api_key", key: "fake-key" } }));
	writeFileSync(join(home, "config.env"), `${Object.entries({ HOME: user, TMPDIR: "/tmp", BUN_INSTALL: bunRoot, ZGW_HOME: home, ZGW_HOST: "127.0.0.1", ZGW_PORT: ports.web, ZGW_OMO_PORT: ports.bridge, ZGW_STT_PORT: ports.stt, ZGW_TTS_PORT: ports.tts,
		ZGW_OMO_URL: `ws://127.0.0.1:${frontPort}`, ZGW_OMO_BIN: omoUnderTest(), ZGW_OMO_AGENT_DIR: agent, ZGW_OMO_CWD: work, ZGW_OMO_PERMISSION_PRESET: "full-access", OMO_MEMORY_HOME: join(root, "omo-memory"),
		ZGW_TRASH_BIN: "/usr/bin/false", ZGW_TAILSCALE_ROOT: join(root, "no-tailscale"), ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9", SENPI_CODEMODE_FOREGROUND_SECONDS: 600 }).map(([key, value]) => `${key}=${value}`).join("\n")}\n`, { mode: 0o600 });
	const fake = Bun.spawn(["bun", join(PACKAGE, "test/fixtures/fake-model.ts")], { env: { ...env, FAKE_MODEL_PORT: String(ports.model), FAKE_MODEL_LOG: join(root, "fake-model.jsonl") }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	model = fake;
	await waitForLine(fake, /fake model listening/, "fake model", 10_000, () => {}).ready;

	if (await zigmini(["start"]) !== 0) throw new Error("the isolated installation did not start");
	web = await connectSocket(`ws://127.0.0.1:${ports.web}/ws`);
	web.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
	const code = `await Bun.write(${JSON.stringify(join(work, "started"))}, "1"); while (!(await Bun.file(${JSON.stringify(join(work, "go"))}).exists())) await Bun.sleep(100); return "RUN_" + "FINISHED";`;
	web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_TEST_TOOL ${JSON.stringify({ name: "eval", id: "call_1018", args: { language: "js", summary: "waits", on_timeout: "error", timeout: 900, code } })}` } }));
	await until("the run of work", () => existsSync(join(work, "started")), 90_000);
	await web.close();
	web = null;
	const before = { gateway: pidOf("gateway"), bridge: pidOf("bridge") };
	say(`a run of work waits in the engine; pids ${JSON.stringify(before)}`);

	setLink(mode === "dead" ? "connecting" : mode);
	run("launchctl", "kickstart", "-k", `gui/${uid}/${PREFIX}.gateway`);
	const state = mode === "dead" ? "connecting" : mode;
	await until(`health omo=${state}`, async () => await health() === state, 60_000);
	say(`only the gateway was restarted: gateway pid ${pidOf("gateway")}, bridge pid ${pidOf("bridge")}, health omo=${await health()}`);

	// The link comes up once the doctor says that it waits, or once it has already started the bridge again.
	let opened = false;
	const open = (why: string) => {
		if (opened) return;
		opened = true;
		say(why);
		setLink("open");
	};
	const done = { doctor: false };
	const watch = (async () => {
		while (!done.doctor && !opened) {
			if (pidOf("bridge") !== before.bridge) open(`THE BRIDGE WAS STARTED AGAIN (pid ${before.bridge} -> ${pidOf("bridge")})`);
			await Bun.sleep(100);
		}
	})();
	const exit = await zigmini(["doctor", ...args], (text) => { if (mode !== "dead" && text.includes("기다립니다")) open("the doctor says that it waits"); });
	done.doctor = true;
	await watch;
	if (!opened) setLink("open");
	const after = { gateway: pidOf("gateway"), bridge: pidOf("bridge") };
	writeFileSync(join(work, "go"), "1");
	await until("the run to end", () => runState().ended, 30_000).catch(() => {});
	const { finished } = runState();
	say(`the run in the session file:\n${runState().lines.map((line) => `    ${line}`).join("\n")}`);
	await until("health omo=ready", async () => await health() === "ready", 60_000);
	say(`RESULT ${JSON.stringify({ mode, args, exit, bridgePid: after.bridge === before.bridge ? "the same" : "changed", gatewayHealth: await health(), run: finished ? "finished" : "cut" })}`);
} finally {
	await web?.close().catch(() => {});
	await zigmini(["stop", "--uninstall"]).catch((error) => say(`stop: ${error}`));
	for (const line of jobs(PREFIX)) run("launchctl", "bootout", `gui/${uid}/${line.split("\t")[2]}`);
	for (const socket of sockets) socket.destroy();
	front.close();
	if (model !== null) {
		model.kill("SIGTERM");
		await within(model.exited, "fake model exit", 10_000);
	}
	const mine = () => run("ps", "-axww", "-o", "pid=,command=").split("\n").filter((line) => line.includes(root));
	await until("the processes to end", () => mine().length === 0, 15_000).catch(() => {});
	const records = [...new Bun.Glob("**/*").scanSync({ cwd: root, dot: true, onlyFiles: true })].filter((file) => /\.jsonl$|usage|transcript|\.sqlite$/i.test(file) && !file.includes("node_modules") && file !== "fake-model.jsonl");
	say(`CLEANUP jobs left: ${jobs(PREFIX).length}; processes left: ${mine().length}; com.zigmini.* jobs unchanged: ${production === jobs("com.zigmini.").join("\n")}; conversation or usage files: ${records.length}`);
	if (records.length === 0 && mine().length === 0) rmSync(root, { recursive: true });
	else console.log(`KEPT ${root}`);
}
