import { expect, test } from "bun:test";
import {
	chmodSync,
	copyFileSync,
	existsSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect as connectTcp, createServer, type Socket as TcpSocket } from "node:net";
import type { Subprocess } from "bun";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";

const ROOT = new URL("../..", import.meta.url).pathname;
type Probe = { peer: number; commands: Record<string, unknown>[] };
type WireState = {
	readonly writes: {
		readonly peer: number;
		readonly type: string;
		readonly id: unknown;
		readonly name: unknown;
		readonly bytes: number;
		readonly writeCalls: number;
	}[];
};
type ProxyPair = { readonly downstream: TcpSocket; readonly upstream: TcpSocket };
type FrontendProxy = {
	readonly url: string;
	readonly pause: () => void;
	readonly resume: () => void;
	readonly stop: () => Promise<void>;
};

async function frontendProxy(targetPort: number): Promise<FrontendProxy> {
	const pairs = new Set<ProxyPair>();
	const server = createServer((downstream) => {
		const upstream = connectTcp({ host: "127.0.0.1", port: targetPort });
		const pair = { downstream, upstream };
		pairs.add(pair);
		downstream.pipe(upstream);
		upstream.pipe(downstream);
		downstream.once("close", () => {
			upstream.destroy();
			pairs.delete(pair);
		});
		upstream.once("close", () => {
			downstream.destroy();
			pairs.delete(pair);
		});
	});
	await new Promise<void>((resolve, reject) => {
		server.once("listening", resolve);
		server.once("error", reject);
		server.listen(0, "127.0.0.1");
	});
	const address = server.address();
	if (!address || typeof address === "string") throw new Error("frontend_proxy_address_missing");
	return {
		url: `ws://127.0.0.1:${address.port}`,
		pause: () => {
			for (const { upstream } of pairs) upstream.pause();
		},
		resume: () => {
			for (const { upstream } of pairs) upstream.resume();
		},
		stop: async () => {
			for (const { downstream, upstream } of pairs) {
				downstream.destroy();
				upstream.destroy();
			}
			await new Promise<void>((resolve, reject) => {
				server.close((error) => error ? reject(error) : resolve());
			});
		},
	};
}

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

function monitor(
	proc: Subprocess<"ignore", "pipe", "pipe">,
	pattern: RegExp,
	output: string[],
): { ready: Promise<void>; drained: Promise<void>; wait: (pattern: RegExp) => Promise<void> } {
	const ready = Promise.withResolvers<void>();
	const waiters = new Set<{ readonly pattern: RegExp; readonly done: ReturnType<typeof Promise.withResolvers<void>> }>();
	const decoder = new TextDecoder();
	const drain = async (stream: ReadableStream<Uint8Array>): Promise<void> => {
		const reader = stream.getReader();
		for (;;) {
			const { done, value } = await reader.read();
			if (done) return;
			const text = decoder.decode(value);
			output.push(text);
			const recent = output.join("").slice(-20_000);
			if (pattern.test(recent)) ready.resolve();
			for (const waiter of waiters) {
				if (!waiter.pattern.test(recent)) continue;
				waiter.done.resolve();
				waiters.delete(waiter);
			}
		}
	};
	const drained = Promise.all([drain(proc.stdout), drain(proc.stderr)]).then(() => undefined);
	void drained.then(() => ready.reject(new Error(`bridge exited before ready: ${output.join("").slice(-2000)}`)));
	return {
		ready: ready.promise,
		drained,
		wait(waitPattern) {
			const done = Promise.withResolvers<void>();
			waiters.add({ pattern: waitPattern, done });
			return done.promise;
		},
	};
}

