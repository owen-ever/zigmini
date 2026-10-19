import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enrollDevice } from "../fixtures/enroll-device.ts";
import {
	connectSocket, freePort, type GatewayProcess, type SocketClient,
	startQuestionGateway, startQuestionRpc, stopQuestionGateway,
} from "./question-notifications.harness.ts";

const APP_USER_AGENT = "zigmini-android/test (Android 16; Contract)";

// Bug 119: the app never shows thinking, so its chat socket (hello client "android", every app version) gets no
// thinking.delta; the web page still gets every thinking and message delta. Both get the same message deltas.
test("the gateway sends thinking.delta to the web socket and not to the app socket", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-stream-topics-")));
	const port = freePort();
	const lanPort = freePort();
	const webBase = `http://127.0.0.1:${port}`;
	const appBase = `http://127.0.0.1:${lanPort}`;
	const rpc = startQuestionRpc();
	let gateway: GatewayProcess | null = null;
	const clients: SocketClient[] = [];
	try {
		gateway = await startQuestionGateway(root, port, lanPort, rpc.url);
		const { credential } = await enrollDevice(webBase, appBase, root, APP_USER_AGENT);
		const web = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		clients.push(web);
		web.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
		await web.wait("web snapshot", (event) => event.type === "state.snapshot");
		const app = await connectSocket(`ws://127.0.0.1:${lanPort}/ws`, { "user-agent": APP_USER_AGENT, cookie: `zgw_device=${credential}` });
		clients.push(app);
		app.socket.send(JSON.stringify({ type: "hello", data: { client: "android", version: "0.7.0-beta.16" } }));
		await app.wait("app snapshot", (event) => event.type === "state.snapshot");

		web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "open stream session" } }));
		await web.wait("session thread", (event) => event.type === "conversation.thread");
		const webMark = web.events.length;
		const appMark = app.events.length;
		rpc.emitEvent({ type: "message_start", message: { role: "assistant" } });
		rpc.emitEvent({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", delta: "생각" } });
		rpc.emitEvent({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "답" } });
		rpc.emitEvent({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", delta: "더" } });
		rpc.emitEvent({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "변" } });

		const live = (events: SocketClient["events"], from: number) => events.slice(from)
			.filter((event) => event.type === "message.delta" || event.type === "thinking.delta")
			.map((event) => `${event.type}:${(event.data as { delta: string }).delta}`);
		await web.wait("web second message delta", (event) => event.type === "message.delta" && (event.data as { delta?: string }).delta === "변", webMark);
		await app.wait("app second message delta", (event) => event.type === "message.delta" && (event.data as { delta?: string }).delta === "변", appMark);
		expect(live(web.events, webMark)).toEqual(["thinking.delta:생각", "message.delta:답", "thinking.delta:더", "message.delta:변"]);
		expect(live(app.events, appMark)).toEqual(["message.delta:답", "message.delta:변"]);
	} finally {
		for (const client of clients) await client.close();
		await stopQuestionGateway(gateway);
		rpc.stop();
		rmSync(root, { recursive: true, force: true });
	}
}, 60_000);
