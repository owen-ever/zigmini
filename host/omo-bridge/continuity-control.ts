import { readFileSync } from "node:fs";
import { WORKS_SOURCE } from "../../src/main-waits.ts";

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
		// Engine 5.1.188 reads entries asynchronously, 5.1.79 synchronously (work 0d5f1d7d): every read is awaited.
		getEntries(): Entry[] | Promise<Entry[]>;
		getBranch(): Entry[] | Promise<Entry[]>;
	};
};

export interface ContinuityExtensionApi<Context extends ContinuityContext = ContinuityContext> {
	readonly sessionKind: string;
	readonly sessionContext: Readonly<Record<string, string>>;
	readonly rpc: { handle(name: string, handler: (data?: unknown) => unknown): void };
	readonly events: { on(name: string, handler: (data: unknown) => void): () => void };
	/** The engine's `pi.executeTool`: a registered tool run outside the transcript. The takeover RPCs use task_output and task_send. */
	executeTool?(name: string, params: unknown, options?: { activateInactiveTool?: boolean }): Promise<unknown>;
	on(event: "session_start", handler: (event: unknown, ctx: Context) => void): void;
}

type RecordValue = Record<string, unknown>;

function record(value: unknown): value is RecordValue {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface TakeoverItem {
	readonly id: string;
	readonly label?: string;
	readonly startedAt?: string;
}

/**
 * Work 6f7ef2d9: what a forced new session of main carries over or stops. Children in their own process (category tasks)
 * keep running and are reconnected; everything in `cut` ends when the old session closes (engine-behavior.md E2, E3, E9).
 */
export interface TakeoverCarry {
	readonly goal: { readonly objective: string; readonly status: string } | null;
	readonly todos: readonly { readonly phase: string; readonly content: string; readonly status: string }[];
	readonly children: readonly TakeoverItem[];
	readonly cut: {
		readonly cells: readonly TakeoverItem[];
		readonly terminals: readonly TakeoverItem[];
		readonly monitors: readonly TakeoverItem[];
		readonly tools: readonly { readonly id: string; readonly name: string; readonly args: string }[];
		readonly inProcess: readonly TakeoverItem[];
		readonly other: readonly TakeoverItem[];
	};
	readonly unknown: readonly string[];
}

const LIST_MAX = 32;
const LABEL_MAX = 120;
const ARGS_MAX = 200;
const TEXT_MAX = 300;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

/** A wake source's items (`items`, else the legacy `monitors`), as the engine keeps them (lifecycle-wait-items.js). */
function wakeItems(data: RecordValue): TakeoverItem[] {
	const raw = data.items ?? data.monitors;
	if (!Array.isArray(raw)) return [];
	const items: TakeoverItem[] = [];
	for (const entry of raw) {
		if (!record(entry) || typeof entry.id !== "string" || entry.id.trim() === "") continue;
		const started = entry.startedAtMs;
		items.push({
			id: entry.id,
			...(typeof entry.description === "string" && entry.description !== "" ? { label: clip(entry.description, LABEL_MAX) } : {}),
			...(typeof started === "number" && Number.isFinite(started) && Math.abs(started) <= 8.64e15 ? { startedAt: new Date(started).toISOString() } : {}),
		});
		if (items.length === LIST_MAX) break;
	}
	return items;
}

type GoalState = { readonly goal: { readonly objective: string; readonly status: string } | null } | { readonly unknown: string };

function readGoal(ctx: ContinuityContext): GoalState {
	if (!ctx.goalStoreFile) return { unknown: "goal_store_unavailable" };
	try {
		const stored: unknown = JSON.parse(readFileSync(ctx.goalStoreFile, "utf8"));
		if (!record(stored) || stored.version !== 1) return { unknown: "goal_store_unknown" };
		const goal = stored.goal;
		if (goal === null) return { goal: null };
		if (
			!record(goal) ||
			goal.threadId !== ctx.sessionManager.getSessionId() ||
			typeof goal.id !== "string" ||
			typeof goal.objective !== "string" ||
			!["tokensUsed", "timeUsedSeconds", "createdAt", "updatedAt"].every(
				(key) => Number.isSafeInteger(goal[key]) && Number(goal[key]) >= 0,
			)
		) {
			return { unknown: "goal_identity_unknown" };
		}
		return { goal: goal.status === "complete" ? null : { objective: goal.objective, status: String(goal.status) } };
	} catch (error) {
		if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) return { unknown: "goal_store_unreadable" };
		return { goal: null };
	}
}

