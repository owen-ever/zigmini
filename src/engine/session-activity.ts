import { closeSync, fstatSync, openSync, readSync, statSync } from "node:fs";
import { TAIL_READ_BYTES } from "../omo/session-entries.ts";

/**
 * Bug 645: when a work last did something, from its session file. The file's modification time does not tell: the engine writes to
 * a stopped work's session by itself. In 199 work sessions (2026-12-21) the modification time was over ten minutes later than the
 * last activity in 196, and 38 kinds of line were written that late, among them:
 * - bookkeeping of a session that is opened again, held or closed: `pi-rules.scan`, `senpi-memory.session-binding`, `session-hold`,
 *   `session-lifecycle`, `work-custody`, `interrupted-run`, `repository-identity`, `permission_mode`;
 * - the repeated `session-lifecycle` line of an unchanged state (senpi lifecycle-ledger.js keeps its `since`);
 * - memory runs over the idle session (`senpi-memory.reflection-*`) and a compaction of a stopped session (`compaction`).
 * So the lines that are activity are named here, and any other line, also a kind a later engine adds, is not.
 *
 * Activity is what a turn is made of, or what starts one:
 * - `message`: a command or user input, a model reply, a tool result. Every turn writes them, whatever else it does;
 * - `zgw.work_report`: the work's own report;
 * - `engine-turn-start`: the engine starts a run by itself (a monitor, a background command or a child task woke the work);
 * - `rpc_client_message_admission` `queued` or `running`: a new command arrived. `completed` is not: the engine also writes it for
 *   an old command when it opens the session again (senpi client-admissions.js).
 * A `custom_message` is not: a notice can be added while nothing runs, and one that wakes the work comes with `engine-turn-start`.
 */
const ACTIVITY_ENTRIES: ReadonlySet<unknown> = new Set(["zgw.work_report", "engine-turn-start"]);
const ADMISSION_ENTRY = "rpc_client_message_admission";
const ADMISSION_RECEIVED: ReadonlySet<unknown> = new Set(["queued", "running"]);

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A whole session line as its entry and time (ms); null for a part of a line and for a line without a time. */
function timedEntry(line: string): { readonly entry: Record<string, unknown>; readonly at: number } | null {
	let entry: unknown;
	try {
		entry = JSON.parse(line);
	} catch {
		return null;
	}
	if (!record(entry) || typeof entry.timestamp !== "string") return null;
	const at = Date.parse(entry.timestamp);
	return Number.isFinite(at) ? { entry, at } : null;
}

/** The time (ms) of a session line that is activity; null for any other line and for a part of a line. */
function activityAt(line: string): number | null {
	const timed = timedEntry(line);
	if (!timed) return null;
	const { entry, at } = timed;
	const active = entry.type === "message" || (entry.type === "custom" && (ACTIVITY_ENTRIES.has(entry.customType) ||
		(entry.customType === ADMISSION_ENTRY && record(entry.data) && ADMISSION_RECEIVED.has(entry.data.state))));
	return active ? at : null;
}

/**
 * Bugs 669, 670: the time (ms) of a session line that is a model reply, a step of the work's own run that outlives a reconnect and a
 * gateway restart. An aborted reply is not one: the engine writes it when it cuts a run, also the stuck run a broken card is about.
 */
export function modelReplyAt(line: string): number | null {
	const timed = timedEntry(line);
	if (!timed) return null;
	const { entry, at } = timed;
	return entry.type === "message" && record(entry.message) && entry.message.role === "assistant" && entry.message.stopReason !== "aborted" ? at : null;
}

/** The last activity was at most 594 KB before the end in those 199 sessions, 20 KB in the median one. */
const FIRST_READ_BYTES = 64 * 1024;
const NEWLINE = 10;

/** The newest line that counts ([lineAt]) between two offsets, read from the end back, and the offset after the last whole line. */
function newestActivity(read: typeof readSync, fd: number, floor: number, size: number, lineAt: (line: string) => number | null): { readonly at: number | null; readonly end: number } {
	let end: number | null = null;
	let rest: Buffer = Buffer.alloc(0);
	for (let start = size, bytes = FIRST_READ_BYTES; start > floor; bytes *= 2) {
		const from = Math.max(floor, start - bytes);
		const chunk = Buffer.alloc(start - from);
		read(fd, chunk, 0, chunk.length, from);
		rest = Buffer.concat([chunk, rest]);
		start = from;
		for (;;) {
			const newline = rest.lastIndexOf(NEWLINE);
			if (newline === -1 && start > floor) break;
			if (newline !== -1) end ??= start + newline + 1;
			const at = lineAt(rest.toString("utf8", newline + 1));
			if (at !== null) return { at, end: end ?? floor };
			if (newline === -1) break;
			rest = rest.subarray(0, newline);
		}
	}
	return { at: null, end: end ?? floor };
}

interface FileRead { readonly ino: number; readonly size: number; readonly mtimeMs: number; readonly end: number; readonly at: number | null }

/**
 * Reads the last activity of session files, which can be tens of MB, for the work watcher's repeated judgements: an unchanged file
 * costs one stat, a grown one only its new lines, and a first read goes back from the end to the newest activity, at most
 * `limitBytes`. It reads the file, not the engine's `get_entries` (src/omo/session-entries.ts): a judgement is synchronous and must
 * also work while the engine does not have the session open.
 */
export class SessionActivityReader {
	private readonly files = new Map<string, FileRead>();

	constructor(private readonly limitBytes: number = TAIL_READ_BYTES, private readonly read: typeof readSync = readSync,
		private readonly lineAt: (line: string) => number | null = activityAt) {}

	/** Bugs 669, 670: a reader of the newest model reply (modelReplyAt) instead of the newest activity. */
	static modelReplies(): SessionActivityReader {
		return new SessionActivityReader(TAIL_READ_BYTES, readSync, modelReplyAt);
	}

	/** When the session last had a line this reader counts (ms), activity by default; null when the file cannot be read or shows none. */
	lastActivityAt(path: string): number | null {
		try {
			const known = this.files.get(path);
			const now = statSync(path);
			if (known && known.ino === now.ino && known.size === now.size && known.mtimeMs === now.mtimeMs) return known.at;
			const fd = openSync(path, "r");
			try {
				const { ino, size, mtimeMs } = fstatSync(fd);
				const grown = known && known.ino === ino && size > known.size ? known : null;
				const newest = newestActivity(this.read, fd, Math.max(grown?.end ?? 0, size - this.limitBytes), size, this.lineAt);
				const at = newest.at ?? grown?.at ?? null;
				this.files.set(path, { ino, size, mtimeMs, end: newest.end, at });
				return at;
			} finally {
				closeSync(fd);
			}
		} catch {
			return null;
		}
	}
}
