import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { BridgeStatus, EngineLink } from "./omo/generations.ts";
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

/** Reads every engine this gateway is linked to: one, or two while an update hands the sessions over. */
export async function readEngines(reads: EngineReads, answerMs: number = ANSWER_MS): Promise<EngineUse[]> {
	return Promise.all(reads.engines().map(async (engine) => {
		const [bridge, loaded] = await Promise.all([reads.bridge(engine.url), loadedSessions(engine, answerMs)]);
		const running = bridge?.omo === "running" ? bridge : null;
		const pid = running?.omoPid ?? null;
		return {
			engine: omoRuntime(engine.info).install, pid, startedAt: running?.omoStartedAt ?? null,
			heapBytes: loaded?.[0]?.main_heap_bytes || null,
			footprintBytes: pid === null ? null : reads.reader()?.use(pid)?.bytes ?? null,
			sessions: loaded?.length ?? null,
		};
	}));
}

export const ENGINE_MEMORY_FILE = "engine-memory.jsonl";
/** Memory grew over hours and fell within minutes, so five minutes show both. A line is about 140 bytes, a day about 40 KB. */
export const SAMPLE_MS = 5 * 60_000;
export const MAX_BYTES = 512 * 1024;
/** Seven days of one engine. The engine of bug 949 passed 4 GB after 21 hours. */
export const KEEP_LINES = 7 * 288;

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
		const lines = uses.map(({ engine, pid, startedAt, heapBytes, footprintBytes, sessions }) => `${JSON.stringify({
			at: new Date(now).toISOString(), engine, pid, upSeconds: startedAt === null ? null : Math.round((now - startedAt) / 1000),
			heapMb: megabytes(heapBytes), footprintMb: megabytes(footprintBytes), sessions, works,
		})}\n`);
		mkdirSync(dirname(deps.file), { recursive: true });
		appendFileSync(deps.file, lines.join(""));
		capLines(deps.file, `${deps.file}.tmp`, MAX_BYTES, (all) => all.slice(-KEEP_LINES));
	} catch (error) {
		deps.log(`engine memory: ${String(error)}`);
	}
}
