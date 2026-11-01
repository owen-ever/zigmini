import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Subprocess } from "bun";
import type { Envelope } from "../../src/protocol.ts";
import { startHarness } from "../contract/harness.ts";

const ROOT = new URL("../..", import.meta.url).pathname;

type GatewayProcess = {
	readonly process: Subprocess<"ignore", "pipe", "pipe">;
	readonly readers: readonly ReadableStreamDefaultReader<Uint8Array>[];
	readonly output: () => string;
};

type GatewaySocket = {
	readonly socket: WebSocket;
	readonly events: Envelope[];
	wait(label: string, predicate: (event: Envelope) => boolean, from?: number): Promise<Envelope>;
};

function freePort(): number {
	const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
	const port = probe.port as number;
	probe.stop(true);
	return port;
}

async function startGateway(port: number, env: Record<string, string>): Promise<GatewayProcess> {
	const child = Bun.spawn(["bun", "src/main.ts"], {
		cwd: ROOT,
		env: { ...process.env, ...env, ZGW_PORT: String(port) },
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
	});
	const readers: ReadableStreamDefaultReader<Uint8Array>[] = [];
	const ready = Promise.withResolvers<void>();
	const decoder = new TextDecoder();
	let output = "";
	const drain = async (stream: ReadableStream<Uint8Array>): Promise<void> => {
		const reader = stream.getReader();
		readers.push(reader);
		for (;;) {
			const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }));
			if (done) return;
			output = (output + decoder.decode(value)).slice(-20_000);
			if (output.includes("zigmini-gateway listening on")) ready.resolve();
		}
	};
	void Promise.all([drain(child.stdout), drain(child.stderr)]).then(() => {
		ready.reject(new Error(`gateway exited before ready: ${output.slice(-2000)}`));
	});
	const timeout = setTimeout(() => ready.reject(new Error(`gateway startup timed out: ${output.slice(-2000)}`)), 30_000);
	await ready.promise.finally(() => clearTimeout(timeout));
	return { process: child, readers, output: () => output };
}

async function stopGateway(gateway: GatewayProcess | null): Promise<void> {
	if (!gateway) return;
	gateway.process.kill("SIGTERM");
	await gateway.process.exited;
	for (const reader of gateway.readers) await reader.cancel().catch(() => {});
}

async function connectGateway(port: number): Promise<GatewaySocket> {
	const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
	const events: Envelope[] = [];
	const waiters: {
		readonly from: number;
		readonly predicate: (event: Envelope) => boolean;
		readonly resolve: (event: Envelope) => void;
	}[] = [];
	const opened = Promise.withResolvers<void>();
	socket.addEventListener("open", () => opened.resolve());
	socket.addEventListener("error", () => opened.reject(new Error("gateway websocket failed to open")));
	socket.addEventListener("message", (message) => {
		const event = JSON.parse(String(message.data)) as Envelope;
		events.push(event);
		for (const waiter of [...waiters]) {
			if (events.length <= waiter.from || !waiter.predicate(event)) continue;
			waiters.splice(waiters.indexOf(waiter), 1);
			waiter.resolve(event);
		}
	});
	const openTimeout = setTimeout(() => opened.reject(new Error("gateway websocket open timed out")), 10_000);
	await opened.promise.finally(() => clearTimeout(openTimeout));
	const wait = (label: string, predicate: (event: Envelope) => boolean, from = 0): Promise<Envelope> => {
		const hit = events.slice(from).find(predicate);
		if (hit) return Promise.resolve(hit);
		return new Promise((resolve, reject) => {
			const timeout = setTimeout(
				() => reject(new Error(`timeout waiting for ${label}; saw ${JSON.stringify(events.slice(from).map((event) => ({ type: event.type, data: event.data })))}`)),
				30_000,
			);
			waiters.push({
				from,
				predicate,
				resolve: (event) => {
					clearTimeout(timeout);
					resolve(event);
				},
			});
		});
	};
	return { socket, events, wait };
}

async function waitForReady(client: GatewaySocket): Promise<void> {
	const mark = client.events.length;
	const ready = client.wait(
		"gateway OMO ready",
		(event) =>
			(event.type === "state.snapshot" && (event.data as { omo?: string }).omo === "ready") ||
			(event.type === "omo.status" && (event.data as { status?: string }).status === "ready"),
		mark,
	);
	client.socket.send(JSON.stringify({ type: "hello" }));
	await ready;
}

