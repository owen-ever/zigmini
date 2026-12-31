import { join } from "node:path";
import { type Capacity, growsTo, kindCap, readCapacity } from "./heavy-capacity.ts";
import {
	type Basis, commandEstimate, type DurationLine, type Estimate, type Holder, rank, readDurations, readRunOrder, readWorkOrder, runOrderName, schedule,
	waiterOf,
} from "./heavy-schedule.ts";
import { EXCLUSIVE_WAIT, type HeavyHolder, type HeavySnapshot, type HeavyWait, holdsAlone, isKind, slotOwner } from "./heavy-slots.ts";
import { overtakes } from "./heavy-turn.ts";

/**
 * Improvement 514: the waiting heavy commands in the order in which they get a free slot, read from the slot folder the
 * same way every waiter reads it. Main's order tool (todo 22) and the work cards (todo 13) show this one view.
 */

/** A run's own record in its kind slot folder (RunOrder), written by the engine beside info.json and run.json. */
export const SLOT_ORDER_FILE = "order.json";

export interface QueuedWait {
	readonly wait: HeavyWait;
	readonly position: number;
	/** ms; null when the start is not known. */
	readonly expectedStart: number | null;
	readonly basis: Basis | null;
	/** The operator's order (`.work-order.json`) puts this command first. */
	readonly prioritized: boolean;
	readonly passedBy: number;
	/** The expected time of this command; null when it is not known. The engine's backfill reads it. */
	readonly estimate: Estimate | null;
}

export interface HeavyQueue {
	readonly total: number;
	readonly capacity: Capacity;
	/** When each running command is expected to end, by pid; null when not known. */
	readonly ends: ReadonlyMap<number, number | null>;
	/** What each expected end rests on, by pid; null beside an unknown end. */
	readonly endBases: ReadonlyMap<number, Basis | null>;
	readonly waiting: readonly QueuedWait[];
	/** First rank keeping later ranks back, or 0 for an exclusive waiter from before 514 E. */
	readonly barrier: number | null;
	/** When the first new slot that the times count on should be there; null when they count on none. */
	readonly growsAt: number | null;
	/** The running commands with their claim times and estimates, as the times were computed from them. */
	readonly holders: readonly Holder[];
	/** The inputs the times were computed from. */
	readonly key: string;
}

/** A running command; its own record names the command better than the display text, which may be cut. */
function holderOf(dir: string, { pid, kind, slots, command, claimedAt }: HeavyHolder, history: readonly DurationLine[]): Holder {
	const claimed = claimedAt === null ? null : Date.parse(claimedAt);
	const slot = kind === null ? undefined : slots.find((name) => name.startsWith(`${kind}-`));
	if (kind === null || slot === undefined) return { pid, kind, claimedAt: claimed, estimate: null };
	const { key } = waiterOf({ pid, kind, command, startedAt: null }, readRunOrder(join(dir, slot, SLOT_ORDER_FILE)));
	return { pid, kind, claimedAt: claimed, estimate: commandEstimate(history, { kind, key }) };
}

/**
 * `previous`: the view the caller published last. Times computed at the clock would move with it on every call (a start
 * that is possible now is `now`, and the starts behind it follow), so a feed that publishes only on change would publish
 * for ever. The view of the same inputs is therefore kept, with the clock of the call that first saw them, until an
 * expected end passes or a slot that the times count on has not come (bug 992): then the times are computed once more at that call's
 * clock. The inputs are the total and the one it is expected to grow to, the running commands with their estimates and the ranked
 * waiters (rank order, request times, estimates, overtakes), so a reused pid or a rank that changes when a waiter's overtake time
 * runs out counts as a change. A call made for another reason gets the same view. A new capacity reason shows at once, and moves the
 * times only when it changes whether the total is expected to grow.
 */
export function heavyQueue(dir: string, snapshot: HeavySnapshot, now: number, previous?: HeavyQueue): HeavyQueue {
	const capacity = readCapacity(dir, now);
	const { total } = capacity;
	const most = growsTo(capacity);
	const history = readDurations(dir);
	const order = readWorkOrder(dir);
	// A waiter counts in its own record only the holders it sees at a poll. A run that starts and ends between two polls is in
	// the end records, so the overtakes are also counted here from the folder: everyone who ranks gets the same number at once.
	// Every run that asked later counts, also one of a kind that never competed with the waiter: the files do not tell, and the
	// error only makes the waiter reach its limit sooner, never wait longer.
	const runs = [...snapshot.holders, ...snapshot.ended];
	const records = new Map(snapshot.waiting.map(({ pid }) => [pid, readRunOrder(join(dir, runOrderName(pid)))]));
	const waiters = snapshot.waiting.map((wait) => {
		const waiter = waiterOf(wait, records.get(wait.pid) ?? null);
		return { ...waiter, passedBy: Math.max(waiter.passedBy, overtakes(waiter.startedAt, new Set(), runs).count) };
	});
	const ranked = rank(waiters, history, now, order);
	const holders = snapshot.holders.map((holder) => holderOf(dir, holder, history));
	// Only pre-514 E commands run alone. A missing record also follows a failed write, so only the actual folder
	// owner without a record blocks all claims. A recorded owner stands for a drain even on copies without that field.
	const waiter = slotOwner(join(dir, EXCLUSIVE_WAIT));
	const alone = new Set([...snapshot.holders.filter(({ slots }) => holdsAlone(slots)).map(({ pid }) => pid),
		...snapshot.waiting.filter(({ pid, kind }) => (pid === waiter || kind === "mutation") && records.get(pid) === null).map(({ pid }) => pid)]);
	const cap = (kind: string, slots: number) => kindCap(isKind(kind) ? kind : "build", slots);
	const draining = new Set<number>();
	const held = new Set<number>();
	for (const { pid, kind } of ranked) {
		const record = records.get(pid);
		if (!record || holders.filter((run) => run.kind === kind).length >= cap(kind, total)) continue;
		if (record.held) held.add(pid);
		if (record.drain || pid === waiter) draining.add(pid);
	}
	const first = ranked.findIndex(({ pid }) => draining.has(pid));
	const barrier = waiter !== null && records.get(waiter) === null ? 0 : first < 0 ? null : first + 1;
	// `alone` is an input too: an older copy's holder that takes total-2 changes no other input.
	const key = JSON.stringify([total, most, holders, ranked, [...order], [...alone].sort((a, b) => a - b), [...held], [...draining], barrier]);
	if (previous?.key === key && ![...previous.ends.values(), previous.growsAt].some((time) => time !== null && time <= now)) return { ...previous, capacity };
	const waits = new Map(snapshot.waiting.map((wait) => [wait.pid, wait]));
	const planned = schedule(holders, ranked, total, cap, now, alone, draining, most);
	return {
		total, capacity, ends: planned.ends, key, holders, barrier, growsAt: planned.growsAt,
		endBases: new Map(holders.map(({ pid, estimate: expected }) => [pid, (planned.ends.get(pid) ?? null) === null ? null : expected?.basis ?? null])),
		waiting: planned.waiters.map(({ pid, position, ...start }, index) => {
			const { startedAt, passedBy, estimate: expected } = ranked[index]!;
			const { expectedStart, basis } = held.has(pid) ? { expectedStart: null, basis: null } : start;
			const entry = order.get(pid);
			return {
				wait: waits.get(pid)!, position, expectedStart, basis, prioritized: entry?.startedAt === startedAt && entry.priority !== null, passedBy, estimate: expected,
			};
		}),
	};
}
