// Bug 456 with the real gateway, bridge and engine: the engine's get_commands answer is late while a test gateway starts.
// Never commit this copy. Run from the repository: ZGW_REPRO_REPO=<repository> bun test <this file>
import { expect, test } from "bun:test";
import { join } from "node:path";
const { startInboxServer } = await import(join(process.env.ZGW_REPRO_REPO!, "test/fixtures/inbox-server.ts"));

test("a late get_commands answer cuts the first request of a test gateway, and only with the default idle limit", async () => {
	let entry = join(process.env.ZGW_REPRO_REPO!, "src/main.ts");
	const server = await startInboxServer({ rpcFaults: true, gatewayEntry: () => entry });
	const rows: Record<string, unknown>[] = [];
	const attempt = async (label: string, delayMs: number) => {
		const fault = server.faults.add({ type: "get_commands", action: "delay", delayMs, limit: 1 });
		let row: Record<string, unknown>;
		try { await server.restart(); row = { result: "ok" }; }
		catch (error) {
			const e = error as Error & { code?: string; path?: string };
			row = { result: e.code ?? e.name, message: e.message.slice(0, 52), request: e.path?.replace(/:\d+/, ":<port>"), line: /inbox-server\.ts:\d+/.exec(e.stack ?? "")?.[0] };
		}
		row = { label, delayMs, ...row, msAfterCommand: fault.frames[0] ? Date.now() - fault.frames[0].at : null };
		fault.release(); rows.push(row); console.log("ROW " + JSON.stringify(row));
	};
	try {
		await attempt("default limit, 5 s late", 5_000);
		await attempt("default limit, 14 s late", 14_000);
		entry = join(import.meta.dir, "serve-idle-60.ts");
		await attempt("limit of 60 s, 14 s late", 14_000);
	} finally { await server.stop(); }
	console.log("BUN_WARNING " + server.log().includes("timed out a request after"));
	expect(rows.map((row) => row.result)).toEqual(["ok", "ECONNRESET", "ok"]);
}, 240_000);
