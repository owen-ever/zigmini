import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BridgeMaintenance } from "../../host/omo-bridge/maintenance.ts";
import { nativeMaintenanceBlocker } from "../../src/maintenance.ts";
import { Hub } from "../../src/hub.ts";
import type { Envelope } from "../../src/protocol.ts";
import { Store } from "../../src/store.ts";
import { DialogGate } from "../../src/approvals.ts";

const cleanups: (() => void)[] = [];
afterEach(() => {
	for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

function directory(): string {
	const dir = mkdtempSync(join(tmpdir(), "zgw-maintenance-unit-"));
	cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
	return dir;
}

const main = {
	sessionId: "handle",
	durableSessionId: "native",
	sessionPath: "/sessions/main",
	status: "open",
	kind: "interactive",
	context: { zgw_role: "main" },
	attachments: 1,
};
const idle = {
	isStreaming: false,
	isCompacting: false,
	isBashRunning: false,
	pendingMessageCount: 0,
	retryAttempt: 0,
	pendingQuestions: [],
};

async function inspect(options: {
	registry?: unknown;
	readiness?: unknown;
	state?: unknown;
	protocol?: unknown;
} = {}) {
	const calls: string[] = [];
	const reason = await nativeMaintenanceBlocker(
		async (type) => {
			calls.push(type);
			if (type === "get_protocol_info") {
				return options.protocol ?? {
					mode: "multi",
					capabilities: ["session_kind", "session_context", "durable_session_id"],
				};
			}
			if (type === "list_sessions") return options.registry ?? { sessions: [main] };
			if (type === "extension_request") {
				return options.readiness ?? {
					version: 1,
					status: "ready",
					reason: null,
					sessionPath: main.sessionPath,
					sessionId: main.durableSessionId,
				};
			}
			if (type === "get_state") return options.state ?? idle;
			throw new Error(`unexpected mutation:${type}`);
		},
		new Map([[main.sessionId, main.sessionPath]]),
		AbortSignal.timeout(1000),
	);
	return { reason, calls };
}

test("matching quiet current ownership is positively idle without native mutation", async () => {
	const result = await inspect();
	expect(result.reason).toBeNull();
	expect(result.calls).toEqual([
		"get_protocol_info",
		"list_sessions",
		"extension_request",
		"get_state",
	]);
});

test.each([
	"unfinished_goal",
	"unfinished_todo",
	"native_wake_ownership",
	"async_tool_ownership_unverified",
	"task_registry_uninitialized",
])("CPU-idle %s remains protected ownership", async (reason) => {
	expect(
		(await inspect({
			readiness: {
				version: 1,
				status: "unknown",
				reason,
				sessionPath: main.sessionPath,
				sessionId: main.durableSessionId,
			},
		})).reason,
	).toBe(`native_${reason}`);
});

const worker = {
	...main,
	sessionId: "worker-handle",
	durableSessionId: "worker-native",
	sessionPath: "/sessions/work",
	kind: "worker",
	context: { zgw_role: "work", zgw_work: "work-1" },
};

test("an idle retained work session does not block maintenance", async () => {
	const result = await inspect({ registry: { sessions: [main, worker] } });
	expect(result.reason).toBeNull();
	expect(result.calls.filter((call) => call === "get_state")).toHaveLength(2);
});

test("a busy work session defers maintenance", async () => {
	for (const busy of [{ isStreaming: true }, { pendingMessageCount: 1 }, { pendingQuestions: [{ id: "q" }] }]) {
		const calls: string[] = [];
		const reason = await nativeMaintenanceBlocker(
			async (type, params) => {
				calls.push(type);
				if (type === "get_protocol_info") return { mode: "multi", capabilities: ["session_kind", "session_context", "durable_session_id"] };
				if (type === "list_sessions") return { sessions: [worker] };
				if (type === "get_state" && params?.sessionId === worker.sessionId) return { ...idle, ...busy };
				throw new Error(`unexpected call:${type}`);
			},
			new Map(),
			AbortSignal.timeout(1000),
		);
		expect(reason).toBe("native_worker_not_idle");
	}
});

test("unknown registry ownership and pending native state defer", async () => {
	expect((await inspect({ registry: { sessions: [{}] } })).reason).toBe("native_registry_invalid");
	expect((await inspect({ registry: { sessions: [{ ...main, kind: "worker" }] } })).reason).toBe(
		"native_owner_unverified",
	);
	expect((await inspect({ state: { ...idle, pendingMessageCount: 1 } })).reason).toBe(
		"native_state_not_idle",
	);
});

function fenceFixture() {
	const path = join(directory(), "hold.json");
	const runtime = { generation: "first", binary: "/first" };
	let pending = false;
	let restarts = 0;
	let fail = false;
	const fence = new BridgeMaintenance(
		path,
		() => runtime,
		() => !pending,
		async () => {
			restarts += 1;
			if (fail) throw new Error("controlled_restart_failure");
			runtime.generation = `generation-${restarts}`;
			runtime.binary = `/binary-${restarts}`;
		},
	);
	return {
		path,
		fence,
		runtime,
		count: () => restarts,
		pending: (value: boolean) => {
			pending = value;
		},
		fail: () => {
			fail = true;
		},
	};
}

test("transport pending refuses acquire before the durable fence", async () => {
	const fixture = fenceFixture();
	fixture.pending(true);
	await expect(
		fixture.fence.handle({ operation: "acquire", id: crypto.randomUUID() }),
	).rejects.toThrow("maintenance_transport_pending");
	expect(fixture.fence.held).toBe(false);
});

test("restart release is generation-bound and replay-safe", async () => {
	const fixture = fenceFixture();
	let lease = await fixture.fence.handle({ operation: "acquire", id: crypto.randomUUID() });
	lease = await fixture.fence.handle({ ...lease, operation: "authorize" });
	lease = await fixture.fence.handle({ ...lease, operation: "begin" });
	const restart = { ...lease, operation: "restart", step: "attempt" };
	lease = await fixture.fence.handle(restart);
	expect(await fixture.fence.handle(restart)).toEqual(lease);
	expect(fixture.count()).toBe(1);
	await expect(fixture.fence.handle({ ...restart, operation: "release" })).rejects.toThrow(
		"maintenance_generation_mismatch",
	);
	expect((await fixture.fence.handle({ ...lease, operation: "release" })).phase).toBe("released");
});

test("failed restart and malformed persisted state preserve the fence", async () => {
	const fixture = fenceFixture();
	let lease = await fixture.fence.handle({ operation: "acquire", id: crypto.randomUUID() });
	lease = await fixture.fence.handle({ ...lease, operation: "authorize" });
	lease = await fixture.fence.handle({ ...lease, operation: "begin" });
	fixture.fail();
	await expect(
		fixture.fence.handle({ ...lease, operation: "restart", step: "failed" }),
	).rejects.toThrow("controlled_restart_failure");
	expect(fixture.fence.held).toBe(true);
	await expect(fixture.fence.handle({ ...lease, operation: "release" })).rejects.toThrow(
		"maintenance_release_unproved",
	);
	const path = join(directory(), "malformed.json");
	writeFileSync(path, "{}");
	expect(
		new BridgeMaintenance(path, () => ({ generation: "new", binary: "/new" }), () => true, async () => {})
			.held,
	).toBe(true);
});

test("main-only hold refuses fresh input and survives Hub reconstruction", async () => {
	const dir = directory();
	const store = new Store(dir);
	cleanups.push(() => store.close());
	const hub = new Hub(
		store,
		new DialogGate(60_000),
		{ name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko" },
		() => {},
	);
	await hub.onOmoStatus("ready");
	const id = crypto.randomUUID();
	expect(hub.holdMaintenance(id)).toBeNull();
	await expect(
		hub.sendText("main", "must not accept", { channel: "web", adapter: "test" }, "owner"),
	).rejects.toThrow("maintenance_held");
	expect(store.recentEvents("main").filter((event) => event.type === "message.user")).toEqual([]);
	const restored = new Hub(
		store,
		new DialogGate(60_000),
		{ name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko" },
		() => {},
	);
	expect(restored.maintenanceOwner()).toBe(id);
	expect(() => restored.releaseMaintenance(crypto.randomUUID())).toThrow("maintenance_owner_mismatch");
});

test("maintenance cancellation keeps activity unknown until recovery completes", async () => {
	const dir = directory();
	const store = new Store(dir);
	cleanups.push(() => store.close());
	const events: Envelope[] = [];
	const hub = new Hub(
		store,
		new DialogGate(60_000),
		{ name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko" },
		(event) => events.push(event),
	);
	expect(hub.finishActivityRecovery(await hub.onOmoStatus("ready"))).toBe(true);

	const releaseBeforeRecovery = (): string[] => {
		const id = crypto.randomUUID();
		const mark = events.length;
		expect(hub.holdMaintenance(id)).toBeNull();
		hub.releaseMaintenance(id);
		const states = () => events.slice(mark).filter((event) => event.type === "activity.updated")
			.map((event) => (event.data as { state: string }).state);
		expect(states()).toEqual(["unknown"]);
		const recovery = hub.beginActivityRecovery();
		expect(hub.finishActivityRecovery(recovery)).toBe(true);
		expect(states()).toEqual(["unknown", "idle"]);
		return states();
	};

	console.log("MAINTENANCE_ACTIVITY_TRACE", JSON.stringify([releaseBeforeRecovery(), releaseBeforeRecovery()]));
});
