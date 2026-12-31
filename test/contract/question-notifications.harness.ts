import {
	mkdirSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { ServerWebSocket, Subprocess } from "bun";
import type { Envelope } from "../../src/protocol.ts";
import { testTrashEnv } from "../fixtures/owned-temp.ts";

export const QUESTION_ROOT = new URL("../..", import.meta.url).pathname;

export type SocketClient = {
	readonly socket: WebSocket;
	readonly events: Envelope[];
	wait(label: string, predicate: (event: Envelope) => boolean, from?: number): Promise<Envelope>;
	close(): Promise<void>;
};

export type GatewayProcess = {
	readonly process: Subprocess<"ignore", "pipe", "pipe">;
	readonly readers: readonly ReadableStreamDefaultReader<Uint8Array>[];
	readonly output: () => string;
};

type RpcPeer = {
	readonly kind: "gateway";
};

// Bun accepts connection headers here; DOM's constructor declaration omits Bun's options overload.
const AuthenticatedWebSocket = WebSocket as {
	new (url: string | URL, options?: Bun.WebSocketOptions): WebSocket;
};

export function freePort(): number {
	const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	const port = probe.port as number;
	probe.stop(true);
	return port;
}

export async function within<T>(promise: Promise<T>, label: string, timeoutMs = 10_000): Promise<T> {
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

export function startQuestionRpc() {
	const peers = new Set<ServerWebSocket<RpcPeer>>();
	const pendingQuestions = new Map<string, Record<string, unknown>>();
	let entries: Record<string, unknown>[] = [];
	let sessionId: string | null = null;
	const sessions = new Map<string, { sessionId: string; sessionPath: string; status: string; role: string; conv: string; workId?: string }>();
	const workEntries = new Map<string, Record<string, unknown>[]>();
	const promptedWorks = new Set<string>();
	const workWaiters = new Map<string, (() => void)[]>();
	// Persist the same native entries the RPC returns. Cold notification recovery reads this authority.
	const persist = (sid: string, selected: readonly Record<string, unknown>[]) => {
		const session = sessions.get(sid);
		if (!session) return;
		writeFileSync(session.sessionPath, [{ type: "session", id: sid }, ...selected]
			.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
	};
	const server = Bun.serve<RpcPeer>({
		hostname: "127.0.0.1",
		port: 0,
		fetch(req, srv) {
			return srv.upgrade(req, { data: { kind: "gateway" } })
				? undefined
				: new Response("upgrade failed", { status: 400 });
		},
		websocket: {
			open(ws) {
				peers.add(ws);
			},
			message(ws, raw) {
				const message = JSON.parse(String(raw)) as Record<string, unknown>;
				if (message.type === "extension_ui_response") {
					const id = typeof message.id === "string" ? message.id : "";
					if (pendingQuestions.delete(id)) {
						ws.send(JSON.stringify({
							type: "question_resolved",
							sessionId,
							id,
							outcome: message.cancelled === true ? "cancelled" : "answered",
							answers: message.answers ?? {},
							comment: message.comment ?? "",
						}));
					}
					return;
				}
				const id = typeof message.id === "string" ? message.id : null;
				const type = typeof message.type === "string" ? message.type : "";
				if (!id) return;
				let data: unknown = {};
				switch (type) {
					case "zgw_transport_info":
						data = { previousFailure: null };
						break;
					case "get_protocol_info":
						data = { mode: "multi" };
						break;
					case "open_session": {
						const context = message.context as Record<string, string> | undefined;
						const workId = context?.zgw_work;
						const openedId = workId ? `rpc-work-${workId}` : "rpc-question-main";
						if (!workId) sessionId = openedId;
						sessions.set(openedId, { sessionId: openedId, sessionPath: String(message.sessionPath),
							status: "open", role: workId ? "work" : "main", conv: context?.zgw_conv ?? "main", ...(workId ? { workId } : {}) });
						persist(openedId, workEntries.get(openedId) ?? (workId ? [] : entries));
						data = {
							sessionId: openedId,
							state: {
								isStreaming: false,
								autoCompactionEnabled: true,
								pendingQuestions: [...pendingQuestions.values()],
							},
						};
						break;
					}
					case "get_state":
						// Bug 369: like the engine, every state reports the session's thinking level.
						data = { thinkingLevel: "high" };
						break;
					case "list_sessions":
						data = { sessions: [...sessions.values()] };
						break;
					case "extension_request":
						if (message.name === "zgw.work_identity") data = sessions.get(String(message.sessionId)) ?? {};
						break;
					case "prompt": {
						const workId = sessions.get(String(message.sessionId))?.workId;
						if (workId) {
							promptedWorks.add(workId);
							for (const resolve of workWaiters.get(workId) ?? []) resolve();
							workWaiters.delete(workId);
						}
						data = { disposition: "started" };
						break;
					}
					case "get_entries":
						{
							const selected = workEntries.get(String(message.sessionId)) ?? (String(message.sessionId) === sessionId ? entries : []);
							const linked: Record<string, unknown>[] = selected.map((entry, index) => ({ parentId: index === 0 ? null : selected[index - 1]?.id ?? null, ...entry }));
							const since = message.since === undefined ? -1 : linked.findIndex((entry) => entry.id === message.since);
							if (message.since !== undefined && since < 0) {
								ws.send(JSON.stringify({ type: "response", id, command: type, success: false, error: `Entry not found: ${String(message.since)}` }));
								return;
							}
							data = { entries: linked.slice(since + 1), leafId: selected.at(-1)?.id ?? null };
						}
						break;
				}
				ws.send(JSON.stringify({ type: "response", id, command: type, success: true, data }));
			},
			close(ws) {
				peers.delete(ws);
			},
		},
	});
	/** `deadlineAtMs` makes it an optional question; without it main's question is released by the gateway at once. */
	const emitQuestion = (id: string, title: string, question: string, deadlineAtMs?: number): void => {
		if (!sessionId) throw new Error("question session is not open");
		const frame = {
			type: "extension_ui_request",
			sessionId,
			id,
			method: "question",
			questions: [{
				id: `${id}-answer`,
				header: title,
				question,
				options: [{ label: "Yes" }, { label: "No" }],
			}],
			...(deadlineAtMs === undefined ? {} : { deadlineAtMs }),
		};
		pendingQuestions.set(id, frame);
		for (const peer of peers) peer.send(JSON.stringify(frame));
	};
	/** Sends [event] (an omo event of the open session, such as `message_update`) to the gateway. */
	const emitEvent = (event: Record<string, unknown>): void => {
		if (!sessionId) throw new Error("question session is not open");
		for (const peer of peers) peer.send(JSON.stringify({ ...event, sessionId }));
	};
	return {
		url: `ws://127.0.0.1:${server.port}`,
		emitQuestion,
		emitEvent,
		appendEntry(entry: Record<string, unknown>, live = true) {
			entries.push(entry);
			if (sessionId) persist(sessionId, entries);
			if (live) {
				emitEvent({ type: "message_end", message: entry.message });
				emitEvent({ type: "entry_appended", entry });
			}
		},
		setEntries(value: Record<string, unknown>[]) {
			entries = value;
			if (sessionId) persist(sessionId, entries);
		},
		waitForWorkPrompt(workId: string): Promise<void> {
			if (promptedWorks.has(workId)) return Promise.resolve();
			return within(new Promise<void>((resolve) => workWaiters.set(workId, [...(workWaiters.get(workId) ?? []), resolve])), "native work prompt");
		},
		appendWorkEntry(workId: string, entry: Record<string, unknown>, live = true) {
			const sid = `rpc-work-${workId}`;
			workEntries.set(sid, [...(workEntries.get(sid) ?? []), entry]);
			persist(sid, workEntries.get(sid) ?? []);
			if (live) {
				for (const peer of peers) {
					peer.send(JSON.stringify({ type: "message_end", sessionId: sid, message: entry.message }));
					peer.send(JSON.stringify({ type: "entry_appended", sessionId: sid, entry }));
				}
			}
		},
		stop: () => server.stop(true),
	};
}

export type SpawnedGateway = GatewayProcess & {
	/** Resolves when the gateway says that it listens. Rejects with its output when it ends before that. */
	readonly ready: Promise<void>;
};

type GatewayOptions = {
	readonly agentsOpen?: boolean;
	readonly main?: string | undefined;
	readonly preload?: string;
	readonly path?: string;
	readonly tlsPort?: number;
};

/**
 * `agentsOpen`: improvement 592, the gateway starts through the test-only open entry (test/fixtures/agent-open-gateway.ts) for the
 * agent cases that check unlocked agent behaviour; every other case runs the shipped entry with the agent lock on.
 * `main`: the gateway's file, for a mutant of it. `preload`: a file Bun loads before the gateway. `path`: the gateway's PATH, for a test
 * that brings programs of its own. `tlsPort`: the encrypted port of the phones.
 */
export function spawnQuestionGateway(root: string, port: number, lanPort: number, rpcUrl: string, options: GatewayOptions = {}): SpawnedGateway {
	const tokenFile = join(root, "secrets", "omo-ws-token");
	mkdirSync(join(root, "secrets"), { recursive: true });
	mkdirSync(join(root, "data"), { recursive: true });
	mkdirSync(join(root, "sessions"), { recursive: true });
	mkdirSync(join(root, "work"), { recursive: true });
	writeFileSync(tokenFile, "question-contract-token");
	// Preserve the toolchain environment, not settings, paths or credential overrides from another gateway.
	const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("ZGW_") && key !== "ZIGMINI_HOME"));
	const child = Bun.spawn(["bun", ...(options.preload ? ["--preload", options.preload] : []), ...(options.agentsOpen ? ["test/fixtures/agent-open-gateway.ts"] : []), options.main ?? "src/main.ts"], {
		cwd: QUESTION_ROOT,
		env: {
			...inherited,
			...(options.path ? { PATH: options.path } : {}),
			HOME: root,
			ZIGMINI_HOME: root,
			ZGW_HOST: "127.0.0.1",
			ZGW_PORT: String(port),
			ZGW_LAN_HOST: "127.0.0.1",
			ZGW_LAN_PORT: String(lanPort),
			...(options.tlsPort ? { ZGW_LAN_TLS_PORT: String(options.tlsPort) } : {}),
			ZGW_DATA_DIR: join(root, "data"),
			ZGW_TRANSCRIPT_DIR: join(root, "transcripts"),
			ZGW_MEDIA_DIR: join(root, "media"),
			ZGW_WEB_DIR: join(QUESTION_ROOT, "web"),
			ZGW_OMO_URL: rpcUrl,
			ZGW_OMO_TOKEN_FILE: tokenFile,
			ZGW_OMO_CWD: join(root, "work"),
			ZGW_OMO_SESSION_DIR: join(root, "sessions"),
			ZGW_SESSION_SWEEP_MS: "600000",
			ZGW_REMINDER_TICK_MS: "600000",
			...testTrashEnv(join(root, "test-trash")),
		},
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
	ready.promise.catch(() => {});
	return { process: child, readers, output: () => output, ready: ready.promise };
}

export async function startQuestionGateway(...args: Parameters<typeof spawnQuestionGateway>): Promise<GatewayProcess> {
	const gateway = spawnQuestionGateway(...args);
	try {
		await within(gateway.ready, "gateway startup", 20_000);
		return gateway;
	} catch (error) {
		await stopQuestionGateway(gateway);
		throw error;
	}
}

export async function stopQuestionGateway(gateway: GatewayProcess | null): Promise<void> {
	if (!gateway) return;
	if (gateway.process.exitCode === null) gateway.process.kill("SIGTERM");
	await within(gateway.process.exited, "gateway exit");
	for (const reader of gateway.readers) await reader.cancel().catch(() => {});
}

export async function connectSocket(url: string, headers?: Record<string, string>): Promise<SocketClient> {
	const socket = new AuthenticatedWebSocket(url, headers ? { headers } : undefined);
	const events: Envelope[] = [];
	const waiters: {
		readonly from: number;
		readonly predicate: (event: Envelope) => boolean;
		readonly resolve: (event: Envelope) => void;
	}[] = [];
	const opened = Promise.withResolvers<void>();
	socket.addEventListener("open", () => opened.resolve());
	socket.addEventListener("error", () => opened.reject(new Error(`websocket failed: ${url}`)));
	socket.addEventListener("message", (message) => {
		const event = JSON.parse(String(message.data)) as Envelope;
		events.push(event);
		for (const waiter of [...waiters]) {
			if (events.length <= waiter.from || !waiter.predicate(event)) continue;
			waiters.splice(waiters.indexOf(waiter), 1);
			waiter.resolve(event);
		}
	});
	await within(opened.promise, `websocket open: ${url}`);
	const wait = (label: string, predicate: (event: Envelope) => boolean, from = 0): Promise<Envelope> => {
		const existing = events.slice(from).find(predicate);
		if (existing) return Promise.resolve(existing);
		return within(
			new Promise<Envelope>((resolve) => waiters.push({ from, predicate, resolve })),
			label,
		);
	};
	const close = async (): Promise<void> => {
		if (socket.readyState === WebSocket.CLOSED) return;
		const closed = Promise.withResolvers<void>();
		socket.addEventListener("close", () => closed.resolve(), { once: true });
		socket.close();
		await within(closed.promise, `websocket close: ${url}`);
	};
	return { socket, events, wait, close };
}