export type TodoState = { readonly todos: TakeoverCarry["todos"] } | { readonly unknown: string };
export type TodoContext = { readonly sessionManager: Pick<ContinuityContext["sessionManager"], "getBranch"> };
export const TODO_TOOLS: readonly string[] = ["todo", "todowrite"];

/** The open tasks of the session's latest todo list. */
export async function readTodos(ctx: TodoContext): Promise<TodoState> {
	let todo: unknown;
	let sawTodo = false;
	for (const entry of await ctx.sessionManager.getBranch()) {
		if (entry.type === "custom" && entry.customType === "senpi.todo-state") {
			sawTodo = true;
			todo = entry.data;
		}
		if (entry.message?.role === "toolResult" && TODO_TOOLS.includes(entry.message.toolName ?? "")) {
			sawTodo = true;
			todo = entry.message.details;
		}
	}
	return sawTodo ? todoState(todo) : { todos: [] };
}

/** The open tasks in what the todo tool stores and returns as its details. */
export function todoState(todo: unknown): TodoState {
	if (!record(todo) || (todo.schema !== undefined && todo.schema !== "v2") || !Array.isArray(todo.phases)) return { unknown: "todo_state_unknown" };
	const open: { phase: string; content: string; status: string }[] = [];
	for (const phase of todo.phases) {
		if (!record(phase) || typeof phase.name !== "string" || !Array.isArray(phase.tasks)) return { unknown: "todo_state_unknown" };
		for (const task of phase.tasks) {
			if (!record(task) || typeof task.content !== "string") return { unknown: "unfinished_todo" };
			if (task.status !== "completed" && task.status !== "abandoned") {
				open.push({ phase: phase.name, content: clip(task.content, LABEL_MAX), status: typeof task.status === "string" ? task.status : "unknown" });
			}
		}
	}
	return { todos: open };
}

const ASK_TOOL = /(^|__)ask_user_question$/;

// Bug 86: only a tool call without its result can still be running. Work that outlives its tool call (task children,
// detached eval cells, background terminals, open questions) is owned through wake_source_state, which
// readiness checks before this; a settled call of any tool name leaves nothing behind. `lost`: calls an earlier engine left without one.
function unresolvedToolCalls(entries: readonly Entry[], lost: ReadonlySet<string> = new Set()): { id: string; name: string; args: string }[] {
	const results = new Set(
		entries.flatMap((entry) =>
			entry.message?.role === "toolResult" && entry.message.toolCallId ? [entry.message.toolCallId] : [],
		),
	);
	const open: { id: string; name: string; args: string }[] = [];
	for (const entry of entries) {
		if (entry.message?.role !== "assistant" || !Array.isArray(entry.message.content)) continue;
		for (const part of entry.message.content) {
			if (!record(part) || part.type !== "toolCall") continue;
			if (typeof part.id === "string" && (results.has(part.id) || lost.has(part.id))) continue;
			open.push({ id: typeof part.id === "string" ? part.id : "", name: typeof part.name === "string" ? part.name : "", args: clip(JSON.stringify(part.arguments ?? null), ARGS_MAX) });
		}
	}
	return open;
}

async function durableReadiness(ctx: ContinuityContext, lost: ReadonlySet<string>): Promise<string | null> {
	const goal = readGoal(ctx);
	if ("unknown" in goal) return goal.unknown;
	if (goal.goal !== null) return "unfinished_goal";
	const todos = await readTodos(ctx);
	if ("unknown" in todos) return todos.unknown;
	if (todos.todos.length > 0) return "unfinished_todo";
	return unresolvedToolCalls(await ctx.sessionManager.getEntries(), lost).length > 0 ? "tool_result_unresolved" : null;
}

function resultText(result: unknown): string {
	const content = record(result) ? result.content : undefined;
	if (!Array.isArray(content)) return "";
	return clip(content.flatMap((part) => (record(part) && typeof part.text === "string" ? [part.text] : [])).join(" "), TEXT_MAX);
}

