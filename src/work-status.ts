import { type HeavyQueue, heavyQueue } from "./heavy-queue.ts";
import type { Basis } from "./heavy-schedule.ts";
import { heavyOwned, readSessionHeader, slotsInUse, type HeavySnapshot } from "./heavy-slots.ts";
import { heavySlotsEnabled } from "./heavy-switch.ts";
import type { ConversationActivity } from "./protocol.ts";
import type { Store, WorkItem, WorkModel } from "./store.ts";
import type { ChildModel, Verdict } from "./work-watch.ts";

/**
 * Display projection of what the gateway is working on: every conversation's main session plus its delegated works,
 * as one ordered list for the web sidebar and the app's status screen. Read-only: it never changes turn authority, and
 * it carries display fields, not goals, session paths or transcripts.
 */

export type SessionState = "running" | "idle" | "unknown";
export type WorkState = "running" | "waiting" | "waiting_input" | "unresponsive" | "broken" | "completed" | "failed" | "cancelled" | "unknown";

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
	 * label it 하위 작업 대기; older clients still read a plain "waiting". "instruction" (bug 767) after the work finished its last
	 * instruction and stays open for the next one, or (bug 931) main told it to wait; "work" (bug 931) while another work does the rest of
	 * it, which the note names. Clients that do not know a value also read a plain "waiting".
	 */
	readonly waitingFor?: "children" | "instruction" | "work";
	/**
	 * Bug 765, works only, with state "unresponsive": nothing of the work runs, it stopped before it finished. Clients label it 멈춤
	 * (Stopped); a new state would make older apps drop the card, so they still read a plain "unresponsive".
	 */
	readonly stopped?: true;
	/** Works only: the work watcher's short reason (one line, in the gateway's language), shown with the full name on hover or long press. */
	readonly note?: string;
	/**
	 * Works only (improvement 349, work 3b1ff69b): the model the work was assigned with, the first model the engine applied
	 * to its session (the work's first model record). A later change of main's model never moves it. Absent for a work
	 * without a record (one created before the record existed); clients show "no record" and never guess one.
	 */
	readonly model?: WorkModelView;
	/** Works only: the model the engine applies to the work session now, present only when it differs from `model`. */
	readonly currentModel?: WorkModelView;
	/** Works only: the models the engine applied to the work's running sub-tasks, grouped; present only while one runs. */
	readonly childModels?: readonly ChildModel[];
	readonly heavy?: { readonly holding: readonly HeavyUse[]; readonly waiting: readonly HeavyUse[] };
}

export interface HeavyUse {
	readonly kind: string;
	readonly slots?: readonly string[];
	readonly command: string | null;
	/** Bug 653: when a held command began, or when a wait for a slot began; null when the gateway does not know it. */
	readonly startedAt: string | null;
	/**
	 * Improvement 514 (the work-status feed contract of its plan): absent for a slot of an older copy of the
	 * tool and from an older gateway; null when the gateway does not know the time. Held only: when the command is expected
	 * to end.
	 */
	readonly expectedEndAt?: string | null;
	/** Held only: when files in the folder of the running command first changed; null while they are as at its start. */
	readonly inputChangedAt?: string | null;
	/** Waiting only: the place in the queue, 1 next; when the command is expected to start; put first by the operator. */
	readonly position?: number;
	readonly expectedStartAt?: string | null;
	readonly prioritized?: boolean;
	readonly passedBy?: number;
	/** What the expected time beside it rests on; null beside an unknown time and beside a start that is possible now. */
	readonly basis?: Basis | null;
}

/** Improvement 514: present only while the 헤비슬롯 switch is on. `reason` is `default` without a fresh capacity file. */
export interface HeavyCapacityView {
	readonly total: number;
	/** Commands that hold a slot. */
	readonly used: number;
	readonly reason: string;
	/** Improvement 993: the most slots this computer allows, and what it lacks for one more (Capacity). An older page or app skips both. */
	readonly ceiling: number;
	readonly lacks?: string;
}

