import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { Server, ServerWebSocket, Subprocess } from "bun";
import type { OmoEvent } from "../../src/omo/client.ts";
import type { Envelope } from "../../src/protocol.ts";
import { freePort, isolatedBridgeEnvironment, startHarness, waitForLine, within, type Harness, type HarnessOptions } from "../contract/harness.ts";
import { isolatedQ03Environment } from "./attachments/runtime/live-q03-env.ts";
import { enrollDevice } from "./enroll-device.ts";
import { frontendProxy, type FrontendProxy } from "./frontend-proxy.ts";
import { seedInbox } from "./seed-inbox.ts";
import { testTrashEnv } from "./owned-temp.ts";

const ROOT = new URL("../..", import.meta.url).pathname;

export function inboxGatewayInheritedEnvironment(
	inherited: Readonly<Record<string, string | undefined>>, q03: boolean,
): Record<string, string | undefined> {
	return q03 ? isolatedQ03Environment(inherited) : isolatedBridgeEnvironment(inherited);
}

export interface InboxSocket {
	readonly socket: WebSocket;
	readonly events: Envelope[];
	readonly closed: Promise<{ code: number; reason: string }>;
	wait(predicate: (event: Envelope) => boolean, after?: number, timeoutMs?: number): Promise<Envelope>;
	close(): Promise<void>;
}

export async function connectInboxSocket(url: string, headers: Record<string, string> = {}): Promise<InboxSocket> {
	const socket = new WebSocket(url, { headers } as unknown as string[]);
	const opened = Promise.withResolvers<void>();
	const closed = Promise.withResolvers<{ code: number; reason: string }>();
	const events: Envelope[] = [];
	const waiters = new Set<{
		predicate: (event: Envelope) => boolean;
		resolve: (event: Envelope) => void;
		reject: (error: Error) => void;
	}>();
	socket.onopen = () => opened.resolve();
	socket.onerror = () => opened.reject(new Error("inbox_socket_error"));
	socket.onclose = (event) => {
		closed.resolve({ code: event.code, reason: event.reason });
		opened.reject(new Error(`inbox_socket_closed:${event.code}`));
		for (const waiter of [...waiters]) waiter.reject(new Error(`inbox_socket_closed:${event.code}`));
	};
	socket.onmessage = (message) => {
		const event = JSON.parse(String(message.data)) as Envelope;
		events.push(event);
		for (const waiter of [...waiters]) if (waiter.predicate(event)) waiter.resolve(event);
	};
	const wait: InboxSocket["wait"] = (predicate, after = 0, timeoutMs = 30_000) => {
		const existing = events.slice(after).find(predicate);
		if (existing) return Promise.resolve(existing);
		return new Promise((resolve, reject) => {
			const finish = () => { clearTimeout(timer); waiters.delete(waiter); };
			const waiter = {
				predicate,
				resolve: (event: Envelope) => { finish(); resolve(event); },
				reject: (error: Error) => { finish(); reject(error); },
			};
			const timer = setTimeout(() => waiter.reject(new Error("inbox_event_timeout")), timeoutMs);
			waiters.add(waiter);
		});
	};
	try {
		await within(opened.promise, "inbox websocket open", 10_000);
		return {
			socket, events, closed: closed.promise, wait,
			async close() {
				if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) socket.close();
				await within(closed.promise, "inbox websocket close", 10_000);
			},
		};
	} catch (error) {
		socket.close();
		throw error;
	}
}

export interface InboxDevice {
	readonly id: string;
	request(path: string, init?: RequestInit): Promise<Response>;
	connect(notifyOnly?: boolean): Promise<InboxSocket>;
}

