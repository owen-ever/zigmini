import { join } from "node:path";
import { type Capacity, kindCap, readCapacity } from "./heavy-capacity.ts";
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
	const { key, files } = waiterOf({ pid, kind, command, startedAt: null }, readRunOrder(join(dir, slot, SLOT_ORDER_FILE)));
	return { pid, kind, claimedAt: claimed, estimate: commandEstimate(history, { kind, key, files }) };
}

/**
 * `previous`: the view the caller published last. Times computed at the clock would move with it on every call (a start
 * that is possible now is `now`, and the starts behind it follow), so a feed that publishes only on change would publish
 * for ever. The view of the same inputs is therefore kept, with the clock of the call that first saw them, until an
 * expected end passes: then the times are computed once more at that call's clock. The inputs are the total, the running
 * commands with their estimates and the ranked waiters (rank order, request times, estimates, overtakes), so a reused pid
 * or a rank that changes when a waiter's overtake time runs out counts as a change. A call made for another reason gets
 * the same view. The capacity reason is not an input: a new reason shows at once and moves no time.
 */
export function heavyQueue(dir: string, snapshot: HeavySnapshot, now: number, previous?: HeavyQueue): HeavyQueue {
	const capacity = readCapacity(dir, now);
	const { total } = capacity;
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
	// Alone are an exclusive run of a copy from before 514 E (total-1 with total-2), the waiter in exclusive-wait (such a copy's, or
	// one the memory rule holds back, improvement 741) and every other mutation waiter of such a copy, which waits for
	// exclusive-wait. Such a waiter is known by its missing record: this engine
	// writes the record before its wait marker and removes it after the marker (src/heavy-slot.ts acquire), so a waiter of
	// this engine is without it only after a failed write (HEAVY_ORDER_UNWRITABLE). It then shows as alone in the times of
	// this view, but no claim reads them: claims go by rank order, the counts and the exclusive-wait folder (turn, slotUsable).
	const waiter = slotOwner(join(dir, EXCLUSIVE_WAIT));
	const alone = new Set([...snapshot.holders.filter(({ slots }) => holdsAlone(slots)).map(({ pid }) => pid),
		...snapshot.waiting.filter(({ pid, kind }) => pid === waiter || (kind === "mutation" && records.get(pid) === null)).map(({ pid }) => pid)]);
	// `alone` is an input too: an older copy's holder that takes total-2 changes no other input.
	const held = new Set(snapshot.waiting.filter(({ pid }) => records.get(pid)?.held).map(({ pid }) => pid));
	const key = JSON.stringify([total, holders, ranked, [...order], [...alone].sort((a, b) => a - b), [...held].sort((a, b) => a - b)]);
	if (previous?.key === key && ![...previous.ends.values()].some((end) => end !== null && end <= now)) return { ...previous, capacity };
	const waits = new Map(snapshot.waiting.map((wait) => [wait.pid, wait]));
	const planned = schedule(holders, ranked, total, (kind) => isKind(kind) ? kindCap(kind, total) : kindCap("build", total), now, alone);
	return {
		total, capacity, ends: planned.ends, key, holders,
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