test("gateway restart keeps the native parent and does not repeat accepted input or tool execution", async () => {
	const harness = await startHarness();
	const port = freePort();
	const gate = `continuity_${crypto.randomUUID().replaceAll("-", "")}`;
	const control = (operation: string, method: string): Promise<Response> =>
		fetch(`${harness.fakeModelUrl}/__control/${operation}/${gate}`, { method, signal: AbortSignal.timeout(30_000) });
	const env = {
		ZIGMINI_HOME: harness.home,
		ZGW_HOME: harness.home,
		ZGW_HOST: "127.0.0.1",
		ZGW_LAN_PORT: "0",
		ZGW_DATA_DIR: join(harness.home, "gateway-data"),
		ZGW_WEB_DIR: join(ROOT, "web"),
		ZGW_OMO_URL: harness.url,
		ZGW_OMO_TOKEN_FILE: join(harness.home, "secrets", "omo-ws-token"),
		ZGW_OMO_CWD: harness.workDir,
		ZGW_OMO_SESSION_DIR: harness.sessionDir,
		ZGW_APPROVAL_TIMEOUT_MS: "60000",
		ZGW_REMINDER_TICK_MS: "600000",
	};
	let gateway: GatewayProcess | null = null;
	const sockets: GatewaySocket[] = [];
	try {
		writeFileSync(join(harness.workDir, "continuity-probe.txt"), "same-parent restart probe\n");
		gateway = await startGateway(port, env);
		const first = await connectGateway(port);
		sockets.push(first);
		await waitForReady(first);
		expect((await control("hold", "POST")).status).toBe(200);
		const entered = control("entered", "GET");
		const originalInput = `ZGW_TEST_WRITE_HOLD ${gate}`;
		first.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: originalInput } }));
		expect((await entered).status).toBe(200);

		const sessionPath = join(harness.sessionDir, "zgw-main.jsonl");
		const listed = await harness.omo.command<{ sessions?: { sessionId?: string; sessionPath?: string }[] }>("list_sessions", { include_all: true });
		const native = listed.sessions?.find((session) => session.sessionPath === sessionPath);
		if (!native?.sessionId) throw new TypeError("gateway native parent not found");
		const routingSessionId = native.sessionId;
		const before = await harness.omo.command<{ sessionId: string; sessionFile: string; isStreaming: boolean }>("get_state", { sessionId: routingSessionId });
		expect(before).toMatchObject({ sessionFile: sessionPath, isStreaming: true });

		await stopGateway(gateway);
		gateway = null;
		gateway = await startGateway(port, env);
		const restarted = await connectGateway(port);
		sockets.push(restarted);
		await waitForReady(restarted);
		const eventMark = harness.events.length;
		const idle = harness.waitForEvent(
			"original parent idle after gateway restart",
			(event) => harness.events.indexOf(event) >= eventMark && event.sessionId === routingSessionId && event.type === "agent_idle",
		);
		const completed = restarted.wait(
			"successful original turn on the restarted gateway",
			(event) => event.conv === "main" && event.type === "turn.completed" &&
				(event.data as { status?: string }).status === "completed",
		);
		expect((await control("release", "POST")).status).toBe(200);
		await Promise.all([idle, completed]);

		const after = await harness.omo.command<{ sessionId: string; sessionFile: string }>("get_state", { sessionId: routingSessionId });
		expect(after).toMatchObject({ sessionId: before.sessionId, sessionFile: before.sessionFile });
		const entries = await harness.omo.command<{
			entries: { type: string; message?: { role?: string; toolName?: string; isError?: boolean; stopReason?: string; content?: { type?: string; text?: string; name?: string }[] } }[];
		}>("get_entries", { sessionId: routingSessionId });
		const originalInputs = entries.entries.filter(
			(entry) => entry.message?.role === "user" && entry.message.content?.some((part) => part.text?.includes(originalInput)),
		);
		const readTools = entries.entries
			.flatMap((entry) => entry.message?.content ?? [])
			.filter((part) => part.type === "toolCall" && part.name === "read");
		expect(originalInputs).toHaveLength(1);
		expect(readTools).toHaveLength(1);
		const readResults = entries.entries.filter((entry) => entry.message?.role === "toolResult" && entry.message.toolName === "read");
		expect(readResults).toHaveLength(1);
		expect(readResults[0]?.message?.isError).toBe(false);
		const finalAnswer = entries.entries.filter((entry) => entry.message?.role === "assistant").at(-1)?.message;
		expect(finalAnswer?.stopReason).not.toBe("error");
		expect(finalAnswer?.content?.some((part) => part.type === "text" && Boolean(part.text?.trim()))).toBe(true);
		expect(restarted.events.some((event) => event.type === "error")).toBe(false);
		expect(
			harness.events.filter(
				(event) => event.sessionId === routingSessionId && (event.type === "session_closed" || event.type === "session_replaced"),
			),
		).toHaveLength(0);
		console.log(
			"BASELINE_GATEWAY_RECONNECT",
			JSON.stringify({ nativeSessionId: after.sessionId, sessionPath: after.sessionFile, originalInputs: 1, reads: 1, successfulReadResults: 1, finalAnswer: true, restartedClientCompleted: true }),
		);
	} finally {
		await control("release", "POST").catch(() => {});
		for (const client of sockets) client.socket.close();
		await stopGateway(gateway);
		await harness.stop();
	}
}, 180_000);

