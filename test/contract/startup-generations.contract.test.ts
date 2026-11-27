import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import type { Envelope } from "../../src/protocol.ts";
import { writeRegistry, type SlotRecord } from "../../src/runtime/slots.ts";
import { freePort, isolatedBridgeEnvironment, startHarness, waitForLine, within } from "./harness.ts";
import { connectSocket, type SocketClient } from "./question-notifications.harness.ts";
import { testTrashEnv } from "../fixtures/owned-temp.ts";

// Bug 134: an installed gateway carries ZGW_OMO_URL=ws://127.0.0.1:<slot a port> from config.env. When the update
// handoff restarts the gateway while slot b is the active generation and slot a is the new one, the gateway must still
// connect to both generations listed in run/runtime-slots.json. Before the fix it connected to slot a only and reopened
// the main session there while slot b's OMO still held it, so OMO refused with session_held. The real gateway, two real
// bridges and OMOs run on the fake model; every wait is on a gateway event or a process line.

const ROOT = new URL("../..", import.meta.url).pathname;
type Proc = Subprocess<"ignore", "pipe", "pipe">;

function slot(name: "a" | "b", state: SlotRecord["state"], port: number): SlotRecord {
	return { slot: name, state, port, version: "contract", snapshot: null, engine: null, since: new Date().toISOString() };
}

function until(web: SocketClient, label: string, predicate: (event: Envelope) => boolean, timeoutMs = 120_000): Promise<Envelope> {
	const seen = web.events.find(predicate);
	if (seen) return Promise.resolve(seen);
	const hit = Promise.withResolvers<Envelope>();
	const listener = () => {
		const event = web.events.at(-1);
		if (event !== undefined && predicate(event)) hit.resolve(event);
	};
	web.socket.addEventListener("message", listener);
	return within(hit.promise, label, timeoutMs).finally(() => web.socket.removeEventListener("message", listener));
}

const omoReady = (event: Envelope) => (event.type === "state.snapshot" && (event.data as { omo?: string }).omo === "ready") ||
	(event.type === "omo.status" && (event.data as { status?: string }).status === "ready");

