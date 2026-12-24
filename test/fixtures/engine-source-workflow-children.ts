import { AssertionError } from "node:assert/strict";

// Stand-ins for the two ports a workflow (DAG) run uses outside its own package, for
// test/engine-source/upstream-workflow-restart.guards.ts: the task manager (one record map for
// every host, like the task records on disk) and the lifecycle's revival answer. Taken over from the
// stand-ins of the earlier child-restart guards. Everything else in those guards is the real engine.
// The children run no model: each start ends as its node's script says.

export type Loose = Record<string, unknown>;
/** How a started child ends: at once, as a child the lifecycle could not bring back, or not until a test ends it. */
export type Outcome = "completed" | "expired" | "hang";

export const AT = "2026-12-23T00:00:00.000Z";
export const PARENT = "parent-session";
/** What the lifecycle writes on a child it could not revive (lifecycle/suspended-expiry.ts). */
export const EXPIRED = { status: "error", failure_kind: "suspended_unresumable", error_message: "the interrupted session could not be reopened" } as const;
/** The expired fields of one child: the reason names the child, so a report can be traced to it. */
export const expired = (taskId: string): Loose => ({ ...EXPIRED, error_message: `${EXPIRED.error_message} (${taskId})` });

export interface Owner { readonly kind: "dag"; readonly runId: string; readonly nodeId: string; readonly execAttempt?: number; readonly fingerprint: string }
export interface Task extends Loose { readonly task_id: string; readonly status: string; readonly owner?: Owner; readonly error_message?: string }
/** One start the engine asked for: the node, the new child, the prompt it was given and the attempt it counts as. */
export interface Start { readonly nodeId: string; readonly taskId: string; readonly prompt: string; readonly execAttempt: number | undefined; readonly parentSessionId: string }

const LIVE = new Set(["pending", "running", "paused"]);

/** The value of promise, or an assertion failure once 20 s pass first: a signal that never comes fails the guard. */
export async function within<T>(what: string, promise: Promise<T>): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new AssertionError({ message: `${what} did not happen` })), 20_000); });
	return await Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** Waiters that resolve once their condition holds, checked again on each notify. */
function watcher() {
	const waiters = new Set<() => void>();
	return {
		notify(): void { for (const waiter of [...waiters]) waiter(); },
		until(holds: () => boolean): Promise<void> {
			if (holds()) return Promise.resolve();
			return new Promise((resolve) => {
				const waiter = (): void => { if (!holds()) return; waiters.delete(waiter); resolve(); };
				waiters.add(waiter);
			});
		},
	};
}

export function childRecord(taskId: string, owner: Owner, fields: Loose = {}): Task {
	return {
		task_id: taskId, name: owner.nodeId, parent_session_id: PARENT, root_session_id: PARENT, depth: 1, category: "quick", execution_mode: "in-process",
		model: "fixture/model", notify_on_terminal: true, owner, status: "running", residency_state: "persisted_only", created_at: AT, updated_at: AT,
		started_at: AT, notification: { run_epoch: 1, notified_epoch: 0 }, ...fields,
	} as Task;
}

export interface Children {
	/** The task manager port the scheduler and the recovery are given. */
	readonly manager: Loose;
	readonly starts: readonly Start[];
	readonly cancelled: readonly { readonly taskId: string; readonly reason: string }[];
	/** Writes a record as a previous host left it. */
	seed(task: Task): void;
	/** Ends a running child with these fields, as its host or the lifecycle would. */
	end(taskId: string, fields: Loose): void;
	get(taskId: string): Task | undefined;
	startsOf(nodeId: string): readonly Start[];
	whenStarted(count: number): Promise<void>;
}

/**
 * A new host holds no child: no resident handle, an empty queue. A start ends as the next outcome of
 * its node's script (completed when the script is used up). `waitFor` resolves once a record is terminal.
 */
