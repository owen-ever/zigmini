// Work 52664c6d: what the whole web page costs, the page before the renewal against the new one, liquid and low-spec.
//   bun measure.ts <old copy> <new copy> <output file> [states] [rounds]
// A copy is a folder with web/ and test/preview/ (git archive of the commit, with this branch's preview server). Each page is served
// by test/preview/pages-server.ts with the same invented data, and opened in one owned headless Chrome with a temporary profile.
// The pages take turns in every round, so a change of the Mac's load meets all of them. What is compared is the number of
// instructions, because CPU time follows the clock speed; the way to read them is .omo/evidence/send-glass-270511de/cpu/measure.ts.
// Chrome starts through LaunchServices: a child of this shell inherits timers that macOS delays, and the page then gets fewer frames.
import { dlopen, FFIType, ptr } from "bun:ffi";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [oldCopy, newCopy, out, only, roundsArg] = process.argv.slice(2);
if (!oldCopy || !newCopy || !out) throw new Error("usage: bun measure.ts <old copy> <new copy> <output file> [states] [rounds]");
const SECONDS = 6, SETTLE = 2500, ROUNDS = Number(roundsArg ?? 3);

const TYPE = `(() => { const i = document.getElementById("input"); i.value = "Put the check results in a table."; i.focus(); i.dispatchEvent(new Event("input")); })()`;
const COVER = `(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); })()`;
const SCROLL = `(() => { const m = document.getElementById("messages"); const row = [...m.querySelectorAll(".msg")]; for (let i = 0; i < 12; i++) for (const el of row) { const copy = el.cloneNode(true); copy.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id")); m.prepend(copy); } let at = 0, way = 1; const step = () => { at += 9 * way; if (at > m.scrollHeight - m.clientHeight || at < 0) way = -way; m.scrollTop = at; requestAnimationFrame(step); }; step(); })()`;
const HOLD = `(() => { for (const a of document.getAnimations()) if (a.effect.target.closest?.(".logo")) a.cancel(); })()`;
const STATES: Record<string, { readonly query: string; readonly js?: string }> = {
	idle: { query: "work=empty" }, "idle without the logo": { query: "work=empty", js: HOLD }, covered: { query: "work=empty", js: COVER },
	typing: { query: "work=empty", js: TYPE }, "works move": { query: "work=normal" }, scrolling: { query: "work=empty", js: SCROLL },
};
const states = Object.entries(STATES).filter(([name]) => !only || only.split(",").includes(name));

const servers = await Promise.all([oldCopy, newCopy].map(async (copy) => {
	const port = await freePort();
	const server = Bun.spawn(["bun", join(copy, "test/preview/pages-server.ts"), String(port)], { env: process.env, stdout: "pipe", stderr: "inherit" });
	await server.stdout.getReader().read();
	return { server, port };
}));
async function freePort(): Promise<number> {
	const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	const { port } = probe;
	await probe.stop(true);
	return port!;
}
const PAGES = [
	{ page: "before", port: servers[0]!.port, query: "" }, { page: "new", port: servers[1]!.port, query: "&theme=dark" }, { page: "new, light", port: servers[1]!.port, query: "&theme=light" }, { page: "new, low-spec", port: servers[1]!.port, query: "&theme=dark&lite=1" },
];

const profile = mkdtempSync(join(tmpdir(), "zgw-ui-renewal-cpu-"));
Bun.spawnSync(["open", "-g", "-j", "-n", "-a", "/Applications/Google Chrome.app", "--args", "--headless=new", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
	"--disable-background-networking", "--disable-component-update", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
	"--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1440,900", "about:blank"], { env: process.env });
const alive = () => Bun.spawnSync(["pgrep", "-f", `user-data-dir=${profile}`], { env: process.env }).stdout.toString().trim();

// proc_pid_rusage (RUSAGE_INFO_V6): number 31 is the instructions of a process, number 9 its memory footprint.
const system = dlopen("libSystem.B.dylib", { proc_pid_rusage: { args: [FFIType.i32, FFIType.i32, FFIType.ptr], returns: FFIType.i32 } });
interface Used { readonly seconds: number; readonly instructions: number; readonly bytes: number }
async function used(): Promise<Used> {
	const text = await new Response(Bun.spawn(["ps", "-axo", "pid=,time=,command="], { env: process.env, stdout: "pipe" }).stdout).text();
	let seconds = 0, instructions = 0, bytes = 0;
	for (const row of text.split("\n")) {
		if (!row.includes(`user-data-dir=${profile}`)) continue;
		const [pid, time] = row.trim().split(/\s+/);
		const info = new BigUint64Array(80);
		if (system.symbols.proc_pid_rusage(Number(pid), 6, ptr(info)) === 0) { instructions += Number(info[31]); bytes += Number(info[9]); }
		seconds += time!.split(":").reduce((all, part) => all * 60 + Number(part), 0);
	}
	return { seconds, instructions, bytes };
}

