import { expect, test } from "bun:test";
import {
	existsSync,
	mkdtempSync,
	realpathSync,
	rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scopedActionId } from "../../src/approvals.ts";
import {
	connectSocket,
	freePort,
	type GatewayProcess,
	QUESTION_ROOT,
	type SocketClient,
	startQuestionGateway,
	startQuestionRpc,
	stopQuestionGateway,
} from "./question-notifications.harness.ts";

const APP_USER_AGENT = "zigmini-android/test (Android 16; Contract)";

async function pairDevice(trustedBase: string, lanBase: string): Promise<string> {
	const requested = await fetch(`${lanBase}/api/device/request`, {
		method: "POST",
		headers: { "user-agent": APP_USER_AGENT },
		signal: AbortSignal.timeout(10_000),
	});
	expect(requested.status).toBe(200);
	const cookie = requested.headers.get("set-cookie")?.split(";")[0];
	if (!cookie) throw new Error("pairing cookie missing");
	const deviceId = /^zgw_device=([0-9a-f]{16})\./.exec(cookie)?.[1];
	if (!deviceId) throw new Error("paired device id missing");
	const approved = await fetch(`${trustedBase}/api/devices/${deviceId}/approve`, {
		method: "POST",
		signal: AbortSignal.timeout(10_000),
	});
	expect(approved.status).toBe(200);
	return cookie;
}

async function marker(base: string, title: string): Promise<string> {
	const response = await fetch(`${base}/api/notify`, {
		method: "POST",
		body: JSON.stringify({ title }),
		signal: AbortSignal.timeout(10_000),
	});
	expect(response.status).toBe(200);
	const body = await response.json() as { sent: { id: string } };
	return body.sent.id;
}

