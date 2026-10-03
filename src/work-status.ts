import type { ConversationActivity } from "./protocol.ts";
import type { Store, WorkItem, WorkStatus } from "./store.ts";

/**
 * Display projection of what the gateway is working on: every conversation's main session plus its delegated works,
 * as one ordered list for the web sidebar and the app's status screen. Read-only: it never changes turn authority, and
 * it carries titles, states and times only — never goals, paths, transcripts or credentials.
 */

export type SessionState = "running" | "idle" | "unknown";
export type WorkState = "running" | "waiting" | "waiting_input" | "completed" | "failed" | "cancelled" | "unknown";

export interface WorkStatusItem {
	readonly kind: "session" | "work";
	/** Conversation id for a session, work id for a work. */
	readonly id: string;
	readonly conv: string;
	readonly title: string;
	readonly state: SessionState | WorkState;
	/** ISO time of the last change the gateway recorded. */
	readonly updatedAt: string;
	/**
	 * Works only: the event seq of the latest report of this work that main published to the user (0 for none). An
	 * increase is the moment Zig passed this work's message on, which clients draw as a signal from its card.
	 */
	readonly reported?: number;
	/**
	 * Works only, with state "waiting": "children" while the work sits between turns waiting on its sub-tasks. Clients
	 * label it 하위 작업 대기; older clients still read a plain "waiting".
	 */
	readonly waitingFor?: "children";
}

export interface WorkStatusData {
	/** Increases with every published change in this gateway process; a restarted process starts again. */
	readonly rev: number;
	readonly items: readonly WorkStatusItem[];
	/** The [WORK_SLOTS] work cards beside the fixed main card, by position; null is an empty slot. */
	readonly slots: readonly (WorkStatusItem | null)[];
	/** Started works waiting for a free slot. */
	readonly queued: number;
}

/** Work cards shown beside the main card. A work keeps its slot until the user clears it after it has finished. */
export const WORK_SLOTS = 6;
const SLOTS_SETTING = "workStatus.slots";

/** Which work occupies each slot and which started works wait for one, in start order. Persisted in settings. */
export interface SlotState {
	readonly slots: readonly (string | null)[];
	readonly queue: readonly string[];
}

export class WorkSlotError extends Error {
	constructor(readonly code: "not_in_slot" | "not_finished") {
		super(code);
	}
}

/** Finished works stay listed so a just-completed result is visible; older ones fall off. */
export const RECENT_FINISHED_WORKS = 10;

const FINISHED: ReadonlySet<WorkStatus> = new Set(["completed", "failed", "cancelled"]);
/** Running first, then whatever needs attention, then quiet sessions, then finished works. */
const RANK: Record<SessionState | WorkState, number> = {
	running: 0, waiting_input: 1, waiting: 2, unknown: 3, idle: 4, failed: 5, cancelled: 5, completed: 5,
};

export interface ActivitySource {
	activity(conv: string): ConversationActivity;
}

function workState(status: WorkStatus): WorkState {
	// A submitted start has been handed to the native runtime; to the user it is already running.
	return status === "submitted" ? "running" : status;
}

function sessionState(activity: ConversationActivity): SessionState {
	if (activity.state === "unknown") return "unknown";
	return activity.main ? "running" : "idle";
}

/**
 * How long a run inside a sub-task wait still counts as that wait. A work waiting on its sub-tasks flips between
 * running (a sub-task result wakes it) and unknown/runtime_not_running (its turn ends again); runs shorter than this
 * stay one "하위 작업 대기" on the board instead of flickering.
 */
export const CHILD_WAIT_HOLD_MS = 30_000;

/**
 * How long a stopped runtime can still be a sub-task wait. A sub-task result wakes its parent, and each wake starts this
 * time again; a work that stays stopped longer is no longer shown as waiting. It shows its recorded result, or
 * unknown (확인 중) when there is none.
 */
export const CHILD_WAIT_MAX_MS = 15 * 60_000;

interface Projection {
	readonly reports: ReadonlyMap<string, number>;
	readonly now: number;
	/** The earliest time a held sub-task wait ends and the board must be recomputed. */
	holdUntil: number;
}

function projection(store: Store): Projection {
	return { reports: store.publishedReportSeqs(), now: Date.now(), holdUntil: Number.POSITIVE_INFINITY };
}

