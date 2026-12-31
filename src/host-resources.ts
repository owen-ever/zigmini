import { addLines } from "./engine-memory.ts";
import { busyShare, type CpuTimes, SAMPLE_MS, STALE_MS } from "./heavy-capacity.ts";
import { isWindows } from "./runtime/platform.ts";
import type { HostSample } from "./runtime/resource-sample.ts";

/**
 * Improvement 953: what the computer of this gateway and its engines use. This is the one place that measures the computer: it reads
 * it every SAMPLE_MS, also with the heavy slots off, and the heavy slots take their total from the same sample. The app shows these
 * values in its list of gateways, and what will pick a computer for a task later reads the same ones.
 */
export const RESOURCES_PATH = "/api/resources";

export interface Amount {
	readonly usedBytes: number;
	readonly totalBytes: number;
}

/** What could not be read is null, never 0 and never an older value. */
export interface ResourceUse {
	readonly at: string | null;
	/** The share of all cores in use since the read before, from 0 to 1. */
	readonly cpu: { readonly share: number; readonly cores: number } | null;
	readonly memory: Amount | null;
	/** The disk with the gateway's home. */
	readonly disk: Amount | null;
	/** What all drives of the computer took in since the read before. No screen shows it. */
	readonly diskWrites: { readonly bytesPerSecond: number } | null;
	/** The memory of this gateway's engines, which is part of the memory above. */
	readonly engine: { readonly usedBytes: number } | null;
}

export const NOTHING: ResourceUse = { at: null, cpu: null, memory: null, disk: null, diskWrites: null, engine: null };

interface Counters {
	readonly at: number;
	readonly cpu: CpuTimes;
	readonly writtenBytes: number | null;
}

/** The bytes per second between two reads. A drive that was taken out takes its count along: then the sum falls and says nothing. */
function writeRate(before: Counters | null, now: Counters): number | null {
	if (before === null || before.writtenBytes === null || now.writtenBytes === null) return null;
	const bytes = now.writtenBytes - before.writtenBytes, ms = now.at - before.at;
	return bytes < 0 || ms <= 0 ? null : Math.round(bytes / ms * 1000);
}

export interface HostResourcesDeps {
	readonly host: () => Promise<HostSample>;
	readonly engineBytes: () => Promise<number | null>;
	readonly now: () => number;
	readonly log: (line: string) => void;
	readonly platform: string;
	readonly every?: (tick: () => void, ms: number) => () => void;
}

function unrefInterval(tick: () => void, ms: number): () => void {
	const timer = setInterval(tick, ms);
	timer.unref();
	return () => clearInterval(timer);
}

export class HostResources {
	private stopTimer: (() => void) | null = null;
	private host: Promise<HostSample> | null = null;
	private reading: Promise<void> | null = null;
	private before: Counters | null = null;
	private use = NOTHING;
	private usedAt = -Infinity;
	private readonly listeners = new Set<() => void>();
	private readonly failing = new Set<string>();

	constructor(private readonly deps: HostResourcesDeps) {}

	/** Done when the first read is; at once on a system that is not measured. */
	async start(): Promise<void> {
		if (this.stopTimer) return;
		if (this.deps.platform !== "darwin" && !isWindows(this.deps.platform)) {
			this.deps.log(`resources: this computer is not measured on ${this.deps.platform}`);
			return;
		}
		this.stopTimer = (this.deps.every ?? unrefInterval)(() => void this.tick().then(() => { for (const listener of this.listeners) listener(); }), SAMPLE_MS);
		await this.tick();
	}

	stop(): void {
		this.stopTimer?.();
		this.stopTimer = null;
	}

	/** Calls `listener` after every read but the first; the answer ends that. */
	onSample(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => { this.listeners.delete(listener); };
	}

	/** The newest sample of the computer, or the one on its way. It rejects as that read did. */
	sample(): Promise<HostSample> {
		return this.host ?? Promise.reject(new Error("this computer is not measured"));
	}

	/** What all drives have written since the computer started, as the last read says. */
	writtenBytes(): number | null {
		return this.before?.writtenBytes ?? null;
	}

	/** One read; a call while one runs joins it. It never rejects. */
	tick(): Promise<void> {
		return this.reading ??= this.read().finally(() => { this.reading = null; });
	}

	/**
	 * Right after a start this waits for the first read. That one ends also when the computer or the engine does not answer: its commands and
	 * the question to the bridge have limits of their own. A computer that slept has old values until the next read, and they are not given.
	 */
	async view(): Promise<ResourceUse> {
		if (this.usedAt === -Infinity) await this.reading;
		return this.deps.now() - this.usedAt > STALE_MS ? NOTHING : this.use;
	}

	private async read(): Promise<void> {
		this.host = this.deps.host();
		const [host, engineBytes] = await Promise.all([this.known("computer", this.host), this.known("engine", this.deps.engineBytes())]);
		if (host) this.note("disk writes", host.diskWrittenBytes === null ? "no drive tells" : null);
		const at = this.deps.now();
		const counters = host && { at, cpu: host.cpu, writtenBytes: host.diskWrittenBytes };
		const share = counters && busyShare(this.before?.cpu ?? null, counters.cpu);
		const bytesPerSecond = counters && writeRate(this.before, counters);
		this.use = {
			at: new Date(at).toISOString(),
			cpu: host === null || share === null ? null : { share: Math.round(share * 1000) / 1000, cores: host.logicalCores },
			memory: host && { usedBytes: host.memBytes - host.availableBytes, totalBytes: host.memBytes },
			disk: host && { usedBytes: host.diskTotalBytes - host.diskFreeBytes, totalBytes: host.diskTotalBytes },
			diskWrites: bytesPerSecond === null ? null : { bytesPerSecond },
			engine: engineBytes === null ? null : { usedBytes: engineBytes },
		};
		this.usedAt = at;
		if (counters) this.before = counters;
	}

	private async known<T>(what: string, value: Promise<T>): Promise<T | null> {
		try {
			const known = await value;
			this.note(what, null);
			return known;
		} catch (error) {
			this.note(what, error instanceof Error ? error.message : String(error));
			return null;
		}
	}

	/** One line in the log until `what` can be read again. */
	private note(what: string, problem: string | null): void {
		if (problem === null) {
			this.failing.delete(what);
		} else if (!this.failing.has(what)) {
			this.failing.add(what);
			this.deps.log(`resources: ${what} not read: ${problem}`);
		}
	}
}

export const DISK_WRITES_FILE = "disk-writes.jsonl";

export interface DiskWriteDeps {
	readonly file: string;
	readonly writtenBytes: () => number | null;
	readonly now: () => number;
	readonly log: (line: string) => void;
}

/**
 * Bug 962: keeps when the drives of this computer took in much. A line has its time and the megabytes since the line before, and nothing
 * else. It is written as often as the engine's memory, about 16 KB a day.
 */
export class DiskWriteRecord {
	private before: number | null = null;

	constructor(private readonly deps: DiskWriteDeps) {}

	/** The first call only remembers where the count begins. An unknown count, and one that fell, begin anew and leave a gap in the record. */
	note(): void {
		const { file, now, log } = this.deps;
		const before = this.before, bytes = this.deps.writtenBytes();
		this.before = bytes;
		if (before === null || bytes === null || bytes < before) return;
		try {
			addLines(file, [{ at: new Date(now()).toISOString(), writtenMb: Math.round((bytes - before) / 1024 ** 2) }]);
		} catch (error) {
			log(`disk writes: ${String(error)}`);
		}
	}
}
