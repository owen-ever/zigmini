// Work 52664c6d: what the whole web page costs, the page before the renewal against the new one, liquid and low-spec.
//   bun measure.ts <old copy> <new copy> <output file> [states] [rounds]
// A copy is a folder with web/ and test/preview/ (git archive of the commit, with this branch's preview server). Each page is served
// by test/preview/pages-server.ts with the same invented data, and opened in one owned headless Chrome with a temporary profile.
// The pages take turns in every round, so a change of the Mac's load meets all of them. What is compared is the number of
// instructions, because CPU time follows the clock speed; the way to read them is .omo/evidence/send-glass-270511de/cpu/measure.ts.
// Chrome starts through LaunchServices: a child of this shell inherits timers that macOS delays, and the page then gets fewer frames.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { KEEP_SOCKET, pagesOf, pairOf, serve, STATES, used } from "./parts.ts";
import { Busy, calm, GAVE_WAY, watchOthers } from "./quiet.ts";

const [oldCopy, newCopy, out, only, roundsArg] = process.argv.slice(2);
if (!oldCopy || !newCopy || !out) throw new Error("usage: bun measure.ts <old copy> <new copy> <output file> [states] [rounds]");
const SECONDS = 6, SETTLE = 2500, ROUNDS = Number(roundsArg ?? 3);

const states = Object.entries(STATES).filter(([name]) => !only || only.split(",").includes(name));

const servers = await serve([oldCopy, newCopy]);
/** VARIANTS=<module>: ways to draw the logo, as scripts for the new dark page, in place of the four pages. */
const PAGES: readonly { readonly page: string; readonly port: number; readonly query: string; readonly js?: string }[] = process.env.VARIANTS
	? ((await import(process.env.VARIANTS)).default as { name: string; js: string }[]).map(({ name, js }) => ({ page: name, port: servers[1]!.port, query: "&theme=dark", js }))
	: (process.env.PAIR ? pairOf : pagesOf)(servers[0]!.port, servers[1]!.port).filter(({ page }) => !process.env.PAIR || process.env.PAIR === "1" || page.endsWith(process.env.PAIR));

const profile = mkdtempSync(join(tmpdir(), "zgw-ui-renewal-cpu-"));
Bun.spawnSync(["open", "-g", "-j", "-n", "-a", "/Applications/Google Chrome.app", "--args", "--headless=new", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
	"--disable-background-networking", "--disable-component-update", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
	"--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1440,900", "about:blank"], { env: process.env });
const own = (_pid: number, command: string) => command.includes(`user-data-dir=${profile}`);
const alive = () => Bun.spawnSync(["pgrep", "-f", `user-data-dir=${profile}`], { env: process.env }).stdout.toString().trim();

