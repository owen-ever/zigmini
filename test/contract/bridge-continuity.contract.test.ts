import { expect, test } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import type { DecisionInfo, Envelope } from "../../src/protocol.ts";
import type { WorkCommand, WorkItem } from "../../src/store.ts";
import { cleanupInbox, connectInboxSocket, startInboxServer } from "../fixtures/inbox-server.ts";
import { freePort, isolatedBridgeEnvironment, startHarness, waitForLine, within } from "./harness.ts";

const ROOT = new URL("../..", import.meta.url).pathname;
type Probe = { peer: number; commands: Record<string, unknown>[] };
type WireState = {
	readonly writes: { readonly peer: number; readonly type: string; readonly id: unknown; readonly bytes: number; readonly writeCalls: number }[];
};
async function fixture() {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-transport-")));
	const port = freePort();
	const controlPort = freePort();
	const native = join(home, "native");
	copyFileSync(join(ROOT, "test/fixtures/bridge-native.ts"), native);
	chmodSync(native, 0o700);
	const proc = Bun.spawn(["bun", join(ROOT, "host/omo-bridge/bridge.ts")], {
		stdin: "ignore", stdout: "pipe", stderr: "pipe",
		env: { ...isolatedBridgeEnvironment(process.env), HOME: home, ZGW_HOME: home,
			ZGW_OMO_SOCKET: join(home, "rpc.sock"), ZGW_OMO_PORT: String(port),
			ZGW_TEST_CONTROL_PORT: String(controlPort), ZGW_OMO_BIN: native },
	});
	const output: string[] = [];
	const monitor = waitForLine(proc, /omo bridge: ws:\/\//, "wire bridge", 10_000, (text) => output.push(text));
	const clients: OmoClient[] = [];
	async function stop() {
		for (const client of clients) client.stop();
		const nativePidFile = join(home, "native-fixture.pid");
		const nativePid = existsSync(nativePidFile) ? Number(readFileSync(nativePidFile, "utf8").trim()) : undefined;
		if (proc.exitCode === null) proc.kill("SIGTERM");
		await within(proc.exited, "bridge shutdown", 10_000);
		let cleanupError: AggregateError | undefined;
		try {
			await within(monitor.drained, "native fixture shutdown", 10_000);
		} catch (error) {
			if (nativePid !== undefined && nativePid > 1) {
				try { process.kill(nativePid, "SIGKILL"); }
				catch (killError) {
					if (!(killError instanceof Error) || !killError.message.includes("ESRCH")) throw killError;
				}
			}
			await within(monitor.drained, "forced native fixture shutdown", 10_000);
			cleanupError = new AggregateError([error, new Error(output.join("").slice(-4_000))], "wire fixture cleanup required SIGKILL");
		}
		rmSync(home, { recursive: true, force: true });
		expect(existsSync(home)).toBe(false);
		console.log(`TRANSPORT_CLEANUP ${JSON.stringify({ home, bridge: proc.pid, exit: proc.exitCode, removed: true })}`);
		if (cleanupError) throw cleanupError;
	}
	try {
		await monitor.ready;
		const token = readFileSync(join(home, "secrets/omo-ws-token"), "utf8").trim();
		const url = `ws://127.0.0.1:${port}`;
		async function control(path: string, peer?: number, data?: unknown) {
			const response = await fetch(`http://127.0.0.1:${controlPort}/${path}${peer === undefined ? "" : `?peer=${peer}`}`, {
				method: data === undefined ? "GET" : "POST", ...(data === undefined ? {} : { body: JSON.stringify(data) }),
				signal: AbortSignal.timeout(10_000),
			});
			if (!response.ok) throw new Error(`fixture_control:${response.status}`);
			return response.json();
		}
		async function connect(identity?: string) {
			const ready = Promise.withResolvers<void>();
			const disconnected = Promise.withResolvers<string | undefined>();
			const events: OmoEvent[] = [];
			const client = new OmoClient(url, token, {
				onEvent: (event) => events.push(event),
				onStatus(status, detail) {
					if (status === "ready") ready.resolve();
					if (status === "disconnected") { ready.reject(new Error(detail ?? "disconnected")); disconnected.resolve(detail); client.stop(); }
				},
			}, identity);
			clients.push(client);
			client.start();
			await within(ready.promise, "client ready", 10_000);
			return { client, events, disconnected: disconnected.promise,
				async close() { client.stop(); await within(disconnected.promise, "frontend close", 10_000); } };
		}
		return { home, port, url, token, connect, control, stop, output };
	} catch (error) { await stop(); throw error; }
}
const question = (id: string) => ({ type: "extension_ui_request", sessionId: "worker-1", id, method: "select", title: "approval", options: ["Allow once"] });

test("identified requester survives frontend replacement with gated exact UI replay and no command replay", async () => {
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
		const after = await second.client.command<Probe>("probe");
		expect(after.peer).toBe(before.peer);
		expect(await second.client.command<{ epoch: string }>("zgw_transport_info")).toEqual(epoch);
		expect(second.events).toEqual([]);
		await second.client.resumeUi();
		expect(second.events.map((event) => event.id)).toEqual(["private-ui-id"]);
		await second.client.resumeUi();
		await h.control("emit", before.peer, question("private-ui-id"));
		await second.client.command("barrier");
		expect(second.events.map((event) => event.id)).toEqual(["private-ui-id"]);
		const response = { type: "extension_ui_response", sessionId: "worker-1", id: "private-ui-id", value: "Allow once" };
		second.client.send(response);
		second.client.send(response);
		const sent = await second.client.command<Probe>("probe");
		expect(sent.commands.filter((command) => command.type === "extension_ui_response")).toHaveLength(1);
		expect(sent.commands.filter((command) => command.type === "prompt")).toHaveLength(1);
		const ids = sent.commands.filter((command) => command.type !== "extension_ui_response").map((command) => command.id);
		expect(new Set(ids).size).toBe(ids.length);
		await second.close();
		const third = await h.connect(identity);
		await third.client.resumeUi();
		expect(third.events).toEqual([]);
		console.log(`TRANSPORT_EXACT_ID ${JSON.stringify({ peer: before.peer, epoch, privateId: "private-ui-id", responses: 1, prompts: 1 })}`);
	} finally { await h.stop(); }
}, 30_000);

