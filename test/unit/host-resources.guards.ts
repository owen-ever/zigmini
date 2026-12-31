import { deepStrictEqual, rejects, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type * as PublisherModule from "../../src/heavy-capacity-publisher.ts";
import { CAPACITY_FILE, type CapacityFile } from "../../src/heavy-capacity.ts";
import type * as ResourcesModule from "../../src/host-resources.ts";
import type { HostSample } from "../../src/runtime/resource-sample.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { inHome, snap } from "./heavy-capacity-publisher.guards.ts";

// Improvement 953: the one place that measures the computer, and the record of its disk writes. The computer, the engine, the clock and the
// timer are given here.

export interface Modules {
	readonly resources: typeof ResourcesModule;
	readonly publisher: typeof PublisherModule;
}

const GIB = 1024 ** 3;
const NOW = Date.parse("2026-12-31T01:00:00.000Z");
const EVERY = 15_000;
const HOST: HostSample = {
	logicalCores: 10, cpu: { idleMs: 1_000, totalMs: 2_000 }, memBytes: 24 * GIB, pressureLevel: 1, availableBytes: 8 * GIB, swapUsedBytes: 0,
	diskFreeBytes: 400, diskTotalBytes: 1_000, diskWrittenBytes: 5_000,
};
/** A quarter of the CPU time after HOST was in use, and 2,000 bytes were written in each of the 15 seconds. */
const LATER: HostSample = { ...HOST, cpu: { idleMs: 1_750, totalMs: 3_000 }, diskWrittenBytes: 35_000 };
const FULL = {
	at: "2026-12-31T01:00:15.000Z", cpu: { share: 0.25, cores: 10 }, memory: { usedBytes: 16 * GIB, totalBytes: 24 * GIB }, disk: { usedBytes: 600, totalBytes: 1_000 },
	diskWrites: { bytesPerSecond: 2_000 }, engine: { usedBytes: 2 * GIB },
};
const NOTHING = { at: null, cpu: null, memory: null, disk: null, diskWrites: null, engine: null };

function rig({ resources: m }: Pick<Modules, "resources">, platform = "darwin") {
	const state = {
		now: NOW, reads: 0, intervals: [] as number[], stopped: 0, logs: [] as string[],
		host: (): Promise<HostSample> => Promise.resolve(HOST), engine: (): Promise<number | null> => Promise.resolve(2 * GIB),
	};
	let pulse = () => {};
	const watch = new m.HostResources({
		host: () => { state.reads += 1; return state.host(); }, engineBytes: () => state.engine(), now: () => state.now, log: (line) => state.logs.push(line), platform,
		every: (tick, ms) => { pulse = tick; state.intervals.push(ms); return () => { state.stopped += 1; }; },
	});
	return Object.assign(state, {
		watch, pulse: () => pulse(),
		start: () => watch.start(),
		next: (host: HostSample = LATER) => { state.now += EVERY; state.host = () => Promise.resolve(host); pulse(); return watch.tick(); },
	});
}
const failing = <T>(message: string) => (): Promise<T> => Promise.reject(new Error(message));

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the first read has no CPU and no writes, for they need two; the second has everything", run: async (m) => {
		const r = rig(m);
		deepStrictEqual(await r.watch.view(), NOTHING);
		await r.start();
		deepStrictEqual(await r.watch.view(), { ...FULL, at: "2026-12-31T01:00:00.000Z", cpu: null, diskWrites: null });
		await r.next();
		deepStrictEqual(await r.watch.view(), FULL);
		deepStrictEqual([r.reads, r.intervals, r.logs], [2, [EVERY], []]);
		await r.next({ ...LATER, cpu: { idleMs: 2_750, totalMs: 9_000 } });
		deepStrictEqual((await r.watch.view()).cpu, { share: 0.833, cores: 10 }, "five of six parts");
	} },
	{ name: "a value that cannot be read is null and takes no other value with it", run: async (m) => {
		const r = rig(m);
		await r.start();
		r.engine = () => Promise.resolve(null);
		await r.next();
		deepStrictEqual(await r.watch.view(), { ...FULL, engine: null }, "no engine runs");
		r.engine = failing("no engine");
		await r.next({ ...LATER, diskWrittenBytes: null });
		deepStrictEqual(await r.watch.view(), { ...FULL, at: "2026-12-31T01:00:30.000Z", cpu: null, diskWrites: null, engine: null }, "no time between two samples, no written bytes");
		r.engine = () => Promise.resolve(2 * GIB);
		r.host = failing("no vm_stat");
		r.now += EVERY;
		await r.watch.tick();
		deepStrictEqual(await r.watch.view(), { ...NOTHING, at: "2026-12-31T01:00:45.000Z", engine: FULL.engine }, "the computer cannot be read");
	} },
	{ name: "after a read that failed, the next one counts from the last good one", run: async (m) => {
		const r = rig(m);
		await r.start();
		r.host = failing("busy");
		r.now += EVERY;
		await r.watch.tick();
		await r.next();
		deepStrictEqual(await r.watch.view(), { ...FULL, at: "2026-12-31T01:00:30.000Z", diskWrites: { bytesPerSecond: 1_000 } });
	} },
	{ name: "written bytes that went down or came at once say nothing; none written is 0", run: async (m) => {
		const r = rig(m);
		await r.start();
		await r.next({ ...LATER, diskWrittenBytes: 4_999 });
		strictEqual((await r.watch.view()).diskWrites, null);
		await r.next({ ...LATER, diskWrittenBytes: 4_999 });
		deepStrictEqual((await r.watch.view()).diskWrites, { bytesPerSecond: 0 });
		r.host = () => Promise.resolve({ ...LATER, diskWrittenBytes: 9_000 });
		await r.watch.tick();
		strictEqual((await r.watch.view()).diskWrites, null);
		r.now += 1;
		r.host = () => Promise.resolve({ ...LATER, diskWrittenBytes: 9_003 });
		await r.watch.tick();
		deepStrictEqual((await r.watch.view()).diskWrites, { bytesPerSecond: 3_000 }, "a millisecond between two reads is time");
		await r.next({ ...LATER, diskWrittenBytes: null });
		await r.next();
		strictEqual((await r.watch.view()).diskWrites, null, "the first count after an unknown one");
	} },
	{ name: "values older than a minute are not given", run: async (m) => {
		const r = rig(m);
		await r.start();
		r.now += 60_000;
		deepStrictEqual((await r.watch.view()).memory, FULL.memory);
		r.now += 1;
		deepStrictEqual(await r.watch.view(), NOTHING);
	} },
	{ name: "a read under way is joined, and its sample is given to who asks", run: async (m) => {
		const r = rig(m);
		const { promise, resolve } = Promise.withResolvers<HostSample>();
		r.host = () => promise;
		const first = r.start();
		const asked = r.watch.sample();
		r.pulse();
		resolve(HOST);
		await first;
		deepStrictEqual([r.reads, await asked, await r.watch.sample()], [1, HOST, HOST]);
	} },
	{ name: "who listens hears of every read but the first until it stops", run: async (m) => {
		const r = rig(m);
		const heard: number[] = [];
		const stop = r.watch.onSample(() => heard.push(r.reads));
		await r.start();
		await r.next();
		await r.next();
		stop();
		await r.next();
		deepStrictEqual([heard, r.reads], [[2, 3], 4]);
	} },
	{ name: "an answer right after the start waits for the first read, and later ones do not wait", run: async (m) => {
		const r = rig(m);
		const { promise, resolve } = Promise.withResolvers<HostSample>();
		r.host = () => promise;
		const first = r.start();
		const answer = r.watch.view();
		resolve(HOST);
		deepStrictEqual((await answer).memory, FULL.memory);
		await first;
		r.host = () => new Promise(() => {});
		r.pulse();
		deepStrictEqual((await r.watch.view()).memory, FULL.memory);
	} },
	{ name: "an answer that waits for a first read comes also when that read fails", run: async (m) => {
		const r = rig(m);
		const { promise, reject } = Promise.withResolvers<HostSample>();
		r.host = () => promise;
		r.engine = failing("no bridge");
		const first = r.start();
		const answer = r.watch.view();
		reject(new Error("killed at its limit"));
		deepStrictEqual(await answer, { ...NOTHING, at: "2026-12-31T01:00:00.000Z" });
		await first;
	} },
	{ name: "a failure is logged once, and again after it worked in between", run: async (m) => {
		const r = rig(m);
		r.host = failing("no vm_stat");
		r.engine = failing("no bridge");
		await r.start();
		await rejects(r.watch.sample(), /no vm_stat/);
		await r.watch.tick();
		deepStrictEqual(r.logs, ["resources: computer not read: no vm_stat", "resources: engine not read: no bridge"]);
		r.engine = () => Promise.resolve(null);
		await r.next({ ...LATER, diskWrittenBytes: null });
		await r.next({ ...LATER, diskWrittenBytes: null });
		await r.next();
		await r.next({ ...LATER, diskWrittenBytes: null });
		deepStrictEqual(r.logs.slice(2), ["resources: disk writes not read: no drive tells", "resources: disk writes not read: no drive tells"]);
		r.engine = failing("no bridge");
		await r.next();
		deepStrictEqual(r.logs.slice(4), ["resources: engine not read: no bridge"]);
	} },
	{ name: "one start gives one clock, a stop ends it, and Windows is measured too", run: async (m) => {
		for (const platform of ["darwin", "win32"]) {
			const r = rig(m, platform);
			await r.start();
			r.watch.start();
			deepStrictEqual([r.intervals, r.stopped], [[EVERY], 0]);
			r.watch.stop();
			strictEqual(r.stopped, 1);
			r.watch.start();
			deepStrictEqual(r.intervals, [EVERY, EVERY]);
		}
	} },
	{ name: "a system that cannot be measured is not read, and says so once", run: async (m) => {
		const r = rig(m, "linux");
		await r.start();
		deepStrictEqual([r.reads, r.intervals, r.logs, await r.watch.view()], [0, [], ["resources: this computer is not measured on linux"], NOTHING]);
		await rejects(r.watch.sample(), /not measured/);
	} },
	{ name: "the heavy slots take their total from the same reads, so the computer is read once per interval", run: (m) => inHome(async (home) => {
		const dir = join(home, "heavy-slots");
		mkdirSync(dir);
		const r = rig(m);
		const publisher = new m.publisher.HeavyCapacityPublisher({
			dir, sample: () => r.watch.sample(), every: (tick) => r.watch.onSample(tick), snapshot: () => snap(), works: () => [], priorities: () => new Map(), now: () => r.now,
			log: (line) => r.logs.push(line), published: () => {}, platform: "darwin", pid: 1,
		});
		const firstRead = r.start();
		publisher.start();
		await firstRead;
		await publisher.tick();
		const freeGiB = () => (JSON.parse(readFileSync(join(dir, CAPACITY_FILE), "utf8")) as CapacityFile).sample.availableGiB;
		strictEqual(freeGiB(), 8);
		await r.next({ ...LATER, availableBytes: 5 * GIB });
		await publisher.tick();
		strictEqual(freeGiB(), 5);
		strictEqual(r.reads, 2);
		publisher.stop();
		await r.next({ ...LATER, availableBytes: 3 * GIB });
		deepStrictEqual([freeGiB(), r.reads, r.logs.filter((line) => line.includes("not"))], [5, 3, []]);
	}) },
	{ name: "the record of the writes has the time and the megabytes since the line before, and a gap where the count is not known", run: (m) => inHome(async (home) => {
		const MB = 1024 ** 2;
		const file = join(home, "logs", m.resources.DISK_WRITES_FILE);
		const r = rig(m);
		const record = new m.resources.DiskWriteRecord({ file, writtenBytes: () => r.watch.writtenBytes(), now: () => r.now, log: (line) => r.logs.push(line) });
		const lines = () => existsSync(file) ? readFileSync(file, "utf8") : "";
		const written = async (diskWrittenBytes: number | null) => { await r.next({ ...LATER, diskWrittenBytes }); record.note(); };
		record.note();
		await r.start();
		record.note();
		strictEqual(lines(), "", "the first count is where the record begins");
		await written(5_000 + 2.6 * MB);
		await written(5_000 + 2.6 * MB);
		const first = '{"at":"2026-12-31T01:00:15.000Z","writtenMb":3}\n{"at":"2026-12-31T01:00:30.000Z","writtenMb":0}\n';
		strictEqual(lines(), first);
		await written(null);
		await written(100 * MB);
		await written(40 * MB);
		strictEqual(lines(), first, "unknown, known again, a drive taken out");
		await written(41 * MB);
		await written(1_041 * MB);
		strictEqual(lines(), `${first}{"at":"2026-12-31T01:01:30.000Z","writtenMb":1}\n{"at":"2026-12-31T01:01:45.000Z","writtenMb":1000}\n`);
	}) },
	{ name: "a record that cannot be written is logged and stops nothing", run: ({ resources: m }) => inHome(async (home) => {
		writeFileSync(join(home, "logs"), "a file, not a folder");
		const logs: string[] = [];
		let bytes = 1;
		const record = new m.DiskWriteRecord({ file: join(home, "logs", "x.jsonl"), writtenBytes: () => bytes++, now: () => NOW, log: (line) => logs.push(line) });
		record.note();
		record.note();
		deepStrictEqual(logs.map((line) => line.startsWith("disk writes: ")), [true]);
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/host-resources.ts", anchor: "function writeRate(" },
	{ file: "src/host-resources.ts", anchor: "export class HostResources {" },
	{ file: "src/host-resources.ts", anchor: "export class DiskWriteRecord {" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string): Promise<Modules> => ({
	resources: await import(join(src, "host-resources.ts")) as Modules["resources"],
	publisher: await import(join(src, "heavy-capacity-publisher.ts")) as Modules["publisher"],
});
