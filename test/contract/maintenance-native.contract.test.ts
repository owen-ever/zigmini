import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { maintenanceRequest, type MaintenanceLease } from "../../src/maintenance.ts";
import { OmoClient } from "../../src/omo/client.ts";
import { cleanupInbox, connectInboxSocket, startInboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";
import { within } from "./harness.ts";

test("actual native idle parent survives cancelled maintenance and a fenced native restart without replay", async () => {
	const server = await startInboxServer({
		prepare(_harness, dataDir) {
			// These are display-only seeds, not native questions. This test needs
			// a fresh, empty inbox before the gateway opens its isolated database.
			const db = new Database(join(dataDir, "gateway.sqlite"));
			try { db.run("DELETE FROM decisions WHERE source_request_id LIKE 'seed-%'"); }
			finally { db.close(); }
		},
	});
	const sockets: InboxSocket[] = [];
	let lease: MaintenanceLease | undefined;
	let observer: OmoClient | undefined;
	const observerClosed = Promise.withResolvers<void>();
	try {
		const socket = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
		sockets.push(socket);
		const first = `MAINTENANCE_BEFORE_${crypto.randomUUID()}`;
		const firstDone = socket.wait((event) => event.type === "turn.completed", socket.events.length);
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_TEST_MAIN_PING ${first}` } }));
		await firstDone;
		const route = server.mainSessionId;
		if (!route) throw new Error("native_main_missing");
		const before = await server.harness.omo.command<{ sessionId: string; sessionFile: string }>("get_state", { sessionId: route });
		lease = await maintenanceRequest(server.webUrl, server.harness.token, { operation: "acquire", id: crypto.randomUUID() });
		expect(lease.phase).toBe("held");
		await expect(server.harness.omo.command("prompt", { sessionId: route, message: "must-not-be-admitted" }))
			.rejects.toThrow("maintenance_held");
		expect(await (await fetch(`${server.webUrl}/api/health`)).json()).toMatchObject({ busy: false, maintenanceHeld: true });
		expect((await maintenanceRequest(server.webUrl, server.harness.token, { ...lease, operation: "cancel" })).phase).toBe("released");
		lease = undefined;

		const second = `MAINTENANCE_AFTER_${crypto.randomUUID()}`;
		const secondDone = socket.wait((event) => event.type === "turn.completed", socket.events.length);
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_TEST_MAIN_PING ${second}` } }));
		await secondDone;
		const after = await server.harness.omo.command<{ sessionId: string; sessionFile: string }>("get_state", { sessionId: route });
		expect(after.sessionId).toBe(before.sessionId);
		expect(after.sessionFile).toBe(before.sessionFile);
		expect(server.rpcCommands.filter((command) => command.type === "prompt")).toHaveLength(2);
		expect(socket.events.filter((event) => event.type === "message.user")).toHaveLength(2);
		lease = await maintenanceRequest(server.webUrl, server.harness.token, { operation: "acquire", id: crypto.randomUUID() });
		lease = await maintenanceRequest(server.webUrl, server.harness.token, { ...lease, operation: "begin" });
		const generation = lease.generation;
		const bridgePid = Number(readFileSync(join(server.harness.home, "run/omo-bridge.pid"), "utf8"));
		const children = Bun.spawnSync(["pgrep", "-P", String(bridgePid)]);
		expect(children.exitCode).toBe(0);
		const nativePids = children.stdout.toString().trim().split(/\s+/).map(Number);
		expect(nativePids).toHaveLength(1);
		const oldNativePid = nativePids[0];
		if (!oldNativePid || oldNativePid <= 1) throw new Error("owned_native_pid_missing");
		const mark = socket.events.length;
		const disconnected = socket.wait((event) => event.type === "omo.status" &&
			(event.data as { status?: string }).status === "disconnected", mark);
		const reconnected = socket.wait((event) => event.type === "omo.status" &&
			(event.data as { status?: string }).status === "ready", mark);
		[lease] = await Promise.all([
			maintenanceRequest(server.webUrl, server.harness.token, { ...lease, operation: "restart", step: crypto.randomUUID() }),
			disconnected, reconnected,
		]);
		expect(lease.generation).not.toBe(generation);
		expect(() => process.kill(oldNativePid, 0)).toThrow();
		expect((await maintenanceRequest(server.webUrl, server.harness.token, { ...lease, operation: "release" })).phase).toBe("released");
		lease = undefined;
		const thirdDone = socket.wait((event) => event.type === "turn.completed", socket.events.length);
		socket.socket.send(JSON.stringify({
			type: "input.text", conv: "main", data: { text: `ZGW_TEST_MAIN_PING MAINTENANCE_RESTART_${crypto.randomUUID()}` },
		}));
		await thirdDone;
		const observerReady = Promise.withResolvers<void>();
		observer = new OmoClient(server.harness.url, server.harness.token, {
			onEvent() {},
			onStatus(status) {
				if (status === "ready") observerReady.resolve();
				if (status === "disconnected") observerClosed.resolve();
			},
		});
		observer.start();
		await within(observerReady.promise, "post-restart observer ready", 10_000);
		const restored = await observer.command<{ sessionId: string; sessionFile: string }>(
			"get_state", { sessionId: server.mainSessionId });
		expect(restored.sessionId).toBe(before.sessionId);
		expect(restored.sessionFile).toBe(before.sessionFile);
		expect(server.rpcCommands.filter((command) => command.type === "prompt")).toHaveLength(3);
		expect(socket.events.filter((event) => event.type === "message.user")).toHaveLength(3);
		console.log("MAINTENANCE_NATIVE_IDLE", JSON.stringify({
			durableSessionId: restored.sessionId, sessionPath: restored.sessionFile,
			acquired: true, cancelled: true, restarted: true, oldNativePid,
			gatewayPromptWrites: 3, refusedObserverPrompt: true,
		}));
	} finally {
		try {
			if (observer) {
				observer.stop();
				await within(observerClosed.promise, "post-restart observer closed", 10_000);
			}
			if (lease && lease.phase !== "mutating") {
				await maintenanceRequest(server.webUrl, server.harness.token, { ...lease, operation: "cancel" });
			}
		} finally { await cleanupInbox(server, sockets); }
	}
}, 120_000);