export interface InboxServer {
	readonly webUrl: string;
	readonly appUrl: string;
	readonly dataDir: string;
	readonly mainPath: string;
	readonly ids: ReturnType<typeof seedInbox>;
	readonly harness: Harness;
	readonly rpcEvents: readonly OmoEvent[];
	readonly rpcCommands: readonly OmoEvent[];
	readonly mainSessionId: string | null;
	readonly gatewayPid: number | null;
	waitRpc(label: string, predicate: (event: OmoEvent) => boolean, after?: number, timeoutMs?: number): Promise<OmoEvent>;
	/** Display QA only: insert a synthetic native frame on the existing owning proxy. */
	injectRpc(event: OmoEvent): void;
	pair(): Promise<InboxDevice>;
	restart(whileStopped?: () => Promise<void>): Promise<void>;
	/**
	 * Bug 453 (needs `rpcRelay`): the bridge fails the gateway's link (its fail(): the link's engine connection and retained
	 * dialogs are dropped), as when the gateway stops reading its frames. The relay stops reading and the fixture floods the
	 * link with reads of the main session until the bridge logs the loss: `gateway_frontend_backpressure` when the bridge's
	 * buffer for the link fills first, `omo_requester_disconnected` when the engine's queue to the bridge fills first.
	 * Then it drops the link; the gateway's next link reaches the bridge only after `whileDetached`. Resolves with the reason.
	 */
	failRpcLink(whileDetached?: () => Promise<void>): Promise<string>;
	log(): string;
	stop(): Promise<void>;
}

type RpcLink = {
	readonly connectionId: string | null;
	upstream: WebSocket | null;
	pending: string[];
	mainOpens: Set<string>;
	mainSessionId: string | null;
	inject?: (event: OmoEvent) => void;
	closed: ReturnType<typeof Promise.withResolvers<void>>;
};

/** Every cleanup phase runs; earlier failures cannot bypass owned-process teardown. */
export async function cleanupInbox(
	server: Pick<InboxServer, "stop">,
	sockets: readonly Pick<InboxSocket, "close">[],
	releaseGate?: () => Promise<void>,
): Promise<void> {
	const errors: unknown[] = [];
	if (releaseGate) {
		try { await releaseGate(); }
		catch (error) { errors.push(error); }
	}
	const results = await Promise.allSettled(sockets.map((socket) => Promise.resolve().then(() => socket.close())));
	for (const result of results) if (result.status === "rejected") errors.push(result.reason);
	try { await server.stop(); }
	catch (error) { errors.push(error); }
	if (errors.length) throw new AggregateError(errors, "inbox cleanup phases failed");
}

/**
 * Real gateway process, normal device authentication and an isolated pinned OMO.
 * Optional extensions are test-only probes, never production configuration.
 */