test("identity is authenticated, exclusive and opt-in; legacy observers close their own upstream", async () => {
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
			const response = await fetch(`http://127.0.0.1:${h.port}`, { headers, signal: AbortSignal.timeout(10_000) });
			expect(response.status).toBe(status);
		}
		const observer = await h.connect();
		const observed = await observer.client.command<Probe>("probe");
		expect(observed.peer).not.toBe(probe.peer);
		const closed = h.control("closed", observed.peer);
		await observer.close();
		await closed;
		expect((await owner.client.command<Probe>("probe")).peer).toBe(probe.peer);
	} finally { await h.stop(); }
}, 30_000);

test("resolved and expired UI cannot be resurrected during owner recovery", async () => {
	const h = await fixture();
	try {
		const first = await h.connect(crypto.randomUUID());
		const { peer } = await first.client.command<Probe>("probe");
		const nativePermission = { requestID: "permission-1", sessionID: "native-1", correlationId: "correlation-1" };
		await h.control("emit", peer, { ...question("resolved"), nativePermission });
		await h.control("emit", peer, { type: "extension_event", sessionId: "worker-1", name: "zgw.native_permission_replied", data: nativePermission });
		await h.control("emit", peer, { ...question("expired"), deadlineAtMs: 1 });
		await h.control("emit", peer, { ...question("closed"), sessionId: "closed-session" });
		await h.control("emit", peer, { type: "session_closed", sessionId: "closed-session" });
		await first.client.resumeUi();
		expect(first.events.filter((event) => event.type === "extension_ui_request")).toEqual([]);
	} finally { await h.stop(); }
}, 30_000);

