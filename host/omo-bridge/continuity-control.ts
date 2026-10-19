import { readFileSync } from "node:fs";

type Entry = {
	readonly id: string;
	readonly type: string;
	readonly customType?: string;
	readonly data?: unknown;
	readonly message?: {
		readonly role: string;
		readonly content: unknown;
		readonly toolName?: string;
		readonly details?: unknown;
		readonly toolCallId?: string;
	};
};

export type ContinuityContext = {
	readonly goalStoreFile?: string;
	isIdle(): boolean;
	hasPendingMessages(): boolean;
	isCompacting?(): boolean;
	readonly sessionManager: {
		getSessionId(): string;
		getSessionFile(): string | undefined;
		getEntries(): Entry[];
		getBranch(): Entry[];
	};
};

export interface ContinuityExtensionApi<Context extends ContinuityContext = ContinuityContext> {
	readonly sessionKind: string;
	readonly sessionContext: Readonly<Record<string, string>>;
	readonly rpc: { handle(name: string, handler: () => unknown): void };
	readonly events: { on(name: string, handler: (data: unknown) => void): () => void };
	on(event: "session_start", handler: (event: unknown, ctx: Context) => void): void;
}

type RecordValue = Record<string, unknown>;

function record(value: unknown): value is RecordValue {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

const retirementAccountedTools = new Set([
	"read",
	"grep",
	"glob",
	"todo",
	"create_goal",
	"get_goal",
	"update_goal",
	"zgw_work_start",
	"zgw_work_send",
	"zgw_work_list",
	"zgw_work_get",
	"zgw_work_cancel",
	"zgw_work_report",
	"zgw_work_publish",
	"zgw_precomment",
	// A settled question has its tool result; an open one is in pendingQuestions (age rotation waits for it) and a
	// forced rotation turns it into an inbox item answered in the next session.
	"ask_user_question",
	"request_user_input",
]);

function durableReadiness(ctx: ContinuityContext): string | null {
	if (!ctx.goalStoreFile) return "goal_store_unavailable";
	try {
		const stored: unknown = JSON.parse(readFileSync(ctx.goalStoreFile, "utf8"));
		if (!record(stored) || stored.version !== 1) return "goal_store_unknown";
		const goal = stored.goal;
		if (goal !== null) {
			if (
				!record(goal) ||
				goal.threadId !== ctx.sessionManager.getSessionId() ||
				typeof goal.id !== "string" ||
				typeof goal.objective !== "string" ||
				!["tokensUsed", "timeUsedSeconds", "createdAt", "updatedAt"].every(
					(key) => Number.isSafeInteger(goal[key]) && Number(goal[key]) >= 0,
				)
			) {
				return "goal_identity_unknown";
			}
			if (goal.status !== "complete") return "unfinished_goal";
		}
	} catch (error) {
		if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) return "goal_store_unreadable";
	}

	let todo: unknown;
	let sawTodo = false;
	for (const entry of ctx.sessionManager.getBranch()) {
		if (entry.type === "custom" && entry.customType === "senpi.todo-state") {
			sawTodo = true;
			todo = entry.data;
		}
		if (entry.message?.role === "toolResult" && ["todo", "todowrite"].includes(entry.message.toolName ?? "")) {
			sawTodo = true;
			todo = entry.message.details;
		}
	}
	if (sawTodo) {
		if (!record(todo) || (todo.schema !== undefined && todo.schema !== "v2") || !Array.isArray(todo.phases)) {
			return "todo_state_unknown";
		}
		for (const phase of todo.phases) {
			if (!record(phase) || typeof phase.name !== "string" || !Array.isArray(phase.tasks)) {
				return "todo_state_unknown";
			}
			for (const task of phase.tasks) {
				if (
					!record(task) ||
					typeof task.content !== "string" ||
					(task.status !== "completed" && task.status !== "abandoned")
				) {
					return "unfinished_todo";
				}
			}
		}
	}

	const entries = ctx.sessionManager.getEntries();
	const results = new Set(
		entries.flatMap((entry) =>
			entry.message?.role === "toolResult" && entry.message.toolCallId ? [entry.message.toolCallId] : [],
		),
	);
	for (const entry of entries) {
		if (entry.message?.role !== "assistant" || !Array.isArray(entry.message.content)) continue;
		for (const part of entry.message.content) {
			if (!record(part) || part.type !== "toolCall") continue;
			if (typeof part.name !== "string" || !retirementAccountedTools.has(part.name)) {
				return "async_tool_ownership_unverified";
			}
			if (typeof part.id !== "string" || !results.has(part.id)) return "tool_result_unresolved";
		}
	}
	return null;
}

export default function continuityControl<Context extends ContinuityContext>(
	pi: ContinuityExtensionApi<Context>,
): void {
	const role = pi.sessionContext.zgw_role;
	const isMain =
		pi.sessionKind === "interactive" &&
		(role === "main" || role === undefined) &&
		Boolean(pi.sessionContext.zgw_conv);
	if (!isMain) return;

	let runtime: ContinuityContext | undefined;
	const wakes = new Map<string, number>();
	let wakeEvidenceInvalid = false;

	pi.on("session_start", (_event, ctx) => {
		runtime = ctx;
	});
	pi.events.on("wake_source_state", (data) => {
		if (
			!record(data) ||
			typeof data.source !== "string" ||
			typeof data.activeCount !== "number" ||
			!Number.isSafeInteger(data.activeCount) ||
			data.activeCount < 0
		) {
			wakeEvidenceInvalid = true;
			return;
		}
		wakes.set(data.source, data.activeCount);
	});
	// Bug 72 proposal 4: a forced rotation (session file or compaction limit) still needs an idle native with no queued
	// input, no compaction and no active wake owner, but not the durable goal, todo and tool-history proofs.
	const readiness = (durable: boolean) => {
		const sessionPath = runtime?.sessionManager.getSessionFile();
		const result = (reason: string | null) => ({
			version: 1,
			status: reason === null ? "ready" : "unknown",
			reason,
			sessionPath,
			sessionId: runtime?.sessionManager.getSessionId(),
		});
		if (!runtime) return result("gateway_main_unavailable");
		if (!runtime.isIdle()) return result("native_run");
		if (runtime.hasPendingMessages()) return result("native_queue");
		if (runtime.isCompacting?.() !== false) return result("native_compaction");
		if (wakeEvidenceInvalid || !wakes.has("senpi-task")) return result("task_registry_uninitialized");
		if ([...wakes.values()].some((count) => count > 0)) return result("native_wake_ownership");
		return result(durable ? durableReadiness(runtime) : null);
	};
	pi.rpc.handle("zgw.continuity_readiness", () => readiness(true));
	pi.rpc.handle("zgw.continuity_readiness_forced", () => readiness(false));
}
