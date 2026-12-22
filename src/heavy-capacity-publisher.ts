import { rmSync } from "node:fs";
import { join } from "node:path";
import { CAPACITY_FILE, type CapacitySample, type CapacityState, capacityFile, initialState, kindCap, readCapacity, resumeState, SAMPLE_MS, STALE_MS, step, writeCapacity } from "./heavy-capacity.ts";
import { compactDurations, WORK_ORDER_FILE, type WorkEntry, type WorkOrder, writeWorkOrder } from "./heavy-schedule.ts";
import { EXCLUSIVE_WAIT, heavyOwned, type HeavySnapshot, type HeavyWait, readSessionHeader, slotOwner } from "./heavy-slots.ts";
import { heavySlotsEnabled } from "./heavy-switch.ts";
import type { Store, WorkItem, WorkStatus } from "./store.ts";

/**
 * Improvement 514 todo 9: the gateway is the one writer of the shared heavy-slot total. While the 헤비슬롯 switch is on it
 * samples the Mac every SAMPLE_MS, idle included, so the disk and memory limits stay current and `.capacity.json` stays
 * fresh; idle samples never raise the total, because growth needs a waiting command. It also publishes `.work-order.json`,
 * the creation time and operator order of the work that owns each waiting command. A failed or hung sample writes
 * nothing, so readers fall back to the fixed total after STALE_MS. Turning the switch off removes both files at once.
 */

/** Total slots the holders take: an older copy's mutation run holds total-1 and total-2 alone. */
function used(snapshot: HeavySnapshot): number {
	return snapshot.holders.reduce((sum, holder) => sum + Math.max(1, holder.slots.filter((slot) => slot.startsWith("total-")).length), 0);
}

function canStart(snapshot: HeavySnapshot, wait: HeavyWait, total: number, exclusive: number | null): boolean {
	if (used(snapshot) >= total) return false;
	// An older copy's exclusive mutation waiter starts only on an empty Mac, so another holder blocks it at every total.
	if (wait.pid === exclusive) return snapshot.holders.length === 0;
	return snapshot.holders.filter((holder) => holder.kind === wait.kind).length < kindCap(wait.kind, total);
}

/** A live waiter cannot start at `total` but could at one more; `exclusive` is the pid in the exclusive-wait folder. */
export function demand(snapshot: HeavySnapshot, total: number, exclusive: number | null): boolean {
	return snapshot.waiting.some((wait) => !canStart(snapshot, wait, total, exclusive) && canStart(snapshot, wait, total + 1, exclusive));
}

export type OpenWork = Pick<WorkItem, "id" | "sessionPath" | "createdAt">;

export interface WorkFacts {
	readonly works: readonly OpenWork[];
	/** The operator's order by work id, 0 first (todo 22). */
	readonly priorities: ReadonlyMap<string, number>;
	readonly sessionId: (sessionPath: string) => string | null;
}

/** Each live waiter of a work, a sub-task's waiter under its root work; a waiter without a work is left out. */
export function workOrder(snapshot: HeavySnapshot, facts: WorkFacts): WorkOrder {
	const order = new Map<number, WorkEntry>();
	for (const work of facts.works) {
		const created = Date.parse(work.createdAt);
		for (const wait of heavyOwned(snapshot, work.sessionPath, facts.sessionId).waiting) {
			if (wait.startedAt === null) continue;
			order.set(wait.pid, { startedAt: Date.parse(wait.startedAt), createdAt: Number.isFinite(created) ? created : null, priority: facts.priorities.get(work.id) ?? null });
		}
	}
	return order;
}

const FINISHED: ReadonlySet<WorkStatus> = new Set(["completed", "failed", "cancelled"]);

/** The works of every conversation, as the work-status feed lists them, without finished ones. */
export function openWorks(store: Pick<Store, "listConversations" | "listWorks">): WorkItem[] {
	return store.listConversations().flatMap((conv) => store.listWorks(conv.id)).filter((work) => !FINISHED.has(work.status));
}

export interface PublisherDeps {
	readonly dir: string;
	readonly sample: () => Promise<CapacitySample>;
	readonly snapshot: () => HeavySnapshot;
	readonly works: () => readonly OpenWork[];
	readonly priorities: () => ReadonlyMap<string, number>;
	readonly now: () => number;
	readonly log: (line: string) => void;
	/** Something the cards show may have changed without a slot change: the total, its reason, the order or a passed time. */
	readonly published: () => void;
	readonly platform: string;
	readonly pid: number;
	readonly every?: (tick: () => void, ms: number) => () => void;
}

function unrefInterval(tick: () => void, ms: number): () => void {
	const timer = setInterval(tick, ms);
	timer.unref();
	return () => clearInterval(timer);
}