test("pending approval capacity fails explicitly instead of evicting one pending request", async () => {
	const h = await fixture();
	try {
		const first = await h.connect(crypto.randomUUID());
		const { peer } = await first.client.command<Probe>("probe");
		// Await each small frame's write; no timing-based producer race.
		for (let index = 0; index <= 1024; index++) await h.control("emit", peer, question(`ui-${index}`));
		expect(await within(first.disconnected, "explicit capacity failure", 10_000)).toBe("gateway_pending_ui_overflow");
		expect(first.events).toEqual([]);
	} finally { await h.stop(); }
}, 30_000);

test("large native history preserves requester epoch, pending UI and ordered drain", async () => {
	const h = await fixture();
	try {
		const owner = await h.connect(crypto.randomUUID());
		const before = await owner.client.command<Probe>("probe");
		const epoch = await owner.client.command<{ epoch: string }>("zgw_transport_info");
		await owner.client.resumeUi();
		await h.control("emit", before.peer, question("large-history-private-ui"));
		await owner.client.command("barrier");
		expect(owner.events.filter((event) => event.id === "large-history-private-ui")).toHaveLength(1);

		let history: {
			readonly entries: { readonly type: string; readonly id: string; readonly message: { readonly role: string } }[];
			readonly leafId: string;
		};
		try {
			history = await owner.client.command<typeof history>("get_entries", { fixtureEntryCount: 5_700, fixtureTextBytes: 2_048 });
		} catch (error) {
			console.log(`TRANSPORT_LARGE_HISTORY_RED ${JSON.stringify({
				reason: await within(owner.disconnected, "large history disconnect reason", 10_000),
				bridge: h.output.join("").split("\n").filter((line) => line.includes("lost:")).at(-1),
			})}`);
			throw error;
		}
		expect(history.entries).toHaveLength(5_700);
		expect(history.entries[0]).toMatchObject({ type: "message", id: "entry-0", message: { role: "user" } });
		expect(history.leafId).toBe("entry-5699");
		await owner.client.command("barrier");

		const response = { type: "extension_ui_response", sessionId: "worker-1", id: "large-history-private-ui", value: "Allow once" };
		owner.client.send(response);
		owner.client.send(response);
		const sent = await owner.client.command<Probe>("probe");
		expect(sent.commands.filter((command) => command.type === "extension_ui_response" &&
			command.id === "large-history-private-ui")).toHaveLength(1);
		expect(await owner.client.command<{ epoch: string }>("zgw_transport_info")).toEqual(epoch);
		const state = await h.control("state") as WireState;
		const frame = state.writes.find((write) => write.type === "response" && write.id ===
			sent.commands.find((command) => command.type === "get_entries")?.id);
		expect(frame?.bytes).toBeGreaterThan(8 * 1024 * 1024);
		expect(frame?.writeCalls).toBeGreaterThan(1);
		console.log(`TRANSPORT_LARGE_HISTORY ${JSON.stringify({
			bytes: frame?.bytes, writeCalls: frame?.writeCalls, entries: history.entries.length,
			epoch, uiId: response.id, replies: 1,
		})}`);
	} finally { await h.stop(); }
}, 60_000);

test("one accepted large client frame drains before later commands without becoming backlog", async () => {
	const h = await fixture();
	try {
		const owner = await h.connect(crypto.randomUUID());
		const epoch = await owner.client.command<{ epoch: string }>("zgw_transport_info");
		const bytes = 9 * 1024 * 1024;
		expect(await owner.client.command<{ receivedBytes: number }>("large_command", { message: "c".repeat(bytes) }))
			.toMatchObject({ receivedBytes: bytes });
		expect(await owner.client.command<{ epoch: string }>("zgw_transport_info")).toEqual(epoch);
		console.log(`TRANSPORT_LARGE_COMMAND ${JSON.stringify({ bytes, epoch })}`);
	} finally { await h.stop(); }
}, 60_000);

