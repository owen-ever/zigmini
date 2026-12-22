import { join } from "node:path";
import { kindCap, readCapacity } from "./heavy-capacity.ts";
import { type Basis, commandKey, estimate, rank, readDurations, readRunOrder, readWorkOrder, runOrderName, schedule, waiterOf } from "./heavy-schedule.ts";
import { type HeavySnapshot, type HeavyWait, isKind } from "./heavy-slots.ts";

/**
 * Improvement 514: the waiting heavy commands in the order in which they get a free slot, read from the slot folder the
 * same way every waiter reads it. Main's order tool (todo 22) and the work cards (todo 13) show this one view.
 */
export interface QueuedWait {
	readonly wait: HeavyWait;
	readonly position: number;
	/** ms; null when the start is not known. */
	readonly expectedStart: number | null;
	readonly basis: Basis | null;
	/** The operator's order (`.work-order.json`) puts this command first. */
	readonly prioritized: boolean;
	readonly passedBy: number;
}

export interface HeavyQueue {
	readonly total: number;
	/** When each running command is expected to end, by pid; null when not known. */
	readonly ends: ReadonlyMap<number, number | null>;
	readonly waiting: readonly QueuedWait[];
}

export function heavyQueue(dir: string, snapshot: HeavySnapshot, now: number): HeavyQueue {
	const { total } = readCapacity(dir, now);
	const history = readDurations(dir);
	const order = readWorkOrder(dir);
	const waits = new Map(snapshot.waiting.map((wait) => [wait.pid, wait]));
	const ranked = rank(snapshot.waiting.map((wait) => waiterOf(wait, readRunOrder(join(dir, runOrderName(wait.pid))))), history, now, order);
	const holders = snapshot.holders.map(({ pid, kind, command, claimedAt }) => ({
		pid, kind, claimedAt: claimedAt === null ? null : Date.parse(claimedAt),
		estimate: kind === null || command === null ? null : estimate(history, kind, commandKey(command)),
	}));
	const planned = schedule(holders, ranked, total, (kind) => isKind(kind) ? kindCap(kind, total) : kindCap("build", total), now);
	return {
		total, ends: planned.ends,
		waiting: planned.waiters.map(({ pid, position, expectedStart, basis }, index) => {
			const { startedAt, passedBy } = ranked[index]!;
			const entry = order.get(pid);
			return { wait: waits.get(pid)!, position, expectedStart, basis, prioritized: entry?.startedAt === startedAt && entry.priority !== null, passedBy };
		}),
	};
}