export function children(script: Readonly<Record<string, readonly Outcome[]>> = {}): Children {
	const queue = new Map(Object.entries(script).map(([nodeId, outcomes]) => [nodeId, [...outcomes]]));
	const tasks = new Map<string, Task>();
	const ended = new Map<string, ReturnType<typeof Promise.withResolvers<Task>>>();
	const starts: Start[] = [];
	const cancelled: { readonly taskId: string; readonly reason: string }[] = [];
	const watch = watcher();
	const put = (task: Task): void => {
		tasks.set(task.task_id, task);
		let waiter = ended.get(task.task_id);
		if (waiter === undefined) {
			waiter = Promise.withResolvers<Task>();
			ended.set(task.task_id, waiter);
		}
		if (!LIVE.has(task.status)) waiter.resolve(task);
	};
	const owned = (scope: { readonly runId: string; readonly nodeId?: string }): Task[] => [...tasks.values()]
		.filter((task) => task.owner?.runId === scope.runId && (scope.nodeId === undefined || task.owner.nodeId === scope.nodeId));
	const outcomeFields = (outcome: Outcome, taskId: string): Loose =>
		outcome === "completed" ? { status: "completed", final_response: `${taskId} done` } : outcome === "expired" ? expired(taskId) : {};
	return {
		starts,
		cancelled,
		seed: put,
		end(taskId, fields) {
			const task = tasks.get(taskId);
			if (task === undefined) throw new Error(`no task ${taskId} to end`);
			put({ ...task, ...fields } as Task);
		},
		get: (taskId) => tasks.get(taskId),
		startsOf: (nodeId) => starts.filter((start) => start.nodeId === nodeId),
		whenStarted: (count) => watch.until(() => starts.length >= count),
		manager: {
			get: (taskId: string) => tasks.get(taskId),
			waitFor: (taskId: string) => ended.get(taskId)?.promise ?? Promise.reject(new Error(`no task ${taskId} to wait for`)),
			findOwnedTasks: owned,
			findOwnedTask: (scope: { readonly runId: string; readonly nodeId?: string }) => owned(scope).at(-1),
			getResidentHandle: () => undefined,
			list: () => [],
			subscribeChild: () => () => undefined,
			residencyChanged: () => new Promise<void>(() => undefined),
			async cancelTask(taskId: string, reason: string) {
				cancelled.push({ taskId, reason });
				const task = tasks.get(taskId);
				if (task !== undefined && LIVE.has(task.status)) put({ ...task, status: "cancelled" });
			},
			async startOwned(spec: { readonly prompt: string; readonly parent_session_id: string }, owner: Owner) {
				const outcome = queue.get(owner.nodeId)?.shift() ?? "completed";
				const taskId = `st_new_${starts.length + 1}`;
				starts.push({ nodeId: owner.nodeId, taskId, prompt: spec.prompt, execAttempt: owner.execAttempt, parentSessionId: spec.parent_session_id });
				put(childRecord(taskId, owner, { parent_session_id: spec.parent_session_id, root_session_id: spec.parent_session_id, ...outcomeFields(outcome, taskId) }));
				watch.notify();
				return { kind: "started", reused: false, task_id: taskId, status: "running", name: owner.nodeId };
			},
		},
	};
}

export interface Revivals {
	/** The lifecycle's `PendingRevivals` port (lifecycle/revival-pending.ts). */
	readonly port: Loose;
	/** Children the lifecycle still owes a revival. */
	readonly owed: Set<string>;
	/** One lifecycle pass: every waiting node decides again. */
	pass(): void;
	/** Resolves once waiting nodes asked for the next pass `count` times, that is, after their `count`-th decision to wait. */
	whenAsked(count: number): Promise<void>;
	/** How often anything asked whether a child is owed a revival. */
	obligations(): number;
}

export function revivals(): Revivals {
	const owed = new Set<string>();
	let next = Promise.withResolvers<void>();
	let asked = 0;
	let obligations = 0;
	const watch = watcher();
	return {
		owed,
		port: {
			obligation: (taskId: string) => {
				obligations += 1;
				return owed.has(taskId) ? "owed" : "none";
			},
			changed: () => {
				asked += 1;
				watch.notify();
				return next.promise;
			},
		},
		pass() {
			const current = next;
			next = Promise.withResolvers<void>();
			current.resolve();
		},
		whenAsked: (count) => watch.until(() => asked >= count),
		obligations: () => obligations,
	};
}

/** The scheduler's retry clock (options.scheduleRetry and options.now): a timer fires only when a guard fires it. */
export class ManualClock {
	readonly delays: number[] = [];
	readonly #timers: { readonly callback: () => void; readonly at: number; state: "armed" | "fired" | "cancelled" }[] = [];
	readonly #watch = watcher();
	#time = Date.parse(AT);

	readonly now = (): number => this.#time;
	readonly schedule = (callback: () => void, delayMs: number): (() => void) => {
		const timer: { readonly callback: () => void; readonly at: number; state: "armed" | "fired" | "cancelled" } = { callback, at: this.#time + delayMs, state: "armed" };
		this.#timers.push(timer);
		this.delays.push(delayMs);
		this.#watch.notify();
		return () => {
			if (timer.state === "armed") timer.state = "cancelled";
		};
	};

	/** Moves the time on without firing anything: the time an engine restart took. */
	pass(ms: number): void {
		this.#time += ms;
	}

	armed(): number {
		return this.#timers.filter((timer) => timer.state === "armed").length;
	}

	whenScheduled(count: number): Promise<void> {
		return this.#watch.until(() => this.delays.length >= count);
	}

	/** Fires the oldest armed timer at its time. */
	fire(): void {
		const timer = this.#timers.find((entry) => entry.state === "armed");
		if (timer === undefined) throw new AssertionError({ message: "no retry timer is armed" });
		this.#time = Math.max(this.#time, timer.at);
		timer.state = "fired";
		timer.callback();
	}
}