/** One model of a work session as clients read it. */
export interface WorkModelView {
	readonly provider: string;
	readonly id: string;
	readonly thinkingLevel: string | null;
	readonly at: string;
}

function workModelView(model: WorkModel): WorkModelView {
	return { provider: model.provider, id: model.modelId, thinkingLevel: model.thinkingLevel, at: model.at };
}

function sameModel(a: WorkModel, b: WorkModel): boolean {
	return a.provider === b.provider && a.modelId === b.modelId && a.thinkingLevel === b.thinkingLevel;
}

export interface WorkStatusData {
	/** Increases with every published change in this gateway process; a restarted process starts again. */
	readonly rev: number;
	readonly items: readonly WorkStatusItem[];
	/** The [WORK_SLOTS] work cards beside the fixed main card, by position; null is an empty slot. */
	readonly slots: readonly (WorkStatusItem | null)[];
	/** Started works waiting for a free slot. */
	readonly queued: number;
	readonly heavyCapacity?: HeavyCapacityView;
}

/** The heavy use a card shows, found by the path of the card's session file. */
type HeavyOf = (sessionPath: string) => WorkStatusItem["heavy"];

/** The slot folder and its one queue view for this refresh; the view is absent without a slot folder. */
interface HeavyState {
	readonly snapshot: HeavySnapshot;
	readonly queue: HeavyQueue | undefined;
}

/** The slot folder whose queue the cards show, and the clock of its expected times. */
export interface HeavySlotFolder {
	readonly dir: string;
	readonly now: () => number;
}

const isoOf = (time: number | null) => time === null ? null : new Date(time).toISOString();

/**
 * A card shows the commands its session holds or waits for (ownership: heavyOwned). Ended runs are for the gateway work
 * watcher (work 567c0b80) and do not show on a card. Bug 653: a holder's own startedAt is when it was called, so after a long
 * wait for the slot the card said that a command had run for hours when it had just begun; its claim time is the start.
 * Improvement 514: the queue fields come from the one queue view; a holder of an older copy (no claim time) gets none.
 */
function heavyOf(heavy: HeavyState | undefined, sessionId: (path: string) => string | null): HeavyOf {
	const queued = new Map(heavy?.queue?.waiting.map((item) => [item.wait.pid, item]));
	return (sessionPath) => {
		if (!heavy) return undefined;
		const { snapshot, queue } = heavy;
		const owned = heavyOwned(snapshot, sessionPath, sessionId);
		const holding = owned.holding.flatMap(({ pid, kind, slots, command, claimedAt, inputChangedAt }) => kind ? [{
			kind, slots, command, startedAt: claimedAt,
			...(queue && claimedAt !== null ? { expectedEndAt: isoOf(queue.ends.get(pid) ?? null), basis: queue.endBases.get(pid) ?? null, inputChangedAt } : {}),
		}] : []);
		const waiting = owned.waiting.map(({ pid, kind, command, startedAt }) => {
			const item = queued.get(pid);
			return { kind, command, startedAt, ...(item ? {
				position: item.position, expectedStartAt: isoOf(item.expectedStart), basis: item.basis, prioritized: item.prioritized, passedBy: item.passedBy,
			} : {}) };
		});
		return holding.length > 0 || waiting.length > 0 ? { holding, waiting } : undefined;
	};
}

/**
 * Work cards shown beside the main card. A work keeps its slot until the user clears it after it has completed or been
 * cancelled. A broken work keeps its slot too (bug 597): the gateway asks the operator what to do through its own inbox card
 * instead. A failed work keeps its slot as well (bug 624), so a failure stays in view until main cancels the work or sends it a
 * new instruction and the work ends cancelled or completed on that command.
 */
export const WORK_SLOTS = 6;
const SLOTS_SETTING = "workStatus.slots";

