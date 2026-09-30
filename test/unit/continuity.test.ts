import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import taskControl from "../../host/omo-bridge/task-control.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
type Entry = {
	id: string; type: string; customType?: string; data?: unknown;
	message?: { role: string; content: unknown; toolCallId?: string; toolName?: string; details?: unknown };
};
function fixture() {
	const dir = mkdtempSync(join(tmpdir(), "zgw-continuity-"));
	dirs.push(dir);
	const hooks = new Map<string, unknown>();
	const events = new Map<string, (data: unknown) => void>();
	const rpc = new Map<string, () => unknown>();
	const branch: Entry[] = [];
	const entries: Entry[] = [];
	const goalStoreFile = join(dir, "goal.json");
	taskControl({
		sessionKind: "interactive", sessionContext: { zgw_role: "main", zgw_conv: "main" },
		on(name, handler) { hooks.set(name, handler); },
		events: { on(name, handler) { events.set(name, handler); return () => {}; } },
		rpc: { handle(name, handler) { rpc.set(name, handler); }, emit() {} },
		registerTool() {}, appendEntry() {},
	});
	const start = hooks.get("session_start");
	const ready = rpc.get("zgw.continuity_readiness");
	if (typeof start !== "function" || !ready) throw new TypeError("continuity handlers missing");
	start({}, {
		goalStoreFile, isIdle: () => true, hasPendingMessages: () => false, isCompacting: () => false,
		sessionManager: { getSessionId: () => "native-id", getSessionFile: () => "/sessions/main.jsonl", getEntries: () => entries, getBranch: () => branch },
	});
	const wake = (source: string, activeCount: number) => events.get("wake_source_state")?.({ source, activeCount });
	return { ready, wake, branch, entries, goalStoreFile };
}
test("readiness requires initialized native task evidence and defers every positive wake owner", () => {
	const f = fixture();
	expect(f.ready()).toMatchObject({ status: "unknown", reason: "task_registry_uninitialized" });
	f.wake("senpi-task", 0);
	expect(f.ready()).toMatchObject({ status: "ready" });
	f.wake("terminal-monitors", 1);
	expect(f.ready()).toMatchObject({ status: "unknown", reason: "native_wake_ownership" });
});
test.each(["active", "paused", "blocked"])("native goal %s is unfinished even without a streaming turn", (status) => {
	const f = fixture();
	f.wake("senpi-task", 0);
	writeFileSync(f.goalStoreFile, JSON.stringify({ version: 1, goal: {
		id: "goal-id", threadId: "native-id", objective: "fixture work", status,
		tokensUsed: 0, timeUsedSeconds: 0, createdAt: 1, updatedAt: 1,
	} }));
	expect(f.ready()).toMatchObject({ reason: "unfinished_goal" });
});
test("selected-branch todo completion permits idle but invalid state never does", () => {
	const f = fixture();
	f.wake("senpi-task", 0);
	const entry = (status: string): Entry => ({ id: status, type: "custom", customType: "senpi.todo-state",
		data: { schema: "v2", phases: [{ name: "Fixture", tasks: [{ content: "Native work", status }] }] } });
	f.entries.push(entry("pending"));
	f.branch.push(entry("pending"));
	expect(f.ready()).toMatchObject({ reason: "unfinished_todo" });
	f.branch.push(entry("completed"));
	expect(f.ready()).toMatchObject({ status: "ready" });
	f.branch.push({ id: "invalid", type: "custom", customType: "senpi.todo-state", data: {} });
	expect(f.ready()).toMatchObject({ reason: "todo_state_unknown" });
});
test.each(["custom", "todo", "todowrite"])("missing %s todo payload never clears unfinished work", (kind) => {
	const f = fixture();
	f.wake("senpi-task", 0);
	f.branch.push({ id: "pending", type: "custom", customType: "senpi.todo-state",
		data: { schema: "v2", phases: [{ name: "Fixture", tasks: [{ content: "Native work", status: "in_progress" }] }] } });
	expect(f.ready()).toMatchObject({ reason: "unfinished_todo" });
	f.branch.push(kind === "custom"
		? { id: "missing", type: "custom", customType: "senpi.todo-state" }
		: { id: "missing", type: "message", message: { role: "toolResult", toolName: kind, content: [] } });
	expect(f.ready()).toMatchObject({ reason: "todo_state_unknown" });
	f.branch.push({ id: "cleared", type: "custom", customType: "senpi.todo-state", data: { schema: "v2", phases: [] } });
	expect(f.ready()).toMatchObject({ status: "ready" });
});
test.each([{ status: ["completed"] }, { status: ["abandoned"] }])("noncanonical todo status %j never permits retirement", ({ status }) => {
	const f = fixture();
	f.wake("senpi-task", 0);
	f.branch.push({ id: "pending", type: "custom", customType: "senpi.todo-state",
		data: { schema: "v2", phases: [{ name: "Fixture", tasks: [{ content: "Native work", status: "in_progress" }] }] } });
	f.branch.push({ id: "malformed", type: "custom", customType: "senpi.todo-state",
		data: { schema: "v2", phases: [{ name: "Fixture", tasks: [{ content: "Native work", status }] }] } });
	expect(f.ready()).toMatchObject({ reason: "unfinished_todo" });
});
test("completed synchronous tools permit idle while async executor history remains unverified", () => {
	const f = fixture();
	f.wake("senpi-task", 0);
	f.entries.push({ id: "call", type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "read-1", name: "read" }] } });
	expect(f.ready()).toMatchObject({ reason: "tool_result_unresolved" });
	f.entries.push({ id: "result", type: "message", message: { role: "toolResult", toolCallId: "read-1", content: [] } });
	expect(f.ready()).toMatchObject({ status: "ready" });
	f.entries.push({ id: "child", type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "child-1", name: "task" }] } });
	expect(f.ready()).toMatchObject({ reason: "async_tool_ownership_unverified" });
});
