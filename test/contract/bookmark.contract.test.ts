import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	connectSocket, freePort, type GatewayProcess, type SocketClient,
	startQuestionGateway, startQuestionRpc, stopQuestionGateway,
} from "./question-notifications.harness.ts";

/** Improvement 996 (work f264ccd4): the page and the phone show the one bookmark that the gateway keeps. */
test("a bookmark set on one client reaches the other, a new connection and the next gateway process", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-bookmark-")));
	const port = freePort(), lanPort = freePort();
	const rpc = startQuestionRpc();
	let gateway: GatewayProcess | null = null;
	const clients: SocketClient[] = [];
	const open = async () => {
		const client = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		clients.push(client);
		client.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev" } }));
		const snapshot = await client.wait("snapshot", (event) => event.type === "state.snapshot");
		return { client, bookmark: (snapshot.data as { bookmark?: unknown }).bookmark };
	};
	const mark = async (seq: unknown) => {
		const response = await fetch(`http://127.0.0.1:${port}/api/bookmark`, {
			method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ seq }), signal: AbortSignal.timeout(10_000),
		});
		return [response.status, await response.json()];
	};
	const told = (client: SocketClient, seq: number | null) =>
		client.wait(`bookmark ${seq}`, (event) => event.type === "bookmark.updated" && (event.data as { seq: unknown }).seq === seq, client.events.length);
	try {
		gateway = await startQuestionGateway(root, port, lanPort, rpc.url);
		const web = await open(), phone = await open();
		expect([web.bookmark, phone.bookmark]).toEqual([null, null]);
		const stored = web.client.wait("the stored message", (event) => event.type === "message.user" && event.conv === "main");
		web.client.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "read up to here" } }));
		const seq = (await stored).seq!;
		const notices = Promise.all([told(web.client, seq), told(phone.client, seq)]);
		expect(await mark(seq)).toEqual([200, { seq }]);
		expect((await notices).map((event) => event.conv)).toEqual(["*", "*"]);
		expect(await mark(seq + 100_000)).toEqual([404, { error: "unknown_message" }]);
		expect(await mark("first")).toEqual([400, { error: "invalid_bookmark" }]);
		expect((await open()).bookmark).toBe(seq);
		for (const client of clients.splice(0)) await client.close();
		await stopQuestionGateway(gateway);
		gateway = null;
		gateway = await startQuestionGateway(root, port, lanPort, rpc.url);
		const later = await open();
		expect(later.bookmark).toBe(seq);
		const gone = told(later.client, null);
		expect(await mark(null)).toEqual([200, { seq: null }]);
		await gone;
		expect((await open()).bookmark).toBeNull();
	} finally {
		for (const client of clients) await client.close();
		await stopQuestionGateway(gateway);
		rpc.stop();
		rmSync(root, { recursive: true, force: true });
	}
}, 60_000);
