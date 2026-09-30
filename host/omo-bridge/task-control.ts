import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

// The pinned runtime supplies this SDK surface, just as it does for model-control.ts.
type Entry = { id: string; type: string; customType?: string; data?: unknown; message?: { role: string; content: unknown; toolName?: string; details?: unknown; toolCallId?: string } };
type Context = { sessionManager: { getSessionFile(): string | undefined; getEntries(): Entry[] } };
type ContinuityContext = Context & {
	readonly goalStoreFile?: string;
	isIdle(): boolean;
	hasPendingMessages(): boolean;
	isCompacting?(): boolean;
	sessionManager: { getSessionId(): string; getSessionFile(): string | undefined; getEntries(): Entry[]; getBranch(): Entry[] };
};
type Params = Record<string, unknown>;
type Tool = {
	name: string; label: string; description: string; parameters: unknown;
	execute(id: string, params: Params, signal: AbortSignal | undefined, update: unknown, ctx: Context): Promise<unknown>;
};
interface ExtensionApi {
	readonly sessionKind: string;
	readonly sessionContext: Readonly<Record<string, string>>;
	readonly rpc: { handle(name: string, handler: () => unknown): void; emit(name: string, data: unknown): void };
	readonly events: { on(name: string, handler: (data: unknown) => void): () => void };
	on(event: "session_start", handler: (event: unknown, ctx: ContinuityContext) => void): void;
	on(event: "before_agent_start", handler: (event: { systemPrompt: string }) => unknown, options: { previewSafe: boolean }): void;
	registerTool(tool: Tool): void;
	appendEntry(customType: string, data: unknown): void;
}
const string = { type: "string", minLength: 1 };
const properties: Record<string, { fields: Params; required: string[]; description: string }> = {
	start: { fields: { title: string, goal: string, cwd: string, instructions: string }, required: ["title", "goal", "cwd", "instructions"], description: "Accept independent work durably and return its ID immediately, not its completion. Use an absolute host cwd." },
	send: { fields: { work_id: string, instructions: string, retry_command_id: string, supersedes_command_id: string }, required: ["work_id"], description: "Send a new instruction to an existing work. Or retry an existing pending command with retry_command_id and no instructions. Unknown delivery is never retried: explicitly supersede only after checking execution risk." },
	list: { fields: { filter: { type: "string", enum: ["all", "active"] } }, required: [], description: "List this conversation's work and unreported updates without starting execution." },
	get: { fields: { work_id: string }, required: ["work_id"], description: "Read a work's commands and reports, reconciling positive receipt evidence without replaying unknown instructions." },
	cancel: { fields: { work_id: string, reason: string, mode: { type: "string", enum: ["cooperative", "interrupt"] } }, required: ["work_id", "reason"], description: "Request cooperative cleanup (default), or interrupt the turn. Acceptance is not proof that children or external work stopped." },
	report: { fields: { kind: { type: "string", enum: ["progress", "waiting", "question", "completed", "failed", "cancelled"] }, command_seq: { type: "integer", minimum: 1 }, summary: string, details: {} }, required: ["kind", "command_seq", "summary", "details"], description: "Durably report on your own work, naming a received command_seq. The result includes your own decisions and their exact IDs for explicit replacement reports. Completion must cover that instruction; cancelled must include actual cleanup evidence." },
	publish: { fields: { update_ids: { type: "array", items: string, minItems: 1 }, text: string }, required: ["update_ids", "text"], description: "Atomically publish unreported results into the main conversation. Do not repeat the published text in a final answer. A mixed already-published batch must be rewritten." },
};
function record(value: unknown): value is Params { return typeof value === "object" && value !== null && !Array.isArray(value); }

/** No async executor inventory is inferred from the capped omo.task.updated list.
 * Sessions that ever used an unaccounted tool remain conservative holds.
 */
const retirementAccountedTools = new Set([
	"read", "grep", "glob", "todo", "create_goal", "get_goal", "update_goal",
	"zgw_work_start", "zgw_work_send", "zgw_work_list", "zgw_work_get",
	"zgw_work_cancel", "zgw_work_report", "zgw_work_publish",
]);