test("later client frames still fail explicitly when queued backlog exceeds its bound", async () => {
	const h = await fixture();
	try {
		const owner = await h.connect(crypto.randomUUID());
		const { peer } = await owner.client.command<Probe>("probe");
		await h.control("pause", peer);
		const payload = "q".repeat(1024 * 1024);
		for (let index = 0; index < 10; index++) owner.client.send({ type: "queued_command", index, payload });
		expect(await within(owner.disconnected, "queued backlog failure", 10_000)).toBe("gateway_upstream_backpressure");
		console.log(`TRANSPORT_BACKLOG_BOUND ${JSON.stringify({ laterFrames: 9, payloadBytes: Buffer.byteLength(payload),
			reason: "gateway_upstream_backpressure" })}`);
	} finally { await h.stop(); }
}, 30_000);

test("native requester loss is explicit and never replays old approval or prompt", async () => {
	const h = await fixture();
	try {
		const identity = crypto.randomUUID();
		const first = await h.connect(identity);
		const { peer } = await first.client.command<Probe>("probe");
		await first.client.command("prompt", { message: "accepted before host loss" });
		await h.control("emit", peer, question("lost-private-id"));
		const closed = h.control("closed", peer);
		await h.control("drop", peer);
		expect(await within(first.disconnected, "native loss", 10_000)).toBe("omo_requester_disconnected");
		await closed;
		expect(first.events).toEqual([]);
		const next = await h.connect(identity);
		expect(await next.client.command<{ previousFailure: string }>("zgw_transport_info"))
			.toMatchObject({ previousFailure: "omo_requester_disconnected" });
		await next.client.resumeUi();
		const recovered = await next.client.command<Probe>("probe");
		expect(recovered.peer).not.toBe(peer);
		expect(recovered.commands.filter((command) => command.type === "prompt")).toHaveLength(1);
		expect(next.events).toEqual([]);
		console.log("TRANSPORT_NATIVE_LOSS requester lost; no fabricated UI or native delivery");
	} finally { await h.stop(); }
}, 30_000);

test("late responses from a prior frontend cannot resolve a fresh instance command", async () => {
	const h = await fixture();
	try {
		const identity = crypto.randomUUID();
		const first = await h.connect(identity);
		const oldCall = first.client.command("hold_response");
		// Bun's rejects matcher waits when invoked; observe the rejection first,
		// then assert only after the close action that produces it.
		const rejected = oldCall.then(() => null, (error: unknown) => error);
		const before = await first.client.command<Probe>("probe");
		const oldId = before.commands.find((command) => command.type === "hold_response")?.id;
		await first.close();
		const oldError = await rejected;
		expect(oldError).toBeInstanceOf(Error);
		expect(oldError instanceof Error && oldError.message).toBe("omo_disconnected");
		const second = await h.connect(identity);
		let resolved = false;
		const freshCall = second.client.command<string>("hold_response").then((value) => { resolved = true; return value; });
		const after = await second.client.command<Probe>("probe");
		const freshId = after.commands.filter((command) => command.type === "hold_response").at(-1)?.id;
		expect(freshId).not.toBe(oldId);
		await h.control("emit", before.peer, { type: "response", id: oldId, success: true, data: "stale" });
		await second.client.command("barrier");
		expect(resolved).toBe(false);
		await h.control("emit", before.peer, { type: "response", id: freshId, success: true, data: "fresh" });
		expect(await within(freshCall, "fresh response", 10_000)).toBe("fresh");
	} finally { await h.stop(); }
}, 30_000);