const rows: { round: number; page: string; state: string; cpuPercent: number; millionInstructions: number; megabytes: number; frames: number; moving: number }[] = [];
try {
	const portFile = join(profile, "DevToolsActivePort");
	for (let i = 0; i < 100 && !(await Bun.file(portFile).exists()); i++) await Bun.sleep(100);
	const [port, path] = (await Bun.file(portFile).text()).trim().split("\n");
	const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
	await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
	const waiting = new Map<number, { ok(value: any): void; fail(error: Error): void }>();
	socket.onmessage = (event) => {
		const message = JSON.parse(String(event.data)), wait = waiting.get(message.id);
		if (!wait) return;
		waiting.delete(message.id);
		if (message.error) wait.fail(new Error(message.error.message)); else wait.ok(message.result);
	};
	let id = 0;
	const call = (method: string, params: object = {}, sessionId?: string): Promise<any> => new Promise((ok, fail) => { waiting.set(++id, { ok, fail }); socket.send(JSON.stringify({ id, method, params, sessionId })); });
	for (let round = 1; round <= ROUNDS; round++) for (const [state, { query, js }] of states) for (const { page, port: at, query: look } of PAGES) {
		// One page at a time: a new target for each, closed afterwards, so no page pays for the one before it.
		const { targetId } = await call("Target.createTarget", { url: "about:blank" });
		const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
		const run = async (expression: string) => {
			const result = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
			if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
			return result.result.value;
		};
		await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
		await call("Page.navigate", { url: `http://127.0.0.1:${at}/?lang=en&decisions=0&${query}${look}` }, sessionId);
		for (let i = 0; i < 100 && !(await run("document.querySelectorAll('.msg').length > 3")); i++) await Bun.sleep(100);
		await Bun.sleep(3000);
		if (js) await run(js + "; true");
		await Bun.sleep(SETTLE);
		const from = await used(), start = performance.now();
		await Bun.sleep(SECONDS * 1000);
		const to = await used(), span = (performance.now() - start) / 1000;
		const frames = await run("(async () => { let n = 0; const from = performance.now(); await new Promise((done) => { const tick = () => { n++; performance.now() - from < 1000 ? requestAnimationFrame(tick) : done(); }; requestAnimationFrame(tick); }); return n; })()");
		const moving = await run("document.getAnimations().filter((a) => a.playState === 'running').length");
		if (round === 1 && process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `${page} ${state}.png`.replace(/[ ,]+/g, "-")), Buffer.from((await call("Page.captureScreenshot", { format: "png" }, sessionId)).data, "base64"));
		const row = { round, page, state, cpuPercent: Math.round((to.seconds - from.seconds) / span * 1000) / 10, millionInstructions: Math.round((to.instructions - from.instructions) / span / 1e5) / 10, megabytes: Math.round(to.bytes / 1e6), frames, moving };
		rows.push(row);
		console.log(`CPU ${JSON.stringify(row)}`);
		await call("Target.closeTarget", { targetId });
	}
	const middle = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!;
	const table = states.flatMap(([state]) => PAGES.map(({ page }) => {
		const own = rows.filter((row) => row.state === state && row.page === page), of = (key: "cpuPercent" | "millionInstructions" | "megabytes") => own.map((row) => row[key]);
		return { state, page, cpuPercent: middle(of("cpuPercent")), millionInstructions: middle(of("millionInstructions")), range: [Math.min(...of("millionInstructions")), Math.max(...of("millionInstructions"))], megabytes: middle(of("megabytes")), moving: own[0]!.moving };
	}));
	writeFileSync(out, `${JSON.stringify({ chrome: (await call("Browser.getVersion")).product, seconds: SECONDS, rounds: ROUNDS, load: (await new Response(Bun.spawn(["sysctl", "-n", "vm.loadavg"], { env: process.env, stdout: "pipe" }).stdout).text()).trim(), table, rows }, null, 2)}\n`);
	for (const row of table) console.log(`TABLE ${JSON.stringify(row)}`);
	console.log("MEASURE_DONE");
	socket.close();
} finally {
	Bun.spawnSync(["pkill", "-f", `user-data-dir=${profile}`], { env: process.env });
	for (let i = 0; i < 100 && alive(); i++) await Bun.sleep(100);
	if (alive()) console.log("MEASURE_LEFT_RUNNING", alive());
	for (const { server } of servers) server.kill();
	rmSync(profile, { recursive: true, force: true });
	console.log("MEASURE_CLEANED");
}
