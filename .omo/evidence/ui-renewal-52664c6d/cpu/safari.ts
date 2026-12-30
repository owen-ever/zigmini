// Work 52664c6d: the same comparison as measure.ts in Safari, and what the page looks like there.
//   bun safari.ts <old copy> <new copy> <output folder> [states] [rounds]
// safaridriver opens an automation window: it has none of the user's tabs, cookies or logins, and it is gone when the session ends.
// It needs Safari's own setting "Allow remote automation". When that is off, this script says so and changes nothing.
// Safari must not be running: the web processes are told apart by their pids, those that were not there before the session.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { freePort, pagesOf, serve, STATES, used } from "./parts.ts";

const [oldCopy, newCopy, out, only, roundsArg] = process.argv.slice(2);
if (!oldCopy || !newCopy || !out) throw new Error("usage: bun safari.ts <old copy> <new copy> <output folder> [states] [rounds]");
const SECONDS = 6, SETTLE = 2500, ROUNDS = Number(roundsArg ?? 3);
// A state of some pages only needs the socket of the page, which Safari gives to nobody.
const states = Object.entries(STATES).filter(([name, { pages }]) => pages === undefined && (!only || only.split(",").includes(name)));
const webProcesses = async () => new Set((await new Response(Bun.spawn(["pgrep", "-f", "com.apple.WebKit|Safari.app"], { env: process.env, stdout: "pipe" }).stdout).text()).trim().split("\n").filter(Boolean).map(Number));

if (Bun.spawnSync(["pgrep", "-x", "Safari"], { env: process.env }).stdout.toString().trim()) {
	console.log("SAFARI_IN_USE: the user has Safari open, nothing was measured");
	process.exit(3);
}
const before = await webProcesses();
const servers = await serve([oldCopy, newCopy]);
const port = await freePort();
const driver = Bun.spawn(["/System/Cryptexes/App/usr/bin/safaridriver", "-p", String(port)], { env: process.env, stdout: "ignore", stderr: "ignore" });
const call = async (method: string, path: string, body?: object) => {
	const answer = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) });
	const { value } = await answer.json() as { value: any };
	if (!answer.ok) throw new Error(`${value.error}: ${value.message}`);
	return value;
};
let session = "";
try {
	for (let i = 0; i < 50; i++) if (await fetch(`http://127.0.0.1:${port}/status`).then(() => true, () => false)) break; else await Bun.sleep(100);
	try {
		session = `/session/${(await call("POST", "/session", { capabilities: { alwaysMatch: { browserName: "safari" } } })).sessionId}`;
	} catch (error) {
		console.log(`SAFARI_REFUSED: ${error instanceof Error ? error.message : error}`);
		process.exitCode = 4;
	}
	if (session) {
		mkdirSync(out, { recursive: true });
		await call("POST", `${session}/window/rect`, { x: 0, y: 30, width: 1440, height: 980 });
		const run = (script: string) => call("POST", `${session}/execute/sync`, { script, args: [] });
		const rows: { round: number; state: string; page: string; cpuPercent: number; millionInstructions: number; megabytes: number; hidden: boolean }[] = [];
		for (let round = 1; round <= ROUNDS; round++) for (const [state, { query, js }] of states) for (const { page, port: at, query: look } of pagesOf(servers[0]!.port, servers[1]!.port)) {
			await call("POST", `${session}/url`, { url: `http://127.0.0.1:${at}/?lang=en&decisions=0&${query}${look}` });
			await Bun.sleep(3000);
			if (js) await run(js);
			await Bun.sleep(SETTLE);
			const own = (await webProcesses()).difference(before);
			const from = await used((pid) => own.has(pid)), start = performance.now();
			await Bun.sleep(SECONDS * 1000);
			const to = await used((pid) => own.has(pid)), span = (performance.now() - start) / 1000;
			const row = { round, state, page, cpuPercent: Math.round((to.seconds - from.seconds) / span * 1000) / 10, millionInstructions: Math.round((to.instructions - from.instructions) / span / 1e5) / 10, megabytes: Math.round(to.bytes / 1e6), hidden: await run("return document.hidden") };
			rows.push(row);
			console.log(`CPU ${JSON.stringify(row)}`);
			if (round === 1) writeFileSync(join(out, `${page} ${state}.png`.replace(/[ ,]+/g, "-")), Buffer.from(await call("GET", `${session}/screenshot`), "base64"));
		}
		writeFileSync(join(out, "safari.json"), `${JSON.stringify({ seconds: SECONDS, rounds: ROUNDS, rows }, null, 2)}\n`);
		console.log("MEASURE_DONE");
	}
} finally {
	if (session) await call("DELETE", session).catch((error) => console.log(`SESSION_NOT_CLOSED ${error}`));
	driver.kill();
	await driver.exited;
	for (const { server } of servers) server.kill();
	console.log("MEASURE_CLEANED");
}
