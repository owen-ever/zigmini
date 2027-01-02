import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Envelope } from "../../src/protocol.ts";
import { startSessionRpc } from "../fixtures/agent-session.ts";
import { connectSocket, freePort, type GatewayProcess, type SocketClient, startQuestionGateway, stopQuestionGateway } from "./question-notifications.harness.ts";

// Bug 880 on a real gateway process and real web sockets, with a scripted engine: a screen that connects, or comes back, in the middle
// of an answer has the same text as the one that was there all the time.

interface Page { readonly mode: string; readonly live?: { readonly itemId: string; readonly text: string } }

/** The texts being written that a screen has after these frames, by item, as the page and the app build them. */
function shown(frames: readonly Envelope[], conv: string, before: Readonly<Record<string, string>> = {}): Record<string, string> {
	const texts = { ...before };
	for (const { type, data } of frames.filter((frame) => frame.conv === conv)) {
		const { itemId, delta } = data as { itemId: string; delta: string };
		const { live } = data as Page;
		if (type === "message.delta") texts[itemId] = (texts[itemId] ?? "") + delta;
		else if (type === "message.final") delete texts[itemId];
		else if (type === "history" && live) texts[live.itemId] = live.text;
	}
	return texts;
}

test("a screen that connects or comes back in the middle of an answer, main's or an agent's, has all of it", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-live-answer-")));
	const port = freePort(), lanPort = freePort();
	const rpc = startSessionRpc();
	const clients: SocketClient[] = [];
	let gateway: GatewayProcess | null = null;
	const connect = async () => {
		const client = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		clients.push(client);
		return client;
	};
	const hello = (client: SocketClient) => {
		client.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "test" } }));
		return client.wait("snapshot", (event) => event.type === "state.snapshot");
	};
	const history = async (client: SocketClient, conv: string, query: Record<string, number> = {}): Promise<Page> => {
		const from = client.events.length;
		client.socket.send(JSON.stringify({ type: "history.get", conv, ...query }));
		return (await client.wait("history", (event) => event.type === "history", from)).data as Page;
	};
	const isDelta = (text: string) => (event: Envelope) => event.type === "message.delta" && (event.data as { delta: string }).delta === text;
	try {
		gateway = await startQuestionGateway(root, port, lanPort, rpc.url, { agentsOpen: true });
		const first = await connect();
		await hello(first);
		await first.wait("engine ready", (event) => (event.data as { omo?: string; status?: string }).omo === "ready" || (event.type === "omo.status" && (event.data as { status: string }).status === "ready"));
		/** The engine writes one piece, and the first screen has it. */
		const write = async (conv: string, delta: string) => {
			rpc.emit({ type: "message_update", sessionId: `rpc-${conv}`, assistantMessageEvent: { type: "text_delta", delta } });
			await first.wait(`piece ${delta}`, isDelta(delta));
		};
		let prompts = 0;
		const begin = async (conv: string) => {
			first.socket.send(JSON.stringify({ type: "input.text", conv, data: { text: "question" } }));
			await rpc.wait("prompt", ++prompts);
			rpc.emit({ type: "agent_start", sessionId: `rpc-${conv}` });
			rpc.emit({ type: "message_start", sessionId: `rpc-${conv}`, message: { role: "assistant", content: [] } });
		};

		await begin("main");
		await write("main", "one ");
		const second = await connect();
		await write("main", "two ");
		await hello(second);
		await write("main", "three ");
		await history(second, "main", { limit: 100 });
		await write("main", "four ");
		await second.wait("piece four", isDelta("four "));
		expect(Object.values(shown(first.events, "main"))).toEqual(["one two three four "]);
		expect(shown(second.events, "main")).toEqual(shown(first.events, "main"));

		// The second screen drops, misses a piece and comes back with what it had.
		const had = shown(second.events, "main");
		const newest = Math.max(...first.events.map((event) => event.seq ?? 0));
		await second.close();
		await write("main", "five ");
		const back = await connect();
		await hello(back);
		await write("main", "six ");
		expect((await history(back, "main", { after: newest })).mode).toBe("after");
		await write("main", "seven");
		await back.wait("piece seven", isDelta("seven"));
		expect(shown(back.events, "main", had)).toEqual(shown(first.events, "main"));

		const older = await history(back, "main", { before: newest + 1 });
		expect([older.mode, "live" in older]).toEqual(["before", false]);

		const created = await fetch(`http://127.0.0.1:${port}/api/agents`, { method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ source: "---\nname: Coach\ndescription: test\n---\nROLE\n" }) });
		expect(created.status).toBe(201);
		const { convId } = await created.json() as { convId: string };
		expect(await history(back, convId)).not.toHaveProperty("live");

		rpc.emit({ type: "message_end", sessionId: "rpc-main", message: { role: "assistant", content: [{ type: "text", text: "the whole answer" }], stopReason: "stop" } });
		await back.wait("final", (event) => event.type === "message.final");
		expect(await history(back, "main")).not.toHaveProperty("live");

		await begin(convId);
		await write(convId, "eight ");
		const third = await connect();
		await hello(third);
		await history(third, convId);
		await write(convId, "nine");
		await third.wait("piece nine", isDelta("nine"));
		expect(Object.values(shown(first.events, convId))).toEqual(["eight nine"]);
		expect(shown(third.events, convId)).toEqual(shown(first.events, convId));
		expect(await history(third, "main")).not.toHaveProperty("live");
	} finally {
		for (const client of clients) await client.close();
		await stopQuestionGateway(gateway);
		rpc.stop();
		rmSync(root, { recursive: true, force: true });
	}
}, 60_000);
