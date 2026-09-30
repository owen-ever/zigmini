import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import continuityControl from "../../host/omo-bridge/continuity-control.ts";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Entry = {
	readonly id: string;
	readonly type: string;
	readonly customType?: string;
	readonly data?: unknown;
	readonly message?: {
		readonly role: string;
		readonly content: unknown;
		readonly toolCallId?: string;
		readonly toolName?: string;
		readonly details?: unknown;
	};
};

function fixture(
	sessionContext: Readonly<Record<string, string>> = {
		zgw_role: "main",
		zgw_conv: "main",
	},
	sessionKind = "interactive",
) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-continuity-"));
	dirs.push(dir);
	const hooks = new Map<string, unknown>();
	const events = new Map<string, (data: unknown) => void>();
	const rpc = new Map<string, () => unknown>();
	const branch: Entry[] = [];
	const entries: Entry[] = [];
	const goalStoreFile = join(dir, "goal.json");
	continuityControl({
		sessionKind,
		sessionContext,
		on(name, handler) {
			hooks.set(name, handler);
		},
		events: {
			on(name, handler) {
				events.set(name, handler);
				return () => {};
			},
		},
		rpc: {
			handle(name, handler) {
				rpc.set(name, handler);
			},
		},
	});
	const start = hooks.get("session_start");
	const ready = rpc.get("zgw.continuity_readiness");
	if (typeof start !== "function" || !ready) throw new TypeError("continuity handlers missing");
	start(
		{},
		{
			goalStoreFile,
			isIdle: () => true,
			hasPendingMessages: () => false,
			isCompacting: () => false,
			sessionManager: {
				getSessionId: () => "native-id",
				getSessionFile: () => "/sessions/main.jsonl",
				getEntries: () => entries,
				getBranch: () => branch,
			},
		},
	);
	const wake = (source: string, activeCount: number) =>
		events.get("wake_source_state")?.({ source, activeCount });
	return { ready, wake, branch, entries, goalStoreFile };
}

test("legacy gateway main registers while non-gateway and other roles do not", () => {
	expect(fixture({ zgw_conv: "legacy-main" }).ready).toBeFunction();

	for (const [context, kind] of [
		[{ zgw_conv: "work", zgw_role: "work" }, "interactive"],
		[{ zgw_conv: "unknown", zgw_role: "observer" }, "interactive"],
		[{ zgw_conv: "malformed", zgw_role: "" }, "interactive"],
		[{ zgw_role: "main" }, "interactive"],
		[{ zgw_conv: "print", zgw_role: "main" }, "print"],
	] as const) {
		expect(() => fixture(context, kind)).toThrow("continuity handlers missing");
	}
});

test("readiness requires initialized native task evidence and holds every positive wake owner", () => {
	const f = fixture();
	expect(f.ready()).toMatchObject({ status: "unknown", reason: "task_registry_uninitialized" });
	f.wake("senpi-task", 0);
	expect(f.ready()).toMatchObject({ status: "ready" });
	f.wake("terminal-monitors", 1);
	expect(f.ready()).toMatchObject({ status: "unknown", reason: "native_wake_ownership" });
});

test.each(["active", "paused", "blocked"])("native goal %s remains unfinished while the parent is idle", (status) => {
	const f = fixture();
	f.wake("senpi-task", 0);
	writeFileSync(
		f.goalStoreFile,
		JSON.stringify({
			version: 1,
			goal: {
				id: "goal-id",
				threadId: "native-id",
				objective: "fixture work",
				status,
				tokensUsed: 0,
				timeUsedSeconds: 0,
				createdAt: 1,
				updatedAt: 1,
			},
		}),
	);
	expect(f.ready()).toMatchObject({ status: "unknown", reason: "unfinished_goal" });
});

test("completed and explicitly cleared todo states permit idle while malformed state fails closed", () => {
	const f = fixture();
	f.wake("senpi-task", 0);
	const todo = (status: string): Entry => ({
		id: status,
		type: "custom",
		customType: "senpi.todo-state",
		data: {
			schema: "v2",
			phases: [{ name: "Fixture", tasks: [{ content: "Native work", status }] }],
		},
	});
	f.branch.push(todo("in_progress"));
	expect(f.ready()).toMatchObject({ reason: "unfinished_todo" });
	f.branch.push(todo("completed"));
	expect(f.ready()).toMatchObject({ status: "ready" });
	f.branch.push({ id: "cleared", type: "custom", customType: "senpi.todo-state", data: { schema: "v2", phases: [] } });
	expect(f.ready()).toMatchObject({ status: "ready" });
	f.branch.push({ id: "malformed", type: "custom", customType: "senpi.todo-state", data: {} });
	expect(f.ready()).toMatchObject({ reason: "todo_state_unknown" });
});

test.each(["custom", "todo", "todowrite"])("missing %s todo payload never erases unfinished work", (kind) => {
	const f = fixture();
	f.wake("senpi-task", 0);
	f.branch.push({
		id: "pending",
		type: "custom",
		customType: "senpi.todo-state",
		data: {
			schema: "v2",
			phases: [{ name: "Fixture", tasks: [{ content: "Native work", status: "in_progress" }] }],
		},
	});
	expect(f.ready()).toMatchObject({ reason: "unfinished_todo" });
	f.branch.push(
		kind === "custom"
			? { id: "missing", type: "custom", customType: "senpi.todo-state" }
			: { id: "missing", type: "message", message: { role: "toolResult", toolName: kind, content: [] } },
	);
	expect(f.ready()).toMatchObject({ reason: "todo_state_unknown" });
	f.branch.push({
		id: "explicit-clear",
		type: "custom",
		customType: "senpi.todo-state",
		data: { schema: "v2", phases: [] },
	});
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

test("resolved synchronous tools permit idle while unresolved and unknown ownership defer", () => {
	const f = fixture();
	f.wake("senpi-task", 0);
	f.entries.push({
		id: "read-call",
		type: "message",
		message: { role: "assistant", content: [{ type: "toolCall", id: "read-1", name: "read" }] },
	});
	expect(f.ready()).toMatchObject({ reason: "tool_result_unresolved" });
	f.entries.push({
		id: "read-result",
		type: "message",
		message: { role: "toolResult", toolCallId: "read-1", content: [] },
	});
	expect(f.ready()).toMatchObject({ status: "ready" });
	f.entries.push({
		id: "child-call",
		type: "message",
		message: { role: "assistant", content: [{ type: "toolCall", id: "child-1", name: "task" }] },
	});
	expect(f.ready()).toMatchObject({ reason: "async_tool_ownership_unverified" });
});
