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
import type { Subprocess } from "bun";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";

const ROOT = new URL("../..", import.meta.url).pathname;
type Probe = { peer: number; commands: Record<string, unknown>[] };
type WireState = {
	readonly writes: {
		readonly peer: number;
		readonly type: string;
		readonly id: unknown;
		readonly bytes: number;
		readonly writeCalls: number;
	}[];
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

function monitor(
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
	void drained.then(() => ready.reject(new Error(`bridge exited before ready: ${output.join("").slice(-2000)}`)));
	return { ready: ready.promise, drained };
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
			ZGW_OMO_SOCKET: join(home, "rpc.sock"),
			ZGW_OMO_PORT: String(port),
			ZGW_TEST_CONTROL_PORT: String(controlPort),
			ZGW_OMO_BIN: native,
		},
	});
	const output: string[] = [];
	const watched = monitor(proc, /omo bridge: ws:\/\//, output);
	const clients: OmoClient[] = [];
	async function stop(): Promise<void> {
		for (const client of clients) client.stop();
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
		async function connect(identity?: string) {
			const ready = Promise.withResolvers<void>();
			const disconnected = Promise.withResolvers<string | undefined>();
			const events: OmoEvent[] = [];
			const client = new OmoClient(
				url,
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
		return { home, port, token, connect, control, stop, output };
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