test("gateway retires only a positively idle parent and dispatches the next input once", async () => {
	const harness = await startHarness();
	const port = freePort();
	const env = {
		ZIGMINI_HOME: harness.home,
		ZGW_HOME: harness.home,
		ZGW_HOST: "127.0.0.1",
		ZGW_LAN_PORT: "0",
		ZGW_DATA_DIR: join(harness.home, "gateway-data"),
		ZGW_WEB_DIR: join(ROOT, "web"),
		ZGW_OMO_URL: harness.url,
		ZGW_OMO_TOKEN_FILE: join(harness.home, "secrets", "omo-ws-token"),
		ZGW_OMO_CWD: harness.workDir,
		ZGW_OMO_SESSION_DIR: harness.sessionDir,
		ZGW_APPROVAL_TIMEOUT_MS: "60000",
		ZGW_SESSION_SWEEP_MS: "600000",
		ZGW_REMINDER_TICK_MS: "600000",
	};
	let gateway: GatewayProcess | null = null;
	const sockets: GatewaySocket[] = [];
	try {
		gateway = await startGateway(port, env);
		const client = await connectGateway(port);
		sockets.push(client);
		await waitForReady(client);

		const firstMark = client.events.length;
		const firstDone = client.wait(
			"first idle gateway turn",
			(event) =>
				event.conv === "main" &&
				event.type === "turn.completed" &&
				(event.data as { status?: string }).status === "completed",
			firstMark,
		);
		client.socket.send(
			JSON.stringify({
				type: "input.text",
				conv: "main",
				data: { text: "first idle retirement probe" },
			}),
		);
		await firstDone;

		const sourcePath = join(harness.sessionDir, "zgw-main.jsonl");
		const beforeList = await harness.omo.command<{
			sessions?: { sessionId?: string; sessionPath?: string }[];
		}>("list_sessions", { include_all: true });
		const source = beforeList.sessions?.find((session) => session.sessionPath === sourcePath);
		if (!source?.sessionId) throw new TypeError("source gateway parent not found");
		const before = await harness.omo.command<{ sessionId: string; sessionFile: string }>(
			"get_state",
			{ sessionId: source.sessionId },
		);

		const rotateMark = client.events.length;
		const transitionStarted = client.wait(
			"visible session transition start",
			(event) =>
				event.conv === "main" &&
				event.type === "session.transition" &&
				(event.data as { active?: boolean; label?: string }).active === true,
			rotateMark,
		);
		const rotated = client.wait(
			"confirmed idle retirement",
			(event) => event.conv === "main" && event.type === "session.rotated",
			rotateMark,
		);
		const transitionFinished = client.wait(
			"visible session transition finish",
			(event) =>
				event.conv === "main" &&
				event.type === "session.transition" &&
				(event.data as { active?: boolean }).active === false,
			rotateMark,
		);
		client.socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main" }));
		const [started, rotation] = await Promise.all([transitionStarted, rotated]);
		expect(started.data).toEqual({ active: true, label: "Switching session" });
		const successorPath = (rotation.data as { to?: string }).to;
		if (!successorPath) throw new TypeError("successor path missing");
		await transitionFinished;

		const nextMark = client.events.length;
		const nextDone = client.wait(
			"successor gateway turn",
			(event) =>
				event.conv === "main" &&
				event.type === "turn.completed" &&
				(event.data as { status?: string }).status === "completed",
			nextMark,
		);
		client.socket.send(
			JSON.stringify({
				type: "input.text",
				conv: "main",
				data: { text: "successor input exactly once" },
			}),
		);
		await nextDone;

		const afterList = await harness.omo.command<{
			sessions?: { sessionId?: string; sessionPath?: string }[];
		}>("list_sessions", { include_all: true });
		expect(afterList.sessions?.some((session) => session.sessionPath === sourcePath)).toBe(false);
		const successor = afterList.sessions?.find((session) => session.sessionPath === successorPath);
		if (!successor?.sessionId) throw new TypeError("successor gateway parent not found");
		const after = await harness.omo.command<{ sessionId: string; sessionFile: string }>(
			"get_state",
			{ sessionId: successor.sessionId },
		);
		expect(after.sessionId).not.toBe(before.sessionId);
		expect(after.sessionFile).toBe(successorPath);
		const entries = await harness.omo.command<{
			entries: {
				type: string;
				message?: { role?: string; content?: { text?: string }[] };
			}[];
		}>("get_entries", { sessionId: successor.sessionId });
		expect(
			entries.entries.filter(
				(entry) =>
					entry.message?.role === "user" &&
					entry.message.content?.some((part) =>
						part.text?.includes("successor input exactly once"),
					),
			),
		).toHaveLength(1);
		expect(
			harness.events.filter(
				(event) =>
					event.sessionId === source.sessionId &&
					event.type === "session_replaced",
			),
		).toHaveLength(0);
	} finally {
		for (const client of sockets) client.socket.close();
		await stopGateway(gateway);
		await harness.stop();
	}
}, 180_000);
