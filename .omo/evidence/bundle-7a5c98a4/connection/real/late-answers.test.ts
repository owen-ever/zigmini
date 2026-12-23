// Bug 456 with the real gateway, bridge and engine: the engine's get_commands answer is late. Taken over from work 207df211.
// usage: GATEWAY=<src/main.ts of a tree> OUT=<file.json> bun test ./<this file> --timeout 300000   (GATEWAY unset: this tree)
import { afterAll, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { startInboxServer } from "../../../../../test/fixtures/inbox-server.ts";

const fixed = !process.env.GATEWAY;
const rows: Record<string, unknown>[] = [];
afterAll(() => writeFileSync(process.env.OUT!, `${JSON.stringify(rows, null, 1)}\n`));

/** One GET on a connection of its own that then stays silent: when its answer came, and how long after that the gateway closed it. */
async function silent(port: number, path: string): Promise<{ status: string; answerMs: number | null; closedAfterAnswerMs: number }> {
	const closed = Promise.withResolvers<void>(), started = performance.now();
	let text = "", answered: number | null = null;
	await Bun.connect({ hostname: "127.0.0.1", port, socket: {
		open(socket) { socket.write(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n\r\n`); },
		data(_socket, chunk) { answered ??= performance.now(); text += chunk.toString(); },
		close() { closed.resolve(); }, error() { closed.resolve(); },
	} });
	await closed.promise;
	const end = performance.now();
	return { status: text.split("\r\n")[0] ?? "", answerMs: answered === null ? null : Math.round(answered - started), closedAfterAnswerMs: Math.round(end - (answered ?? started)) };
}

test("a late answer is not cut, and the connection closes as idle after it", async () => {
	const server = await startInboxServer({ rpcFaults: true, ...(fixed ? {} : { gatewayEntry: () => process.env.GATEWAY! }) });
	try {
		for (const delayMs of [5_000, 14_000]) {
			const fault = server.faults.add({ type: "get_commands", action: "delay", delayMs, limit: 1 });
			let result = "ok";
			try { await server.restart(); } catch (error) { result = String((error as { code?: string }).code ?? (error as Error).message).slice(0, 80); }
			rows.push({ check: "first request of a test gateway", delayMs, result, msAfterCommand: fault.frames[0] ? Date.now() - fault.frames[0].at : null });
			console.log("ROW", JSON.stringify(rows.at(-1)));
			fault.release();
		}
		if (rows.at(-1)?.result !== "ok") await server.restart();
		const port = Number(new URL(server.webUrl).port);
		for (const delayMs of [0, 14_000]) {
			const fault = delayMs ? server.faults.add({ type: "get_commands", action: "delay", delayMs, limit: 1 }) : null;
			rows.push({ check: "a silent connection after its answer", delayMs, ...await silent(port, "/api/commands?conv=main") });
			console.log("ROW", JSON.stringify(rows.at(-1)));
			fault?.release();
		}
	} finally { await server.stop(); }
	if (!fixed) return;
	expect(rows.slice(0, 2).map((row) => row.result)).toEqual(["ok", "ok"]);
	for (const row of rows.slice(2)) {
		expect(row.status).toBe("HTTP/1.1 200 OK");
		// 10 s, checked by Bun every 4 s.
		expect(row.closedAfterAnswerMs as number).toBeGreaterThan(5_000);
		expect(row.closedAfterAnswerMs as number).toBeLessThan(14_000);
	}
}, 300_000);
