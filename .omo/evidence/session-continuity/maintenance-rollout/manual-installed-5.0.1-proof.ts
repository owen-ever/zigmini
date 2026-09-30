import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Subprocess } from "bun";
import type { Envelope } from "../../../../src/protocol.ts";
import { maintenanceRequest, type MaintenanceLease } from "../../../../src/maintenance.ts";
import { startHarness, type Harness } from "../../../../test/contract/harness.ts";

const ROOT = new URL("../../../../", import.meta.url).pathname.replace(/\/$/, "");
const EXPECTED_OMO = "5.0.1";

type GatewayProcess = {
	readonly proc: Subprocess<"ignore", "pipe", "pipe">;
	readonly readers: readonly ReadableStreamDefaultReader<Uint8Array>[];
	readonly output: () => string;
};

type GatewaySocket = {
	readonly socket: WebSocket;
	readonly events: Envelope[];
	wait(label: string, predicate: (event: Envelope) => boolean, from?: number): Promise<Envelope>;
};

function freePort(): number {
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	const port = server.port as number;
	server.stop(true);
	return port;
}

async function within<T>(promise: Promise<T>, label: string, timeoutMs: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			promise,
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new Error(`${label} did not complete within ${timeoutMs}ms`)), timeoutMs);
			}),
		]);
	} finally {
		if (timer) clearTimeout(timer);
	}
}

async function startGateway(port: number, env: Record<string, string>): Promise<GatewayProcess> {
	const proc = Bun.spawn(["bun", "src/main.ts"], {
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
			const { done, value } = await reader.read();
			if (done) return;
			output = (output + decoder.decode(value)).slice(-40_000);
			if (output.includes("zigmini-gateway listening on")) ready.resolve();
		}
	};
	void Promise.all([drain(proc.stdout), drain(proc.stderr)]).then(() =>
		ready.reject(new Error(`gateway exited before ready: ${output.slice(-4000)}`)),
	);
	await within(ready.promise, "gateway startup", 30_000);
	return { proc, readers, output: () => output };
}

async function stopGateway(gateway: GatewayProcess | null): Promise<void> {
	if (!gateway) return;
	if (gateway.proc.exitCode === null) gateway.proc.kill("SIGTERM");
	await within(gateway.proc.exited, "gateway exit", 15_000);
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
	socket.addEventListener("error", () => opened.reject(new Error("gateway websocket failed")));
	socket.addEventListener("message", (message) => {
		const event = JSON.parse(String(message.data)) as Envelope;
		events.push(event);
		for (const waiter of [...waiters]) {
			if (events.length <= waiter.from || !waiter.predicate(event)) continue;
			waiters.splice(waiters.indexOf(waiter), 1);
			waiter.resolve(event);
		}
	});
	await within(opened.promise, "gateway websocket open", 10_000);
	const wait = (
		label: string,
		predicate: (event: Envelope) => boolean,
		from = 0,
	): Promise<Envelope> => {
		const hit = events.slice(from).find(predicate);
		if (hit) return Promise.resolve(hit);
		return within(
			new Promise<Envelope>((resolve) => waiters.push({ from, predicate, resolve })),
			label,
			60_000,
		);
	};
	return { socket, events, wait };
}