test("bug 134: a gateway restarted with ZGW_OMO_URL during a handoff keeps every generation and never opens a held session", async () => {
	const port = freePort();
	const base = `http://127.0.0.1:${port}`;
	const h = await startHarness();
	const root = dirname(h.home);
	const gatewayHome = join(root, "gateway-home");
	for (const dir of ["data", "transcripts", "media", "run"]) mkdirSync(join(gatewayHome, dir), { recursive: true });
	mkdirSync(join(h.home, "run"), { recursive: true });
	const aPort = Number(new URL(h.url).port);
	const bPort = freePort();
	const registry = (slots: SlotRecord[]) => {
		for (const home of [h.home, gatewayHome]) writeRegistry(join(home, "run", "runtime-slots.json"), { schema: 1, slots });
	};
	const internal = (url: string, path: string, body: unknown) => fetch(new URL(path, url.replace(/^ws/, "http")), {
		method: "POST", headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" },
		body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
	});
	const logs: string[] = [];
	const logWaiters: (() => void)[] = [];
	const readyLines = () => logs.join("").match(/zgw\.native_lifecycle [^\n]*"event":"ready"/g)?.length ?? 0;
	const logged = (label: string, predicate: () => boolean) => predicate() ? Promise.resolve() : within(new Promise<void>((resolve) => {
		logWaiters.push(() => { if (predicate()) resolve(); });
	}), label, 60_000);
	const baseEnv = {
		...Object.fromEntries(Object.entries(isolatedBridgeEnvironment(process.env)).filter(([key]) => !/^(?:ZGW|ZIGMINI)_/.test(key))),
		HOME: join(root, "home"), ZIGMINI_HOME: gatewayHome, ZGW_HOME: gatewayHome,
		ZGW_HOST: "127.0.0.1", ZGW_PORT: String(port), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(freePort()),
		ZGW_WEB_DIR: join(ROOT, "web"), ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"),
		ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_AGENT_DIR: h.agentDir, ZGW_OMO_PERMISSION_PRESET: "full-access",
		ZGW_SESSION_SWEEP_MS: "600000", ZGW_REMINDER_TICK_MS: "600000",
		ZGW_NOTION_TOKEN_FILE: join(root, "missing-notion-token"), ZGW_SCHEDULE_FILE: join(root, "missing-schedule.json"),
		ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9", ...testTrashEnv(join(root, "test-trash")),
	};
	let gateway: { proc: Proc; drained: Promise<void> } | null = null;
	let web: SocketClient | null = null;
	const startGateway = async (extra: Record<string, string>, label: string) => {
		const proc = Bun.spawn(["bun", "src/main.ts"], { cwd: ROOT, env: { ...baseEnv, ...extra }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const watched = waitForLine(proc, /zigmini-gateway listening on/, label, 120_000, (text) => {
			logs.push(`[${label}] ${text}`);
			for (const waiter of logWaiters) waiter();
		});
		gateway = { proc, drained: watched.drained };
		await watched.ready;
		const client = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		web = client;
		client.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
		await until(client, `${label} OMO ready`, omoReady);
		return client;
	};
	const stopGateway = async () => {
		await web?.close().catch(() => {});
		web = null;
		if (gateway === null) return;
		if (gateway.proc.exitCode === null) gateway.proc.kill("SIGTERM");
		await within(gateway.proc.exited, "gateway exit", 30_000).catch(() => {});
		await within(gateway.drained, "gateway output drained", 30_000).catch(() => {});
		gateway = null;
	};
	const mainTurn = async (client: SocketClient, text: string) => {
		const mark = client.events.length;
		client.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
		await until(client, `main turn "${text}"`, (event) => client.events.indexOf(event) >= mark && event.type === "turn.completed" && event.conv === "main");
	};
	try {
		// 1. Slot b is the active generation (as after the 0.8.0-beta.2 update); a gateway without ZGW_OMO_URL opens the main
		//    session on it, and slot b's OMO keeps holding that session after the gateway stops.
		registry([slot("a", "active", aPort), slot("b", "starting", bPort)]);
		await h.spawnBridge({ ZGW_RUNTIME_SLOT: "b", ZGW_OMO_PORT: String(bPort) }, "bridge-b");
		registry([slot("b", "active", bPort)]);
		await mainTurn(await startGateway({}, "gateway-1"), "first turn on slot b");
		await stopGateway();

		// 2. The handoff started slot a as the new generation and restarts the gateway with the installed plist's environment.
		registry([slot("b", "active", bPort), slot("a", "starting", aPort)]);
		const client = await startGateway({ ZGW_OMO_URL: `ws://127.0.0.1:${aPort}`, ZGW_OMO_PORT: String(aPort) }, "gateway-2");
		const view = await (await internal(base, "/internal/runtime", { action: "status" })).json() as { active?: string; slots?: { slot: string }[] };
		expect(view.active).toBe("b");
		expect((view.slots ?? []).map((entry) => entry.slot).sort()).toEqual(["a", "b"]);
		await mainTurn(client, "second turn before the promotion");

		// 3. Promotion and drain as in the handoff: the main session parks on slot b and reopens on slot a.
		registry([slot("b", "draining", bPort), slot("a", "active", aPort)]);
		const readyBefore = readyLines();
		let reloaded = await (await internal(base, "/internal/runtime", { action: "reload" })).json() as { active?: string; error?: string };
		if (reloaded.active !== "a") {
			expect(reloaded.error).toBe("generation_not_ready:a");
			await logged("gateway connected to slot a", () => readyLines() > readyBefore);
			reloaded = await (await internal(base, "/internal/runtime", { action: "reload" })).json() as { active?: string };
		}
		expect(reloaded).toMatchObject({ active: "a" });
		const exited = h.waitForOutput(/after a generation drain; not restarting/, "drained OMO exit", 120_000);
		expect((await internal(`ws://127.0.0.1:${bPort}`, "/internal/generation", { action: "drain" })).status).toBe(200);
		await exited;
		const afterExit = logs.join("").length;
		await mainTurn(client, "third turn on slot a");
		// Bug 345: slot b's client keeps reconnecting to the exited OMO. That releases slot b's sessions at most once (no
		// repeated release and recovery), and the handoff shows no recovery error in the chat.
		const reconnects = () => logs.join("").slice(afterExit).match(/zgw\.native_lifecycle [^\n]*"event":"connecting"/g)?.length ?? 0;
		await logged("drained slot b reconnect attempts", () => reconnects() >= 2);
		console.log(`BUG345 reconnects=${reconnects()} releases=${logs.join("").match(/slot b OMO has exited; releasing its sessions/g)?.length ?? 0} ` +
			`errors=${client.events.filter((event) => event.type === "error").length}`);
		expect(logs.join("").match(/slot b OMO has exited; releasing its sessions/g)?.length ?? 0).toBeLessThanOrEqual(1);
		expect(client.events.filter((event) => event.type === "error")).toEqual([]);
		const heldHash = new Bun.CryptoHasher("sha256").update("session_held").digest("hex");
		expect(logs.join("")).not.toContain("session_held");
		expect(logs.join("")).not.toContain(heldHash);
	} catch (error) {
		throw new Error(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n--- logs ---\n${logs.join("").slice(-6000)}\n${h.processLog().slice(-4000)}`);
	} finally {
		await stopGateway();
		await h.stop();
	}
}, 600_000);