/** Which work occupies each slot and which started works wait for one, in start order. Persisted in settings. */
export interface SlotState {
	readonly slots: readonly (string | null)[];
	readonly queue: readonly string[];
}

export class WorkSlotError extends Error {
	constructor(readonly code: "not_in_slot" | "not_finished" | "broken" | "failed") {
		super(code);
	}
}

/** Finished works stay listed so a just-completed result is visible; older ones fall off. */
export const RECENT_FINISHED_WORKS = 10;

/** Finished works: listed among the recent ones, and never queued for a slot. */
const FINISHED: ReadonlySet<WorkState> = new Set(["completed", "failed", "cancelled"]);
/** The only cards the user can clear (bug 624: not a failed one). */
const CLEARABLE: ReadonlySet<WorkState> = new Set(["completed", "cancelled"]);
/** Running first, then whatever needs attention, then quiet sessions, then finished works. */
const RANK: Record<SessionState | WorkState, number> = {
	running: 0, waiting_input: 1, broken: 1, unresponsive: 2, waiting: 2, unknown: 3, idle: 4, failed: 5, cancelled: 5, completed: 5,
};

export interface ActivitySource {
	activity(conv: string): ConversationActivity;
}

/** The work watcher's verdict on a work: the one judgement the board shows. */
export interface WorkJudge {
	verdict(work: WorkItem, now: number): Verdict;
	/** The models of the work's running sub-tasks (the watcher's live signals). */
	childModels(workId: string): readonly ChildModel[];
}

/** A work as the board shows it. */
export interface BoardWork {
	readonly id: string;
	readonly createdAt: string;
	readonly state: WorkState;
}

function sessionState(activity: ConversationActivity): SessionState {
	if (activity.state === "unknown") return "unknown";
	return activity.main ? "running" : "idle";
}

interface Projection {
	readonly now: number;
	readonly verdicts: Map<string, Verdict>;
	readonly store: Store;
	readonly heavy: HeavyOf;
}

function projection(store: Store, heavy?: HeavyState, sessionId: (path: string) => string | null = () => null): Projection {
	return { store, now: Date.now(), verdicts: new Map(), heavy: heavyOf(heavy, sessionId) };
}

function verdictOf(judge: WorkJudge, work: WorkItem, p: Projection): Verdict {
	let verdict = p.verdicts.get(work.id);
	if (!verdict) {
		verdict = judge.verdict(work, p.now);
		p.verdicts.set(work.id, verdict);
	}
	return verdict;
}

export function projectWorkStatus(store: Store, activity: ActivitySource, judge: WorkJudge, p: Projection = projection(store)): WorkStatusItem[] {
	const items: WorkStatusItem[] = [];
	const finished: WorkStatusItem[] = [];
	for (const conv of store.listConversations()) {
		const heavy = conv.threadId ? p.heavy(conv.threadId) : undefined;
		items.push({
			kind: "session",
			id: conv.id,
			conv: conv.id,
			title: conv.title,
			state: sessionState(activity.activity(conv.id)),
			updatedAt: store.recentEvents(conv.id, 1)[0]?.ts ?? conv.createdAt,
			...(heavy ? { heavy } : {}),
		});
		for (const work of [...store.openWorks(conv.id), ...store.finishedWorks(conv.id, RECENT_FINISHED_WORKS)]) {
			const item = toItem(work, verdictOf(judge, work, p), judge.childModels(work.id), p);
			if (FINISHED.has(item.state as WorkState)) finished.push(item);
			else items.push(item);
		}
	}
	finished.sort(newestFirst);
	items.push(...finished.slice(0, RECENT_FINISHED_WORKS));
	return items.sort((a, b) => RANK[a.state] - RANK[b.state] || newestFirst(a, b) || (a.kind === b.kind ? 0 : a.kind === "session" ? -1 : 1));
}