/**
 * The work as the board shows it. A report applies to the work only for its latest command, so a work that reported
 * its result and then got one more command stays open in the store although its runtime has stopped. When the runtime
 * has stayed stopped (unknown, or a submitted command that never ran) for [CHILD_WAIT_MAX_MS] since the work's last
 * change, the board shows it finished if the record says so: its latest command is a cancel (cancelled), or its latest
 * report is a result. The store is not changed, so a work that runs again shows as running again.
 */
function boardWork(store: Store, work: WorkItem, p: Projection): WorkItem {
	if (work.status !== "unknown" && work.status !== "submitted") return work;
	const quietAt = Date.parse(work.updatedAt) + CHILD_WAIT_MAX_MS;
	if (quietAt > p.now) {
		p.holdUntil = Math.min(p.holdUntil, quietAt);
		return work;
	}
	if (store.listWorkCommands(work.id).at(-1)?.kind === "cancel") return { ...work, status: "cancelled" };
	const last = store.listWorkUpdates(work.id).filter((update) => update.kind !== "observation").at(-1)?.kind;
	return last === "completed" || last === "failed" || last === "cancelled" ? { ...work, status: last } : work;
}

function childWait(store: Store, work: WorkItem, p: Projection): boolean {
	if (work.status === "unknown") {
		// The time limit is checked in [boardWork]; past it, the work is no longer a wait.
		return work.statusReason === "runtime_not_running" && Date.parse(work.updatedAt) + CHILD_WAIT_MAX_MS > p.now;
	}
	if (work.status !== "running") return false;
	const last = store.listWorkUpdates(work.id).at(-1);
	const details = last?.kind === "observation" && typeof last.details === "object" && last.details !== null
		? last.details as Record<string, unknown> : null;
	if (details?.previousReason !== "runtime_not_running") return false;
	// Measured from the wake itself, not from a later command.
	const until = Date.parse(last?.receivedAt ?? work.updatedAt) + CHILD_WAIT_HOLD_MS;
	if (!(until > p.now)) return false;
	p.holdUntil = Math.min(p.holdUntil, until);
	return true;
}

export function projectWorkStatus(store: Store, activity: ActivitySource, p: Projection = projection(store)): WorkStatusItem[] {
	const items: WorkStatusItem[] = [];
	const finished: WorkItem[] = [];
	for (const conv of store.listConversations()) {
		items.push({
			kind: "session",
			id: conv.id,
			conv: conv.id,
			title: conv.title,
			state: sessionState(activity.activity(conv.id)),
			updatedAt: store.recentEvents(conv.id, 1)[0]?.ts ?? conv.createdAt,
		});
		for (const work of store.listWorks(conv.id).map((stored) => boardWork(store, stored, p))) {
			if (FINISHED.has(work.status)) finished.push(work);
			else items.push(toItem(store, work, p));
		}
	}
	finished.sort(newestFirst);
	for (const work of finished.slice(0, RECENT_FINISHED_WORKS)) items.push(toItem(store, work, p));
	return items.sort((a, b) => RANK[a.state] - RANK[b.state] || newestFirst(a, b) || (a.kind === b.kind ? 0 : a.kind === "session" ? -1 : 1));
}

function allWorks(store: Store, p: Projection): WorkItem[] {
	return store.listConversations().flatMap((conv) => store.listWorks(conv.id)).map((work) => boardWork(store, work, p));
}

/**
 * The next slot state: occupants that still exist keep their slots; works that are running, waiting or asking and have
 * no slot yet join the queue in start order; empty slots take queued works from the front, lowest slot first. A finished
 * work never joins the queue, so a cleared work stays cleared unless it becomes unfinished again.
 */
export function assignSlots(previous: SlotState, works: readonly WorkItem[]): SlotState {
	const known = new Set(works.map((work) => work.id));
	const slots = Array.from({ length: WORK_SLOTS }, (_, i) => {
		const id = previous.slots[i] ?? null;
		return id !== null && known.has(id) ? id : null;
	});
	const placed = new Set(slots);
	const queue = previous.queue.filter((id) => known.has(id) && !placed.has(id));
	const waiting = new Set(queue);
	for (const work of [...works].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))) {
		if (!FINISHED.has(work.status) && !placed.has(work.id) && !waiting.has(work.id)) queue.push(work.id);
	}
	for (let i = 0; i < WORK_SLOTS && queue.length > 0; i++) if (slots[i] === null) slots[i] = queue.shift() ?? null;
	return { slots, queue };
}

