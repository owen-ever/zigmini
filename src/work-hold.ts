import type { Store, WorkItem } from "./store.ts";

/**
 * Bug 931: a work that stood still looked stopped, whatever the reason, because main could not say why. Main says it now with the tool
 * zgw_work_hold, or with `wait` in zgw_work_send: the work waits for main's next instruction, or another work took over the rest of it.
 * The gateway keeps that (Store.holdWork), so a restart changes nothing, and the watcher judges the quiet work by it (src/work-watch.ts).
 */
export class WorkHoldError extends Error {
	constructor(readonly code: string, readonly status: number, readonly detail: string) {
		super(code);
	}
}

/** When a quiet work may be closed for standing still: never before `closeAt` (ms), and only with no activity for `stallMs`. */
export interface StopRule {
	readonly closeAt: number;
	readonly stallMs: number;
}

const ENDED: ReadonlySet<WorkItem["status"]> = new Set(["completed", "failed", "cancelled"]);

/** The tool call of main for its own work: says why the work stands still, says something else, or takes it back. */
export function holdWork(store: Pick<Store, "getWork" | "holdWork" | "standingHold" | "endWorkHold">, work: WorkItem, payload: Readonly<Record<string, unknown>>): void {
	const { wait, handed_to: to, cancel } = payload;
	const given = [wait, to, cancel].filter((value) => value !== undefined);
	if (given.length !== 1 || (to === undefined ? given[0] !== true : typeof to !== "string")) {
		throw new WorkHoldError("invalid_hold", 400, "Give exactly one of wait, handed_to (the ID of a work) and cancel.");
	}
	if (cancel) return store.endWorkHold(work.id, "cancelled", new Date().toISOString());
	if (ENDED.has(work.status)) throw new WorkHoldError("work_already_finished", 409, "This work has ended, so nothing of it waits.");
	if (typeof to !== "string") return store.holdWork(work.id, "wait");
	const target = store.getWork(to);
	if (target?.ownerConv !== work.ownerConv) throw new WorkHoldError("handed_to_not_found", 404, "This conversation has no work with the ID in handed_to.");
	if (target.status === "failed" || target.status === "cancelled") {
		throw new WorkHoldError("handed_to_ended", 409, `The work in handed_to has ended as ${target.status}, so it does not do the rest. Name a work that does.`);
	}
	for (let id: string | null = target.id; id !== null; id = store.standingHold(id)?.toWork ?? null) {
		if (id === work.id) throw new WorkHoldError("handed_to_loop", 409, "The work in handed_to is this work, or it handed its own rest over to this work, so neither would ever end.");
	}
	store.holdWork(work.id, "handover", target.id);
}

/** What main reads about it in a work's row; nothing while no reason stands. */
export function holdView(store: Pick<Store, "getWork" | "standingHold">, workId: string) {
	const hold = store.standingHold(workId);
	if (hold === null) return {};
	const to = hold.toWork === null ? null : store.getWork(hold.toWork)!;
	return { hold: { since: hold.at, ...(to ? { handed_to: to.id, title: to.title, status: to.status } : { wait: true }) } };
}
