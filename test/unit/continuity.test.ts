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

function fixture() {
	const dir = mkdtempSync(join(tmpdir(), "zgw-continuity-"));
	dirs.push(dir);
	const hooks = new Map<string, unknown>();
	const events = new Map<string, (data: unknown) => void>();
	const rpc = new Map<string, () => unknown>();
	const branch: Entry[] = [];
	const entries: Entry[] = [];
	const goalStoreFile = join(dir, "goal.json");
	continuityControl({
		sessionKind: "interactive",
		sessionContext: { zgw_role: "main", zgw_conv: "main" },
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
	const forced = rpc.get("zgw.continuity_readiness_forced");
	if (typeof start !== "function" || !ready || !forced) throw new TypeError("continuity handlers missing");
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
	return { ready, forced, wake, branch, entries, goalStoreFile };
}

function registersReadiness(
	sessionKind: string,
	sessionContext: Readonly<Record<string, string>>,
): boolean {
	let registered = false;
	continuityControl({
		sessionKind,
		sessionContext,
		on() {},
		events: {
			on() {
				return () => {};
			},
		},
		rpc: {
			handle(name) {
				if (name === "zgw.continuity_readiness") registered = true;
			},
		},
	});
	return registered;
}

test("only interactive gateway main or legacy absent role registers continuity", () => {
	expect(registersReadiness("interactive", { zgw_conv: "main", zgw_role: "main" })).toBe(true);
	expect(registersReadiness("interactive", { zgw_conv: "main" })).toBe(true);
	const rejectedContexts: Readonly<Record<string, string>>[] = [
		{ zgw_conv: "main", zgw_role: "work" },
		{ zgw_conv: "main", zgw_role: "unknown" },
		{ zgw_conv: "main", zgw_role: "" },
		{ zgw_role: "main" },
	];
	for (const context of rejectedContexts) {
		expect(registersReadiness("interactive", context)).toBe(false);
	}
	expect(registersReadiness("worker", { zgw_conv: "main", zgw_role: "main" })).toBe(false);
});

test("readiness requires initialized task evidence but permits terminal monitors", async () => {
	const f = fixture();
	expect(await f.ready()).toMatchObject({ status: "unknown", reason: "task_registry_uninitialized" });
	f.wake("senpi-task", 0);
	expect(await f.ready()).toMatchObject({ status: "ready" });
	f.wake("terminal-monitors", 1);
	expect(await f.ready()).toMatchObject({ status: "ready" });
	f.wake("terminal-background-sessions", 1);
	expect(await f.ready()).toMatchObject({ status: "unknown", reason: "native_wake_ownership" });
});

test.each(["active", "paused", "blocked"])("native goal %s remains unfinished while the parent is idle", async (status) => {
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
	expect(await f.ready()).toMatchObject({ status: "unknown", reason: "unfinished_goal" });
});

test("completed and explicitly cleared todo states permit idle while malformed state fails closed", async () => {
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
	expect(await f.ready()).toMatchObject({ reason: "unfinished_todo" });
	f.branch.push(todo("completed"));
	expect(await f.ready()).toMatchObject({ status: "ready" });
	f.branch.push({ id: "cleared", type: "custom", customType: "senpi.todo-state", data: { schema: "v2", phases: [] } });
	expect(await f.ready()).toMatchObject({ status: "ready" });
	f.branch.push({ id: "malformed", type: "custom", customType: "senpi.todo-state", data: {} });
	expect(await f.ready()).toMatchObject({ reason: "todo_state_unknown" });
});

test.each(["custom", "todo", "todowrite"])("missing %s todo payload never erases unfinished work", async (kind) => {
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
	expect(await f.ready()).toMatchObject({ reason: "unfinished_todo" });
	f.branch.push(
		kind === "custom"
			? { id: "missing", type: "custom", customType: "senpi.todo-state" }
			: { id: "missing", type: "message", message: { role: "toolResult", toolName: kind, content: [] } },
	);
	expect(await f.ready()).toMatchObject({ reason: "todo_state_unknown" });
	f.branch.push({
		id: "explicit-clear",
		type: "custom",
		customType: "senpi.todo-state",
		data: { schema: "v2", phases: [] },
	});
	expect(await f.ready()).toMatchObject({ status: "ready" });
});

test.each([{ status: ["completed"] }, { status: ["abandoned"] }])("noncanonical todo status %j never permits retirement", async ({ status }) => {
	const f = fixture();
	f.wake("senpi-task", 0);
	f.branch.push({ id: "pending", type: "custom", customType: "senpi.todo-state",
		data: { schema: "v2", phases: [{ name: "Fixture", tasks: [{ content: "Native work", status: "in_progress" }] }] } });
	f.branch.push({ id: "malformed", type: "custom", customType: "senpi.todo-state",
		data: { schema: "v2", phases: [{ name: "Fixture", tasks: [{ content: "Native work", status }] }] } });
	expect(await f.ready()).toMatchObject({ reason: "unfinished_todo" });
});

test("forced readiness skips the durable goal, todo and tool-history proofs but still holds native wake owners", async () => {
	const f = fixture();
	expect(f.forced()).toMatchObject({ status: "unknown", reason: "task_registry_uninitialized" });
	f.wake("senpi-task", 0);
	f.branch.push({ id: "pending", type: "custom", customType: "senpi.todo-state",
		data: { schema: "v2", phases: [{ name: "Fixture", tasks: [{ content: "Native work", status: "in_progress" }] }] } });
	f.entries.push({ id: "eval-call", type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "eval-1", name: "eval" }] } });
	expect(await f.ready()).toMatchObject({ status: "unknown", reason: "unfinished_todo" });
	expect(f.forced()).toMatchObject({ status: "ready", reason: null, sessionId: "native-id", sessionPath: "/sessions/main.jsonl" });
	f.wake("senpi-task", 1);
	expect(f.forced()).toMatchObject({ status: "unknown", reason: "native_wake_ownership" });
});