/** The works the slots can hold: every unfinished one, and the finished ones that still have a slot or a place in the queue. */
function boardWorks(store: Store, judge: WorkJudge, p: Projection, { slots, queue }: SlotState): (BoardWork & { readonly work: WorkItem })[] {
	const conversations = new Set(store.listConversations().map((conv) => conv.id));
	const works = new Map([...conversations].flatMap((conv) => store.openWorks(conv)).map((work) => [work.id, work]));
	for (const id of [...slots, ...queue]) {
		const work = id === null || works.has(id) ? null : store.getWork(id);
		if (work && conversations.has(work.ownerConv)) works.set(work.id, work);
	}
	return [...works.values()].map((work) => ({ id: work.id, createdAt: work.createdAt, state: verdictOf(judge, work, p).state, work }));
}

/**
 * The next slot state: occupants that still exist keep their slots; works that are running, waiting or asking and have
 * no slot yet join the queue in start order; empty slots take queued works from the front, lowest slot first. A finished
 * work never joins the queue, so a cleared work stays cleared unless it becomes active again. A broken work does join it,
 * so a broken card an older gateway let the user clear comes back. A failed card an older gateway let the user clear does not
 * (bug 624): old failures would fill the slots, and a failed work never moves on by itself. A work that ends while it waits
 * in the queue keeps its place, so a failure there still shows in the next free slot.
 */
