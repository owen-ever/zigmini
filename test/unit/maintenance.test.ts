import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BridgeMaintenance } from "../../host/omo-bridge/maintenance.ts";
import { nativeMaintenanceBlocker } from "../../src/maintenance.ts";
import { Hub } from "../../src/hub.ts";
import { Store } from "../../src/store.ts";
import { DialogGate } from "../../src/approvals.ts";

const cleanups: (() => void)[] = [];
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup(); });
function directory() {
	const dir = mkdtempSync(join(tmpdir(), "zgw-maintenance-unit-"));
	cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
	return dir;
}
const main = { sessionId: "handle", durableSessionId: "native", sessionPath: "/sessions/main",
	status: "open", kind: "interactive", context: { zgw_role: "main" }, attachments: 1 };
const idle = { isStreaming: false, isCompacting: false, isBashRunning: false, pendingMessageCount: 0, retryAttempt: 0, pendingQuestions: [] };
async function inspect(options: { registry?: unknown; readiness?: unknown; state?: unknown; protocol?: unknown } = {}) {
	const calls: string[] = [];
	const reason = await nativeMaintenanceBlocker(async (type) => {
		calls.push(type);
		if (type === "get_protocol_info") return options.protocol ?? { mode: "multi", capabilities: ["session_kind", "session_context", "durable_session_id"] };
		if (type === "list_sessions") return options.registry ?? { sessions: [main] };
		if (type === "extension_request") return options.readiness ?? { version: 1, status: "ready", reason: null, sessionPath: main.sessionPath, sessionId: main.durableSessionId };
		if (type === "get_state") return options.state ?? idle;
		throw new Error(`unexpected mutation:${type}`);
	}, new Map([[main.sessionId, main.sessionPath]]), AbortSignal.timeout(1000));
	return { reason, calls };
}
test("matching quiet current ownership is positively idle without native mutation", async () => {
	const result = await inspect();
	expect(result.reason).toBeNull();
	expect(result.calls).toEqual(["get_protocol_info", "list_sessions", "extension_request", "get_state"]);
});
test.each(["unfinished_goal", "unfinished_todo", "native_wake_ownership", "async_tool_ownership_unverified",
	"task_registry_uninitialized", "todo_state_unknown", "tool_result_unresolved"])("CPU-idle %s is protected ownership", async (reason) => {
	expect((await inspect({ readiness: { version: 1, status: "unknown", reason, sessionPath: main.sessionPath, sessionId: "native" } })).reason).toBe(`native_${reason}`);
});
test.each([
	{}, { sessions: {} }, { sessions: [null] }, { sessions: [main, main] },
	{ sessions: [{ ...main, attachments: -1 }] }, { sessions: [{ ...main, durableSessionId: undefined }] },
])("malformed registry %j is never idle", async (registry) => {
	expect((await inspect({ registry })).reason).toBe("native_registry_invalid");
});
test.each([
	{ sessions: [] }, { sessions: [{ ...main, kind: "worker" }] },
	{ sessions: [{ ...main, sessionId: "other" }] }, { sessions: [{ ...main, status: "opening" }] },
	{ sessions: [main, { ...main, sessionId: "worker", sessionPath: "/worker", kind: "worker" }] },
])("missing or unverified registered ownership %j defers", async (registry) => {
	expect((await inspect({ registry })).reason).not.toBeNull();
});
test.each([{}, { version: 1, status: "ready" }, { version: 1, status: "ready", reason: null, sessionId: "wrong", sessionPath: main.sessionPath }])(
	"missing or mismatched readiness %j defers", async (readiness) => {
		expect((await inspect({ readiness })).reason).toBe("native_readiness_unproved");
	});
test("old protocol capability and native pending input defer", async () => {
	expect((await inspect({ protocol: { mode: "multi" } })).reason).toBe("native_registry_capability_missing");
	expect((await inspect({ state: { ...idle, pendingMessageCount: 1 } })).reason).toBe("native_state_not_idle");
});
test("a supported empty registry is a genuine known-idle control", async () => {
	expect(await nativeMaintenanceBlocker(async (type) => type === "get_protocol_info"
		? { mode: "multi", capabilities: ["session_kind", "session_context", "durable_session_id"] }
		: { sessions: [] }, new Map(), AbortSignal.timeout(1000))).toBeNull();
});