test("real native pending permission retains its private requester ID across frontend replacement", async () => {
	const h = await startHarness();
	const clients: OmoClient[] = [];
	const identity = crypto.randomUUID();
	async function connect(onEvent: (event: OmoEvent) => void) {
		const ready = Promise.withResolvers<void>();
		const closed = Promise.withResolvers<void>();
		const client = new OmoClient(h.url, h.token, {
			onEvent,
			onStatus(status, detail) {
				if (status === "ready") ready.resolve();
				if (status === "disconnected") { ready.reject(new Error(detail ?? "disconnected")); closed.resolve(); client.stop(); }
			},
		}, identity);
		clients.push(client);
		client.start();
		await within(ready.promise, "native requester ready", 10_000);
		return { client, async close() { client.stop(); await within(closed.promise, "native frontend close", 10_000); } };
	}
	try {
		const firstUi = Promise.withResolvers<OmoEvent>();
		const first = await connect((event) => { if (event.type === "extension_ui_request" && event.method === "select") firstUi.resolve(event); });
		await first.client.resumeUi();
		const path = join(h.sessionDir, "requester-continuity.jsonl");
		const opened = await first.client.command<{ sessionId: string }>("open_session", {
			sessionPath: path, cwd: h.workDir, kind: "worker", retain_on_disconnect: true,
			permissionPreset: "read-only", auto_title: false, context: { zgw_role: "work", zgw_work: "transport", zgw_conv: "main" },
		});
		const epoch = await first.client.command<{ epoch: string }>("zgw_transport_info");
		await first.client.command("prompt", { sessionId: opened.sessionId, message: "please write a note" });
		const ui = await within(firstUi.promise, "native permission frame", 30_000);
		expect(ui.nativePermission).toBeDefined();
		await first.close();

		const events: OmoEvent[] = [];
		const replay = Promise.withResolvers<OmoEvent>();
		const replied = Promise.withResolvers<OmoEvent>();
		const idle = Promise.withResolvers<void>();
		const second = await connect((event) => {
			events.push(event);
			if (event.type === "extension_ui_request" && event.id === ui.id) replay.resolve(event);
			if (event.sessionId !== opened.sessionId) return;
			if (event.type === "extension_event" && event.name === "zgw.native_permission_replied") replied.resolve(event);
			if (event.type === "agent_idle") idle.resolve();
		});
		const attached = await second.client.command<{ sessionId: string; attached: boolean }>("open_session", { sessionPath: path, cwd: h.workDir });
		expect(attached).toMatchObject({ sessionId: opened.sessionId, attached: true });
		expect(await second.client.command<{ epoch: string }>("zgw_transport_info")).toEqual(epoch);
		expect(events.some((event) => event.type === "extension_ui_request" && event.id === ui.id)).toBe(false);
		await second.client.resumeUi();
		const same = await within(replay.promise, "native exact UI replay", 10_000);
		expect(same.id).toBe(ui.id);
		expect(same.nativePermission).toEqual(ui.nativePermission);
		const response = { type: "extension_ui_response", sessionId: opened.sessionId, id: same.id, value: "Allow once" };
		second.client.send(response);
		second.client.send(response);
		const [receipt] = await within(Promise.all([replied.promise, idle.promise]), "native receipt and completion", 30_000);
		expect(receipt.data).toMatchObject({ reply: "once", source: "user", choice: "Allow once" });
		expect(events.filter((event) => event.type === "extension_event" && event.name === "zgw.native_permission_replied")).toHaveLength(1);
		expect(existsSync(join(h.workDir, "zgw-note.txt"))).toBe(true);
		console.log(`TRANSPORT_NATIVE_REPLAY ${JSON.stringify({ epoch, sessionId: opened.sessionId, sessionPath: path,
			owner: { work: "transport", conv: "main" }, uiId: ui.id, native: same.nativePermission, receipt: receipt.data, duplicateResponses: 2, nativeReceipts: 1 })}`);
	} finally {
		for (const client of clients) client.stop();
		await h.stop();
	}
}, 120_000);

