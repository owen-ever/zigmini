import { mainGoalAllowed } from "../../src/main-goal-setting.ts";
import { MAIN_WAITS_RPC, MAIN_WAITS_WANTED, WORKS_SOURCE } from "../../src/main-waits.ts";
import { runtimePaths } from "../../src/runtime/paths.ts";
import { readTodos, type TodoContext, type TodoState, todoState, TODO_TOOLS } from "./continuity-control.ts";

/** The custom message that starts a turn of the goal (engine: GOAL_CONTINUATION_MESSAGE_TYPE). */
const GOAL_TURN = "goal-continuation";
/** The switch is read again this long before an armed timer is due. */
const RECHECK_MS = 500;

type RestContext = TodoContext & { isIdle(): boolean };

export interface MainWaitsApi<Context extends RestContext = RestContext> {
	/** "worker" for a work's session. */
	readonly sessionKind: string;
	readonly rpc: { handle(name: string, handler: (data: unknown) => unknown): void; emit(name: string, data: unknown): void };
	readonly events: { on(name: string, handler: (data: unknown) => void): () => void; emit(name: string, data: unknown): void };
	on(event: "agent_start" | "agent_settled", handler: (event: unknown, ctx: Context) => unknown): void;
	on(event: "session_start" | "session_shutdown", handler: () => void): void;
	on(event: "message_start", handler: (event: { message: { role: string; customType?: string } }) => void): void;
	on(event: "tool_result", handler: (event: { toolName: string; isError: boolean; details?: unknown }) => void): void;
}

export interface Clock {
	now(): number;
	/** Runs once after `ms`; the answer cancels it. */
	after(ms: number, run: () => void): () => void;
}

const CLOCK: Clock = {
	now: Date.now,
	after(ms, run) {
		const timer = setTimeout(run, ms);
		timer.unref();
		return () => clearTimeout(timer);
	},
};

/** The open tasks as one text to compare; empty when none is open. A list that cannot be read counts as open. */
const openTasks = (state: TodoState): string => "todos" in state && state.todos.length === 0 ? "" : JSON.stringify(state);

/**
 * Work 0f5a41be: main's goal rests while the gateway waits for main's works, and while the operator's switch is off.
 *
 * The engine goes on at once after a turn the owner did not start, unless a wake source is live; then it arms a timer. A hold stops an
 * armed timer only. So the source is live during a run, and the hold is set when the timer is armed. The engine emits that event before
 * it looks at the holds, and its bus calls handlers synchronously, so nothing on that path may wait. The source goes at agent_settled:
 * without it the engine would lose the continuation inside that event, and between turns the session must look as it does without works.
 *
 * Main has something of its own while its todo list has open tasks, until a turn that only the goal started leaves that list as it was.
 *
 * Bug 1024: a work's goal rests while a required question of it waits for the user. Such a question pauses the whole work, so its open
 * tasks do not count. A result of its own commands, a message and the answer start a turn as always. The switch is main's only.
 */
export default function mainWaits<Context extends RestContext>(pi: MainWaitsApi<Context>, clock: Clock = CLOCK): void {
	const isWork = pi.sessionKind === "worker";
	/** What the gateway waits for: main's works, or the required questions of this work. */
	let works = 0;
	let running = false;
	/** What started or joined the latest run: the goal, or something else (the owner, a work report). */
	let goalTurn = false;
	let otherInput = false;
	/** The open tasks now, and when the latest run started. */
	let open = "";
	let before = "";
	let sourceLive = false;
	let held = false;
	let armed: string | undefined;
	let cancelRecheck: (() => void) | undefined;

	const off = () => !isWork && !mainGoalAllowed(runtimePaths().mainGoalFile);
	const onlyGoal = () => goalTurn && !otherInput;
	const resting = () => off() || (works > 0 && (isWork || open === "" || (onlyGoal() && open === before)));

	const setSource = (live: boolean) => {
		if (live === sourceLive) return;
		sourceLive = live;
		pi.events.emit("wake_source_state", { source: WORKS_SOURCE, activeCount: live ? 1 : 0 });
	};
	/** A goal turn gets the source before it is known whether it changes the list. If it does, the goal goes on a second after the turn. */
	const watchRun = () => {
		if (running && (resting() || (works > 0 && onlyGoal()))) setSource(true);
	};
	const setHold = () => {
		// A retry after a provider limit is the engine's own wait, and never held.
		const hold = armed !== undefined && armed !== "providerRetry" && resting();
		if (hold === held) return;
		held = hold;
		pi.events.emit("continuation_hold_state", { source: WORKS_SOURCE, active: hold });
	};
	const stopRecheck = () => {
		cancelRecheck?.();
		cancelRecheck = undefined;
	};

	pi.events.on("goal_continuation_timer_state", (data) => {
		const timer = data as { armed: boolean; kind: string; dueAtMs?: number };
		stopRecheck();
		armed = timer.armed ? timer.kind : undefined;
		setHold();
		// The gateway says at once when the switch changes; this reading covers a message that did not arrive.
		if (timer.dueAtMs !== undefined) cancelRecheck = clock.after(Math.max(0, timer.dueAtMs - clock.now() - RECHECK_MS), setHold);
	});
	pi.on("session_start", () => {
		// The goal cleared the holds and sources of the engine before this. Its timer events kept `armed` and `held` right; no run goes on.
		// The first run reads the todo list. The number of works stays, and the gateway is asked for it, because a reload starts this part at 0.
		running = goalTurn = otherInput = false;
		open = before = "";
		setSource(false);
		setHold();
		pi.rpc.emit(MAIN_WAITS_WANTED, {});
	});
	pi.on("agent_start", async (_event, ctx) => {
		running = true;
		goalTurn = otherInput = false;
		open = before = openTasks(await readTodos(ctx));
		watchRun();
	});
	pi.on("message_start", ({ message }) => {
		if (message.customType === GOAL_TURN) goalTurn = true;
		else if (message.role === "user" || message.customType?.startsWith("zgw.")) otherInput = true;
		else return;
		watchRun();
	});
	pi.on("tool_result", (event) => {
		if (event.isError || !TODO_TOOLS.includes(event.toolName)) return;
		open = openTasks(todoState(event.details));
		watchRun();
	});
	pi.on("agent_settled", (_event, ctx) => {
		// The engine may run this after the next run started; that run's own end does it then.
		if (!ctx.isIdle()) return;
		running = false;
		// The hold comes first: without the source the goal goes on in a second.
		setHold();
		setSource(false);
	});
	pi.on("session_shutdown", stopRecheck);
	// The gateway sends the number when it changes, after the session opened and when the switch changed, so the switch is read again too.
	pi.rpc.handle(MAIN_WAITS_RPC, (data) => {
		const next = (data as { works?: unknown } | null)?.works;
		if (typeof next !== "number" || !Number.isSafeInteger(next) || next < 0) throw new Error("invalid_main_waits");
		works = next;
		if (running) watchRun();
		else setHold();
		return { works };
	});
}