function fenceFixture() {
	const path = join(directory(), "hold.json");
	const runtime = { generation: "first", binary: "/first" };
	let pending = false;
	let restarts = 0;
	let fail = false;
	const fence = new BridgeMaintenance(path, () => runtime, () => !pending, async () => {
		restarts++;
		if (fail) throw new Error("controlled_restart_failure");
		runtime.generation = `generation-${restarts}`;
		runtime.binary = `/binary-${restarts}`;
	});
	return { path, fence, runtime, count: () => restarts, pending: (value: boolean) => { pending = value; }, fail: () => { fail = true; } };
}
test("acquire fences writers and pending transport cannot become a held lease", async () => {
	const f = fenceFixture();
	f.pending(true);
	await expect(f.fence.handle({ operation: "acquire", id: crypto.randomUUID() })).rejects.toThrow("maintenance_transport_pending");
	expect(f.fence.held).toBe(false);
	f.pending(false);
	const lease = await f.fence.handle({ operation: "acquire", id: crypto.randomUUID() });
	for (const type of ["open_session", "prompt", "steer", "follow_up", "close_session", "abort", "extension_ui_response", "zgw_transport_resume"]) {
		expect(f.fence.allows({ type })).toBe(false);
	}
	expect(f.fence.allows({ type: "extension_request", name: "arbitrary_mutator" })).toBe(false);
	expect(f.fence.allows({ type: "extension_request", name: "zgw.continuity_readiness" })).toBe(true);
	expect(f.fence.allows({ type: "get_state" })).toBe(true);
	expect((await f.fence.handle({ ...lease, operation: "cancel" })).phase).toBe("released");
	expect(f.fence.allows({ type: "prompt" })).toBe(true);
	await expect(f.fence.handle({ ...lease, operation: "acquire" })).rejects.toThrow("maintenance_id_reused");
});
test("restart, rollback and release are bound to owner and generation without replay", async () => {
	const f = fenceFixture();
	let lease = await f.fence.handle({ operation: "acquire", id: crypto.randomUUID() });
	lease = await f.fence.handle({ ...lease, operation: "authorize" });
	lease = await f.fence.handle({ ...lease, operation: "begin" });
	const first = { ...lease, operation: "restart", step: "attempt" };
	lease = await f.fence.handle(first);
	expect(f.fence.held).toBe(true);
	expect(await f.fence.handle(first)).toEqual(lease);
	expect(f.count()).toBe(1);
	await expect(f.fence.handle({ ...first, operation: "release" })).rejects.toThrow("maintenance_generation_mismatch");
	lease = await f.fence.handle({ ...lease, operation: "restart", step: "rollback" });
	await expect(f.fence.handle(first)).rejects.toThrow("maintenance_generation_mismatch");
	await expect(f.fence.handle({ ...lease, operation: "cancel" })).rejects.toThrow("maintenance_mutation_started");
	await expect(f.fence.handle({ ...lease, operation: "release", id: crypto.randomUUID() })).rejects.toThrow("maintenance_owner_mismatch");
	expect((await f.fence.handle({ ...lease, operation: "release" })).phase).toBe("released");
	expect(f.count()).toBe(2);
});
test("failed restart and process-generation loss retain the durable fence", async () => {
	const f = fenceFixture();
	let lease = await f.fence.handle({ operation: "acquire", id: crypto.randomUUID() });
	lease = await f.fence.handle({ ...lease, operation: "authorize" });
	lease = await f.fence.handle({ ...lease, operation: "begin" });
	f.fail();
	await expect(f.fence.handle({ ...lease, operation: "restart", step: "failed" })).rejects.toThrow("controlled_restart_failure");
	expect(f.fence.held).toBe(true);
	await expect(f.fence.handle({ ...lease, operation: "release" })).rejects.toThrow("maintenance_release_unproved");
	const restored = new BridgeMaintenance(f.path, () => f.runtime, () => true, async () => {});
	expect(restored.held).toBe(true);
	await expect(restored.handle({ ...lease, operation: "release" })).rejects.toThrow("maintenance_bridge_generation_unknown");
});
test("malformed persisted maintenance state is never an unlocked bridge", () => {
	const path = join(directory(), "hold.json");
	writeFileSync(path, "{}");
	const fence = new BridgeMaintenance(path, () => ({ generation: "new", binary: "/new" }), () => true, async () => {});
	expect(fence.held).toBe(true);
	expect(fence.allows({ type: "open_session" })).toBe(false);
});