export class HeavyCapacityPublisher {
	private stopTimer: (() => void) | null = null;
	private state: CapacityState | null = null;
	/** null until the first tick, so leftover files of a switch turned off while the gateway was down go too. */
	private enabled: boolean | null = null;
	private inFlight: { readonly promise: Promise<void>; readonly since: number } | null = null;
	/** Counts started samples; a sample whose number is no longer current was given up and changes nothing. */
	private generation = 0;
	private logged: string | null = null;
	private orderKey: string | null = null;
	private readonly failing = new Set<string>();

	constructor(private readonly deps: PublisherDeps) {}

	start(): void {
		if (this.stopTimer) return;
		if (this.deps.platform !== "darwin") {
			this.deps.log(`heavy slots: no capacity publisher on ${this.deps.platform}; heavy commands keep the fixed total`);
			return;
		}
		this.stopTimer = (this.deps.every ?? unrefInterval)(() => void this.tick(), SAMPLE_MS);
		void this.tick();
	}

	stop(): void {
		this.stopTimer?.();
		this.stopTimer = null;
	}

	refresh(): Promise<void> {
		return this.stopTimer ? this.tick() : Promise.resolve();
	}

	/**
	 * One sample and publish; a tick while one runs joins it, so slow samples never overlap. A sample without an answer for
	 * STALE_MS is given up and a new one starts, so a hung probe never stops publishing until a restart.
	 */
	tick(): Promise<void> {
		if (!heavySlotsEnabled(this.deps.dir)) {
			this.turnOff();
			// `bun run heavy` of this repository keeps its slots with the switch off; a passed expected end must leave its card.
			const { holders, waiting } = this.deps.snapshot();
			if (holders.length + waiting.length > 0) this.deps.published();
			return Promise.resolve();
		}
		this.enabled = true;
		if (this.inFlight) {
			if (this.deps.now() - this.inFlight.since <= STALE_MS) {
				this.deps.published();
				return this.inFlight.promise;
			}
			this.fail("capacity", new Error("the sample has not answered"));
		}
		const generation = ++this.generation;
		const promise = this.publish(generation).finally(() => {
			if (generation === this.generation) this.inFlight = null;
			this.deps.published();
		});
		this.inFlight = { promise, since: this.deps.now() };
		return promise;
	}

	/** Writes `.work-order.json` when its content changed; the slot watch and the order tool call this. */
	publishOrder(): void {
		const { dir } = this.deps;
		if (this.enabled !== true || !heavySlotsEnabled(dir)) return;
		try {
			const order = workOrder(this.deps.snapshot(), { works: this.deps.works(), priorities: this.deps.priorities(), sessionId: (path) => readSessionHeader(path).id });
			const key = JSON.stringify([...order]);
			if (key !== this.orderKey) {
				writeWorkOrder(dir, order);
				this.orderKey = key;
				this.deps.published();
			}
			this.ok("order");
		} catch (error) {
			this.fail("order", error);
		}
	}

	private async publish(generation: number): Promise<void> {
		const { dir } = this.deps;
		try {
			const sample = await this.deps.sample();
			if (generation !== this.generation || !heavySlotsEnabled(dir)) return;
			const now = this.deps.now();
			const from = this.state ?? resumeState(readCapacity(dir, now)) ?? initialState(sample);
			const next = step(from, sample, demand(this.deps.snapshot(), from.total, slotOwner(join(dir, EXCLUSIVE_WAIT))));
			const file = capacityFile(next, sample, now, this.deps.pid);
			writeCapacity(dir, file);
			this.state = next.state;
			this.ok("capacity");
			const change = `${file.total} ${file.reason}`;
			if (change !== this.logged) {
				this.logged = change;
				this.deps.log(`heavy slots: total ${file.total} of ${file.ceiling} (${file.reason})`);
			}
		} catch (error) {
			if (generation === this.generation) this.fail("capacity", error);
			return;
		}
		try {
			compactDurations(dir);
			this.ok("durations");
		} catch (error) {
			this.fail("durations", error);
		}
		this.publishOrder();
	}

	/** Once per change to off: readers fall back to the fixed total at once instead of after STALE_MS. */
	private turnOff(): void {
		if (this.enabled === false) return;
		try {
			for (const name of [CAPACITY_FILE, WORK_ORDER_FILE]) rmSync(join(this.deps.dir, name), { force: true });
		} catch (error) {
			this.fail("off", error);
			return;
		}
		this.enabled = false;
		this.state = null;
		this.logged = null;
		this.orderKey = null;
		this.ok("off");
		this.deps.published();
	}

	private fail(what: string, error: unknown): void {
		if (this.failing.has(what)) return;
		this.failing.add(what);
		this.deps.log(`heavy slots: ${what} not published: ${error instanceof Error ? error.message : String(error)}`);
	}

	private ok(what: string): void {
		this.failing.delete(what);
	}
}
