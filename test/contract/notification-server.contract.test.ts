import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReplyNotification } from "../../src/protocol.ts";
import { enrollDevice } from "../fixtures/enroll-device.ts";
import {
	connectSocket, freePort, type GatewayProcess, type SocketClient,
	startQuestionGateway, startQuestionRpc, stopQuestionGateway,
} from "./question-notifications.harness.ts";

const APP_USER_AGENT = "zigmini-android/test (Android 16; Contract)";
const nativeReply = (id: string, text: string, stopReason = "stop", errorMessage?: string) => ({
	id, type: "message", message: { role: "assistant", content: [{ type: "text", text }], stopReason, ...(errorMessage ? { errorMessage } : {}) },
});

test("real gateway shares modes and delivers native per-message replies with durable authorized receipts", async () => {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-notification-server-")));
	const port = freePort();
	const appPort = freePort();
	const webBase = `http://127.0.0.1:${port}`;
	const appBase = `http://127.0.0.1:${appPort}`;
	const rpc = startQuestionRpc();
	let gateway: GatewayProcess | null = null;
	const clients: SocketClient[] = [];
	try {
		// Given: a real isolated gateway, a trusted web client, and an approved app.
		gateway = await startQuestionGateway(home, port, appPort, rpc.url);
		const { credential } = await enrollDevice(webBase, appBase, home, APP_USER_AGENT);
		const app = { "user-agent": APP_USER_AGENT, cookie: `zgw_device=${credential}` };
		const api = (base: string, method = "GET", body?: string, headers?: Record<string, string>) => fetch(`${base}/api/settings/notifications`, {
			method, body, headers, signal: AbortSignal.timeout(10_000),
		});
		expect(await (await api(webBase)).json()).toEqual({ mode: "inbox-only" });
		expect((await api(appBase)).status).toBe(401);
		expect((await api(appBase, "PUT", '{"mode":"all-replies"}', { "user-agent": APP_USER_AGENT })).status).toBe(401);
		expect((await api(appBase, "PUT", '{"mode":"all-replies"}', { ...app, origin: "https://fixture.invalid" })).status).toBe(403);
		expect((await api(webBase, "POST")).status).toBe(405);
		for (const body of ["null", "[]", "{}", '{"mode":"invalid"}', '{"mode":"all-replies","extra":1}', "{"]) {
			expect((await api(appBase, "PUT", body, app)).status).toBe(400);
		}
		const web = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		clients.push(web);
		web.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "test" } }));
		await web.wait("web snapshot", (event) => event.type === "state.snapshot");
		const phoneUrl = `ws://127.0.0.1:${appPort}/ws?role=notify`;
		const connectPhone = async () => {
			const client = await connectSocket(phoneUrl, app);
			clients.push(client);
			client.socket.send(JSON.stringify({ type: "hello", data: { client: "android", version: "test" } }));
			return client;
		};
		let phone = await connectPhone();
		const marker = async (client: SocketClient, label: string) => {
			const received = client.wait(label, (event) => event.type === "reminder" && (event.data as { title?: string }).title === label, client.events.length);
			const response = await fetch(`${webBase}/api/notify`, { method: "POST", body: JSON.stringify({ title: label }), signal: AbortSignal.timeout(10_000) });
			expect(response.status).toBe(200);
			const event = await received;
			client.socket.send(JSON.stringify({ type: "reminder.ack", data: { id: (event.data as { id: string }).id } }));
		};
		await marker(phone, "default-explicit");
		const thread = web.wait("native main open", (event) => event.type === "conversation.thread");
		web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "native reply test" } }));
		await thread;
		const oldFinal = web.wait("default main rendering", (event) => event.type === "message.final", web.events.length);
		rpc.appendEntry(nativeReply("historical", "old"));
		await oldFinal;
		await marker(phone, "default-inbox-barrier");
		expect(phone.events.filter((event) => event.type === "reply.notification")).toHaveLength(0);

		// When: the approved app enables the shared mode and native finishes three replies in one turn.
		const changed = web.wait("shared update", (event) => event.type === "notifications.updated", web.events.length);
		expect(await (await api(appBase, "PUT", '{"mode":"all-replies"}', app)).json()).toEqual({ mode: "all-replies" });
		expect((await changed).data).toEqual({ mode: "all-replies" });
		const lastReply = phone.wait("all individual native replies", (event) => event.type === "reply.notification" &&
			(event.data as ReplyNotification).text === "final", phone.events.length);
		rpc.appendEntry(nativeReply("a", "same", "toolUse"));
		rpc.appendEntry(nativeReply("b", "same", "toolUse"));
		rpc.appendEntry(nativeReply("abort", "partial", "aborted"));
		rpc.appendEntry(nativeReply("error", "partial", "stop", "failed"));
		rpc.appendEntry(nativeReply("c", "final"));
		await lastReply;
		await marker(phone, "completed-barrier");
		let replies = phone.events.filter((event) => event.type === "reply.notification").map((event) => event.data as ReplyNotification);
		expect(replies.map((reply) => reply.text)).toEqual(["same", "same", "final"]);
		expect(new Set(replies.map((reply) => reply.id)).size).toBe(3);
		expect(replies.every((reply) => reply.conv === "main" && reply.workId === undefined)).toBe(true);
		expect(phone.events.some((event) => event.type === "notifications.updated")).toBe(false);
		// A chat connection cannot acknowledge notification delivery.
		for (const reply of replies) web.socket.send(JSON.stringify({ type: "reply.notification.ack", data: { id: reply.id } }));
		const history = web.wait("wrong-ACK barrier", (event) => event.type === "history", web.events.length);
		web.socket.send(JSON.stringify({ type: "history.get", conv: "main" }));
		await history;
		await phone.close();
		phone = await connectPhone();
		await marker(phone, "wrong-ack-replay-barrier");
		expect(phone.events.filter((event) => event.type === "reply.notification").map((event) => (event.data as ReplyNotification).id)).toEqual(replies.map((reply) => reply.id));
		for (const reply of replies.slice(0, 2)) phone.socket.send(JSON.stringify({ type: "reply.notification.ack", data: { id: reply.id } }));
		const ackBarrier = phone.wait("valid ACK processing", (event) => event.type === "error", phone.events.length);
		phone.socket.send("{");
		await ackBarrier;
		const lostId = replies[2]?.id;
		await phone.close();
		await web.close();
		await stopQuestionGateway(gateway);
		gateway = null;

		// Then: enabled downtime recovery and lost ACK retries survive a gateway restart.
		rpc.appendEntry(nativeReply("downtime", "downtime"), false);
		gateway = await startQuestionGateway(home, port, appPort, rpc.url);
		expect(await (await api(appBase, "GET", undefined, app)).json()).toEqual({ mode: "all-replies" });
		phone = await connectPhone();
		await phone.wait("enabled-period downtime recovery", (event) => event.type === "reply.notification" && (event.data as ReplyNotification).text === "downtime");
		await marker(phone, "restart-barrier");
		replies = phone.events.filter((event) => event.type === "reply.notification").map((event) => event.data as ReplyNotification);
		expect(replies.map((reply) => reply.text)).toEqual(["final", "downtime"]);
		expect(replies[0]?.id).toBe(lostId);
		expect((await api(webBase, "PUT", '{"mode":"inbox-only"}')).status).toBe(200);
		await phone.close();
		phone = await connectPhone();
		expect((await api(appBase, "PUT", '{"mode":"all-replies"}', app)).status).toBe(200);
		await marker(phone, "reenable-no-backfill");
		expect(phone.events.filter((event) => event.type === "reply.notification")).toHaveLength(0);
	} finally {
		for (const client of clients.reverse()) await client.close();
		await stopQuestionGateway(gateway);
		rpc.stop();
		rmSync(home, { recursive: true, force: true });
	}
}, 60_000);

