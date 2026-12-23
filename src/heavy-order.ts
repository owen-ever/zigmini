import { openWorks } from "./heavy-capacity-publisher.ts";
import { heavyQueue } from "./heavy-queue.ts";
import { heavyOwned, type HeavySnapshot, readSessionHeader } from "./heavy-slots.ts";
import { heavySlotsEnabled } from "./heavy-switch.ts";
import type { Store, WorkItem } from "./store.ts";

/**
 * Improvement 514 todo 22: the operator tells main in chat to run a work's heavy commands first, and main calls
 * zgw_heavy_order. One adjustment covers every heavy command of that work, sub-tasks included, until the work ends or main
 * clears it: the operator names a work, and one work runs several heavy commands in a row. The latest request goes first.
 * The capacity publisher writes the order into `.work-order.json`; an adjustment never changes the total, a kind cap or a
 * running command. The gateway ties a call to the operator (an operator message in main's current turn, checked in
 * src/work.ts) but cannot tell whether those words asked for it; the tool description, main's answer to the operator and the
 * mark on the card make a wrong call visible.
 */
export const HEAVY_ORDER_SETTING = "heavySlots.order";

export interface OrderEntry {
	readonly work: string;
	/** The operator's chat message in the turn that asked for it. */
	readonly messageSeq: number;
	readonly at: string;
}

export type OrderAction = "front" | "clear";

export interface OrderRequest {
	readonly action: OrderAction;
	readonly workId: string;
}

export class HeavyOrderError extends Error {
	constructor(readonly code: string, readonly status: number) {
		super(code);
	}
}

export function orderRequest(payload: Readonly<Record<string, unknown>>): OrderRequest {
	const { action, work_id: workId } = payload;
	if ((action !== "front" && action !== "clear") || typeof workId !== "string" || workId.trim() === "") throw new HeavyOrderError("invalid_heavy_order", 400);
	return { action, workId: workId.trim() };
}

/** Throws for null; parse() below, the only caller, reads that as no entries too. */
function isEntry(value: unknown): value is OrderEntry {
	const { work, messageSeq, at } = value as Partial<Record<keyof OrderEntry, unknown>>;
	return typeof work === "string" && typeof messageSeq === "number" && Number.isSafeInteger(messageSeq) && typeof at === "string";
}

/** A broken value reads as no entries: the order falls back to request order, which is always safe. */
function parse(text: string | null): OrderEntry[] {
	try {
		const value: unknown = JSON.parse(text ?? "[]");
		return Array.isArray(value) && value.every(isEntry) ? value : [];
	} catch {
		return [];
	}
}

export interface HeavyOrderDeps {
	readonly store: Pick<Store, "getSetting" | "setSetting" | "listConversations" | "openWorks">;
	readonly dir: string;
	readonly snapshot: () => HeavySnapshot;
	readonly publish: () => void;
	readonly now: () => number;
	readonly log: (line: string) => void;
}

export class HeavyOrder {
	constructor(private readonly deps: HeavyOrderDeps) {}

	/** The entries of open works, newest request first; entries of ended works leave the setting here. */
	entries(): OrderEntry[] {
		const open = new Set(openWorks(this.deps.store).map((work) => work.id));
		const stored = parse(this.deps.store.getSetting(HEAVY_ORDER_SETTING));
		const kept = stored.filter((entry) => open.has(entry.work));
		if (kept.length !== stored.length) this.save(kept);
		return kept;
	}

	priorities(): Map<string, number> {
		return new Map(this.entries().map((entry, index) => [entry.work, index]));
	}

	apply({ action, workId }: OrderRequest, messageSeq: number) {
		if (!heavySlotsEnabled(this.deps.dir)) throw new HeavyOrderError("heavy_slots_off", 409);
		const works = openWorks(this.deps.store);
		if (!works.some((work) => work.id === workId)) throw new HeavyOrderError("not_found", 404);
		const others = this.entries().filter((entry) => entry.work !== workId);
		this.save(action === "front" ? [{ work: workId, messageSeq, at: new Date(this.deps.now()).toISOString() }, ...others] : others);
		this.deps.log(`heavy slots: operator order ${action} work ${workId} (message ${messageSeq})`);
		this.deps.publish();
		return { action, work_id: workId, prioritized: action === "front", queue: this.queue(works) };
	}

	/** The waiting commands as main tells the operator about them, from the order just published. */
	private queue(works: readonly WorkItem[]) {
		const snapshot = this.deps.snapshot();
		const owners = new Map<number, WorkItem>();
		for (const work of works) {
			for (const wait of heavyOwned(snapshot, work.sessionPath, (path) => readSessionHeader(path).id).waiting) owners.set(wait.pid, work);
		}
		return heavyQueue(this.deps.dir, snapshot, this.deps.now()).waiting.map(({ wait, position, expectedStart, prioritized }) => ({
			pid: wait.pid, kind: wait.kind, command: wait.command, work_id: owners.get(wait.pid)?.id ?? null, title: owners.get(wait.pid)?.title ?? null,
			position, expected_start: expectedStart === null ? null : new Date(expectedStart).toISOString(), prioritized,
		}));
	}

	private save(entries: readonly OrderEntry[]): void {
		this.deps.store.setSetting(HEAVY_ORDER_SETTING, JSON.stringify(entries));
	}
}
