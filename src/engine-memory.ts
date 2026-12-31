import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { BridgeStatus, EngineLink } from "./omo/generations.ts";
import { isWindows } from "./runtime/platform.ts";
import { capLines } from "./runtime/replace-file.ts";
import type { ProcessReader } from "./runtime/tree-use.ts";
import { omoRuntime } from "./version.ts";
import { answered } from "./work-recovery.ts";

/**
 * Bug 949: an engine that ran for a day held about 5 GB, of which its JavaScript heap was less than 1 GB, and nobody saw when the
 * two parted. So the gateway writes both down from the start of each engine. readEngines is the one place that reads them.
 *
 * The engine measures itself every 30 seconds but sends its footprint only above 4 GB, so the footprint comes from the kernel, which
 * also answers for an engine that is busy. The heap comes with its session list, which opens and attaches to nothing.
 */

/** What one engine process uses now. What could not be read is null, never an older value. */
export interface EngineUse {
	/** The engine folder, e.g. `0.0.5-beta`. */
	readonly engine: string | null;
	readonly pid: number | null;
	/** Milliseconds since 1970; null also from a bridge that does not send it yet. */
	readonly startedAt: number | null;
	/** The heap of the engine's main thread, as the engine estimates it. It comes with an open session, so without one it is null. */
	readonly heapBytes: number | null;
	/** On a Mac the physical footprint, on Windows the private memory ("Commit size"): what the engine measures itself by, too. */
	readonly footprintBytes: number | null;
	/** Sessions the engine has loaded. A parked session is listed too, but holds no memory there. */
	readonly sessions: number | null;
}

export interface EngineReads {
	readonly engines: () => readonly EngineLink[];
	/** What the bridge at this url says about its engine (src/omo/generations.ts bridgeStatus). */
	readonly bridge: (url: string) => Promise<BridgeStatus | null>;
	readonly reader: () => ProcessReader | null;
	readonly platform?: string;
}

/** An engine that takes longer to list its sessions is busy, and its heap and sessions stay unknown this time. */
export const ANSWER_MS = 5_000;

type SessionMemory = { readonly main_heap_bytes: number };

/** The memory the engine lists with each session it has loaded; null when it does not answer in time. */
async function loadedSessions(engine: EngineLink, answerMs: number): Promise<SessionMemory[] | null> {
	if (engine.info === null) return null;
	const answer = engine.ask<{ sessions: readonly { readonly memory?: SessionMemory }[] }>("list_sessions", { include_workers: true });
	const listed = await answered(answer, "list_sessions", answerMs).catch(() => null);
	return listed && listed.sessions.flatMap(({ memory }) => memory ?? []);
}

/**
 * The engine's own process. A bridge up to 4.0.1-beta, which runs on beside a new gateway during an update, names only the process it
 * started. On a Mac that is the engine; on Windows it is the launcher (bug 984), so the engine is not known there.
 */
function enginePid({ enginePid, omoPid }: BridgeStatus, platform: string = process.platform): number | null {
	if (enginePid !== undefined) return enginePid;
	return isWindows(platform) ? null : omoPid ?? null;
}

/** The process of one engine, as its bridge names it and the kernel measures it. */
async function engineProcess({ url }: EngineLink, reads: EngineReads): Promise<Pick<EngineUse, "pid" | "startedAt" | "footprintBytes"> & { readonly ended: boolean }> {
	const bridge = await reads.bridge(url);
	const running = bridge?.omo === "running" ? bridge : null;
	const pid = running && enginePid(running, reads.platform);
	return {
		ended: bridge?.omo === "exited", pid, startedAt: running?.omoStartedAt ?? null,
		footprintBytes: pid === null ? null : reads.reader()?.use(pid)?.bytes ?? null,
	};
}

/** Reads every engine this gateway is linked to: one, or two while an update hands the sessions over. */
export async function readEngines(reads: EngineReads, answerMs: number = ANSWER_MS): Promise<EngineUse[]> {
	return Promise.all(reads.engines().map(async (engine) => {
		const [{ pid, startedAt, footprintBytes }, loaded] = await Promise.all([engineProcess(engine, reads), loadedSessions(engine, answerMs)]);
		return {
			engine: omoRuntime(engine.info).install, pid, startedAt,
			heapBytes: loaded?.[0]?.main_heap_bytes || null,
			footprintBytes,
			sessions: loaded?.length ?? null,
		};
	}));
}

/**
 * The footprint of all engines together, without a question to an engine: cheap enough for every read of the computer. Null when none
 * runs, and when one of two cannot be read, because the other alone would be too little.
 */
export async function engineBytes(reads: EngineReads): Promise<number | null> {
	const engines = await Promise.all(reads.engines().map((engine) => engineProcess(engine, reads)));
	const sizes = engines.filter(({ ended }) => !ended).map(({ footprintBytes }) => footprintBytes);
	return sizes.length === 0 ? null : sizes.reduce((sum, bytes) => sum === null || bytes === null ? null : sum + bytes, 0);
}

export const ENGINE_MEMORY_FILE = "engine-memory.jsonl";
/** Memory grew over hours and fell within minutes, so five minutes show both. A line is about 140 bytes, a day about 40 KB. */
export const SAMPLE_MS = 5 * 60_000;
export const MAX_BYTES = 512 * 1024;
/** Seven days of one engine. The engine of bug 949 passed 4 GB after 21 hours. */
export const KEEP_LINES = 7 * 288;

/** Adds lines to a record and keeps its file under MAX_BYTES: this record, and that of the disk writes (src/host-resources.ts). */
export function addLines(file: string, lines: readonly object[]): void {
	mkdirSync(dirname(file), { recursive: true });
	appendFileSync(file, lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
	capLines(file, `${file}.tmp`, MAX_BYTES, (all) => all.slice(-KEEP_LINES));
}

export interface EngineMemoryDeps extends EngineReads {
	readonly file: string;
	/** How many works go on now. */
	readonly works: () => number;
	readonly now: () => number;
	readonly log: (line: string) => void;
}

const megabytes = (bytes: number | null) => bytes === null ? null : Math.round(bytes / 1024 ** 2);

/** Adds one line per engine: sizes and numbers, no names and no paths. Never rejects, so a full disk stops this record only. */
export async function recordEngineMemory(deps: EngineMemoryDeps): Promise<void> {
	try {
		const uses = await readEngines(deps);
		const now = deps.now();
		const works = deps.works();
		addLines(deps.file, uses.map(({ engine, pid, startedAt, heapBytes, footprintBytes, sessions }) => ({
			at: new Date(now).toISOString(), engine, pid, upSeconds: startedAt === null ? null : Math.round((now - startedAt) / 1000),
			heapMb: megabytes(heapBytes), footprintMb: megabytes(footprintBytes), sessions, works,
		})));
	} catch (error) {
		deps.log(`engine memory: ${String(error)}`);
	}
}
