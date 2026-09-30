import { expect, test } from "bun:test";
import { readFileSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { OmoClient } from "../../src/omo/client.ts";
import { maintenanceServer } from "../fixtures/maintenance-server.ts";
import { within } from "./harness.ts";

async function observer(h: Awaited<ReturnType<typeof maintenanceServer>>) {
	const ready = Promise.withResolvers<void>();
	const disconnected = Promise.withResolvers<void>();
	const client = new OmoClient(h.bridgeUrl.replace("http", "ws"), h.token, {
		onEvent() {},
		onStatus(status) {
			if (status === "ready") ready.resolve();
			if (status === "disconnected") disconnected.resolve();
		},
	});
	client.start();
	await within(ready.promise, "observer ready", 5000);
	return { client, async stop() { client.stop(); await within(disconnected.promise, "observer closed", 5000); } };
}

test("real guard HTTP authenticates and fences main auxiliary work and other bridge clients before acceptance", async () => {
	const h = await maintenanceServer();
	let other: Awaited<ReturnType<typeof observer>> | undefined;
	try {
		const id = crypto.randomUUID();
		for (const [base, headers, status] of [
			[h.url, { authorization: "" }, 401],
			[h.url, { origin: "http://browser" }, 403],
			[h.lanUrl, {}, 404],
			[h.bridgeUrl, { authorization: "" }, 401],
			[h.bridgeUrl, { origin: "" }, 403],
		] as const) {
			expect((await h.request("/internal/maintenance", { operation: "acquire", id }, base, headers)).status).toBe(status);
		}
		expect((await h.request("/api/commands")).status).toBe(200);
		let lease = await h.guard({ operation: "acquire", id });
		expect(lease.phase).toBe("held");
		expect(await (await h.request("/api/health")).json()).toMatchObject({ busy: false, maintenanceHeld: true });
		for (const path of ["/api/voice", "/api/tts/summary", "/api/model", "/api/commands",
			"/api/decisions/unknown/answer", "/internal/work"]) {
			expect((await h.request(path, {})).status).toBe(503);
		}
		const refused = h.socket.wait((event) => event.type === "error", h.socket.events.length);
		h.socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "refused-input" } }));
		expect((await refused).data).toMatchObject({ message: "maintenance_held" });
		other = await observer(h);
		await expect(other.client.command("open_session", { sessionPath: "/must-not-open" })).rejects.toThrow("maintenance_held");
		await expect(other.client.command("prompt", { message: "must-not-reach-native" })).rejects.toThrow("maintenance_held");
		const before = await (await h.control("/state")).json();
		expect(before.calls.filter((call: { type: string }) => call.type === "prompt")).toHaveLength(0);

		lease = await h.guard({ ...lease, operation: "begin" });
		expect((await h.guard({ ...lease, operation: "release" })).phase).toBe("released");
		const completed = h.socket.wait((event) => event.type === "turn.completed", h.socket.events.length);
		h.socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "fresh-after-release" } }));
		await completed;
		const after = await (await h.control("/state")).json();
		expect(after.calls.filter((call: { type: string }) => call.type === "prompt")).toHaveLength(1);
		expect(h.socket.events.filter((event) => event.type === "message.user")).toHaveLength(1);
		console.log("MAINTENANCE_HTTP_ADMISSION", JSON.stringify({ authenticated: true, held: true, refusedBeforeAcceptance: true, freshPrompts: 1 }));
	} finally { try { await other?.stop(); } finally { await h.stop(); } }
}, 30_000);

test("real ownership checks cancel their own pre-mutation fence for active and unknown native states", async () => {
	const h = await maintenanceServer();
	try {
		expect((await h.request("/api/commands")).status).toBe(200);
		for (const config of [
			{ readiness: "unfinished_goal" }, { readiness: "unfinished_todo" }, { readiness: "native_wake_ownership" },
			{ readiness: "async_tool_ownership_unverified" }, { readiness: "task_registry_uninitialized" },
			{ busy: true }, { registry: { sessions: [{}] } },
		]) {
			await h.control("/configure", config);
			const response = await h.request("/internal/maintenance", { operation: "acquire", id: crypto.randomUUID() });
			expect(response.status).toBe(409);
			expect(await (await h.request("/api/health")).json()).toMatchObject({ maintenanceHeld: false });
		}
		await h.control("/configure", {});
		const lease = await h.guard({ operation: "acquire", id: crypto.randomUUID() });
		expect(lease.phase).toBe("held");
		expect((await h.guard({ ...lease, operation: "cancel" })).phase).toBe("released");
	} finally { await h.stop(); }
}, 30_000);