async function hubFixture() {
	const store = new Store(directory());
	cleanups.push(() => store.close());
	const hub = new Hub(store, new DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko" }, () => {});
	await hub.onOmoStatus("ready");
	return { store, hub };
}
test.each(["submitted", "running", "unknown"] as const)("gateway %s work blocks maintenance even when main CPU is idle", async (status) => {
	const { hub, store } = await hubFixture();
	const { work } = store.createWork({ ownerConv: "main", title: "work", goal: "goal", cwd: "/work",
		sessionPath: "/sessions/work", requestKey: "start", sourceSessionPath: "/sessions/main", payload: { instructions: "work" } });
	if (status !== "submitted") store.observeWork(work.id, status, "fixture");
	expect(hub.holdMaintenance(crypto.randomUUID())).toBe("maintenance_gateway_work");
	if (status === "running") expect(hub.busy()).toBe(true);
});
test("accepted but undispatched main intent blocks maintenance without replay", async () => {
	const { hub, store } = await hubFixture();
	store.acceptMainUser("main", { text: "owned input", src: { channel: "web", adapter: "test" }, trust: "owner" });
	expect(hub.busy()).toBe(false);
	expect(hub.holdMaintenance(crypto.randomUUID())).toBe("maintenance_gateway_work");
	expect(store.pendingMainUsers("main")).toHaveLength(1);
});
test.each(["live", "expired", "unknown"] as const)("CPU-idle %s approvals remain protected work", async (bindingState) => {
	const { hub, store } = await hubFixture();
	store.createDecision({ ownerConv: "main", scope: "conv:main", sourceSessionPath: "/sessions/main",
		sourceRequestId: "approval", method: "select", permission: true, bindingState,
		payload: { options: ["Allow once", "Deny"] } });
	expect(hub.busy()).toBe(false);
	expect(hub.holdMaintenance(crypto.randomUUID())).toBe("maintenance_decisions_pending");
});
test("unreported terminal result remains protected after worker completion", async () => {
	const { hub, store } = await hubFixture();
	const { work, command } = store.createWork({ ownerConv: "main", title: "work", goal: "goal", cwd: "/work",
		sessionPath: "/sessions/work", requestKey: "start", sourceSessionPath: "/sessions/main", payload: { instructions: "work" } });
	store.setWorkCommandDelivery(command.id, "accepted", { disposition: "started" });
	store.recordWorkUpdate(work.id, { sourceKey: "finished", kind: "completed", commandSeq: 1, summary: "done", details: {} });
	expect(store.getWork(work.id)?.status).toBe("completed");
	expect(hub.holdMaintenance(crypto.randomUUID())).toBe("maintenance_gateway_work");
});
test("idle hold refuses new inputs before durable acceptance and survives Hub reconstruction", async () => {
	const { hub, store } = await hubFixture();
	const id = crypto.randomUUID();
	expect(hub.holdMaintenance(id)).toBeNull();
	await expect(hub.sendText("main", "must not accept", { channel: "web", adapter: "test" }, "owner")).rejects.toThrow("maintenance_held");
	expect(store.pendingMainUsers("main")).toEqual([]);
	expect(hub.busy()).toBe(false);
	const restored = new Hub(store, new DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko" }, () => {});
	expect(restored.maintenanceOwner()).toBe(id);
	expect(() => restored.releaseMaintenance(crypto.randomUUID())).toThrow("maintenance_owner_mismatch");
});