export function assignSlots(previous: SlotState, works: readonly BoardWork[]): SlotState {
	const known = new Set(works.map((work) => work.id));
	const slots = Array.from({ length: WORK_SLOTS }, (_, i) => {
		const id = previous.slots[i] ?? null;
		return id !== null && known.has(id) ? id : null;
	});
	const placed = new Set(slots);
	const queue = previous.queue.filter((id) => known.has(id) && !placed.has(id));
	const waiting = new Set(queue);
	for (const work of [...works].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))) {
		if (!FINISHED.has(work.state) && !placed.has(work.id) && !waiting.has(work.id)) queue.push(work.id);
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

function toItem(work: WorkItem, verdict: Verdict, childModels: readonly ChildModel[], p: Projection): WorkStatusItem {
	const span = p.store.workModelSpan(work.id);
	const heavy = p.heavy(work.sessionPath);
	return {
		kind: "work", id: work.id, conv: work.ownerConv, title: work.title, reported: p.store.publishedReportSeq(work.id),
		state: verdict.state, updatedAt: new Date(verdict.since).toISOString(),
		...(verdict.waitingFor ? { waitingFor: verdict.waitingFor } : {}),
		...(verdict.stopped ? { stopped: true } : {}),
		...(verdict.note ? { note: verdict.note } : {}),
		...(span ? { model: workModelView(span.assigned) } : {}),
		...(span && !sameModel(span.assigned, span.current) ? { currentModel: workModelView(span.current) } : {}),
		...(childModels.length > 0 ? { childModels } : {}),
		...(heavy ? { heavy } : {}),
	};
}

function newestFirst(a: { updatedAt: string }, b: { updatedAt: string }): number {
	return a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0;
}

/**
 * Keeps the last projection and publishes it once per actual change. Callers [schedule] after anything that can move
 * a session or work (activity frames, conversation creation, work updates, a changed watcher verdict); triggers in one
 * tick coalesce into one recomputation, so there is no polling and no frame for an unchanged list. Verdicts that change
 * by time alone are re-judged by the watcher's own timer, which schedules this feed.
 */
export class WorkStatusFeed {
	private rev = 0;
	private last: WorkStatusData = { rev: 0, items: [], slots: Array(WORK_SLOTS).fill(null), queued: 0 };
	private lastKey: string | null = null;
	private scheduled = false;
	/** Session ids by session file path; a header never changes once written, so a found id is kept. */
	private readonly sessionIds = new Map<string, string>();
	/** The queue view of the last refresh, so an unchanged slot folder keeps its times (heavyQueue). */
	private queue: HeavyQueue | undefined;

	constructor(
		private readonly store: Store,
		private readonly activity: ActivitySource,
		private readonly judge: WorkJudge,
		private readonly publish: (data: WorkStatusData) => void,
		private readonly heavySource?: () => HeavySnapshot,
		private readonly slotFolder?: HeavySlotFolder,
	) {}

	/**
	 * Improvement 514: the queue view of this refresh, read once for every card (the history file is read once), and the
	 * total while the switch is on. With the switch off and nothing held or waiting, no file is read.
	 */
	private readQueue(snapshot: HeavySnapshot): HeavyCapacityView | undefined {
		if (!this.slotFolder) return undefined;
		const { dir, now } = this.slotFolder;
		const enabled = heavySlotsEnabled(dir);
		if (!enabled && snapshot.holders.length === 0 && snapshot.waiting.length === 0) {
			this.queue = undefined;
			return undefined;
		}
		this.queue = heavyQueue(dir, snapshot, now(), this.queue);
		const { total, ceiling, reason, lacks } = this.queue.capacity;
		return enabled ? { total, used: slotsInUse(snapshot, total), reason: reason ?? "default", ceiling, ...(lacks === undefined ? {} : { lacks }) } : undefined;
	}

	private sessionId(path: string): string | null {
		const known = this.sessionIds.get(path);
		if (known !== undefined) return known;
		const { id } = readSessionHeader(path);
		if (id !== null) this.sessionIds.set(path, id);
		return id;
	}

	/** The projection of the last refresh. */
	get board(): WorkStatusData {
		return this.last;
	}

	/** The current projection, publishing it first when it differs from the last one. */
	refresh(): WorkStatusData {
		const snapshot = this.heavySource?.();
		const heavyCapacity = snapshot && this.readQueue(snapshot);
		const p = projection(this.store, snapshot && { snapshot, queue: this.queue }, (path) => this.sessionId(path));
		const items = projectWorkStatus(this.store, this.activity, this.judge, p);
		const previous = readSlots(this.store);
		const works = boardWorks(this.store, this.judge, p, previous);
		const state = this.saveSlots(assignSlots(previous, works));
		const byId = new Map(works.map((board) => [board.id, board.work]));
		const slots = state.slots.map((id) => {
			const work = id === null ? undefined : byId.get(id);
			return work ? toItem(work, verdictOf(this.judge, work, p), this.judge.childModels(work.id), p) : null;
		});
		const data = { items, slots, queued: state.queue.length, ...(heavyCapacity ? { heavyCapacity } : {}) };
		const key = JSON.stringify(data);
		if (key === this.lastKey) return this.last;
		this.lastKey = key;
		this.last = { rev: ++this.rev, ...data };
		this.publish(this.last);
		return this.last;
	}

	/**
	 * The user cleared the completed or cancelled work [workId] from its slot: the slot empties and takes the next queued work,
	 * if any. Running, waiting, asking, unresponsive, broken, failed and unknown works keep their slots. A broken one is refused
	 * with its own code, since its card waits for the operator's answer to the gateway's broken-work card (bug 597). A failed one
	 * is refused with its own code too (bug 624), so a failure cannot leave the board before main deals with it.
	 */
	dismiss(workId: string): WorkStatusData {
		const previous = readSlots(this.store);
		const works = boardWorks(this.store, this.judge, projection(this.store), previous);
		const state = assignSlots(previous, works);
		const index = state.slots.indexOf(workId);
		if (index < 0) throw new WorkSlotError("not_in_slot");
		const work = works.find((candidate) => candidate.id === workId);
		if (work?.state === "broken") throw new WorkSlotError("broken");
		if (work?.state === "failed") throw new WorkSlotError("failed");
		if (!work || !CLEARABLE.has(work.state)) throw new WorkSlotError("not_finished");
		const slots = [...state.slots];
		slots[index] = null;
		this.saveSlots({ slots, queue: state.queue });
		return this.refresh();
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