async function waitReady(client: GatewaySocket): Promise<void> {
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

function sendText(client: GatewaySocket, text: string): Promise<Envelope> {
	const mark = client.events.length;
	const completed = client.wait(
		`turn completed: ${text}`,
		(event) =>
			event.conv === "main" &&
			event.type === "turn.completed" &&
			(event.data as { status?: string }).status === "completed",
		mark,
	);
	client.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
	return completed;
}

async function main(): Promise<void> {
	const installed = process.env.ZGW_OMO_BIN;
	if (!installed || !installed.includes(`/omo/${EXPECTED_OMO}/`)) {
		throw new Error(`expected isolated installed omo ${EXPECTED_OMO}, got ${installed ?? "unset"}`);
	}
	const version = Bun.spawnSync([installed, "--version"]).stdout.toString().trim();
	if (!version.includes(`omo ${EXPECTED_OMO}`)) throw new Error(`unexpected omo version: ${version}`);

	let harness: Harness | undefined;
	let gateway: GatewayProcess | null = null;
	const sockets: GatewaySocket[] = [];
	let lease: MaintenanceLease | undefined;
	let gatewayBase = "";
	try {
		harness = await startHarness();
		const sessionPath = join(harness.sessionDir, "zgw-main.jsonl");
		const seeded = await harness.omo.command<{ sessionId: string }>("open_session", {
			sessionPath,
			cwd: harness.workDir,
			permissionPreset: "read-only",
			retain_on_disconnect: true,
			kind: "interactive",
			auto_title: false,
			context: { zgw_conv: "main", zgw_role: "main" },
		});
		const seedMark = harness.events.length;
		const seedIdle = harness.waitForEvent(
			"durable seed idle",
			(event) =>
				harness !== undefined &&
				harness.events.indexOf(event) >= seedMark &&
				event.sessionId === seeded.sessionId &&
				event.type === "agent_idle",
			60_000,
		);
		await Promise.all([
			harness.omo.command("prompt", {
				sessionId: seeded.sessionId,
				message: "maintenance durable identity seed",
			}),
			seedIdle,
		]);
		const sessionHeaderBefore = readFileSync(sessionPath, "utf8").split("\n", 1)[0];
		const port = freePort();
		const env = {
			ZGW_HOST: "127.0.0.1",
			ZGW_LAN_PORT: "0",
			ZGW_DATA_DIR: join(harness.home, "gateway-data"),
			ZGW_TRANSCRIPT_DIR: join(harness.home, "transcripts"),
			ZGW_MEDIA_DIR: join(harness.home, "media"),
			ZGW_WEB_DIR: join(ROOT, "web"),
			ZGW_OMO_URL: harness.url,
			ZGW_OMO_TOKEN_FILE: join(harness.home, "secrets", "omo-ws-token"),
			ZGW_OMO_CWD: harness.workDir,
			ZGW_OMO_SESSION_DIR: harness.sessionDir,
			ZGW_APPROVAL_TIMEOUT_MS: "60000",
			ZGW_SESSION_SWEEP_MS: "600000",
			ZGW_REMINDER_TICK_MS: "600000",
		};
		gatewayBase = `http://127.0.0.1:${port}`;
		gateway = await startGateway(port, env);
		let client = await connectGateway(port);
		sockets.push(client);
		await waitReady(client);
		const admissionBarrier = await fetch(`${gatewayBase}/api/commands?conv=main`, {
			signal: AbortSignal.timeout(30_000),
		});
		if (!admissionBarrier.ok) {
			throw new Error(`gateway admission barrier failed: ${admissionBarrier.status}`);
		}
		await admissionBarrier.json();

		const listed = await harness.omo.command<{
			sessions?: { sessionId?: string; durableSessionId?: string; sessionPath?: string }[];
		}>("list_sessions", { include_workers: true });
		const row = listed.sessions?.find((entry) => entry.sessionPath === sessionPath);
		if (!row?.sessionId || !row.durableSessionId) throw new Error("gateway main session missing");
		const durableSessionId = row.durableSessionId;
		const before = await harness.omo.command<{ sessionId: string; sessionFile: string }>(
			"get_state",
			{ sessionId: row.sessionId },
		);

		lease = await maintenanceRequest(gatewayBase, harness.token, {
			operation: "acquire",
			id: crypto.randomUUID(),
		});
		if (lease.phase !== "held") throw new Error(`idle acquire phase ${lease.phase}`);
		lease = await maintenanceRequest(gatewayBase, harness.token, { ...lease, operation: "cancel" });
		if (lease.phase !== "released") throw new Error(`idle cancel phase ${lease.phase}`);
		lease = undefined;
		const afterCancel = await harness.omo.command<{ sessionId: string; sessionFile: string }>(
			"get_state",
			{ sessionId: row.sessionId },
		);
		if (afterCancel.sessionId !== before.sessionId || afterCancel.sessionFile !== before.sessionFile) {
			throw new Error("idle cancel changed native identity");
		}

		lease = await maintenanceRequest(gatewayBase, harness.token, {
			operation: "acquire",
			id: crypto.randomUUID(),
		});
		const refusedMark = client.events.length;
		client.socket.send(JSON.stringify({
			type: "input.text",
			conv: "main",
			data: { text: "must refuse before native admission" },
		}));
		const refused = await client.wait(
			"maintenance refusal",
			(event) => event.type === "error" && (event.data as { message?: string }).message === "maintenance_held",
			refusedMark,
		);
		if ((refused.data as { message?: string }).message !== "maintenance_held") {
			throw new Error("input was not refused by hold");
		}
		lease = await maintenanceRequest(gatewayBase, harness.token, { ...lease, operation: "begin" });
		const bridgePid = Number(readFileSync(join(harness.home, "run/omo-bridge.pid"), "utf8"));
		const children = Bun.spawnSync(["pgrep", "-P", String(bridgePid)]);
		const nativePids = children.stdout.toString().trim().split(/\s+/).filter(Boolean).map(Number);
		if (nativePids.length !== 1 || !nativePids[0]) throw new Error(`owned native pid count ${nativePids.length}`);
		const oldNativePid = nativePids[0];
		const reconnectMark = client.events.length;
		const disconnected = client.wait(
			"native restart disconnect",
			(event) => event.type === "omo.status" && (event.data as { status?: string }).status === "disconnected",
			reconnectMark,
		);
		const reconnected = client.wait(
			"native restart reconnect",
			(event) => event.type === "omo.status" && (event.data as { status?: string }).status === "ready",
			reconnectMark,
		);
		[lease] = await Promise.all([
			maintenanceRequest(gatewayBase, harness.token, {
				...lease,
				operation: "restart",
				step: crypto.randomUUID(),
			}),
			disconnected,
			reconnected,
		]);
		try {
			process.kill(oldNativePid, 0);
			throw new Error("old native PID still alive");
		} catch (error) {
			if (error instanceof Error && error.message === "old native PID still alive") throw error;
		}
		lease = await maintenanceRequest(gatewayBase, harness.token, { ...lease, operation: "release" });
		if (lease.phase !== "released") throw new Error(`restart release phase ${lease.phase}`);
		lease = undefined;
		await sendText(client, "fresh post-release input exactly once");

		const relisted = await harness.omo.command<{
			sessions?: { sessionId?: string; durableSessionId?: string; sessionPath?: string }[];
		}>("list_sessions", { include_workers: true });
		const restoredRow = relisted.sessions?.find((entry) => entry.sessionPath === sessionPath);
		if (!restoredRow?.sessionId || !restoredRow.durableSessionId) {
			throw new Error("restored main session missing");
		}
		const afterRestart = await harness.omo.command<{ sessionId: string; sessionFile: string }>(
			"get_state",
			{ sessionId: restoredRow.sessionId },
		);
		if (
			restoredRow.durableSessionId !== durableSessionId ||
			afterRestart.sessionFile !== before.sessionFile
		) {
			const sessionHeaderAfter = readFileSync(sessionPath, "utf8").split("\n", 1)[0];
			throw new Error(`native restart changed durable identity: ${JSON.stringify({
				before: {
					durableSessionId,
					handle: row.sessionId,
					state: before.sessionId,
					path: before.sessionFile,
					header: sessionHeaderBefore,
				},
				after: {
					durableSessionId: restoredRow.durableSessionId,
					handle: restoredRow.sessionId,
					state: afterRestart.sessionId,
					path: afterRestart.sessionFile,
					header: sessionHeaderAfter,
				},
			})}`);
		}

		const questionMark = client.events.length;
		client.socket.send(JSON.stringify({
			type: "input.text",
			conv: "main",
			data: { text: "please ask me something" },
		}));
		const permission = await client.wait(
			"ask tool permission",
			(event) =>
				event.type === "action.request" &&
				(event.data as { method?: string; permission?: boolean }).method === "select" &&
				(event.data as { permission?: boolean }).permission === true,
			questionMark,
		);
		client.socket.send(JSON.stringify({
			type: "input.action",
			conv: "main",
			data: { actionId: (permission.data as { actionId: string }).actionId, value: "Allow once" },
		}));
		const question = await client.wait(
			"generic private question",
			(event) =>
				event.type === "action.request" &&
				(event.data as { method?: string }).method === "question",
			questionMark,
		);
		const card = question.data as {
			actionId: string;
			questions: { id: string }[];
		};

		client.socket.close();
		await stopGateway(gateway);
		gateway = null;
		gateway = await startGateway(port, env);
		client = await connectGateway(port);
		sockets.push(client);
		await waitReady(client);
		const recoveryBarrier = await fetch(`${gatewayBase}/api/commands?conv=main`, {
			signal: AbortSignal.timeout(30_000),
		});
		if (!recoveryBarrier.ok) {
			throw new Error(`gateway recovery barrier failed: ${recoveryBarrier.status}`);
		}
		await recoveryBarrier.json();
		const historyMark = client.events.length;
		const history = client.wait(
			"persisted generic question history",
			(event) =>
				event.type === "history" &&
				Array.isArray((event.data as { events?: unknown[] }).events),
			historyMark,
		);
		client.socket.send(JSON.stringify({ type: "history.get", conv: "main" }));
		const historyEvent = await history;
		const historyRows = (historyEvent.data as {
			events: { type?: string; data?: { actionId?: string } }[];
		}).events;
		if (!historyRows.some((event) =>
			event.type === "action.request" && event.data?.actionId === card.actionId)) {
			throw new Error("pending generic question missing from reconnect history");
		}
		const effectMark = client.events.length;
		client.socket.send(JSON.stringify({
			type: "input.action",
			conv: "main",
			data: {
				actionId: card.actionId,
				answers: { [card.questions[0]?.id ?? ""]: { selected: ["SQLite"] } },
			},
		}));
		await client.wait(
			"one explicit question effect",
			(event) =>
				event.type === "action.resolved" &&
				(event.data as { actionId?: string }).actionId === card.actionId,
			effectMark,
		);
		await client.wait("question turn completed", (event) => event.type === "turn.completed", effectMark);
		const entries = await harness.omo.command<{
			entries: {
				message?: { role?: string; toolName?: string; toolCallId?: string };
			}[];
		}>("get_entries", { sessionId: restoredRow.sessionId });
		const askResults = entries.entries.filter(
			(entry) =>
				entry.message?.role === "toolResult" &&
				["ask_user_question", "request_user_input"].includes(entry.message.toolName ?? ""),
		);
		if (askResults.length !== 1) throw new Error(`generic question effects ${askResults.length}`);

		console.log("MANUAL_INSTALLED_5_0_1", JSON.stringify({
			version,
			sessionPath,
			durableSessionId,
			idleAcquireCancelled: true,
			restartGeneration: true,
			oldNativePid,
			oldNativePidGone: true,
			refusedBeforeAdmission: true,
			freshPostReleaseInputs: 1,
			requesterConnectionId: true,
			privateQuestionId: card.actionId,
			explicitQuestionEffects: askResults.length,
			gatewayReconnect: true,
		}));
	} finally {
		if (lease && lease.phase !== "mutating") {
			await maintenanceRequest(gatewayBase, harness?.token ?? "", {
				...lease,
				operation: "cancel",
			}).catch(() => {});
		}
		for (const socket of sockets) socket.socket.close();
		await stopGateway(gateway);
		if (harness) await harness.stop();
		if (harness && existsSync(harness.home)) {
			writeFileSync(join(harness.home, "cleanup-failed"), "fixture root remained");
			throw new Error(`fixture root remained: ${harness.home}`);
		}
	}
}

await main();
