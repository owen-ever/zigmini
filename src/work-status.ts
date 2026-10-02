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
}

export interface WorkStatusData {
	/** Increases with every published change in this gateway process; a restarted process starts again. */
	readonly rev: number;
	readonly items: readonly WorkStatusItem[];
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

export function projectWorkStatus(store: Store, activity: ActivitySource): WorkStatusItem[] {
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
		for (const work of store.listWorks(conv.id)) {
			if (FINISHED.has(work.status)) finished.push(work);
			else items.push(toItem(work));
		}
	}
	finished.sort(newestFirst);
	for (const work of finished.slice(0, RECENT_FINISHED_WORKS)) items.push(toItem(work));
	return items.sort((a, b) => RANK[a.state] - RANK[b.state] || newestFirst(a, b) || (a.kind === b.kind ? 0 : a.kind === "session" ? -1 : 1));
}

function toItem(work: WorkItem): WorkStatusItem {
	return { kind: "work", id: work.id, conv: work.ownerConv, title: work.title, state: workState(work.status), updatedAt: work.updatedAt };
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
	private last: WorkStatusData = { rev: 0, items: [] };
	private lastKey: string | null = null;
	private scheduled = false;

	constructor(
		private readonly store: Store,
		private readonly activity: ActivitySource,
		private readonly publish: (data: WorkStatusData) => void,
	) {}

	/** The current projection, publishing it first when it differs from the last one. */
	refresh(): WorkStatusData {
		const items = projectWorkStatus(this.store, this.activity);
		const key = JSON.stringify(items);
		if (key === this.lastKey) return this.last;
		this.lastKey = key;
		this.last = { rev: ++this.rev, items };
		this.publish(this.last);
		return this.last;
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