/** The busy and the whole time of all cores up to now: how loaded the Mac was while a page was measured. */
const mac = () => cpus().reduce(([busy, all], { times }) => { const sum = times.user + times.nice + times.sys + times.irq + times.idle; return [busy + sum - times.idle, all + sum] as [number, number]; }, [0, 0] as [number, number]);
const rows: { round: number; page: string; state: string; cpuPercent: number; millionInstructions: number; megabytes: number; frames: number; moving: number; logo: number; macPercent: number }[] = [];
/** What an earlier run measured before it gave way to other heavy commands. This one goes on after it. */
const kept = `${out}.part`;
if (existsSync(kept)) rows.push(...JSON.parse(readFileSync(kept, "utf8")));
/** Chrome and the servers outlive this process, so a run that is stopped halfway closes them as well. */
async function clean(): Promise<void> {
	Bun.spawnSync(["pkill", "-f", `user-data-dir=${profile}`], { env: process.env });
	for (let i = 0; i < 100 && alive(); i++) await Bun.sleep(100);
	if (alive()) console.log("MEASURE_LEFT_RUNNING", alive());
	for (const { server } of servers) server.kill();
	rmSync(profile, { recursive: true, force: true });
	console.log("MEASURE_CLEANED");
}
for (const [signal, code] of [["SIGTERM", 143], ["SIGINT", 130], ["SIGHUP", 129]] as const) process.on(signal, () => { void clean().then(() => process.exit(code)); });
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
	for (let round = 1; round <= ROUNDS; round++) for (const [state, { query, js, pages }] of states) for (const { page, port: at, query: look, js: variant } of PAGES.filter((one) => pages === undefined || pages.includes(one.page))) {
		if (rows.some((row) => row.round === round && row.state === state && row.page === page)) continue;
		for (;;) {
		await calm();
		// One page at a time: a new target for each, closed afterwards, so no page pays for the one before it.
		const { targetId } = await call("Target.createTarget", { url: "about:blank" });
		const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
		const run = async (expression: string) => {
			const result = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
			if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
			return result.result.value;
		};
		await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
		await call("Page.enable", {}, sessionId);
		await call("Page.addScriptToEvaluateOnNewDocument", { source: KEEP_SOCKET }, sessionId);
		await call("Page.navigate", { url: `http://127.0.0.1:${at}/?lang=en&decisions=0&${query}${look}` }, sessionId);
		for (let i = 0; i < 100 && !(await run("document.querySelectorAll('.msg').length > 3")); i++) await Bun.sleep(100);
		await Bun.sleep(3000);
		if (variant) await run(variant + "; true");
		if (js) await run(js + "; true");
		await Bun.sleep(SETTLE);
		const watch = watchOthers();
		const macFrom = mac(), from = await used(own), start = performance.now();
		await Bun.sleep(SECONDS * 1000);
		const to = await used(own), span = (performance.now() - start) / 1000, macTo = mac();
		const met = watch.stop();
		// How often the drawing of the logo changes in a second: a state in which the logo should move and does not is no measurement.
		const logo = await run("(async () => { const svg = document.querySelector('.logo svg'); if (!svg) return 0; let n = 0, asked = false; const seen = new MutationObserver(() => { if (!asked) { asked = true; n++; requestAnimationFrame(() => { asked = false; }); } }); seen.observe(svg, { attributes: true, childList: true, subtree: true }); await new Promise((ok) => setTimeout(ok, 1000)); seen.disconnect(); return n; })()");
		const frames = await run("(async () => { let n = 0; const from = performance.now(); await new Promise((done) => { const tick = () => { n++; performance.now() - from < 1000 ? requestAnimationFrame(tick) : done(); }; requestAnimationFrame(tick); }); return n; })()");
		const moving = await run("document.getAnimations().filter((a) => a.playState === 'running').length");
		if (round === 1 && process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `${page} ${state}.png`.replace(/[ ,]+/g, "-")), Buffer.from((await call("Page.captureScreenshot", { format: "png" }, sessionId)).data, "base64"));
		const row = { round, page, state, cpuPercent: Math.round((to.seconds - from.seconds) / span * 1000) / 10, millionInstructions: Math.round((to.instructions - from.instructions) / span / 1e5) / 10, megabytes: Math.round(to.bytes / 1e6), frames, moving, logo, macPercent: Math.round((macTo[0] - macFrom[0]) / (macTo[1] - macFrom[1]) * 100) };
		await call("Target.closeTarget", { targetId });
		if (met.length > 0) {
			console.log(`DROPPED ${JSON.stringify({ round, page, state, met })}`);
			continue;
		}
		rows.push(row);
		writeFileSync(kept, JSON.stringify(rows));
		console.log(`CPU ${JSON.stringify(row)}`);
		break;
		}
	}
	const middle = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!;
	const table = states.flatMap(([state, { pages }]) => PAGES.filter((one) => pages === undefined || pages.includes(one.page)).map(({ page }) => {
		const own = rows.filter((row) => row.state === state && row.page === page), of = (key: "cpuPercent" | "millionInstructions" | "megabytes") => own.map((row) => row[key]);
		return { state, page, cpuPercent: middle(of("cpuPercent")), millionInstructions: middle(of("millionInstructions")), range: [Math.min(...of("millionInstructions")), Math.max(...of("millionInstructions"))], megabytes: middle(of("megabytes")), moving: own[0]!.moving, macPercent: own.map((row) => row.macPercent) };
	}));
	writeFileSync(out, `${JSON.stringify({ chrome: (await call("Browser.getVersion")).product, seconds: SECONDS, rounds: ROUNDS, load: (await new Response(Bun.spawn(["sysctl", "-n", "vm.loadavg"], { env: process.env, stdout: "pipe" }).stdout).text()).trim(), table, rows }, null, 2)}\n`);
	for (const row of table) console.log(`TABLE ${JSON.stringify(row)}`);
	rmSync(kept, { force: true });
	console.log("MEASURE_DONE");
	socket.close();
} catch (error) {
	if (!(error instanceof Busy)) throw error;
	console.log(`GAVE_WAY after ${rows.length} rows: ${error.message}`);
	process.exitCode = GAVE_WAY;
} finally {
	await clean();
}