test("real native host exit leaves the old permission and work unknown, without replaying the accepted prompt", async () => {
	const server = await startInboxServer();
	const sockets: Awaited<ReturnType<typeof connectInboxSocket>>[] = [];
	function card(event: Envelope): DecisionInfo | undefined {
		return event.type === "decision.updated" ? (event.data as { decision: DecisionInfo }).decision : undefined;
	}
	async function work<T>(operation: string, payload: Record<string, unknown>): Promise<T> {
		const response = await fetch(`${server.webUrl}/internal/work`, {
			method: "POST", headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
			body: JSON.stringify({ operation, payload, sourceSessionPath: server.mainPath,
				requestKey: JSON.stringify([server.mainPath, crypto.randomUUID()]) }), signal: AbortSignal.timeout(30_000),
		});
		if (!response.ok) throw new Error(`host_loss_work:${response.status}:${await response.text()}`);
		return response.json();
	}
	try {
		const socket = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
		sockets.push(socket);
		const pending = socket.wait((event) => card(event)?.permission === true && card(event)?.bindingState === "live");
		const started = await work<{ work: WorkItem; command: WorkCommand }>("start", {
			title: "host loss", goal: "conservative recovery", cwd: server.harness.workDir, instructions: "fixture:report:host_loss",
		});
		const decision = card(await pending);
		if (!decision) throw new Error("native_permission_missing");
		expect(decision.workId).toBe(started.work.id);
		const mark = socket.events.length;
		const disconnected = socket.wait((event) => event.type === "omo.status" &&
			(event.data as { status: string }).status === "disconnected", mark);
		const unknown = socket.wait((event) => card(event)?.id === decision.id && card(event)?.bindingState === "unknown", mark);
		const ready = socket.wait((event) => event.type === "omo.status" &&
			(event.data as { status: string }).status === "ready", mark);
		// This PID comes only from this fixture's bridge pidfile and its direct
		// child. Never search by process name or touch the live parent bridge.
		const bridgePid = Number(readFileSync(join(server.harness.home, "run/omo-bridge.pid"), "utf8"));
		const children = Bun.spawnSync(["pgrep", "-P", String(bridgePid)]);
		expect(children.exitCode).toBe(0);
		const pids = children.stdout.toString().trim().split(/\s+/).map(Number);
		expect(pids).toHaveLength(1);
		const nativePid = pids[0];
		if (!nativePid || nativePid <= 1) throw new Error("owned_native_pid_missing");
		process.kill(nativePid, "SIGKILL");
		await Promise.all([disconnected, unknown, ready]);
		const admitted = await fetch(`${server.webUrl}/api/commands?conv=main`, { signal: AbortSignal.timeout(30_000) });
		expect(admitted.status).toBe(200);
		const recovered = await work<{ work: WorkItem; commands: WorkCommand[] }>("get", { work_id: started.work.id });
		expect(recovered.work.status).toBe("unknown");
		expect(recovered.commands).toHaveLength(1);
		expect(recovered.commands[0]?.id).toBe(started.command.id);
		const detail = await fetch(`${server.webUrl}/api/decisions/${decision.id}`, { signal: AbortSignal.timeout(10_000) });
		const old: DecisionInfo = await detail.json();
		expect(old.bindingState).toBe("unknown");
		expect(old.status).not.toBe("delivered");
		const answered = await fetch(`${server.webUrl}/api/decisions/${old.id}/answer`, {
			method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ expectedRevision: old.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "Allow once" } }),
			signal: AbortSignal.timeout(10_000),
		});
		// Existing API preserves the user's selection as review-only intent;
		// HTTP acceptance is not a native delivery receipt.
		expect(answered.status).toBe(200);
		const receipt: DecisionInfo = await answered.json();
		expect(receipt).toMatchObject({ bindingState: "unknown", status: "needs_review", reason: "binding_unknown",
			answerRoute: null, sourceRequestId: old.sourceRequestId });
		expect(server.rpcCommands.filter((command) => command.type === "extension_ui_response")).toEqual([]);
		expect(server.rpcCommands.filter((command) => command.type === "prompt" && command.clientInputId === started.command.id)).toHaveLength(1);
		console.log(`TRANSPORT_HOST_LOSS ${JSON.stringify({ bridgePid, nativePid, workId: started.work.id,
			sessionPath: started.work.sessionPath, ownerConv: started.work.ownerConv, sourceRequestId: old.sourceRequestId,
			binding: old.bindingState, status: recovered.work.status, commands: recovered.commands,
			staleAnswerHttp: answered.status, answerStatus: receipt.status, answerRoute: receipt.answerRoute,
			nativeResponses: 0, originalPromptWrites: 1 })}`);
	} finally { await cleanupInbox(server, sockets); }
}, 120_000);