test("a resolved tool call of any name permits idle while an unresolved one defers (bug 86)", async () => {
	const f = fixture();
	f.wake("senpi-task", 0);
	f.entries.push({
		id: "read-call",
		type: "message",
		message: { role: "assistant", content: [{ type: "toolCall", id: "read-1", name: "read" }] },
	});
	expect(await f.ready()).toMatchObject({ reason: "tool_result_unresolved" });
	f.entries.push({
		id: "read-result",
		type: "message",
		message: { role: "toolResult", toolCallId: "read-1", content: [] },
	});
	expect(await f.ready()).toMatchObject({ status: "ready" });
	f.entries.push({
		id: "child-call",
		type: "message",
		message: { role: "assistant", content: [{ type: "toolCall", id: "child-1", name: "task" }] },
	});
	expect(await f.ready()).toMatchObject({ reason: "tool_result_unresolved" });
	f.entries.push({ id: "child-result", type: "message", message: { role: "toolResult", toolCallId: "child-1", content: [] } });
	expect(await f.ready()).toMatchObject({ status: "ready" });
	f.wake("senpi-task", 1);
	expect(await f.ready()).toMatchObject({ reason: "native_wake_ownership" });
});

test("a settled ask_user_question does not hold main session retirement; an unanswered call still does", async () => {
	const f = fixture();
	f.wake("senpi-task", 0);
	for (const name of ["ask_user_question", "request_user_input"]) {
		f.entries.push({ id: `${name}-call`, type: "message",
			message: { role: "assistant", content: [{ type: "toolCall", id: `${name}-1`, name }] } });
		expect(await f.ready()).toMatchObject({ reason: "tool_result_unresolved" });
		f.entries.push({ id: `${name}-result`, type: "message", message: { role: "toolResult", toolCallId: `${name}-1`, content: [] } });
		expect(await f.ready()).toMatchObject({ status: "ready" });
	}
});