function durableReadiness(ctx: ContinuityContext): string | null {
	if (!ctx.goalStoreFile) return "goal_store_unavailable";
	try {
		const stored: unknown = JSON.parse(readFileSync(ctx.goalStoreFile, "utf8"));
		if (!record(stored) || stored.version !== 1) return "goal_store_unknown";
		const goal = stored.goal;
		if (goal !== null) {
			if (!record(goal) || goal.threadId !== ctx.sessionManager.getSessionId() ||
				typeof goal.id !== "string" || typeof goal.objective !== "string" ||
				!["tokensUsed", "timeUsedSeconds", "createdAt", "updatedAt"].every((key) =>
					Number.isSafeInteger(goal[key]) && Number(goal[key]) >= 0)) return "goal_identity_unknown";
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
		if (!record(todo) || (todo.schema !== undefined && todo.schema !== "v2") || !Array.isArray(todo.phases)) return "todo_state_unknown";
		for (const phase of todo.phases) {
			if (!record(phase) || typeof phase.name !== "string" || !Array.isArray(phase.tasks)) return "todo_state_unknown";
			for (const task of phase.tasks) {
				if (!record(task) || typeof task.content !== "string" || (task.status !== "completed" && task.status !== "abandoned")) return "unfinished_todo";
			}
		}
	}
	const entries = ctx.sessionManager.getEntries();
	const results = new Set(entries.flatMap((entry) =>
		entry.message?.role === "toolResult" && entry.message.toolCallId ? [entry.message.toolCallId] : []));
	for (const entry of entries) {
		if (entry.message?.role !== "assistant" || !Array.isArray(entry.message.content)) continue;
		for (const part of entry.message.content) {
			if (!record(part) || part.type !== "toolCall") continue;
			if (typeof part.name !== "string" || !retirementAccountedTools.has(part.name)) return "async_tool_ownership_unverified";
			if (typeof part.id !== "string" || !results.has(part.id)) return "tool_result_unresolved";
		}
	}
	return null;
}
function commandEntry(entries: Entry[], workId: string, seq: unknown): Params {
	for (const entry of entries) {
		if (entry.type !== "message" || entry.message?.role !== "user") continue;
		const content = entry.message.content;
		const text = typeof content === "string" ? content : Array.isArray(content) ? content.filter((p) => record(p) && p.type === "text").map((p) => p.text).join("\n") : "";
		if (!text.startsWith("ZGW_WORK_COMMAND ")) continue;
		let data: unknown;
		try { data = JSON.parse(text.slice("ZGW_WORK_COMMAND ".length)); } catch { continue; }
		if (record(data) && data.version === 1 && data.work_id === workId && data.command_seq === seq && typeof data.command_id === "string") return data;
	}
	throw new Error("report_command_not_received");
}

function mainDecisionEntry(entries: Entry[], details: unknown): Params {
	if (!record(details) || typeof details.replaces_decision_id !== "string" ||
		typeof details.submission_id !== "string") throw new Error("main_question_command_required");
	for (const entry of entries) {
		if (entry.type !== "message" || entry.message?.role !== "user") continue;
		const content = entry.message.content;
		const text = typeof content === "string" ? content : Array.isArray(content)
			? content.filter((part) => record(part) && part.type === "text").map((part) => part.text).join("\n") : "";
		for (const line of text.split("\n")) {
			if (!line.startsWith("ZGW_DECISION_COMMAND ")) continue;
			let value: unknown;
			try { value = JSON.parse(line.slice("ZGW_DECISION_COMMAND ".length)); }
			catch (error) {
				if (error instanceof SyntaxError) continue;
				throw error;
			}
			if (record(value) && value.decision_id === details.replaces_decision_id &&
				value.submission_id === details.submission_id &&
				(value.decision_operation === "recheck" || value.decision_operation === "request_permission")) return value;
		}
	}
	throw new Error("report_command_not_received");
}

export default function taskControl(pi: ExtensionApi): void {
	const role = pi.sessionContext.zgw_role;
	const workId = pi.sessionContext.zgw_work;
	const conv = pi.sessionContext.zgw_conv;
	let runtime: ContinuityContext | undefined;
	pi.on("session_start", (_event, ctx) => { runtime = ctx; });
	pi.rpc.handle("zgw.work_identity", () => ({ role, workId, conv, sessionPath: runtime?.sessionManager.getSessionFile() }));
	const isMain = role === "main" && pi.sessionKind === "interactive" && Boolean(conv);
	const isWork = role === "work" && pi.sessionKind === "worker" && Boolean(workId);
	if (!isMain && !isWork) return; // No task tools in unrelated CLI or speech-summary workers.

	const wakes = new Map<string, number>();
	let wakeEvidenceInvalid = false;
	pi.events.on("wake_source_state", (data) => {
		if (!record(data) || typeof data.source !== "string" || typeof data.activeCount !== "number" ||
			!Number.isSafeInteger(data.activeCount) || data.activeCount < 0) {
			wakeEvidenceInvalid = true;
			return;
		}
		wakes.set(data.source, data.activeCount);
	});
	pi.rpc.handle("zgw.continuity_readiness", () => {
		const sessionPath = runtime?.sessionManager.getSessionFile();
		const result = (reason: string | null) => ({
			version: 1, status: reason === null ? "ready" : "unknown", reason,
			sessionPath, sessionId: runtime?.sessionManager.getSessionId(),
		});
		if (!isMain || !runtime) return result("gateway_main_unavailable");
		if (!runtime.isIdle()) return result("native_run");
		if (runtime.hasPendingMessages()) return result("native_queue");
		if (runtime.isCompacting?.() !== false) return result("native_compaction");
		// This is the full native task manager's startup wake publication, not the
		// bounded display list. A missing initial publication is never known empty.
		if (wakeEvidenceInvalid || !wakes.has("senpi-task")) return result("task_registry_uninitialized");
		if ([...wakes.values()].some((count) => count > 0)) return result("native_wake_ownership");
		return result(durableReadiness(runtime));
	});

	for (const kind of ["asked", "replied"] as const) {
		pi.events.on(`permission_${kind}`, (data) => {
			if (!record(data) || typeof data.sessionID !== "string" || typeof data.correlationId !== "string" ||
				typeof (kind === "asked" ? data.id : data.requestID) !== "string") return;
			const name = `zgw.native_permission_${kind}`;
			pi.appendEntry(name, data);
			pi.rpc.emit(name, data);
		});
	}

	pi.on("before_agent_start", (event) => ({ systemPrompt: `${event.systemPrompt}\n\n${isMain
		? "You are the gateway main assistant. Delegate independent long-running work through zgw_work_start; keep short answers here. These tools acknowledge durable submission, not execution or completion. Use exact work IDs for follow-up. Never replay unknown delivery automatically. Read reports and publish their results with zgw_work_publish; do not repeat published text."
		: `You own gateway work ${workId}. Read each ZGW_WORK_COMMAND envelope and preserve its command_seq. Execute with the existing permissions and native OMO capabilities. Report progress, questions, and verified outcomes with zgw_work_report. Turn end is not work completion. On cooperative cancel, clean up owned execution and report remaining activity honestly; interrupt alone is not cancellation.`}` }), { previewSafe: true });

	for (const operation of isMain ? ["start", "send", "list", "get", "cancel", "publish", "report"] : ["report"]) {
		const spec = isMain && operation === "report" ? {
			fields: { kind: { type: "string", enum: ["question"] }, summary: string, details: {} },
			required: ["kind", "summary", "details"],
			description: "Report only a replacement question for this main conversation. Details must name replaces_decision_id and submission_id from a received ZGW_DECISION_COMMAND, plus replacement or replacement_decision_id. Never report another work's status.",
		} : properties[operation];
		if (!spec) throw new Error(`unknown_work_operation:${operation}`);
		pi.registerTool({
			name: `zgw_work_${operation}`, label: `Work ${operation}`, description: spec.description,
			parameters: { type: "object", properties: spec.fields, required: spec.required, additionalProperties: false },
			async execute(toolCallId, params, signal, _update, ctx) {
				const sourceSessionPath = ctx.sessionManager.getSessionFile();
				if (!sourceSessionPath) throw new Error("work_source_session_missing");
				const requestKey = JSON.stringify([sourceSessionPath, toolCallId]);
				let payload: Params = params;
				if (operation === "report") {
					if (isMain && (params.kind !== "question" ||
						Object.keys(params).some((key) => !["kind", "summary", "details"].includes(key)))) {
						throw new Error("main_question_only");
					}
					const command = isMain
						? mainDecisionEntry(ctx.sessionManager.getEntries(), params.details)
						: commandEntry(ctx.sessionManager.getEntries(), workId as string, params.command_seq);
					const data = isMain ? {
						report_id: requestKey, owner_conv: conv, work_id: null,
						command_id: command.submission_id, command_seq: null,
						kind: "question", summary: params.summary, details: params.details,
					} : {
						report_id: requestKey, work_id: workId, command_id: command.command_id,
						kind: params.kind, command_seq: params.command_seq, summary: params.summary, details: params.details,
					};
					let entry = ctx.sessionManager.getEntries().find((e) => e.type === "custom" && e.customType === "zgw.work_report" && record(e.data) && e.data.report_id === requestKey);
					if (entry && !isDeepStrictEqual(entry.data, data)) throw new Error("report_key_conflict");
					if (!entry) {
						pi.appendEntry("zgw.work_report", data);
						entry = ctx.sessionManager.getEntries().find((e) => e.type === "custom" && e.customType === "zgw.work_report" && record(e.data) && e.data.report_id === requestKey);
					}
					if (!entry) throw new Error("work_report_entry_missing");
					payload = {
						work_id: isMain ? null : workId, entry_id: entry.id, report: entry.data,
						...(isMain ? { owner_conv: conv } : {}),
					};
				}
				const home = process.env.ZGW_HOME ?? join(process.env.HOME ?? ".", ".zigmini-gateway");
				const token = readFileSync(process.env.ZGW_OMO_TOKEN_FILE ?? join(home, "secrets", "omo-ws-token"), "utf8").trim();
				const base = process.env.ZGW_WORK_URL ?? `http://127.0.0.1:${process.env.ZGW_PORT ?? "8700"}`;
				const response = await fetch(new URL("/internal/work", base), {
					method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
					body: JSON.stringify({ operation, requestKey, sourceSessionPath, payload }),
					signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000),
				});
				const result: unknown = await response.json();
				if (!response.ok) throw new Error(`work_http_${response.status}:${JSON.stringify(result)}`);
				return {
					content: [{ type: "text", text: JSON.stringify(result) }], details: result,
					...(operation === "publish" && record(result) && result.terminate === true ? { terminate: true } : {}),
				};
			},
		});
	}
}
