// Work 270511de: CPU of the two send buttons, measured the same way before and after the change.
//   bun measure.ts <web folder> <label> <output folder> [gpu|software|window] [<pixel density>] [<mockup folder>]
// gpu: headless with hardware graphics, software: headless with --disable-gpu, window: a real window that never comes to the front.
// With a mockup folder (send-modes-glass.css and .html) the approved code is laid over that web folder.
// Serves the real index.html markup, style.css and sendmode.js of that web folder on a free loopback port, opens them in an owned
// Chrome with its own temporary profile, and adds up the CPU time (ps) of all processes of that Chrome.
// Chrome starts through LaunchServices ("open"): a child of this shell inherits timers that macOS delays by about 130 ms, and the page
// then gets 12 frames a second instead of 60 (found by the wave reuse study). The frame rate is part of every result.
import { dlopen, FFIType, ptr } from "bun:ffi";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";

const [rootArg, label, out, mode = "gpu", density = "1", mockup] = process.argv.slice(2);
if (!rootArg || !label || !out || !["gpu", "software", "window"].includes(mode)) throw new Error("usage: bun measure.ts <web folder> <label> <output folder> [gpu|software|window] [<pixel density>] [<mockup folder>]");
const root = realpathSync(rootArg);
const SECONDS = 10, ROUNDS = 3, WIDTH = 1440, HEIGHT = 900;

const html = readFileSync(join(root, "index.html"), "utf8");
const start = html.indexOf('<div class="send-modes"');
let block = html.slice(start, html.indexOf("</div>", html.indexOf('class="send-lens"', start)) + 6);
let extra = "";
if (mockup) {
	const mat = readFileSync(join(mockup, "send-modes-glass.html"), "utf8").match(/<span class="mat"[\s\S]*?<\/span>/)![0];
	block = block.replace(/<span class="mat"[\s\S]*?<\/span>/g, () => mat);
	extra = readFileSync(join(mockup, "send-modes-glass.css"), "utf8");
}
// EXTRA_CSS tries a change of the stylesheet; ONLY_SHOWN=1 leaves out the paused and the hidden state.
extra += process.env.EXTRA_CSS ?? "";
const line = "저장 처리는 검증을 통과했습니다. 파일 전달 검증은 남아 있어요. 문서 파일 세 가지를 확인했고 두 가지는 바로 열립니다. ";
const pageHtml = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><style>${extra}</style></head><body style="display:block;margin:0;padding:24px">
<div class="messages-wrap" style="position:relative;width:900px;height:640px;overflow:hidden"><div style="padding:16px;line-height:1.6">${line.repeat(40)}</div>${block}</div>
<textarea id="input"></textarea><button id="send">Send</button>
<script type="module">
import { bendsBackdrop, mountSendModes } from "/sendmode.js";
const group = document.getElementById("send-modes"), bends = bendsBackdrop(navigator);
group.classList.toggle("refract", bends);
for (const [mode, name] of [["ultra", "울트라 전송"], ["swarm", "스웜 전송"]]) group.querySelector('[data-mode="' + mode + '"] .txt span').textContent = name;
let draft = "글";
const api = mountSendModes(group, { conv: () => "main", draft: () => draft, blocked: () => false, load() {}, emptied() {}, send() {}, mac: true,
	commands: () => [{ source: "skill", name: "skill:ultrawork" }, { source: "skill", name: "skill:mass-ulw" }],
	lens: bends ? document.getElementById("send-lens-map") : null, input: document.getElementById("input"), sendButton: document.getElementById("send") });