function readSlots(store: Store): SlotState {
	try {
		const value = JSON.parse(store.getSetting(SLOTS_SETTING) ?? "null") as unknown;
		if (typeof value === "object" && value !== null) {
			const { slots, queue } = value as Record<string, unknown>;
			if (Array.isArray(slots) && Array.isArray(queue)) {
				return {
					slots: slots.map((id) => (typeof id === "string" ? id : null)),
					queue: queue.filter((id): id is string => typeof id === "string"),
				};
			}
		}
	} catch {
		// An unreadable value starts again from empty slots.
	}
	return { slots: [], queue: [] };
}

function toItem(store: Store, work: WorkItem, p: Projection): WorkStatusItem {
	const base = { kind: "work" as const, id: work.id, conv: work.ownerConv, title: work.title, reported: p.reports.get(work.id) ?? 0 };
	if (!childWait(store, work, p)) return { ...base, state: workState(work.status), updatedAt: work.updatedAt };
	// The wait's flips are not changes the user should see: its time is the work's last report (or its start).
	const lastReport = store.listWorkUpdates(work.id).filter((update) => update.kind !== "observation").at(-1);
	return { ...base, state: "waiting", updatedAt: lastReport?.receivedAt ?? work.createdAt, waitingFor: "children" };
}

function newestFirst(a: { updatedAt: string }, b: { updatedAt: string }): number {
	return a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0;
}

/**
 * Keeps the last projection and publishes it once per actual change. Callers [schedule] after anything that can move
 * a session or work (activity frames, conversation creation, work updates); triggers in one tick coalesce into one
 * recomputation, so there is no polling and no frame for an unchanged list.
 */
export class WorkStatusFeed {
	private rev = 0;
	private last: WorkStatusData = { rev: 0, items: [], slots: Array(WORK_SLOTS).fill(null), queued: 0 };
	private lastKey: string | null = null;
	private scheduled = false;
	private holdTimer: ReturnType<typeof setTimeout> | null = null;

	constructor(
		private readonly store: Store,
		private readonly activity: ActivitySource,
		private readonly publish: (data: WorkStatusData) => void,
	) {}

	/** The current projection, publishing it first when it differs from the last one. */
	refresh(): WorkStatusData {
		const p = projection(this.store);
		const items = projectWorkStatus(this.store, this.activity, p);
		const works = allWorks(this.store, p);
		const state = this.saveSlots(assignSlots(readSlots(this.store), works));
		const byId = new Map(works.map((work) => [work.id, work]));
		const slots = state.slots.map((id) => {
			const work = id === null ? undefined : byId.get(id);
			return work ? toItem(this.store, work, p) : null;
		});
		const data = { items, slots, queued: state.queue.length };
		this.recheckAt(p.holdUntil, p.now);
		const key = JSON.stringify(data);
		if (key === this.lastKey) return this.last;
		this.lastKey = key;
		this.last = { rev: ++this.rev, ...data };
		this.publish(this.last);
		return this.last;
	}

	/**
	 * The user cleared the finished work [workId] from its slot: the slot empties and takes the next queued work, if any.
	 * Running, waiting and asking works keep their slots.
	 */
	dismiss(workId: string): WorkStatusData {
		const works = allWorks(this.store, projection(this.store));
		const state = assignSlots(readSlots(this.store), works);
		const index = state.slots.indexOf(workId);
		if (index < 0) throw new WorkSlotError("not_in_slot");
		const work = works.find((candidate) => candidate.id === workId);
		if (!work || !FINISHED.has(work.status)) throw new WorkSlotError("not_finished");
		const slots = [...state.slots];
		slots[index] = null;
		this.saveSlots({ slots, queue: state.queue });
		return this.refresh();
	}

	/** A held sub-task wait ends by time alone, with no event to trigger a refresh; one timer covers the earliest end. */
	private recheckAt(until: number, now: number): void {
		if (this.holdTimer) clearTimeout(this.holdTimer);
		this.holdTimer = null;
		if (!Number.isFinite(until)) return;
		this.holdTimer = setTimeout(() => {
			this.holdTimer = null;
			this.schedule();
		}, Math.max(0, until - now) + 50);
		this.holdTimer.unref?.();
	}

	private saveSlots(state: SlotState): SlotState {
		const value = JSON.stringify(state);
		if (value !== this.store.getSetting(SLOTS_SETTING)) this.store.setSetting(SLOTS_SETTING, value);
		return state;
	}

	schedule(): void {
		if (this.scheduled) return;
		this.scheduled = true;
		queueMicrotask(() => {
			this.scheduled = false;
			try {
				this.refresh();
			} catch (error) {
				console.error("work status:", error);
			}
		});
	}
}