test("a pre-fence in-flight RPC cannot disappear between check and hold", async () => {
	const h = await maintenanceServer();
	let other: Awaited<ReturnType<typeof observer>> | undefined;
	try {
		other = await observer(h);
		await h.control("/configure", { hold: "get_entries" });
		const entered = h.control("/entered");
		const pending = other.client.command("get_entries");
		await entered;
		const response = await h.request("/internal/maintenance", { operation: "acquire", id: crypto.randomUUID() });
		expect(response.status).toBe(409);
		expect(await response.json()).toMatchObject({ error: "maintenance_transport_pending", held: false });
		await h.control("/release", {});
		await pending;
		const lease = await h.guard({ operation: "acquire", id: crypto.randomUUID() });
		expect(lease.phase).toBe("held");
		await h.guard({ ...lease, operation: "cancel" });
	} finally {
		try { await h.control("/release", {}); }
		finally { try { await other?.stop(); } finally { await h.stop(); } }
	}
}, 30_000);

test("duplicate RPC IDs cannot hide an earlier in-flight request", async () => {
	const h = await maintenanceServer();
	let other: Awaited<ReturnType<typeof observer>> | undefined;
	try {
		other = await observer(h);
		await h.control("/configure", { hold: "get_entries" });
		const entered = h.control("/entered");
		other.client.send({ type: "get_entries", id: "duplicate" });
		await entered;
		other.client.send({ type: "get_state", id: "duplicate" });
		// Its reply precedes this barrier reply on the same native connection.
		await other.client.command("get_protocol_info");
		const response = await h.request("/internal/maintenance", { operation: "acquire", id: crypto.randomUUID() });
		expect(response.status).toBe(409);
		expect(await response.json()).toMatchObject({ error: "maintenance_transport_pending", held: false });
	} finally {
		try { await h.control("/release", {}); }
		finally { try { await other?.stop(); } finally { await h.stop(); } }
	}
}, 30_000);

test("owned native restart keeps the fence and rejects old-generation release with no input replay", async () => {
	const h = await maintenanceServer();
	try {
		let lease = await h.guard({ operation: "acquire", id: crypto.randomUUID() });
		lease = await h.guard({ ...lease, operation: "begin" });
		const old = lease;
		const ready = h.socket.wait((event) => event.type === "omo.status" &&
			typeof event.data === "object" && event.data !== null && "status" in event.data && event.data.status === "ready", h.socket.events.length);
		rmSync(join(h.home, "omo/current"));
		symlinkSync("2.0.0", join(h.home, "omo/current"));
		const request = { ...lease, operation: "restart", step: crypto.randomUUID() };
		lease = await h.guard(request);
		await ready;
		expect(lease.generation).not.toBe(old.generation);
		expect(lease.binary).toContain("/2.0.0/");
		expect((await h.guard(request)).generation).toBe(lease.generation);
		expect((await h.request("/internal/maintenance", { ...old, operation: "release" })).status).toBe(409);
		expect(await (await h.request("/api/health")).json()).toMatchObject({ maintenanceHeld: true });
		expect((await h.control("/state")).ok).toBe(true);
		expect((await h.guard({ ...lease, operation: "release" })).phase).toBe("released");
		const state = await (await h.control("/state")).json();
		expect(state.calls.filter((call: { type: string }) => call.type === "prompt")).toHaveLength(0);
		const persisted = JSON.parse(readFileSync(join(h.home, "run/maintenance.json"), "utf8"));
		expect(persisted.phase).toBe("released");
		console.log("MAINTENANCE_NATIVE_RESTART", JSON.stringify({ old: old.generation, current: lease.generation, staleRelease: 409, prompts: 0 }));
	} finally { await h.stop(); }
}, 30_000);