test("real gateway routes bound native work live and recovered messages without synthetic replies", async () => {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-notification-work-")));
	const port = freePort();
	const appPort = freePort();
	const webBase = `http://127.0.0.1:${port}`;
	const appBase = `http://127.0.0.1:${appPort}`;
	const rpc = startQuestionRpc();
	let gateway: GatewayProcess | null = null;
	const clients: SocketClient[] = [];
	try {
		// Given: a real gateway and an approved notify-only app.
		gateway = await startQuestionGateway(home, port, appPort, rpc.url);
		const { credential } = await enrollDevice(webBase, appBase, home, APP_USER_AGENT);
		const app = { "user-agent": APP_USER_AGENT, cookie: `zgw_device=${credential}` };
		const web = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		clients.push(web);
		web.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "test" } }));
		await web.wait("work main snapshot", (event) => event.type === "state.snapshot");
		const thread = web.wait("work main source", (event) => event.type === "conversation.thread");
		web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "start native work" } }));
		const sourceSessionPath = ((await thread).data as { threadId: string }).threadId;
		const enabled = await fetch(`${webBase}/api/settings/notifications`, {
			method: "PUT", body: '{"mode":"all-replies"}', signal: AbortSignal.timeout(10_000),
		});
		expect(enabled.status).toBe(200);
		const connectPhone = async () => {
			const client = await connectSocket(`ws://127.0.0.1:${appPort}/ws?role=notify`, app);
			clients.push(client);
			client.socket.send(JSON.stringify({ type: "hello", data: { client: "android", version: "test" } }));
			return client;
		};
		let phone = await connectPhone();
		// When: the authenticated native main starts a work through the real router.
		const nativeToken = (await Bun.file(join(home, "secrets", "omo-ws-token")).text()).trim();
		const started = await fetch(`${webBase}/internal/work`, {
			method: "POST", headers: { authorization: `Bearer ${nativeToken}` },
			body: JSON.stringify({ operation: "start", sourceSessionPath, requestKey: JSON.stringify([sourceSessionPath, "notification-work"]),
				payload: { title: "Notification work", goal: "native notification contract", instructions: "emit replies", cwd: join(home, "work") } }),
			signal: AbortSignal.timeout(10_000),
		});
		expect(started.status).toBe(200);
		const { work } = await started.json() as { work: { id: string } };
		await rpc.waitForWorkPrompt(work.id);
		const completed = phone.wait("work individual replies", (event) => event.type === "reply.notification" &&
			(event.data as ReplyNotification).workId === work.id && (event.data as ReplyNotification).text === "work-final");
		rpc.appendWorkEntry(work.id, nativeReply("w-a", "same", "toolUse"));
		rpc.appendWorkEntry(work.id, nativeReply("w-b", "same", "toolUse"));
		rpc.appendWorkEntry(work.id, nativeReply("w-failure", "partial", "stop", "native failure"));
		rpc.appendWorkEntry(work.id, nativeReply("w-c", "work-final"));
		await completed;
		let replies = phone.events.filter((event) => event.type === "reply.notification").map((event) => event.data as ReplyNotification);
		// Then: work frames are claimed before Hub and retain their native occurrence and work attribution.
		expect(replies.map((reply) => reply.text)).toEqual(["same", "same", "work-final"]);
		expect(replies.every((reply) => reply.workId === work.id && reply.conv === "main")).toBe(true);
		const ids = replies.map((reply) => reply.id);
		for (const reply of replies) phone.socket.send(JSON.stringify({ type: "reply.notification.ack", data: { id: reply.id } }));
		const acknowledged = phone.wait("work ACK barrier", (event) => event.type === "error", phone.events.length);
		phone.socket.send("{");
		await acknowledged;
		await phone.close();
		await web.close();
		await stopQuestionGateway(gateway);
		gateway = null;
		rpc.appendWorkEntry(work.id, nativeReply("w-down", "work-downtime"), false);
		gateway = await startQuestionGateway(home, port, appPort, rpc.url);
		phone = await connectPhone();
		await phone.wait("work downtime recovery", (event) => event.type === "reply.notification" &&
			(event.data as ReplyNotification).text === "work-downtime");
		replies = phone.events.filter((event) => event.type === "reply.notification").map((event) => event.data as ReplyNotification);
		expect(replies).toHaveLength(1);
		expect(replies[0]?.workId).toBe(work.id);
		expect(ids).not.toContain(replies[0]?.id ?? "");
	} finally {
		for (const client of clients.reverse()) await client.close();
		await stopQuestionGateway(gateway);
		rpc.stop();
		rmSync(home, { recursive: true, force: true });
	}
}, 60_000);
