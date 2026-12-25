// Bug 716: 250 POSTs aimed at the moment the server closes idle connections (idleTimeout 1 s), as in bug456-207df211/repro/client4.ts.
// usage: bun race.ts <tree>   The POSTs go through maintenanceRequest() of that source tree, a real caller.
import { join, resolve } from "node:path";

const { maintenanceRequest } = await import(join(resolve(process.argv[2]!), "src/maintenance.ts")) as typeof import("../../../../../src/maintenance.ts");
const child = Bun.spawn([process.execPath, join(import.meta.dir, "race-server.ts")], { stdout: "pipe", stderr: "inherit" });
const lines = child.stdout.pipeThrough(new TextDecoderStream()).getReader();
let output = "";
while (!output.includes("\n")) { const next = await lines.read(); if (next.done) throw new Error("server ended"); output += next.value; }
const base = `http://127.0.0.1:${JSON.parse(output.slice(0, output.indexOf("\n"))).port}`;

/** When the server closes an idle connection; Bun checks every 4 s, so the next closing moment is 4 s later. */
async function closingMoment(): Promise<number> {
	const closed = Promise.withResolvers<number>();
	await Bun.connect({ hostname: "127.0.0.1", port: Number(new URL(base).port), socket: {
		open(socket) { socket.write("GET / HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"); }, data() {}, close() { closed.resolve(performance.now()); } } });
	return closed.promise;
}

const results: Record<string, number> = {};
try {
	for (let round = 0; round < 5; round++) {
		const tick = await closingMoment();
		await Promise.all(Array.from({ length: 50 }, async () => (await fetch(`${base}/?wait=100`)).text()));
		const aim = tick + 4000;
		await Bun.sleep(Math.max(0, aim - performance.now() - 30));
		const sent: Promise<void>[] = [];
		for (let i = 0; i < 50; i++) {
			while (performance.now() < aim - 5 + i * 0.25);
			sent.push(maintenanceRequest(base, "token", { id: `r${round}-${i}` }).then(() => "ok", (error) => String(error.code ?? error.name))
				.then((result) => { results[result] = (results[result] ?? 0) + 1; }));
		}
		await Promise.all(sent);
	}
	const arrived = await (await fetch(`${base}/arrived`, { keepalive: false })).json() as { total: number; distinct: number };
	console.log(JSON.stringify({ sent: 250, results, neverArrived: 250 - arrived.distinct, arrivedTwice: arrived.total - arrived.distinct }));
} finally {
	child.kill();
	await child.exited;
}