export async function startInboxServer(options: {
	cleanupRoot?: (root: string) => Promise<void>;
	omoBin?: string;
	modelFixture?: string;
	modelGeometry?: { readonly contextWindow: number; readonly maxTokens: number };
	omoConfig?: HarnessOptions["omoConfig"];
	/** Isolated provider probes supply an explicit credential boundary, never a copied production home. */
	inheritedEnv?: Readonly<Record<string, string | undefined>>;
	extensions?: readonly string[];
	agentFiles?: HarnessOptions["agentFiles"];
	approvalTimeoutMs?: number;
	/** Select a test gateway generation without replacing its native host or data. */
	gatewayEntry?: () => string;
	/** Improvement 592: start this tree's gateway through the test-only open entry, for cases that check unlocked agent behaviour. */
	agentsOpen?: boolean;
	/** Raw process stdout only, never the fixture's owning RPC proxy. */
	gatewayLog?: { write(text: string): void; end(): void };
	/** Test-owned resources or historical DB fixtures, before the gateway opens them. */
	prepare?: (harness: Harness, dataDir: string) => void | Promise<void>;
	/** Extra gateway environment, e.g. short ZGW_WATCH_* thresholds. */
	env?: Readonly<Record<string, string>>;
	/** Q03 only: the test-owned subscription host boundary. */
	q03?: HarnessOptions["q03"];
	/** Bug 453: a pausable TCP relay between the gateway's RPC link and the bridge, for failRpcLink. */
	rpcRelay?: boolean;
} = {}): Promise<InboxServer> {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-inbox-server-")));
	const dataDir = join(root, "data");
	const webPort = freePort();
	const appPort = freePort();
	const webUrl = `http://127.0.0.1:${webPort}`;
	const appUrl = `http://127.0.0.1:${appPort}`;
	let harness: Harness | undefined;
	let gateway: Subprocess<"ignore", "pipe", "pipe"> | undefined;
	let drain: Promise<void> | undefined;
	let rpcObserver: Server<RpcLink> | undefined;
	const rpcLinks = new Set<RpcLink>();
	let relay: FrontendProxy | undefined;
	/** While failRpcLink holds the gateway away from the bridge, new links wait here. */
	let held: (() => void)[] | null = null;
	const rpcEvents: OmoEvent[] = [];
	let mainSessionId: string | null = null;
	const rpcWaiters = new Set<{
		predicate: (event: OmoEvent) => boolean;
		resolve: (event: OmoEvent) => void;
		reject: (error: Error) => void;
	}>();
	const waitRpc: InboxServer["waitRpc"] = (label, predicate, after = rpcEvents.length, timeoutMs = 30_000) => {
		const existing = rpcEvents.slice(after).find(predicate);
		if (existing) return Promise.resolve(existing);
		return new Promise((resolve, reject) => {
			const finish = () => { clearTimeout(timer); rpcWaiters.delete(waiter); };
			const waiter = {
				predicate,
				resolve: (event: OmoEvent) => { finish(); resolve(event); },
				reject: (error: Error) => { finish(); reject(error); },
			};
			const timer = setTimeout(() => waiter.reject(new Error(
				`inbox_rpc_event_timeout:${label}; source=${mainSessionId}; saw=${rpcEvents.slice(after).slice(-100).map((event) => event.type).join(",")}`,
			)), timeoutMs);
			rpcWaiters.add(waiter);
		});
	};
	const output: string[] = [];
	const wire: { direction: string; frame: OmoEvent }[] = [];
	let stopPromise: Promise<void> | undefined;

	const stopGateway = async () => {
		const owned = gateway;
		if (!owned) return;
		if (owned.exitCode === null) owned.kill("SIGTERM");
		try {
			await within(owned.exited, "inbox gateway exit", 30_000);
		} catch (error) {
			// A failed graceful shutdown must not leave this test's gateway behind.
			owned.kill("SIGKILL");
			await within(owned.exited, "inbox forced gateway exit", 10_000);
			if (drain) await within(drain, "inbox forced gateway pipe drain", 10_000);
			gateway = undefined;
			drain = undefined;
			throw error;
		}
		if (drain) await within(drain, "inbox gateway pipe drain", 30_000);
		gateway = undefined;
		drain = undefined;
	};
	const stop = (): Promise<void> => {
		if (stopPromise) return stopPromise;
		stopPromise = (async () => {
			const errors: unknown[] = [];
			try { await stopGateway(); } catch (error) { errors.push(error); }
			try {
				rpcObserver?.stop(true);
				held = null;
				await within(Promise.all([...rpcLinks].map((link) => {
					if (link.upstream) link.upstream.close();
					else link.closed.resolve();
					return link.closed.promise;
				})), "inbox RPC observer connections close", 10_000);
			} catch (error) { errors.push(error); }
			try { await relay?.stop(); } catch (error) { errors.push(error); }
			for (const waiter of [...rpcWaiters]) waiter.reject(new Error("inbox_fixture_stopped"));
			try { await harness?.stop(); } catch (error) { errors.push(error); }
			const evidence = options.q03 ? undefined : process.env.ZGW_TEST_EVIDENCE_DIR;
			if (evidence) {
				const archive = join(evidence, basename(root));
				mkdirSync(archive, { recursive: true });
				writeFileSync(join(archive, "gateway.log"), output.join(""));
				writeFileSync(join(archive, "rpc-wire.jsonl"), wire.map((event) => JSON.stringify(event)).join("\n"));
			}
			if (!gateway || gateway.exitCode !== null || gateway.signalCode !== null) {
				if (options.cleanupRoot) await options.cleanupRoot(root);
				else rmSync(root, { recursive: true, force: true });
			}
			if (existsSync(root)) errors.push(new Error(`inbox process still live; retained ${root}`));
			if (errors.length) throw new AggregateError(errors, "inbox cleanup failed");
		})();
		return stopPromise;
	};
	try {
		harness = await startHarness({ cleanupRoot: options.cleanupRoot, omoBin: options.omoBin, workUrl: webUrl, extensions: options.extensions, agentFiles: options.agentFiles,
			modelFixture: options.modelFixture, modelGeometry: options.modelGeometry, omoConfig: options.omoConfig, inheritedEnv: options.inheritedEnv, q03: options.q03 });
		const active = harness;
		const mainPath = join(active.sessionDir, "zgw-main.jsonl");
		const ids = seedInbox(dataDir, mainPath);
		await options.prepare?.(active, dataDir);
		if (options.rpcRelay) relay = await frontendProxy(Number(new URL(active.url).port));
		const bridgeUrl = relay?.url ?? active.url;
		// Observe the gateway's actual owning RPC connection. Every wire message
		// is forwarded unchanged; this server synthesizes no engine response,
		// permission binding, receipt, or lifecycle event.
		rpcObserver = Bun.serve<RpcLink>({
			hostname: "127.0.0.1", port: 0,
			async fetch(req, server) {
				if (req.headers.get("authorization") !== `Bearer ${active.token}`) return new Response("unauthorized", { status: 401 });
				if (req.headers.has("origin")) return new Response("forbidden", { status: 403 });
				if (new URL(req.url).pathname === "/internal/maintenance") {
					return fetch(new URL("/internal/maintenance", active.url.replace(/^ws/, "http")), {
						method: req.method, headers: req.headers, body: await req.arrayBuffer(), redirect: "error",
					});
				}
				return server.upgrade(req, {
					data: {
						connectionId: req.headers.get("x-zgw-connection-id"),
						upstream: null, pending: [], mainOpens: new Set(), mainSessionId: null,
						closed: Promise.withResolvers<void>(),
					},
				}) ? undefined : new Response("upgrade required", { status: 426 });
			},
			websocket: {
				open(socket) {
					const link = socket.data;
					link.inject = (event) => socket.send(JSON.stringify(event));
					rpcLinks.add(link);
					if (held) held.push(() => attach(socket));
					else attach(socket);
				},
				message(socket, message) {
					const raw = String(message);
					const frame = JSON.parse(raw) as OmoEvent;
					wire.push({ direction: "gateway-to-native", frame });
					if (frame.type === "open_session" && frame.sessionPath === mainPath && typeof frame.id === "string") {
						socket.data.mainOpens.add(frame.id);
					}
					if (socket.data.upstream?.readyState === WebSocket.OPEN) socket.data.upstream.send(raw);
					else socket.data.pending.push(raw);
				},
				close(socket) {
					if (socket.data.upstream) socket.data.upstream.close();
					else {
						rpcLinks.delete(socket.data);
						socket.data.closed.resolve();
					}
				},
			},
		});
		function attach(socket: ServerWebSocket<RpcLink>): void {
			const link = socket.data;
			if (socket.readyState !== WebSocket.OPEN) return;
			const upstream = new WebSocket(bridgeUrl, {
				headers: { Authorization: `Bearer ${active.token}`,
					...(link.connectionId ? { "x-zgw-connection-id": link.connectionId } : {}) },
			} as unknown as string[]);
			link.upstream = upstream;
			upstream.onopen = () => {
				for (const raw of link.pending.splice(0)) upstream.send(raw);
			};
			upstream.onmessage = (message) => {
				const raw = String(message.data);
				const frame = JSON.parse(raw) as OmoEvent;
				wire.push({ direction: "native-to-gateway", frame });
				if (frame.type === "response" && typeof frame.id === "string" && link.mainOpens.delete(frame.id)) {
					const data = frame.data as { sessionId?: unknown } | undefined;
					if (frame.success === true && typeof data?.sessionId === "string") {
						mainSessionId = data.sessionId;
						link.mainSessionId = data.sessionId;
					}
				}
				if (frame.type !== "response") {
					rpcEvents.push(frame);
					for (const waiter of [...rpcWaiters]) if (waiter.predicate(frame)) waiter.resolve(frame);
				}
				if (socket.readyState === WebSocket.OPEN) socket.send(raw);
			};
			upstream.onerror = () => socket.close(1011, "fixture upstream error");
			upstream.onclose = (event) => {
				link.closed.resolve();
				rpcLinks.delete(link);
				socket.close(event.code === 1006 ? 1011 : event.code, event.reason);
			};
		}
		const observedOmoUrl = `ws://127.0.0.1:${rpcObserver.port}`;
		const startGateway = async () => {
			const entry = options.gatewayEntry ? [options.gatewayEntry()]
				: [...(options.agentsOpen ? [join(ROOT, "test/fixtures/agent-open-gateway.ts")] : []), join(ROOT, "src/main.ts")];
			gateway = Bun.spawn(["bun", ...entry], {
				cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe",
				env: {
					...inboxGatewayInheritedEnvironment(process.env, options.q03 !== undefined),
					HOME: root, ZGW_HOME: active.home, ZIGMINI_HOME: active.home,
					ZGW_PORT: String(webPort), ZGW_HOST: "127.0.0.1",
					ZGW_LAN_PORT: String(appPort), ZGW_LAN_HOST: "127.0.0.1",
					ZGW_DATA_DIR: dataDir, ZGW_WEB_DIR: join(ROOT, "web"),
					ZGW_OMO_URL: observedOmoUrl, ZGW_OMO_TOKEN_FILE: join(active.home, "secrets", "omo-ws-token"),
					ZGW_OMO_CWD: active.workDir, ZGW_OMO_SESSION_DIR: active.sessionDir,
					ZGW_OMO_PERMISSION_PRESET: "read-only",
					...(options.approvalTimeoutMs === undefined ? {} : { ZGW_APPROVAL_TIMEOUT_MS: String(options.approvalTimeoutMs) }),
					ZGW_TRANSCRIPT_DIR: join(root, "transcripts"), ZGW_MEDIA_DIR: join(root, "media"),
					ZGW_MEDIA_HOST_DIR: "", ZGW_STT_TOKEN_FILE: "", ZGW_TTS_TOKEN_FILE: "",
					ZGW_NOTION_TOKEN_FILE: join(root, "no-notion-token"), ZGW_SCHEDULE_FILE: join(root, "schedule.json"),
					...testTrashEnv(join(root, "test-trash")),
					...options.env,
				},
			});
			const monitor = waitForLine(gateway, /zigmini-gateway listening/, "inbox gateway", 30_000,
				(text, source) => {
					output.push(text);
					if (source === "stdout") options.gatewayLog?.write(text);
				});
			drain = monitor.drained.finally(() => options.gatewayLog?.end());
			await monitor.ready;
			const control = await connectInboxSocket(webUrl.replace("http:", "ws:") + "/ws");
			try {
				const ready = control.wait((event) => {
					const data = event.data as { omo?: string; status?: string };
					return (event.type === "state.snapshot" && data.omo === "ready") ||
						(event.type === "omo.status" && data.status === "ready");
				});
				control.socket.send(JSON.stringify({ type: "hello", data: { client: "inbox-fixture", version: "1" } }));
				await ready;
				const commands = await fetch(`${webUrl}/api/commands?conv=main`, { signal: AbortSignal.timeout(30_000) });
				if (!commands.ok) throw new Error(`inbox_main_admission:${commands.status}`);
			} finally {
				await control.close();
			}
		};
		await startGateway();
		return {
			webUrl, appUrl, dataDir, mainPath, ids, harness: active,
			rpcEvents, waitRpc,
			injectRpc(event) {
				const owners = [...rpcLinks].filter((link) => link.mainSessionId !== null && link.mainSessionId === mainSessionId);
				const owner = owners[0];
				if (owners.length !== 1 || !owner?.inject || owner.mainSessionId === null) throw new Error("inbox_main_proxy_not_owned");
				owner.inject({ ...event, sessionId: owner.mainSessionId });
			},
			get gatewayPid() { return gateway?.pid ?? null; },
			get rpcCommands() { return wire.filter((event) => event.direction === "gateway-to-native").map((event) => event.frame); },
			get mainSessionId() { return mainSessionId; },
			async pair() {
				const headers = { "user-agent": "zigmini-android/task7-contract" };
				const { id, credential } = await enrollDevice(webUrl, appUrl, active.home, headers["user-agent"]);
				const auth = { ...headers, authorization: `Bearer ${credential}` };
				return {
					id,
					request: (path, init = {}) => fetch(`${appUrl}${path}`, {
						...init, headers: { ...auth, ...Object.fromEntries(new Headers(init.headers)) },
						signal: init.signal ?? AbortSignal.timeout(30_000),
					}),
					connect: (notifyOnly = false) => connectInboxSocket(appUrl.replace("http:", "ws:") + "/ws" + (notifyOnly ? "?role=notify" : ""), auth),
				};
			},
			async restart(whileStopped) {
				if (stopPromise) throw new Error("inbox_fixture_stopped");
				await stopGateway();
				await within(Promise.all([...rpcLinks].map((link) => link.closed.promise)), "stopped gateway RPC links close", 10_000);
				await whileStopped?.();
				await startGateway();
			},
			async failRpcLink(whileDetached) {
				if (!relay) throw new Error("inbox_rpc_relay_missing");
				const owners = [...rpcLinks].filter((link) => link.upstream?.readyState === WebSocket.OPEN && link.mainSessionId !== null);
				const owner = owners[0];
				if (owners.length !== 1 || !owner?.upstream || owner.mainSessionId === null) throw new Error("inbox_main_proxy_not_owned");
				held = [];
				relay.pause();
				let lost = false;
				const LOST = /requester \S+ lost: (gateway_frontend_backpressure|omo_requester_disconnected)/;
				const failed = active.waitForOutput(LOST, "bridge fails the gateway link", 60_000).then(() => { lost = true; });
				try {
					// Each answer is a whole read of the main session; the bridge queues them for the link that no longer reads.
					for (let i = 0; !lost && i < 20_000; i++) {
						owner.upstream.send(JSON.stringify({ type: "get_entries", id: `zgw-fixture-flood-${i}`, sessionId: owner.mainSessionId }));
						if (i % 64 === 63) await new Promise((resolve) => setImmediate(resolve));
					}
					await failed;
					relay.sever();
					await whileDetached?.();
					return LOST.exec(active.processLog())?.[1] ?? "unknown";
				} finally {
					const opens = held ?? [];
					held = null;
					for (const open of opens) open();
				}
			},
			log: () => output.join("") + active.processLog(),
			stop,
		};
	} catch (error) {
		try { await stop(); }
		catch (cleanup) { throw new AggregateError([error, cleanup], "inbox startup and cleanup failed"); }
		throw error;
	}
}

if (import.meta.main) {
	const server = await startInboxServer();
	console.log(`READY ${JSON.stringify({ webUrl: server.webUrl, appUrl: server.appUrl, ids: server.ids })}`);
	console.log("Seed records prove display only. Resume uses real OMO; native permission receipt correlation remains unresolved.");
	const stopped = Promise.withResolvers<void>();
	let stopping = false;
	const shutdown = () => {
		if (stopping) return;
		stopping = true;
		void server.stop().then(stopped.resolve, stopped.reject);
	};
	process.once("SIGINT", shutdown);
	process.once("SIGTERM", shutdown);
	await stopped.promise;
}