api.render();
globalThis.show = (on) => { draft = on ? "글" : ""; api.render(); };
globalThis.ready = true;
</script></body></html>`;
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(req) {
	const path = new URL(req.url).pathname;
	if (path === "/") return new Response(pageHtml, { headers: { "content-type": "text/html; charset=utf-8" } });
	const file = resolve(root, `.${path}`);
	return file.startsWith(root + sep) ? new Response(Bun.file(file)) : new Response(null, { status: 404 });
}, error: () => new Response(null, { status: 404 }) });

const profile = mkdtempSync(join(tmpdir(), "zgw-send-glass-cpu-"));
Bun.spawnSync(["open", "-g", ...(mode === "window" ? [] : ["-j"]), "-n", "-a", "/Applications/Google Chrome.app", "--args", ...(mode === "window" ? [] : ["--headless=new"]),
	...(mode === "software" ? ["--disable-gpu"] : []), "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync", "--disable-background-networking",
	"--disable-component-update", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
	"--remote-debugging-port=0", `--user-data-dir=${profile}`, `--window-size=${WIDTH},${HEIGHT}`, "about:blank"], { env: process.env });
const alive = () => Bun.spawnSync(["pgrep", "-f", `user-data-dir=${profile}`], { env: process.env }).stdout.toString().trim();

type Cpu = { total: number; gpu: number; renderer: number; other: number; instructions: number };
// proc_pid_rusage (RUSAGE_INFO_V6), byte 248: the instructions of a process. They hardly follow the clock speed of the Mac; CPU time does.
const system = dlopen("libSystem.B.dylib", { proc_pid_rusage: { args: [FFIType.i32, FFIType.i32, FFIType.ptr], returns: FFIType.i32 } });
function instructionsOf(pid: number): number {
	const info = new BigUint64Array(80);
	return system.symbols.proc_pid_rusage(pid, 6, ptr(info)) === 0 ? Number(info[31]) : 0;
}
/** The CPU seconds and the instructions that this Chrome has used so far, the seconds also by kind of process. */
async function cpu(): Promise<Cpu> {
	const text = await new Response(Bun.spawn(["ps", "-axo", "pid=,time=,command="], { env: process.env, stdout: "pipe" }).stdout).text();
	const sum: Cpu = { total: 0, gpu: 0, renderer: 0, other: 0, instructions: 0 };
	for (const row of text.split("\n")) {
		if (!row.includes(`user-data-dir=${profile}`)) continue;
		const [pid, time] = row.trim().split(/\s+/);
		sum.instructions += instructionsOf(Number(pid));
		const seconds = time!.split(":").reduce((all, part) => all * 60 + Number(part), 0);
		sum.total += seconds;
		sum[row.includes("--type=gpu-process") ? "gpu" : row.includes("--type=renderer") ? "renderer" : "other"] += seconds;
	}
	return sum;
}

try {
	const portFile = join(profile, "DevToolsActivePort");
	for (let i = 0; i < 100 && !(await Bun.file(portFile).exists()); i++) await Bun.sleep(100);
	const [port, path] = (await Bun.file(portFile).text()).trim().split("\n");
	const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
	await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
	const waiting = new Map<number, { ok(value: any): void; fail(error: Error): void }>();
	socket.onmessage = (event) => {
		const message = JSON.parse(String(event.data));
		const wait = waiting.get(message.id);
		if (!wait) return;
		waiting.delete(message.id);
		if (message.error) wait.fail(new Error(message.error.message)); else wait.ok(message.result);
	};
	let id = 0;
	const call = (method: string, params: object = {}, sessionId?: string): Promise<any> =>
		new Promise((ok, fail) => { waiting.set(++id, { ok, fail }); socket.send(JSON.stringify({ id, method, params, sessionId })); });
	const { targetId } = (await call("Target.getTargets")).targetInfos.find((target: { type: string }) => target.type === "page");
	const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
	await call("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: HEIGHT, deviceScaleFactor: Number(density), mobile: false }, sessionId);
	await call("Page.navigate", { url: `http://127.0.0.1:${server.port}/` }, sessionId);
	const run = async (expression: string) => {
		const result = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
		if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
		return result.result.value;
	};
	for (let i = 0; i < 100 && !(await run("globalThis.ready === true")); i++) await Bun.sleep(100);
	const gpu = (await call("SystemInfo.getInfo")).gpu;
	/** Frames that the page gets in a second at rest, counted over two seconds outside the CPU measurement. */
	const frames = () => run("(async () => { let n = 0; const from = performance.now(); await new Promise((done) => { const tick = () => { n++; performance.now() - from < 2000 ? requestAnimationFrame(tick) : done(); }; requestAnimationFrame(tick); }); return Math.round(n / 2); })()");
	const page = await run(`(() => { return { visibility: document.visibilityState, size: [innerWidth, innerHeight, devicePixelRatio], open: document.getElementById("send-modes").classList.contains("open"), refract: document.getElementById("send-modes").classList.contains("refract") }; })()`);
	const running = () => run("document.getAnimations().filter((a) => a.playState === 'running').length");
	const measure = async () => {
		await Bun.sleep(3000);
		const from = await cpu(), at = performance.now();
		await Bun.sleep(SECONDS * 1000);
		const to = await cpu(), span = (performance.now() - at) / 1000;
		const percent = (kind: keyof Cpu) => Math.round((to[kind] - from[kind]) / span * 1000) / 10;
		return { total: percent("total"), gpu: percent("gpu"), renderer: percent("renderer"), other: percent("other"), millionInstructionsPerSecond: Math.round((to.instructions - from.instructions) / span / 1e5) / 10 };
	};
	const rounds: object[] = [];
	for (let round = 1; round <= ROUNDS; round++) {
		await run("show(true); for (const a of document.getAnimations()) a.play(); true");
		const shown = { state: "shown", running: 0, framesPerSecond: 0, cpuPercentOfOneCore: await measure() };
		shown.running = await running();
		shown.framesPerSecond = await frames();
		if (round === 1) writeFileSync(join(out, `${label}.png`), Buffer.from((await call("Page.captureScreenshot", { format: "png" }, sessionId)).data, "base64"));
		if (process.env.ONLY_SHOWN) {
			rounds.push(shown);
			console.log(`CPU ${label} round=${round} ${JSON.stringify(shown)}`);
			continue;
		}
		await run("for (const a of document.getAnimations()) a.pause(); true");
		const paused = { state: "shown, every animation paused", running: await running(), cpuPercentOfOneCore: await measure() };
		await run("show(false); true");
		const hidden = { state: "hidden", running: 0, cpuPercentOfOneCore: await measure() };
		hidden.running = await running();
		rounds.push(shown, paused, hidden);
		for (const row of [shown, paused, hidden]) console.log(`CPU ${label} round=${round} ${JSON.stringify(row)}`);
	}
	const report = { label, chrome: (await call("Browser.getVersion")).product, mode, pixelDensity: Number(density), mockup: Boolean(mockup), extraCss: process.env.EXTRA_CSS ?? null, load: (await new Response(Bun.spawn(["sysctl", "-n", "vm.loadavg"], { env: process.env, stdout: "pipe" }).stdout).text()).trim(), gpuCompositing: gpu.featureStatus?.gpu_compositing,
		rasterization: gpu.featureStatus?.rasterization, renderer: gpu.auxAttributes?.glRenderer, page, secondsPerMeasure: SECONDS, rounds };
	writeFileSync(join(out, `${label}.json`), `${JSON.stringify(report, null, 2)}\n`);
	console.log(`MEASURE_DONE ${JSON.stringify({ ...report, rounds: rounds.length })}`);
	socket.close();
} finally {
	Bun.spawnSync(["pkill", "-f", `user-data-dir=${profile}`], { env: process.env });
	for (let i = 0; i < 100 && alive(); i++) await Bun.sleep(100);
	if (alive()) console.log("MEASURE_LEFT_RUNNING", alive());
	await server.stop(true);
	rmSync(profile, { recursive: true, force: true });
	console.log("MEASURE_CLEANED");
}