export default function continuityControl<Context extends ContinuityContext>(
	pi: ContinuityExtensionApi<Context>,
): void {
	const role = pi.sessionContext.zgw_role;
	const isMain =
		pi.sessionKind === "interactive" &&
		(role === "main" || role === "agent" || role === undefined) &&
		Boolean(pi.sessionContext.zgw_conv);
	if (!isMain) return;

	let runtime: ContinuityContext | undefined;
	const wakes = new Map<string, number>();
	const wakeLists = new Map<string, TakeoverItem[]>();
	let wakeEvidenceInvalid = false;
	/** A child's execution mode never changes, and a launched child stays launched, so a settled kind is asked once. */
	const childKinds = new Map<string, "process" | "in-process">();

	/** Bug 342: calls without a result when this engine took the session. They ended with the engine that ran them. */
	let lost: Promise<ReadonlySet<string>> = Promise.resolve(new Set());

	pi.on("session_start", (event, ctx) => {
		runtime = ctx;
		// A reload keeps the engine, so a call can still run.
		if (record(event) && event.reason === "reload") return;
		// A question that waits is asked again by this engine (bugs 32 and 511), so its call goes on. Entries that cannot be read now cannot be
		// read by the readiness either, which then says so.
		const left = (entries: readonly Entry[]) => new Set(unresolvedToolCalls(entries).filter(({ name }) => !ASK_TOOL.test(name)).map(({ id }) => id));
		const entries = ctx.sessionManager.getEntries(); // Read now: a call that starts after this one is not lost.
		lost = entries instanceof Promise ? entries.then(left, () => new Set<string>()) : Promise.resolve(left(entries));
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
		wakeLists.set(data.source, data.activeCount > 0 ? wakeItems(data) : []);
	});
	const result = (reason: string | null) => ({
		version: 1,
		status: reason === null ? "ready" : "unknown",
		reason,
		sessionPath: runtime?.sessionManager.getSessionFile(),
		sessionId: runtime?.sessionManager.getSessionId(),
	});
	const nativeBusy = (ctx: ContinuityContext): string | null => {
		if (!ctx.isIdle()) return "native_run";
		if (ctx.hasPendingMessages()) return "native_queue";
		if (ctx.isCompacting?.() !== false) return "native_compaction";
		return null;
	};
	// Bug 72 proposal 4: a forced rotation (session file or compaction limit) still needs an idle native with no queued
	// input, no compaction and no active wake owner, but not the durable goal, todo and tool-history proofs.
	const liveReadiness = (ctx: ContinuityContext | undefined): string | null => {
		if (!ctx) return "gateway_main_unavailable";
		const busy = nativeBusy(ctx);
		if (busy !== null) return busy;
		if (wakeEvidenceInvalid || !wakes.has("senpi-task")) return "task_registry_uninitialized";
		// Bug 153: a terminal monitor never holds a rotation. close_session stops it with the session; it does not move to
		// another process (work 2cd97c9e probe1), so a forced new session lists it as stopped.
		if ([...wakes.entries()].some(([source, count]) => source !== "terminal-monitors" && count > 0)) return "native_wake_ownership";
		return null;
	};
	// Work 0d5f1d7d: the durable proofs await their session reads, so the live state is checked again after them; a run,
	// queued input or wake owner that started meanwhile wins, and a replaced session is not answered with the old one's proofs.
	const readiness = async () => {
		const ctx = runtime, live = liveReadiness(ctx);
		if (live !== null || !ctx) return result(live);
		const durable = await durableReadiness(ctx, await lost);
		return result(runtime !== ctx ? "gateway_main_unavailable" : liveReadiness(ctx) ?? durable);
	};
	/**
	 * A child's kind from its record snapshot (engine-behavior.md E6). Bug 633: a process child is "starting" until its launch
	 * ends: pending, or running without the child session id (host-session runner) or pid (child-process runner) its launch records.
	 * The engine waits at most 5 s for a starting child when the parent closes (omo-task.js settleLaunchesForShutdown(5e3)); a child
	 * still starting then is never handed over (rpc_detached), so no other session can reconnect it. The takeover waits for it.
	 */
	const childKind = async (id: string): Promise<"process" | "starting" | "in-process" | null> => {
		const known = childKinds.get(id);
		if (known) return known;
		try {
			// mode "tail" returns the record snapshot every time; a repeated "status" read can answer no_progress without it.
			const output = await pi.executeTool?.("task_output", { task_id: id, mode: "tail", tail_lines: 1 }, { activateInactiveTool: true });
			const details = record(output) ? output.details : undefined;
			const snapshot = record(details) ? details.snapshot : undefined;
			if (!record(snapshot)) return null;
			const mode = snapshot.execution_mode;
			if (mode !== "process" && mode !== "in-process") return null;
			if (mode === "process" && (snapshot.status === "pending" || (snapshot.child_session_id === undefined && snapshot.pid === undefined))) return "starting";
			childKinds.set(id, mode);
			return mode;
		} catch {
			return null;
		}
	};
	/** What a forced new session carries over and stops, and the kinds that end with the old session but may still finish. */
	async function takeoverItems(ctx: ContinuityContext): Promise<{ carry: TakeoverCarry; waiting: string[] }> {
		const unknown: string[] = [];
		const waiting: string[] = [];
		const children: TakeoverItem[] = [];
		const inProcess: TakeoverItem[] = [];
		const other: TakeoverItem[] = [];
		if (wakeEvidenceInvalid || !wakes.has("senpi-task")) {
			unknown.push("task_registry");
			waiting.push("task_registry_unknown");
		}
		const tasks = wakeLists.get("senpi-task") ?? [];
		// More children than listed items: the event left some out, so their kind is unknown.
		let unclassified = (wakes.get("senpi-task") ?? 0) > tasks.length;
		let starting = false;
		for (const item of tasks) {
			const kind = await childKind(item.id);
			if (kind === "process" || kind === "starting") {
				children.push(item);
				if (kind === "starting") starting = true;
			} else {
				inProcess.push(item);
				if (kind === null) unclassified = true;
			}
		}
		if (unclassified) unknown.push("child_kind");
		if (inProcess.length > 0 || unclassified) waiting.push("in_process_children");
		if (starting) waiting.push("child_launch");
		const cells = wakeLists.get("senpi-codemode") ?? [];
		if ((wakes.get("senpi-codemode") ?? 0) > 0) waiting.push("eval_cells");
		const terminals = wakeLists.get("terminal-background-sessions") ?? [];
		if ((wakes.get("terminal-background-sessions") ?? 0) > 0) waiting.push("terminals");
		// Work 0f5a41be: the gateway's own source is live only during a run and stands for works, which a new session of main does not end.
		const known = new Set(["senpi-task", "senpi-codemode", "terminal-background-sessions", "terminal-monitors", WORKS_SOURCE]);
		for (const [source, count] of wakes) {
			if (known.has(source) || count === 0) continue;
			waiting.push(`native_wake:${source}`);
			const items = wakeLists.get(source) ?? [];
			other.push(...(items.length > 0 ? items.map((item) => ({ ...item, label: item.label ? `${source}: ${item.label}` : source })) : [{ id: source, label: source }]));
		}
		const tools = unresolvedToolCalls(await ctx.sessionManager.getEntries(), await lost).slice(0, LIST_MAX);
		if (tools.length > 0) waiting.push("tool_calls");
		const goal = readGoal(ctx);
		if ("unknown" in goal && goal.unknown !== "goal_store_unavailable") unknown.push("goal");
		const todos = await readTodos(ctx);
		if ("unknown" in todos) unknown.push("todo");
		return {
			waiting,
			carry: {
				goal: "goal" in goal ? goal.goal : null,
				todos: "todos" in todos ? todos.todos.slice(0, LIST_MAX) : [],
				children,
				cut: { cells, terminals, monitors: wakeLists.get("terminal-monitors") ?? [], tools, inProcess, other: other.slice(0, LIST_MAX) },
				unknown,
			},
		};
	}
	// Work 6f7ef2d9: a forced new session of main. Unlike the forced readiness above, live background owners do not refuse:
	// the answer lists them, and `waiting` names the kinds the gateway waits for (up to its cap) before it closes the session.
	const takeover = async () => {
		if (!runtime) return { ...result("gateway_main_unavailable"), waiting: [], carry: null };
		const items = await takeoverItems(runtime);
		return { ...result(nativeBusy(runtime)), ...items };
	};
	pi.rpc.handle("zgw.continuity_readiness", readiness);
	pi.rpc.handle("zgw.continuity_readiness_forced", () => result(liveReadiness(runtime)));
	pi.rpc.handle("zgw.continuity_readiness_takeover", takeover);
	// Work 6f7ef2d9 (G5): the new main session sends each category child of the closed one a cross-session task_send, so the
	// child's later results and completion notices come to this session (engine-behavior.md E1, E2).
	pi.rpc.handle("zgw.continuity_reattach", async (data) => {
		if (
			!record(data) || !Array.isArray(data.tasks) || data.tasks.length === 0 || data.tasks.length > LIST_MAX ||
			!data.tasks.every((id) => typeof id === "string" && /^st_[0-9a-z]+$/i.test(id)) ||
			typeof data.message !== "string" || data.message.trim() === "" || !pi.executeTool
		) {
			throw new Error("invalid_reattach");
		}
		const results: { id: string; outcome: string; text: string }[] = [];
		for (const id of data.tasks as string[]) {
			try {
				const sent = await pi.executeTool("task_send", { to: id, message: data.message, all_scope: true }, { activateInactiveTool: true });
				const details = record(sent) ? sent.details : undefined;
				results.push({ id, outcome: record(details) && typeof details.kind === "string" ? details.kind : "sent", text: resultText(sent) });
			} catch (error) {
				results.push({ id, outcome: "error", text: clip(error instanceof Error ? error.message : String(error), TEXT_MAX) });
			}
		}
		return { version: 1, results };
	});
}
