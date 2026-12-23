// Bug 716 with the real gateway and the real extension tool zgw_precomment, called when the gateway closes idle connections.
// Like a turn of main: the tool process first reads /api/profile (GET), then calls the tool while that connection is about to close.
// usage: TREE=<tree whose host/omo-bridge/task-control.ts is used> OUT=<file.json> bun test ./<this file> --timeout 600000
import { afterAll, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { connectInboxSocket, startInboxServer } from "../../../../../test/fixtures/inbox-server.ts";

const THIS = resolve(import.meta.dir, "../../../../..");
const tree = process.env.TREE ? resolve(process.env.TREE) : THIS;
const ROUNDS = Number(process.env.ROUNDS ?? 10), CALLS = 50, TICK = 4_000;
const out: Record<string, unknown> = {};
afterAll(() => writeFileSync(process.env.OUT!, `${JSON.stringify(out, null, 1)}\n`));
interface Tool { name: string; execute(id: string, params: object, signal: undefined, update: undefined, ctx: object): Promise<{ details: unknown }> }

/** When the gateway closes a connection that was used just now. */
async function closing(port: number): Promise<number> {
	const closed = Promise.withResolvers<number>();
	await Bun.connect({ hostname: "127.0.0.1", port, socket: {
		open(socket) { socket.write(`GET /api/profile HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n\r\n`); }, data() {}, close() { closed.resolve(performance.now()); } } });
	return closed.promise;
}

test("tool calls sent when the gateway closes idle connections", async () => {
	const server = await startInboxServer();
	const web = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
	const saved = { url: process.env.ZGW_WORK_URL, token: process.env.ZGW_OMO_TOKEN_FILE };
	try {
		web.socket.send(JSON.stringify({ type: "hello", data: { client: "lost-tool-calls", version: "1" } }));
		process.env.ZGW_WORK_URL = server.webUrl;
		process.env.ZGW_OMO_TOKEN_FILE = join(server.harness.home, "secrets", "omo-ws-token");
		const { default: taskControl } = await import(join(tree, "host/omo-bridge/task-control.ts")) as { default: (pi: never) => void };
		const registered: Tool[] = [];
		taskControl({ sessionKind: "interactive", sessionContext: { zgw_role: "main", zgw_conv: "main" }, rpc: { handle() {}, emit() {} },
			events: { on() { return () => {}; } }, on() {}, registerTool(tool: Tool) { registered.push(tool); }, appendEntry() {} } as never);
		const tool = registered.find((entry) => entry.name === "zgw_precomment")!;
		const ctx = { sessionManager: { getSessionFile: () => server.mainPath } };
		const port = Number(new URL(server.webUrl).port);
		// Bun looks for idle connections every 4 s. Each round measures that moment again, because it moves by a few ms every time.
		const first = await closing(port), second = await closing(port), ticks = Math.round((second - first) / TICK);
		const results: Record<string, number> = {}, sent: string[] = [], missedBy: number[] = [];
		let sweep = second;
		for (let round = 0; round < ROUNDS; round++) {
			const before = closing(port);
			await Bun.sleep(sweep + TICK + 50 - performance.now());
			await Promise.all(Array.from({ length: CALLS }, async () => (await fetch(`${server.webUrl}/api/profile`)).text()));
			const target = closing(port), last = await before, aim = last + (last - sweep) / ticks;
			await Bun.sleep(Math.max(0, aim - performance.now() - 40));
			const calls: Promise<void>[] = [];
			for (let i = 0; i < CALLS; i++) {
				while (performance.now() < aim - 6 + i * 0.25);
				const text = `precomment ${round}-${i}`;
				sent.push(text);
				calls.push(tool.execute(`call-${round}-${i}`, { text }, undefined, undefined, ctx).then(({ details }) => {
					const answer = details as { recorded?: boolean; error?: string };
					const key = answer.error ? answer.error.replace(/:\d+/g, ":<port>").slice(0, 100) : `recorded ${answer.recorded}`;
					results[key] = (results[key] ?? 0) + 1;
				}));
			}
			await Promise.all(calls);
			sweep = await target;
			missedBy.push(Math.round((sweep - aim) * 10) / 10);
		}
		await Bun.sleep(1_000);
		const seen = JSON.stringify(web.events);
		const arrivals = sent.map((text) => seen.split(`"${text}"`).length - 1);
		Object.assign(out, { tree: process.env.TREE ? "given tree" : "this tree", connectionLifeMs: Math.round(second - first), closedMsAfterAim: missedBy, sent: sent.length, results,
			shownToTheOwner: arrivals.filter((count) => count > 0).length, neverShown: arrivals.filter((count) => count === 0).length });
		console.log("OUT", JSON.stringify(out));
	} finally {
		for (const [key, value] of [["ZGW_WORK_URL", saved.url], ["ZGW_OMO_TOKEN_FILE", saved.token]] as const) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
		await web.close();
		await server.stop();
	}
	if (!process.env.TREE) expect(out).toMatchObject({ neverShown: 0 });
}, 600_000);