async function fixture() {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-transport-")));
	const port = freePort();
	const controlPort = freePort();
	const native = join(home, "native");
	copyFileSync(join(ROOT, "test/fixtures/bridge-native.ts"), native);
	chmodSync(native, 0o700);
	const env = { ...process.env };
	for (const key of Object.keys(env)) {
		if (/^(?:[A-Z][A-Z0-9]*_)?RPC_(?:HOST|SOCKET|SESSION)_/.test(key)) delete env[key];
	}
	const proc = Bun.spawn(["bun", join(ROOT, "host/omo-bridge/bridge.ts")], {
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
		env: {
			...env,
			HOME: home,
			ZGW_HOME: home,
			ZIGMINI_HOME: home,
			ZGW_OMO_SOCKET: join(home, "rpc.sock"),
			ZGW_OMO_PORT: String(port),
			ZGW_TEST_CONTROL_PORT: String(controlPort),
			ZGW_OMO_BIN: native,
		},
	});
	const output: string[] = [];
	const watched = monitor(proc, /omo bridge: ws:\/\//, output);
	const clients: OmoClient[] = [];
	const proxies: FrontendProxy[] = [];
	async function stop(): Promise<void> {
		for (const client of clients) client.stop();
		for (const proxy of proxies) await proxy.stop();
		const nativePidFile = join(home, "native-fixture.pid");
		const nativePid = existsSync(nativePidFile)
			? Number(readFileSync(nativePidFile, "utf8").trim())
			: undefined;
		if (proc.exitCode === null) proc.kill("SIGTERM");
		await within(proc.exited, "bridge shutdown", 10_000);
		try {
			await within(watched.drained, "native fixture shutdown", 10_000);
		} catch (error) {
			if (nativePid !== undefined && nativePid > 1) {
				try {
					process.kill(nativePid, "SIGKILL");
				} catch (killError) {
					if (!(killError instanceof Error && "code" in killError && killError.code === "ESRCH")) {
						throw killError;
					}
				}
			}
			await within(watched.drained, "forced native fixture shutdown", 10_000);
			throw new AggregateError([error], output.join("").slice(-4000));
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	}
	try {
		await within(watched.ready, "wire bridge ready", 10_000);
		const token = readFileSync(join(home, "secrets/omo-ws-token"), "utf8").trim();
		const url = `ws://127.0.0.1:${port}`;
		async function control(path: string, peer?: number, data?: unknown): Promise<unknown> {
			const response = await fetch(
				`http://127.0.0.1:${controlPort}/${path}${peer === undefined ? "" : `?peer=${peer}`}`,
				{
					method: data === undefined ? "GET" : "POST",
					...(data === undefined ? {} : { body: JSON.stringify(data) }),
					signal: AbortSignal.timeout(10_000),
				},
			);
			if (!response.ok) throw new Error(`fixture_control:${response.status}`);
			return response.json();
		}
		async function connect(identity?: string, endpoint = url) {
			const ready = Promise.withResolvers<void>();
			const disconnected = Promise.withResolvers<string | undefined>();
			const events: OmoEvent[] = [];
			const client = new OmoClient(
				endpoint,
				token,
				{
					onEvent: (event) => events.push(event),
					onStatus(status, detail) {
						if (status === "ready") ready.resolve();
						if (status === "disconnected") {
							ready.reject(new Error(detail ?? "disconnected"));
							disconnected.resolve(detail);
						}
					},
				},
				identity,
			);
			clients.push(client);
			client.start();
			await within(ready.promise, "client ready", 10_000);
			return {
				client,
				events,
				disconnected: disconnected.promise,
				async close() {
					client.stop();
					await within(disconnected.promise, "frontend close", 10_000);
				},
			};
		}
		async function openProxy(): Promise<FrontendProxy> {
			const proxy = await frontendProxy(port);
			proxies.push(proxy);
			return proxy;
		}
		return { home, port, token, connect, control, openProxy, stop, output, waitOutput: watched.wait };
	} catch (error) {
		await stop();
		throw error;
	}
}

const question = (id: string) => ({
	type: "extension_ui_request",
	sessionId: "main-1",
	id,
	method: "select",
	title: "approval",
	options: ["Allow once"],
});

test("identified requester keeps one private UI and one effect across frontend replacement", async () => {
	const h = await fixture();
	try {
		const identity = crypto.randomUUID();
		const first = await h.connect(identity);
		const before = await first.client.command<Probe>("probe");
		const epoch = await first.client.command<{ epoch: string }>("zgw_transport_info");
		await first.client.resumeUi();
		await first.client.command("prompt", { message: "one accepted prompt" });
		await h.control("emit", before.peer, question("private-ui-id"));
		await first.client.command("barrier");
		expect(first.events.filter((event) => event.id === "private-ui-id")).toHaveLength(1);
		await first.close();

		const second = await h.connect(identity);
		expect((await second.client.command<Probe>("probe")).peer).toBe(before.peer);
		expect(await second.client.command<{ epoch: string }>("zgw_transport_info")).toEqual(epoch);
		expect(second.events).toEqual([]);
		await second.client.resumeUi();
		expect(second.events.map((event) => event.id)).toEqual(["private-ui-id"]);
		await second.client.resumeUi();
		const response = {
			type: "extension_ui_response",
			sessionId: "main-1",
			id: "private-ui-id",
			value: "Allow once",
		};
		second.client.send(response);
		second.client.send(response);
		const sent = await second.client.command<Probe>("probe");
		expect(sent.commands.filter((command) => command.type === "extension_ui_response")).toHaveLength(1);
		expect(sent.commands.filter((command) => command.type === "prompt")).toHaveLength(1);
	} finally {
		await h.stop();
	}
}, 30_000);

test("requester identity is authenticated exclusive and opt-in", async () => {
	const h = await fixture();
	try {
		const identity = crypto.randomUUID();
		const owner = await h.connect(identity);
		const probe = await owner.client.command<Probe>("probe");
		for (const [headers, status] of [
			[{ "x-zgw-connection-id": identity }, 401],
			[{ Authorization: `Bearer ${h.token}`, Origin: "http://browser", "x-zgw-connection-id": identity }, 403],
			[{ Authorization: `Bearer ${h.token}`, "x-zgw-connection-id": "not-a-uuid" }, 400],
			[{ Authorization: `Bearer ${h.token}`, "x-zgw-connection-id": identity }, 409],
		] as const) {
			const response = await fetch(`http://127.0.0.1:${h.port}`, {
				headers,
				signal: AbortSignal.timeout(10_000),
			});
			expect(response.status).toBe(status);
		}
		const observer = await h.connect();
		const observed = await observer.client.command<Probe>("probe");
		expect(observed.peer).not.toBe(probe.peer);
		await observer.close();
		expect((await owner.client.command<Probe>("probe")).peer).toBe(probe.peer);
	} finally {
		await h.stop();
	}
}, 30_000);

test("resolved expired and closed private UI cannot be resurrected", async () => {
	const h = await fixture();
	try {
		const client = await h.connect(crypto.randomUUID());
		const { peer } = await client.client.command<Probe>("probe");
		await h.control("emit", peer, question("resolved"));
		await h.control("emit", peer, { type: "question_resolved", sessionId: "main-1", id: "resolved" });
		await h.control("emit", peer, { ...question("expired"), deadlineAtMs: 1 });
		await h.control("emit", peer, { ...question("closed"), sessionId: "closed-session" });
		await h.control("emit", peer, { type: "session_closed", sessionId: "closed-session" });
		await client.client.resumeUi();
		expect(client.events.filter((event) => event.type === "extension_ui_request")).toEqual([]);
	} finally {
		await h.stop();
	}
}, 30_000);

test("large native history stays one frame outside the bounded backlog", async () => {
	const h = await fixture();
	try {
		const owner = await h.connect(crypto.randomUUID());
		const before = await owner.client.command<Probe>("probe");
		const epoch = await owner.client.command<{ epoch: string }>("zgw_transport_info");
		await owner.client.resumeUi();
		const history = await owner.client.command<{
			readonly entries: readonly { readonly id: string }[];
			readonly leafId: string;
		}>("get_entries", { fixtureEntryCount: 5_700, fixtureTextBytes: 2_048 });
		expect(history.entries).toHaveLength(5_700);
		expect(history.leafId).toBe("entry-5699");
		expect(await owner.client.command<{ epoch: string }>("zgw_transport_info")).toEqual(epoch);
		const state = await h.control("state") as WireState;
		const frame = state.writes.find((write) => write.type === "response" && write.peer === before.peer && write.bytes > 8 * 1024 * 1024);
		expect(frame?.writeCalls).toBeGreaterThan(1);
	} finally {
		await h.stop();
	}
}, 60_000);

test("blocked frontend preserves one large history frame before later events", async () => {
	const h = await fixture();
	try {
		const proxy = await h.openProxy();
		const owner = await h.connect(crypto.randomUUID(), proxy.url);
		const before = await owner.client.command<Probe>("probe");
		const epoch = await owner.client.command<{ epoch: string }>("zgw_transport_info");
		await owner.client.resumeUi();

		proxy.pause();
		const sequenceId = crypto.randomUUID();
		const frontendBlocked = h.waitOutput(/frontend backpressure applied/);
		const historyPromise = owner.client.command<{
			readonly entries: readonly { readonly id: string }[];
			readonly leafId: string;
		}>("get_entries", {
			fixtureEntryCount: 5_700,
			fixtureTextBytes: 2_048,
			fixturePreludeBytes: 32 * 1024 * 1024,
			fixturePauseAfterPrelude: true,
			fixtureAdditionalEventBytes: 3 * 1024 * 1024,
			fixtureAdditionalEventCount: 2,
			fixtureTrailingEvent: true,
			fixtureSequenceId: sequenceId,
		}).then(
			(value) => ({ ok: true as const, value }),
			(error: unknown) => ({ ok: false as const, error }),
		);
		await within(
			frontendBlocked,
			"frontend backpressure signal",
			10_000,
		);
		await h.control(`release?key=${sequenceId}`);
		await h.control(`sequence?key=${sequenceId}`);
		proxy.resume();
		const historyResult = await historyPromise;
		if (!historyResult.ok) {
			if (!(historyResult.error instanceof Error)) throw historyResult.error;
			throw new Error(`bridge output:\n${h.output.join("").slice(-4000)}`, { cause: historyResult.error });
		}
		const history = historyResult.value;
		await owner.client.command("barrier");

		expect(history.entries).toHaveLength(5_700);
		expect(history.leafId).toBe("entry-5699");
		expect(
			owner.events
				.flatMap((event) =>
					event.type === "extension_event" &&
					typeof event.name === "string" &&
					event.name.startsWith("fixture.frontend-")
						? [event.name]
						: []
				),
		).toEqual([
			"fixture.frontend-prelude",
			"fixture.frontend-additional-0",
			"fixture.frontend-additional-1",
			"fixture.frontend-trailing",
		]);
		expect(await owner.client.command<{ epoch: string }>("zgw_transport_info")).toEqual(epoch);

		const state = await h.control("state") as WireState;
		const prelude = state.writes.find((write) =>
			write.peer === before.peer && write.type === "extension_event" && write.name === "fixture.frontend-prelude"
		);
		const response = state.writes.find((write) =>
			write.peer === before.peer && write.type === "response" && write.bytes > 8 * 1024 * 1024
		);
		expect(prelude?.bytes).toBeGreaterThan(32 * 1024 * 1024);
		expect(prelude?.bytes).toBeLessThan(33 * 1024 * 1024);
		expect(response?.writeCalls).toBeGreaterThan(1);
	} finally {
		await h.stop();
	}
}, 60_000);

test("second large response fails while the first remains pending behind frontend backpressure", async () => {
	const h = await fixture();
	try {
		const proxy = await h.openProxy();
		const owner = await h.connect(crypto.randomUUID(), proxy.url);
		const { peer } = await owner.client.command<Probe>("probe");
		await owner.client.resumeUi();

		proxy.pause();
		const sequenceId = crypto.randomUUID();
		const frontendBlocked = h.waitOutput(/frontend backpressure applied/);
		const first = owner.client.command("get_entries", {
			fixtureEntryCount: 5_700,
			fixtureTextBytes: 2_048,
			fixturePreludeBytes: 32 * 1024 * 1024,
			fixturePauseAfterPrelude: true,
			fixtureSequenceId: sequenceId,
		}).then(
			(value) => ({ ok: true as const, value }),
			(error: unknown) => ({ ok: false as const, error }),
		);
		await within(frontendBlocked, "frontend backpressure signal", 10_000);
		await h.control(`release?key=${sequenceId}`);
		await h.control(`sequence?key=${sequenceId}`);

		const frontendLost = h.waitOutput(
			/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z omo bridge: requester .* lost: gateway_frontend_backpressure/,
		);
		const second = owner.client.command("get_entries", {
			fixtureEntryCount: 5_700,
			fixtureTextBytes: 2_048,
		}).then(
			(value) => ({ ok: true as const, value }),
			(error: unknown) => ({ ok: false as const, error }),
		);
		await within(frontendLost, "second large response failure log", 10_000);
		proxy.resume();
		try {
			await within(owner.disconnected, "second large response disconnect", 10_000);
		} catch (error) {
			const state = await h.control("state");
			throw new Error(
				`bridge output:\n${h.output.join("").slice(-4000)}\nfixture state:\n${JSON.stringify(state).slice(-4000)}`,
				{ cause: error },
			);
		}
		expect((await first).ok).toBe(false);
		expect((await second).ok).toBe(false);

		const state = await h.control("state") as WireState;
		expect(
			state.writes.filter((write) =>
				write.peer === peer && write.type === "response" && write.bytes > 8 * 1024 * 1024
			),
		).toHaveLength(2);
	} finally {
		await h.stop();
	}
}, 60_000);

test("additional frontend backlog remains bounded after one pending large frame", async () => {
	const h = await fixture();
	try {
		const identity = crypto.randomUUID();
		const proxy = await h.openProxy();
		const owner = await h.connect(identity, proxy.url);
		const { peer } = await owner.client.command<Probe>("probe");
		const epoch = await owner.client.command<{ epoch: string }>("zgw_transport_info");
		await owner.client.resumeUi();

		proxy.pause();
		const sequenceId = crypto.randomUUID();
		const frontendBlocked = h.waitOutput(/frontend backpressure applied/);
		const historyResult = owner.client.command("get_entries", {
			fixtureEntryCount: 5_700,
			fixtureTextBytes: 2_048,
			fixturePreludeBytes: 32 * 1024 * 1024,
			fixturePauseAfterPrelude: true,
			fixtureAdditionalEventBytes: 3 * 1024 * 1024,
			fixtureAdditionalEventCount: 3,
			fixtureSequenceId: sequenceId,
		}).then(
			(value) => ({ ok: true as const, value }),
			(error: unknown) => ({ ok: false as const, error }),
		);
		await within(frontendBlocked, "frontend backpressure signal", 10_000);
		// The blocked prelude is Bun's active frame; history occupies the pending
		// slot without another send/log. Only the following events count as backlog.
		const frontendLost = h.waitOutput(/requester .* lost: gateway_frontend_backpressure/);
		await h.control(`release?key=${sequenceId}`);
		await within(frontendLost, "additional backlog failure log", 10_000);
		await h.control(`sequence?key=${sequenceId}`);
		proxy.resume();

		await within(owner.disconnected, "additional backlog disconnect", 10_000);
		expect((await historyResult).ok).toBe(false);

		const state = await h.control("state") as WireState;
		const additional = state.writes.filter((write) =>
			write.peer === peer && typeof write.name === "string" && write.name.startsWith("fixture.frontend-additional-")
		);
		expect(additional).toHaveLength(3);
		for (const frame of additional) expect(frame.bytes).toBeLessThan(8 * 1024 * 1024);
		expect(additional.reduce((bytes, frame) => bytes + frame.bytes, 0)).toBeGreaterThan(8 * 1024 * 1024);

		const next = await h.connect(identity);
		const transport = await next.client.command<{ epoch: string; previousFailure: string }>("zgw_transport_info");
		expect(transport).toMatchObject({ previousFailure: "gateway_frontend_backpressure" });
		expect(transport.epoch).not.toBe(epoch);
		await next.client.resumeUi();
		expect(next.events.filter((event) => event.name?.toString().startsWith("fixture.frontend-"))).toEqual([]);
	} finally {
		await h.stop();
	}
}, 60_000);

test("one accepted large client frame drains before later commands", async () => {
	const h = await fixture();
	try {
		const owner = await h.connect(crypto.randomUUID());
		const epoch = await owner.client.command<{ epoch: string }>("zgw_transport_info");
		const bytes = 9 * 1024 * 1024;
		expect(
			await owner.client.command<{ receivedBytes: number }>("large_command", { message: "c".repeat(bytes) }),
		).toMatchObject({ receivedBytes: bytes });
		expect(await owner.client.command<{ epoch: string }>("zgw_transport_info")).toEqual(epoch);
	} finally {
		await h.stop();
	}
}, 60_000);

test("later client frames fail when queued backlog exceeds its bound", async () => {
	const h = await fixture();
	try {
		const owner = await h.connect(crypto.randomUUID());
		const { peer } = await owner.client.command<Probe>("probe");
		await h.control("pause", peer);
		const payload = "q".repeat(1024 * 1024);
		for (let index = 0; index < 10; index += 1) {
			owner.client.send({ type: "queued_command", index, payload });
		}
		expect(await within(owner.disconnected, "queued backlog failure", 10_000)).toBe(
			"gateway_upstream_backpressure",
		);
	} finally {
		await h.stop();
	}
}, 30_000);

test("native requester loss creates a fresh requester without replay", async () => {
	const h = await fixture();
	try {
		const identity = crypto.randomUUID();
		const first = await h.connect(identity);
		const { peer } = await first.client.command<Probe>("probe");
		await first.client.command("prompt", { message: "accepted before host loss" });
		await h.control("emit", peer, question("lost-private-id"));
		await h.control("drop", peer);
		expect(await within(first.disconnected, "native loss", 10_000)).toBe("omo_requester_disconnected");
		const next = await h.connect(identity);
		expect(await next.client.command<{ previousFailure: string }>("zgw_transport_info")).toMatchObject({
			previousFailure: "omo_requester_disconnected",
		});
		await next.client.resumeUi();
		const recovered = await next.client.command<Probe>("probe");
		expect(recovered.peer).not.toBe(peer);
		expect(recovered.commands.filter((command) => command.type === "prompt")).toHaveLength(1);
		expect(next.events).toEqual([]);
	} finally {
		await h.stop();
	}
}, 30_000);
