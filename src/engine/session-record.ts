/**
 * The engine's own work-session entries that the bug 335 stall check reads (src/housekeeping/reconcile/stall.ts): the
 * lifecycle snapshot (engine SessionLifecycleState) and the todo list. Engine names stay behind this boundary.
 */
export const LIFECYCLE_ENTRY = "session-lifecycle";
export const TODO_ENTRY = "senpi.todo-state";
/** Lifecycle states in which a run, a sub-task or a background process still runs. */
export const LIFECYCLE_ACTIVE: ReadonlySet<string> = new Set(["running", "waiting_children", "waiting_background"]);
/** Lifecycle states in which nothing runs: the run ended, waits for a human, or is held. Any other value is unknown. */
export const LIFECYCLE_ENDED: ReadonlySet<string> = new Set(["waiting_human", "paused", "held", "done", "failed", "cancelled"]);
export const TODO_DONE: ReadonlySet<string> = new Set(["completed", "abandoned"]);
