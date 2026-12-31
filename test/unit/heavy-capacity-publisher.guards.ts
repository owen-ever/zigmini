import type { Database } from "bun:sqlite";
import { expect } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as PublisherModule from "../../src/heavy-capacity-publisher.ts";
import type * as SlotsModule from "../../src/heavy-slots.ts";
import type { OpenWork, PublisherDeps } from "../../src/heavy-capacity-publisher.ts";
import { type CapacitySample, capacityFile, readCapacity, resumeState, SAMPLE_MS, STALE_MS, step, writeCapacity } from "../../src/heavy-capacity.ts";
import { DURATIONS_FILE, readWorkOrder } from "../../src/heavy-schedule.ts";
import type { HeavyHolder, HeavySnapshot, HeavyWait } from "../../src/heavy-slots.ts";
import { Store } from "../../src/store.ts";
import { heavySwitchFile } from "../../src/heavy-switch.ts";
import { writeVoiceSetting } from "../../src/voice-setting.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 514 todo 9: the gateway publishes the heavy-slot total. Fake sampler, clock and timer; temp folders only.

export interface Modules {
	readonly publisher: typeof PublisherModule;
	/** The slot reader whose count of slots in use the publisher, the wait line, the cards and doctor share. */
	readonly slots: typeof SlotsModule;
}

const FILE = "src/heavy-capacity-publisher.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["function canStart", "export function demand", "export function workOrder", "export function openWorks", "export class HeavyCapacityPublisher"]
		.map((anchor) => ({ file: FILE, anchor })),
	// Review F4: the count of slots in use moved to the slot reader, which the wait line, the cards and doctor share.
	{ file: "src/heavy-slots.ts", anchor: "export function slotsInUse" },
];

const G = 1024 ** 3;
export const NOW = Date.parse("2026-12-22T00:00:00.000Z");
/** 14 cores and 24 GiB (ceiling 4) with room for one more slot in every measure. */
const GOOD: Omit<CapacitySample, "cpu"> = {
	logicalCores: 14, memBytes: 24 * G, pressureLevel: 1, availableBytes: 8 * G, swapUsedBytes: 2 * G, diskFreeBytes: 100 * G,
};
let cpuMs = 0;
/**
 * Every test sample comes from here, so a change of the sample shape is one edit. The CPU counters advance one interval at
 * 20 percent use per call, so every sample after the first one of a state counts as good.
 */
export function hostSample(over: Partial<CapacitySample> = {}): CapacitySample {
	cpuMs += SAMPLE_MS * GOOD.logicalCores;
	return { ...GOOD, cpu: { idleMs: cpuMs * 0.8, totalMs: cpuMs }, ...over };
}

/** A published file with `total`, built only through the policy's own state functions. */
function publishedFile(total: number, at: number) {
	const state = resumeState({ total, ceiling: total, reason: "normal", source: "published", rules: 1 })!;
	const next = step(state, hostSample(), false);
	return capacityFile(next, hostSample(), at, 1);
}
const iso = (time: number) => new Date(time).toISOString();

export function wait(pid: number, kind: HeavyWait["kind"] = "test", extra: Partial<HeavyWait> = {}): HeavyWait {
	return { pid, kind, command: "bun test", startedAt: iso(NOW - pid * 1000), session: null, root: null, ...extra };
}

export function holder(pid: number, kind: HeavyWait["kind"] = "test", slots: readonly string[] = [`${kind}-1`, "total-1"], extra: Partial<HeavyHolder> = {}): HeavyHolder {
	return { pid, kind, slots, command: "bun test", startedAt: iso(NOW - pid * 1000), session: null, root: null, claimedAt: iso(NOW), deadline: null, inputChangedAt: null, ...extra };
}

export const snap = (holders: readonly HeavyHolder[] = [], waiting: readonly HeavyWait[] = []): HeavySnapshot => ({ holders, waiting, ended: [] });

