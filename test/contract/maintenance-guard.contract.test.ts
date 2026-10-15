import { expect, test } from "bun:test";
import {
	chmodSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";
import type { Envelope } from "../../src/protocol.ts";
import { maintenanceLease } from "../../src/maintenance.ts";
import { OmoClient } from "../../src/omo/client.ts";

const ROOT = new URL("../..", import.meta.url).pathname;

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

function watch(
	proc: Subprocess<"ignore", "pipe", "pipe">,
	pattern: RegExp,
	output: string[],
): { ready: Promise<void>; drained: Promise<void> } {
	const ready = Promise.withResolvers<void>();
	const decoder = new TextDecoder();
	const drain = async (stream: ReadableStream<Uint8Array>): Promise<void> => {
		const reader = stream.getReader();
		for (;;) {
			const { done, value } = await reader.read();
			if (done) return;
			const text = decoder.decode(value);
			output.push(text);
			if (pattern.test(output.join("").slice(-20_000))) ready.resolve();
		}
	};
	const drained = Promise.all([drain(proc.stdout), drain(proc.stderr)]).then(() => undefined);
	void drained.then(() => ready.reject(new Error(`process exited before ready: ${output.join("").slice(-2000)}`)));
	return { ready: ready.promise, drained };
}

async function fixture() {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-maintenance-http-")));
	const bridgePort = freePort();
	const gatewayPort = freePort();
	const lanPort = freePort();
	const controlPort = freePort();
	const token = "maintenance-owned-test-secret";
	for (const dir of ["run", "secrets", "sessions", "data", "work"]) {
		mkdirSync(join(home, dir), { recursive: true });
	}
	writeFileSync(join(home, "secrets/omo-ws-token"), token);
	const native = join(home, "maintenance-native");
	copyFileSync(join(ROOT, "test/fixtures/maintenance-native.ts"), native);
	chmodSync(native, 0o700);
	const inherited = { ...process.env };
	for (const key of Object.keys(inherited)) {
		if (/^(?:[A-Z][A-Z0-9]*_)?RPC_(?:HOST|SOCKET|SESSION)_/.test(key)) delete inherited[key];
	}
	const env = {
		...inherited,
		HOME: home,
		ZGW_HOME: home,
		ZIGMINI_HOME: home,
		ZGW_OMO_BIN: native,
		ZGW_OMO_SOCKET: join(home, "rpc.sock"),
		ZGW_OMO_PORT: String(bridgePort),
		ZGW_TEST_CONTROL_PORT: String(controlPort),
		ZGW_PORT: String(gatewayPort),
		ZGW_HOST: "127.0.0.1",
		ZGW_LAN_PORT: String(lanPort),
		ZGW_LAN_HOST: "127.0.0.1",
		ZGW_DATA_DIR: join(home, "data"),
		ZGW_TRANSCRIPT_DIR: join(home, "transcripts"),
		ZGW_MEDIA_DIR: join(home, "media"),
		ZGW_WEB_DIR: join(ROOT, "web"),
		ZGW_OMO_URL: `ws://127.0.0.1:${bridgePort}`,
		ZGW_OMO_TOKEN_FILE: join(home, "secrets/omo-ws-token"),
		ZGW_OMO_CWD: join(home, "work"),
		ZGW_OMO_SESSION_DIR: join(home, "sessions"),
		ZGW_SESSION_SWEEP_MS: "600000",
		ZGW_REMINDER_TICK_MS: "600000",
	};
	const output: string[] = [];
	const processes: { proc: Subprocess<"ignore", "pipe", "pipe">; watched: ReturnType<typeof watch> }[] = [];
	const launch = async (command: string[], pattern: RegExp) => {
		const proc = Bun.spawn(command, {
			cwd: ROOT,
			env,
			stdin: "ignore",
			stdout: "pipe",
			stderr: "pipe",
		});
		const watched = watch(proc, pattern, output);
		processes.push({ proc, watched });
		await within(watched.ready, `${command.at(-1)} ready`, 15_000);
		return proc;
	};
	let socket: WebSocket | undefined;
	let observer: OmoClient | undefined;
	try {
		const bridge = await launch(["bun", "host/omo-bridge/bridge.ts"], /omo bridge: ws:\/\//);
		await launch(["bun", "src/main.ts"], /zigmini-gateway listening/);
		const events: Envelope[] = [];
		const waiters: { from: number; predicate: (event: Envelope) => boolean; resolve: (event: Envelope) => void }[] = [];
		socket = new WebSocket(`ws://127.0.0.1:${gatewayPort}/ws`);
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
		const wait = (predicate: (event: Envelope) => boolean, from = 0) => {
			const existing = events.slice(from).find(predicate);
			if (existing) return Promise.resolve(existing);
			return new Promise<Envelope>((resolve) => waiters.push({ from, predicate, resolve }));
		};
		socket.send(JSON.stringify({ type: "hello" }));
		await within(
			wait((event) =>
				(event.type === "state.snapshot" && (event.data as { omo?: string }).omo === "ready") ||
				(event.type === "omo.status" && (event.data as { status?: string }).status === "ready"),
			),
			"gateway OMO ready",
			10_000,
		);
		const base = `http://127.0.0.1:${gatewayPort}`;
		const bridgeBase = `http://127.0.0.1:${bridgePort}`;
		const request = (path: string, body?: unknown, target = base, headers: Record<string, string> = {}) =>
			fetch(`${target}${path}`, {
				method: body === undefined ? "GET" : "POST",
				headers: { authorization: `Bearer ${token}`, ...headers },
				...(body === undefined ? {} : { body: JSON.stringify(body) }),
				signal: AbortSignal.timeout(20_000),
			});
		const guard = async (body: Record<string, unknown>) => {
			const response = await request("/internal/maintenance", body);
			const value: unknown = await response.json();
			if (!response.ok) throw new Error(`guard:${response.status}:${JSON.stringify(value)}`);
			return maintenanceLease(value);
		};
		const control = (path: string, body?: unknown) =>
			request(path, body, `http://127.0.0.1:${controlPort}`);
		const stop = async () => {
			socket?.close();
			observer?.stop();
			const errors: unknown[] = [];
			for (const { proc, watched } of [...processes].reverse()) {
				if (proc.exitCode === null) proc.kill("SIGTERM");
				try {
					await within(proc.exited, `process ${proc.pid} exit`, 10_000);
					await within(watched.drained, `process ${proc.pid} drain`, 10_000);
				} catch (error) {
					errors.push(error instanceof Error ? error : new Error(String(error)));
					if (proc.exitCode === null) proc.kill("SIGKILL");
					await proc.exited;
				}
			}
			const nativePidPath = join(home, "native-fixture.pid");
			if (existsSync(nativePidPath)) {
				try {
					process.kill(Number(readFileSync(nativePidPath, "utf8")), "SIGKILL");
				} catch (error) {
					if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) errors.push(error);
				}
			}
			rmSync(home, { recursive: true, force: true });
			if (errors.length) throw new AggregateError(errors, output.join("").slice(-4000));
		};
		return {
			home,
			bridge,
			events,
			socket,
			wait,
			request,
			guard,
			control,
			bridgeBase,
			setObserver(client: OmoClient) {
				observer = client;
			},
			stop,
		};
	} catch (error) {
		socket?.close();
		observer?.stop();
		for (const { proc } of [...processes].reverse()) {
			if (proc.exitCode === null) proc.kill("SIGKILL");
			await proc.exited;
		}
		rmSync(home, { recursive: true, force: true });
		throw error;
	}
}

test("actual HTTP guard fences bridge clients and owns native restart", async () => {
	const h = await fixture();
	try {
		const id = crypto.randomUUID();
		for (const [target, headers, status] of [
			[`http://127.0.0.1:${new URL(h.bridgeBase).port}`, { authorization: "" }, 401],
			[h.bridgeBase, { authorization: `Bearer maintenance-owned-test-secret`, origin: "http://browser" }, 403],
		] as const) {
			expect((await h.request("/internal/maintenance", { operation: "acquire", id }, target, headers)).status).toBe(status);
		}
		expect((await h.request("/api/commands")).status).toBe(200);
		let lease = await h.guard({ operation: "acquire", id });
		expect(lease.phase).toBe("held");
		expect(await (await h.request("/api/health")).json()).toMatchObject({ maintenanceHeld: true });
		expect((await h.request("/api/commands")).status).toBe(503);

		const refusedAt = h.events.length;
		h.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "refused-input" } }));
		expect(
			(await within(
				h.wait((event) => event.type === "error", refusedAt),
				"held gateway refusal",
				10_000,
			)).data,
		).toMatchObject({ message: "maintenance_held" });

		const observerReady = Promise.withResolvers<void>();
		const observer = new OmoClient(h.bridgeBase.replace("http", "ws"), "maintenance-owned-test-secret", {
			onEvent() {},
			onStatus(status) {
				if (status === "ready") observerReady.resolve();
			},
		});
		h.setObserver(observer);
		observer.start();
		await within(observerReady.promise, "observer ready", 10_000);
		await expect(observer.command("open_session", { sessionPath: "/must-not-open" })).rejects.toThrow(
			"maintenance_held",
		);

		lease = await h.guard({ ...lease, operation: "begin" });
		const oldGeneration = lease.generation;
		const oldNativePid = Number(readFileSync(join(h.home, "native-fixture.pid"), "utf8"));
		const reconnectMark = h.events.length;
		const disconnected = h.wait(
			(event) => event.type === "omo.status" && (event.data as { status?: string }).status === "disconnected",
			reconnectMark,
		);
		const reconnected = h.wait(
			(event) => event.type === "omo.status" && (event.data as { status?: string }).status === "ready",
			reconnectMark,
		);
		[lease] = await Promise.all([
			h.guard({ ...lease, operation: "restart", step: crypto.randomUUID() }),
			within(disconnected, "gateway native disconnect", 10_000),
			within(reconnected, "gateway native reconnect", 15_000),
		]);
		expect(lease.generation).not.toBe(oldGeneration);
		expect(() => process.kill(oldNativePid, 0)).toThrow();
		expect((await h.guard({ ...lease, operation: "release" })).phase).toBe("released");

		const freshAt = h.events.length;
		h.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "fresh-after-release" } }));
		await within(h.wait((event) => event.type === "turn.completed", freshAt), "fresh post-release turn", 10_000);
		const state = await (await h.control("/state")).json() as { calls: { type?: string }[] };
		expect(state.calls.filter((call) => call.type === "prompt")).toHaveLength(1);
		expect(h.events.filter((event) => event.type === "message.user")).toHaveLength(1);
	} finally {
		await h.stop();
	}
}, 60_000);