test("real gateway routes pending questions only to absent-web paired notify sockets", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-question-notifications-")));
	const port = freePort();
	const lanPort = freePort();
	const trustedBase = `http://127.0.0.1:${port}`;
	const lanBase = `http://127.0.0.1:${lanPort}`;
	const rpc = startQuestionRpc();
	const firstActionId = scopedActionId("conv:main", "q-1");
	const secondActionId = scopedActionId("conv:main", "q-2");
	let gateway: GatewayProcess | null = null;
	const clients: SocketClient[] = [];
	try {
		gateway = await startQuestionGateway(root, port, lanPort, rpc.url);
		const cookie = await pairDevice(trustedBase, lanBase);
		const web = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		clients.push(web);
		web.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
		web.socket.send(JSON.stringify({ type: "client.presence", data: { visible: true } }));
		await web.wait("web snapshot", (event) => event.type === "state.snapshot");

		const notifyUrl = `ws://127.0.0.1:${lanPort}/ws?role=notify`;
		const notifyHeaders = { "user-agent": APP_USER_AGENT, cookie };
		const first = await connectSocket(notifyUrl, notifyHeaders);
		clients.push(first);
		first.socket.send(JSON.stringify({ type: "hello", data: { client: "android", version: "test" } }));

		web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "open question session" } }));
		await web.wait("session thread", (event) => event.type === "conversation.thread");
		const questionMark = web.events.length;
		rpc.emitQuestion("q-1", "Storage", "Which database should this use?");
		rpc.emitQuestion("q-1", "Storage", "Which database should this use?");
		await web.wait(
			"question card",
			(event) => event.type === "action.request" && (event.data as { actionId?: string }).actionId === firstActionId,
			questionMark,
		);

		const visibleBarrier = await marker(trustedBase, "visible-web-barrier");
		await first.wait("visible web barrier", (event) => event.type === "reminder" && (event.data as { id?: string }).id === visibleBarrier);
		expect(first.events.some((event) => event.type === "question.notification")).toBe(false);
		first.socket.send(JSON.stringify({ type: "reminder.ack", data: { id: visibleBarrier } }));

		const absentMark = first.events.length;
		web.socket.send(JSON.stringify({ type: "client.presence", data: { visible: false } }));
		const firstQuestion = await first.wait("question after web hides", (event) => event.type === "question.notification", absentMark);
		expect(firstQuestion.data).toEqual({
			id: `question:${firstActionId}`,
			conv: "main",
			actionId: firstActionId,
			title: "Storage",
			text: "Storage: Which database should this use?",
		});
		expect(first.events.filter((event) => event.type === "question.notification")).toHaveLength(1);

		await first.close();
		const second = await connectSocket(notifyUrl, notifyHeaders);
		clients.push(second);
		second.socket.send(JSON.stringify({ type: "hello", data: { client: "android", version: "test" } }));
		await second.wait("unacknowledged reconnect", (event) => event.type === "question.notification");

		web.socket.send(JSON.stringify({ type: "question.notification.ack", data: { id: `question:${firstActionId}` } }));
		const historyMark = web.events.length;
		web.socket.send(JSON.stringify({ type: "history.get", conv: "main" }));
		await web.wait("invalid web ack barrier", (event) => event.type === "history", historyMark);
		await second.close();

		const third = await connectSocket(notifyUrl, notifyHeaders);
		clients.push(third);
		third.socket.send(JSON.stringify({ type: "hello", data: { client: "android", version: "test" } }));
		await third.wait("invalid ack did not count", (event) => event.type === "question.notification");
		third.socket.send(JSON.stringify({ type: "question.notification.ack", data: { id: `question:${firstActionId}` } }));
		third.socket.send("{");
		await third.wait("approved ack barrier", (event) => event.type === "error");
		await third.close();

		const fourth = await connectSocket(notifyUrl, notifyHeaders);
		clients.push(fourth);
		fourth.socket.send(JSON.stringify({ type: "hello", data: { client: "android", version: "test" } }));
		const ackBarrier = await marker(trustedBase, "approved-ack-barrier");
		await fourth.wait("approved ack reconnect barrier", (event) => event.type === "reminder" && (event.data as { id?: string }).id === ackBarrier);
		expect(fourth.events.some((event) => event.type === "question.notification")).toBe(false);
		fourth.socket.send(JSON.stringify({ type: "reminder.ack", data: { id: ackBarrier } }));

		const secondQuestionMark = fourth.events.length;
		rpc.emitQuestion("q-2", "Deployment", "Deploy now?");
		await fourth.wait(
			"second question",
			(event) =>
				event.type === "question.notification" &&
				(event.data as { actionId?: string }).actionId === secondActionId,
			secondQuestionMark,
		);
		await fourth.close();
		const resolvedMark = web.events.length;
		web.socket.send(JSON.stringify({
			type: "input.action",
			conv: "main",
			data: {
				actionId: "q-2",
				answers: { "q-2-answer": { selected: ["No"] } },
			},
		}));
		await web.wait(
			"question resolution",
			(event) => event.type === "action.resolved" && (event.data as { actionId?: string }).actionId === secondActionId,
			resolvedMark,
		);

		const fifth = await connectSocket(notifyUrl, notifyHeaders);
		clients.push(fifth);
		fifth.socket.send(JSON.stringify({ type: "hello", data: { client: "android", version: "test" } }));
		const resolvedBarrier = await marker(trustedBase, "resolved-question-barrier");
		await fifth.wait("resolved question reconnect barrier", (event) => event.type === "reminder" && (event.data as { id?: string }).id === resolvedBarrier);
		expect(
			fifth.events.some(
				(event) =>
					event.type === "question.notification" &&
					(event.data as { actionId?: string }).actionId === secondActionId,
			),
		).toBe(false);
	} finally {
		for (const client of clients.reverse()) await client.close().catch(() => {});
		await stopQuestionGateway(gateway).catch(() => {});
		rpc.stop();
		if (existsSync(root)) {
			const cleanup = Bun.spawnSync(["python3", join(QUESTION_ROOT, "test/fixtures/owned-processes.py"), root, "--stop"]);
			if (cleanup.exitCode !== 0) {
				throw new Error(`owned cleanup failed: ${cleanup.stderr.toString()}\n${gateway?.output() ?? ""}`);
			}
			rmSync(root, { recursive: true, force: true });
		}
	}
}, 60_000);