/** A publisher with a fake sampler, clock and timer; the test changes the fields of the returned object. */
export function rig(m: Modules["publisher"], home: string, overrides: Partial<PublisherDeps> = {}) {
	const r = {
		dir: join(home, "heavy-slots"), clock: NOW, logs: [] as string[], calls: 0, sample: {} as Partial<CapacitySample> | Error,
		snapshot: snap(), works: [] as OpenWork[], priorities: new Map<string, number>(), intervals: [] as number[], timer: null as (() => void) | null,
	};
	const publisher = new m.HeavyCapacityPublisher({
		dir: r.dir,
		sample: async () => {
			r.calls++;
			if (r.sample instanceof Error) throw r.sample;
			return hostSample(r.sample);
		},
		snapshot: () => r.snapshot, works: () => r.works, priorities: () => r.priorities, now: () => r.clock,
		log: (line) => r.logs.push(line), published: () => {}, platform: "darwin", pid: 4242,
		every: (tick, ms) => {
			r.timer = tick;
			r.intervals.push(ms);
			return () => { r.timer = null; };
		},
		...overrides,
	});
	return Object.assign(r, { publisher });
}

export async function inHome(body: (home: string) => Promise<void>): Promise<void> {
	const home = mkdtempSync(join(tmpdir(), "zgw-heavy-publisher-"));
	try {
		await body(home);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}

export const switchOn = (dir: string) => mkdirSync(dir, { recursive: true });
export const switchOff = (dir: string) => writeVoiceSetting(heavySwitchFile(dir), false);

async function tickAfter(r: ReturnType<typeof rig>, ms = SAMPLE_MS) {
	r.clock += ms;
	await r.publisher.tick();
	return readCapacity(r.dir, r.clock);
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "switch off: no sample, no folder and no file", run: ({ publisher: m }) => inHome(async (home) => {
		const r = rig(m, home);
		r.publisher.start();
		await r.publisher.tick();
		await tickAfter(r);
		expect([r.calls, existsSync(r.dir), r.intervals]).toEqual([0, false, [SAMPLE_MS]]);
	}) },
	{ name: "switch on: the first sample runs at once and every SAMPLE_MS after", run: ({ publisher: m }) => inHome(async (home) => {
		const r = rig(m, home);
		switchOn(r.dir);
		r.publisher.start();
		r.publisher.start();
		await r.publisher.tick();
		expect([r.calls, readCapacity(r.dir, NOW), r.intervals]).toEqual([1, { total: 2, ceiling: 4, reason: "normal", source: "published", rules: 1 }, [SAMPLE_MS]]);
		r.clock += SAMPLE_MS;
		r.timer?.();
		await r.publisher.tick();
		expect([r.calls, readCapacity(r.dir, r.clock + STALE_MS).source]).toEqual([2, "published"]);
		r.publisher.stop();
		expect(r.timer).toBeNull();
	}) },
	{ name: "four good samples with a blocked waiter raise the total by one", run: ({ publisher: m }) => inHome(async (home) => {
		const r = rig(m, home);
		switchOn(r.dir);
		r.snapshot = snap([holder(1), holder(2)], [wait(3)]);
		const totals = [];
		for (let i = 0; i < 6; i++) totals.push((await tickAfter(r)).total);
		expect(totals).toEqual([2, 2, 2, 2, 3, 3]);
	}) },
	{ name: "after a cut from 4 to 1 the total grows back one at a time while two commands still run", run: ({ publisher: m }) => inHome(async (home) => {
		const r = rig(m, home);
		switchOn(r.dir);
		writeCapacity(r.dir, publishedFile(4, NOW));
		r.snapshot = snap([holder(1), holder(2, "test", ["test-2", "total-2"])]);
		// The memory and swap of 2026-12-31 around 16:00 KST: pressure, then swap growth, then 13 GiB available and swap that stands still at 3.9 GiB.
		const at = (gib: number, swap: number, pressureLevel = 1) => ({ availableBytes: gib * G, swapUsedBytes: swap * G, pressureLevel });
		const totals: number[] = [], running: number[] = [];
		for (const sample of [at(2.5, 1.5, 2), at(5, 3), at(9, 3.9), ...Array(15).fill(at(13.1, 3.9))]) {
			r.sample = sample;
			const { total } = await tickAfter(r);
			totals.push(total);
			if (totals.length === 3) r.snapshot = snap(r.snapshot.holders, [wait(3), wait(4)]);
			// As the tool does: the first waiter starts once the total has room for it.
			const { holders, waiting: [next, ...rest] } = r.snapshot;
			if (next && holders.length < total) r.snapshot = snap([...holders, holder(next.pid)], rest);
			running.push(r.snapshot.holders.length);
		}
		expect(totals).toEqual([3, 2, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4]);
		expect(running).toEqual([2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4]);
	}) },
	{ name: "idle: the file stays fresh past STALE_MS and the total never grows", run: ({ publisher: m }) => inHome(async (home) => {
		const r = rig(m, home);
		switchOn(r.dir);
		const seen = [];
		for (let i = 0; i < 10; i++) seen.push(await tickAfter(r));
		expect(seen.every((capacity) => capacity.source === "published" && capacity.total === 2)).toBe(true);
		expect(readCapacity(r.dir, r.clock + STALE_MS + 1).source).toBe("default");
	}) },
	{ name: "after a quiet minute low disk blocks or limits at the next sample", run: ({ publisher: m }) => inHome(async (home) => {
		const r = rig(m, home);
		switchOn(r.dir);
		for (let i = 0; i < 5; i++) await tickAfter(r);
		r.sample = { diskFreeBytes: 14 * G };
		expect(await tickAfter(r)).toMatchObject({ total: 0, reason: "disk_blocked", source: "published" });
		r.sample = { diskFreeBytes: 27 * G };
		expect(await tickAfter(r)).toMatchObject({ total: 1, reason: "disk_low", source: "published" });
	}) },
	{ name: "after a cut only a waiter that the ceiling could start brings the total back", run: ({ publisher: m }) => inHome(async (home) => {
		const r = rig(m, home);
		switchOn(r.dir);
		writeCapacity(r.dir, publishedFile(1, NOW));
		r.snapshot = snap([holder(1), holder(2, "android", ["android-1", "total-2"])], [wait(3, "android")]);
		const totals = [];
		for (let i = 0; i < 9; i++) totals.push((await tickAfter(r)).total);
		r.snapshot = snap(r.snapshot.holders, [wait(3, "android"), wait(4)]);
		for (let i = 0; i < 5; i++) totals.push((await tickAfter(r)).total);
		expect(totals).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 3]);
	}) },
	{ name: "demand: a waiter that cannot start at the total but could at the ceiling, by holders and kind caps", run: ({ publisher: m }) => {
		const two = [holder(1), holder(2)];
		const mixed = [holder(1), holder(2, "mutation", ["mutation-1", "total-2"])];
		const mutations = [holder(1, "mutation", ["mutation-1", "total-1"]), holder(2, "mutation", ["mutation-2", "total-2"])];
		const oldExclusive = holder(1, "mutation", ["mutation-1", "total-1", "total-2"]);
		const at = (holders: readonly HeavyHolder[], waiting: readonly HeavyWait[], total: number, exclusive: number | null = null, most = 4) =>
			m.demand(snap(holders, waiting), total, most, exclusive);
		expect({
			full: at(two, [wait(3)], 2), room: at([holder(1)], [wait(3)], 2), none: at(two, [], 2), blockedDisk: at([], [wait(3)], 0),
			atCeiling: at(two, [wait(3)], 2, null, 2),
		}).toEqual({ full: true, room: false, none: false, blockedDisk: true, atCeiling: false });
		// More commands run than the total allows, as after a cut.
		expect({ two: at(two, [wait(3)], 1), three: at([...two, holder(3)], [wait(4)], 1), four: at([...two, holder(3), holder(4)], [wait(5)], 1) })
			.toEqual({ two: true, three: true, four: false });
		expect({
			android: at([holder(1, "android")], [wait(3, "android")], 2), androidAfterCut: at([holder(1), holder(2, "android")], [wait(3, "android")], 1),
			mutation: at(two, [wait(9, "mutation")], 2), secondMutation: at(mixed, [wait(3, "mutation")], 3), secondNeedsTwoSlots: at(mixed, [wait(3, "mutation")], 2),
			thirdMutation: at(mutations, [wait(3, "mutation")], 1),
		}).toEqual({ android: false, androidAfterCut: false, mutation: true, secondMutation: true, secondNeedsTwoSlots: true, thirdMutation: false });
		expect({ besideOthers: at(two, [wait(9, "mutation")], 2, 9), afterCut: at(two, [wait(9, "mutation")], 1, 9), alone: at([], [wait(9, "mutation")], 0, 9), behindOne: at([oldExclusive], [wait(3)], 2) })
			.toEqual({ besideOthers: false, afterCut: false, alone: true, behindOne: true });
	} },
	{ name: "slots in use count each holder once, and an older copy's two total slots as at most the total", run: ({ slots: s }) => {
		const oldExclusive = holder(1, "mutation", ["mutation-1", "total-1", "total-2"]);
		const kindOnly = holder(2, "test", ["test-1"]);
		expect([s.slotsInUse(snap([oldExclusive]), 1), s.slotsInUse(snap([oldExclusive]), 0), s.slotsInUse(snap([oldExclusive]), 2),
			s.slotsInUse(snap([kindOnly]), 2), s.slotsInUse(snap([holder(3), kindOnly]), 4), s.slotsInUse(snap(), 3)]).toEqual([1, 1, 2, 1, 2, 0]);
	} },
	{ name: "a fresh file resumes its total after a restart, a stale one does not", run: ({ publisher: m }) => inHome(async (home) => {
		const fresh = rig(m, join(home, "a"));
		switchOn(fresh.dir);
		writeCapacity(fresh.dir, publishedFile(4, NOW - 10_000));
		await fresh.publisher.tick();
		const stale = rig(m, join(home, "b"));
		switchOn(stale.dir);
		writeCapacity(stale.dir, publishedFile(4, NOW - STALE_MS - 1));
		await stale.publisher.tick();
		expect([readCapacity(fresh.dir, NOW).total, readCapacity(stale.dir, NOW).total]).toEqual([4, 2]);
	}) },
	{ name: "a failed sample writes nothing and logs once until a sample works again", run: ({ publisher: m }) => inHome(async (home) => {
		const r = rig(m, home);
		switchOn(r.dir);
		await r.publisher.tick();
		r.sample = new Error("vm_stat failed");
		await tickAfter(r);
		await tickAfter(r);
		expect([r.logs.length, readCapacity(r.dir, NOW + STALE_MS).source, readCapacity(r.dir, NOW + STALE_MS + 1).source]).toEqual([2, "published", "default"]);
		r.sample = {};
		expect((await tickAfter(r)).source).toBe("published");
		r.sample = new Error("vm_stat failed");
		await tickAfter(r);
		expect(r.logs.length).toBe(3);
	}) },
	{ name: "a slow sample is never overlapped by the next tick", run: ({ publisher: m }) => inHome(async (home) => {
		let answer: (sample: CapacitySample) => void = () => {};
		let calls = 0;
		const r = rig(m, home, { sample: () => { calls++; return new Promise((resolve) => { answer = resolve; }); } });
		switchOn(r.dir);
		const first = r.publisher.tick();
		const second = r.publisher.tick();
		expect([calls, first === second]).toEqual([1, true]);
		answer(hostSample());
		await first;
		const third = r.publisher.tick();
		expect([calls, third === first]).toEqual([2, false]);
		answer(hostSample());
		await third;
	}) },
	{ name: "a sample that has not answered for STALE_MS is reported once; the file goes stale and switch-off still works", run: ({ publisher: m }) => inHome(async (home) => {
		let calls = 0;
		const r = rig(m, home, { sample: () => ++calls === 1 ? Promise.resolve(hostSample()) : new Promise<CapacitySample>(() => {}) });
		switchOn(r.dir);
		await r.publisher.tick();
		r.clock += SAMPLE_MS;
		void r.publisher.tick();
		r.clock += STALE_MS;
		void r.publisher.tick();
		const atLimit = r.logs.length;
		r.clock += 1;
		void r.publisher.tick();
		void r.publisher.tick();
		expect([calls, atLimit, r.logs.length, readCapacity(r.dir, r.clock).source]).toEqual([3, 1, 2, "default"]);
		switchOff(r.dir);
		await r.publisher.tick();
		expect(existsSync(join(r.dir, ".capacity.json"))).toBe(false);
	}) },
	{ name: "a sample given up after STALE_MS is replaced at once and its late answer changes nothing", run: ({ publisher: m }) => inHome(async (home) => {
		let late: (sample: CapacitySample) => void = () => {};
		let calls = 0;
		const r = rig(m, home, { sample: () => ++calls === 2 ? new Promise<CapacitySample>((resolve) => { late = resolve; }) : Promise.resolve(hostSample()) });
		switchOn(r.dir);
		await r.publisher.tick();
		r.clock += SAMPLE_MS;
		const given = r.publisher.tick();
		r.clock += STALE_MS + 1;
		await r.publisher.tick();
		const fresh = readCapacity(r.dir, r.clock);
		const text = () => readFileSync(join(r.dir, ".capacity.json"), "utf8");
		const before = text();
		late(hostSample({ diskFreeBytes: 14 * G }));
		await given;
		const after = text();
		expect([calls, fresh.source, fresh.total, after === before, r.logs.length, (await tickAfter(r)).total]).toEqual([3, "published", 2, true, 2, 2]);
	}) },
	{ name: "a sample that ends after the switch went off writes nothing", run: ({ publisher: m }) => inHome(async (home) => {
		let answer: (sample: CapacitySample) => void = () => {};
		const r = rig(m, home, { sample: () => new Promise((resolve) => { answer = resolve; }) });
		switchOn(r.dir);
		const pending = r.publisher.tick();
		switchOff(r.dir);
		await r.publisher.tick();
		answer(hostSample());
		await pending;
		expect([existsSync(join(r.dir, ".capacity.json")), existsSync(join(r.dir, ".work-order.json"))]).toEqual([false, false]);
	}) },
	{ name: "each failing step logs once and again only after it worked", run: ({ publisher: m }) => inHome(async (home) => {
		let broken = false;
		const r = rig(m, home, { works: () => { if (broken) throw new Error("store closed"); return []; } });
		switchOn(r.dir);
		await r.publisher.tick();
		const order = () => { r.publisher.publishOrder(); return r.logs.length; };
		broken = true;
		const orderLogs = [order(), order()];
		broken = false;
		orderLogs.push(order());
		broken = true;
		orderLogs.push(order());
		broken = false;
		const history = join(r.dir, DURATIONS_FILE), blocker = join(r.dir, ".durations.tmp");
		const breakHistory = () => {
			writeFileSync(history, `${JSON.stringify({ pad: "x".repeat(1000) })}\n`.repeat(300));
			mkdirSync(join(blocker, "x"), { recursive: true });
		};
		breakHistory();
		const historyLogs = [(await tickAfter(r), r.logs.length), (await tickAfter(r), r.logs.length)];
		rmSync(blocker, { recursive: true });
		historyLogs.push((await tickAfter(r), r.logs.length));
		breakHistory();
		historyLogs.push((await tickAfter(r), r.logs.length));
		rmSync(blocker, { recursive: true });
		const capacity = join(r.dir, ".capacity.json");
		const breakOff = () => {
			rmSync(capacity, { force: true });
			mkdirSync(join(capacity, "x"), { recursive: true });
			switchOff(r.dir);
		};
		breakOff();
		const offLogs = [(await r.publisher.tick(), r.logs.length), (await r.publisher.tick(), r.logs.length)];
		rmSync(capacity, { recursive: true });
		await r.publisher.tick();
		writeVoiceSetting(heavySwitchFile(r.dir), true);
		await tickAfter(r);
		breakOff();
		offLogs.push((await r.publisher.tick(), r.logs.length));
		expect([orderLogs, historyLogs, offLogs]).toEqual([[2, 2, 2, 3], [4, 4, 4, 5], [6, 6, 8]]);
	}) },
	{ name: "open works come from every conversation and leave finished works out", run: ({ publisher: m }) => inHome(async (home) => {
		const store = new Store(join(home, "works"));
		try {
			const statuses = { main: ["running", "completed", "waiting_input"], other: ["failed", "submitted", "cancelled", "unknown", "waiting"] };
			for (const [conv, list] of Object.entries(statuses)) {
				store.createConversation(conv, conv);
				for (const status of list) {
					const { work } = store.createWork({ ownerConv: conv, title: status, goal: "g", cwd: "/w", sessionPath: `/s/${status}.jsonl`, requestKey: status, sourceSessionPath: "/s/main.jsonl", payload: {} });
					(store as unknown as { db: Database }).db.query("UPDATE work_items SET status = ? WHERE id = ?").run(status, work.id);
				}
			}
			expect(m.openWorks(store).map((item) => item.title).sort()).toEqual(["running", "submitted", "unknown", "waiting", "waiting_input"]);
		} finally {
			store.close();
		}
	}) },
	{ name: "not on macOS the publisher never starts and says so once", run: ({ publisher: m }) => inHome(async (home) => {
		const r = rig(m, home, { platform: "linux" });
		switchOn(r.dir);
		r.publisher.start();
		await r.publisher.refresh();
		r.publisher.publishOrder();
		expect([r.calls, r.intervals, r.logs.length, existsSync(join(r.dir, ".capacity.json")), existsSync(join(r.dir, ".work-order.json"))]).toEqual([0, [], 1, false, false]);
	}) },
	{ name: "a line is logged only when the total or the reason changes", run: ({ publisher: m }) => inHome(async (home) => {
		const r = rig(m, home);
		switchOn(r.dir);
		const counts = [];
		for (const sample of [{}, {}, {}, { diskFreeBytes: 27 * G }, { diskFreeBytes: 27 * G }, { pressureLevel: 2 }, {}]) {
			r.sample = sample;
			await tickAfter(r);
			counts.push(r.logs.length);
		}
		expect(counts).toEqual([1, 1, 1, 2, 2, 3, 4]);
	}) },
	{ name: "turning the switch off removes both files at once; on again starts fresh", run: ({ publisher: m }) => inHome(async (home) => {
		const r = rig(m, home);
		switchOn(r.dir);
		r.snapshot = snap([holder(1), holder(2)], [wait(3)]);
		r.publisher.start();
		await r.publisher.tick();
		for (let i = 0; i < 4; i++) await tickAfter(r);
		const files = () => [".capacity.json", ".work-order.json"].map((name) => existsSync(join(r.dir, name)));
		expect([readCapacity(r.dir, r.clock).total, ...files()]).toEqual([3, true, true]);
		switchOff(r.dir);
		await r.publisher.refresh();
		expect([r.calls, ...files()]).toEqual([5, false, false]);
		writeFileSync(join(r.dir, ".capacity.json"), "{}");
		await r.publisher.refresh();
		expect(files()).toEqual([true, false]);
		writeVoiceSetting(heavySwitchFile(r.dir), true);
		await r.publisher.refresh();
		expect([r.calls, readCapacity(r.dir, r.clock).total, ...files()]).toEqual([6, 2, true, true]);
	}) },
	{ name: "the work order maps live waiters to their work, a sub-task to its root work", run: ({ publisher: m }) => {
		const created = (minute: number) => iso(NOW - minute * 60_000);
		const snapshot = snap([holder(15, "test", undefined, { session: "top.jsonl" })], [
			wait(11, "test", { session: "top.jsonl" }), wait(12, "mutation", { session: "child.jsonl", root: "root-id" }),
			wait(13, "test", { session: "other.jsonl" }), wait(14, "test", { session: "top.jsonl", startedAt: null }),
		]);
		const works = [
			{ id: "w1", sessionPath: "/s/top.jsonl", createdAt: created(30) },
			{ id: "w2", sessionPath: "/s/root.jsonl", createdAt: created(90) },
			{ id: "w3", sessionPath: "/s/bad.jsonl", createdAt: "yesterday" },
		];
		const order = m.workOrder(snapshot, { works, priorities: new Map([["w2", 0]]), sessionId: (path) => path === "/s/root.jsonl" ? "root-id" : null });
		expect([...order]).toEqual([
			[11, { startedAt: NOW - 11_000, createdAt: NOW - 30 * 60_000, priority: null }],
			[12, { startedAt: NOW - 12_000, createdAt: NOW - 90 * 60_000, priority: 0 }],
		]);
		const bad = m.workOrder(snap([], [wait(16, "test", { session: "bad.jsonl" })]), { works, priorities: new Map(), sessionId: () => null });
		expect([...bad]).toEqual([[16, { startedAt: NOW - 16_000, createdAt: null, priority: null }]]);
	} },
	{ name: "the cards are told after every sample, failed or not, after a new order and once when the switch goes off", run: ({ publisher: m }) => inHome(async (home) => {
		const seen: string[] = [];
		const r = rig(m, home, { published: () => seen.push(`${readCapacity(r.dir, r.clock).source}:${[...readWorkOrder(r.dir).values()].map((entry) => entry.priority)}`) });
		switchOn(r.dir);
		r.works = [{ id: "w1", sessionPath: join(home, "top.jsonl"), createdAt: iso(NOW - 60_000) }];
		r.snapshot = snap([], [wait(11, "test", { session: "top.jsonl" })]);
		await r.publisher.tick();
		expect(seen.at(-1)).toBe("published:");
		seen.length = 0;
		await tickAfter(r);
		expect(seen).toEqual(["published:"]);
		r.priorities = new Map([["w1", 0]]);
		r.publisher.publishOrder();
		r.publisher.publishOrder();
		expect(seen).toEqual(["published:", "published:0"]);
		r.sample = new Error("no vm_stat");
		await tickAfter(r, STALE_MS + 1);
		expect(seen.slice(2)).toEqual(["default:0"]);
		r.snapshot = snap();
		switchOff(r.dir);
		await r.publisher.tick();
		await r.publisher.tick();
		expect(seen.slice(3)).toEqual(["default:"]);
	}) },
	{ name: "with the switch off the cards are still told on every tick while a command holds or waits, so a passed end goes away", run: ({ publisher: m }) => inHome(async (home) => {
		let told = 0;
		const r = rig(m, home, { published: () => { told++; } });
		switchOn(r.dir);
		switchOff(r.dir);
		await r.publisher.tick();
		told = 0;
		await r.publisher.tick();
		const idle = told;
		r.snapshot = snap([holder(21)]);
		await r.publisher.tick();
		const held = told - idle;
		r.snapshot = snap([], [wait(22)]);
		await r.publisher.tick();
		expect([idle, held, told - idle - held, r.calls]).toEqual([0, 1, 1, 0]);
	}) },
	{ name: "the cards are told that the file went stale while a sample hangs", run: ({ publisher: m }) => inHome(async (home) => {
		const seen: string[] = [];
		let calls = 0;
		const r = rig(m, home, {
			sample: () => ++calls === 1 ? Promise.resolve(hostSample()) : new Promise<CapacitySample>(() => {}),
			published: () => seen.push(readCapacity(r.dir, r.clock).source),
		});
		switchOn(r.dir);
		await r.publisher.tick();
		r.clock += SAMPLE_MS;
		void r.publisher.tick();
		seen.length = 0;
		r.clock += STALE_MS;
		void r.publisher.tick();
		expect([calls, seen]).toEqual([2, ["default"]]);
	}) },
	{ name: "the work order file is written on a change of waiters or priorities, only while on", run: ({ publisher: m }) => inHome(async (home) => {
		const r = rig(m, home);
		switchOn(r.dir);
		r.works = [{ id: "w1", sessionPath: join(home, "top.jsonl"), createdAt: iso(NOW - 60_000) }];
		r.snapshot = snap([], [wait(11, "test", { session: "top.jsonl" })]);
		r.publisher.start();
		await r.publisher.tick();
		const file = join(r.dir, ".work-order.json");
		expect([...readWorkOrder(r.dir)]).toEqual([[11, { startedAt: NOW - 11_000, createdAt: NOW - 60_000, priority: null }]]);
		rmSync(file);
		r.publisher.publishOrder();
		expect(existsSync(file)).toBe(false);
		r.priorities = new Map([["w1", 0]]);
		r.publisher.publishOrder();
		expect(readWorkOrder(r.dir).get(11)?.priority).toBe(0);
		r.snapshot = snap();
		r.publisher.publishOrder();
		expect(readWorkOrder(r.dir).size).toBe(0);
		switchOff(r.dir);
		r.snapshot = snap([], [wait(11, "test", { session: "top.jsonl" })]);
		r.publisher.publishOrder();
		expect(readWorkOrder(r.dir).size).toBe(0);
	}) },
];

/** Imports the module the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	publisher: await import(`${src}/heavy-capacity-publisher.ts`), slots: await import(`${src}/heavy-slots.ts`),
});
