import { strictEqual } from "node:assert/strict";
import { appendFileSync, closeSync, mkdtempSync, openSync, readSync, renameSync, rmSync, truncateSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ActivityModule from "../../src/engine/session-activity.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 645 mutation guards: which session lines are a work's activity, and the read from the end of the session file.
export interface Modules {
	readonly activity: typeof ActivityModule;
}

const T0 = Date.parse("2026-12-21T00:00:00.000Z");
const line = (at: number, entry: Record<string, unknown>) => `${JSON.stringify({ ...entry, id: "e", parentId: null, timestamp: new Date(at).toISOString() })}\n`;
const message = (at: number, text = "") => line(at, { type: "message", message: { role: "toolResult", content: text } });
const custom = (at: number, customType: string, data: unknown = {}) => line(at, { type: "custom", customType, data });
const notice = (at: number) => custom(at, "session-lifecycle", { state: "waiting_human" });

function inDir(run: (path: string) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-session-activity-"));
	try {
		run(join(dir, "s.jsonl"));
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/** Overwrites the start of the file in place, so a read that goes back there finds something else. */
function overwrite(path: string, text: string): void {
	const fd = openSync(path, "r+");
	try {
		writeSync(fd, text, 0);
	} finally {
		closeSync(fd);
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "turn lines, work reports, engine run starts and arrived commands are activity; every other line, known or new, is not", run: (m) => inDir((path) => {
		const active = [message(T0 + 1), custom(T0 + 1, "zgw.work_report"), custom(T0 + 1, "engine-turn-start"),
			custom(T0 + 1, "rpc_client_message_admission", { state: "queued" }), custom(T0 + 1, "rpc_client_message_admission", { state: "running" })];
		const idle = [notice(T0 + 1), custom(T0 + 1, "rpc_client_message_admission", { state: "completed" }), custom(T0 + 1, "rpc_client_message_admission", null),
			...["senpi-memory.reflection-launched", "pi-rules.scan", "senpi-memory.session-binding", "session-hold", "work-custody", "interrupted-run", "a-later-engine-kind"].map((kind) => custom(T0 + 1, kind)),
			line(T0 + 1, { type: "custom_message", customType: "senpi-task.usage", content: "" }), line(T0 + 1, { type: "custom_message", customType: "engine-turn-start", content: "" }),
			line(T0 + 1, { type: "compaction" }), line(T0 + 1, { type: "model_change" }),
			'{"type":"message","timestamp":"not a time"}\n', '{"type":"message"}\n', "null\n", "[]\n"];
		for (const [lines, at] of [[active, T0 + 1], [idle, T0]] as const) for (const text of lines) {
			writeFileSync(path, message(T0) + text);
			strictEqual(new m.activity.SessionActivityReader().lastActivityAt(path), at, text);
		}
	}) },
	{ name: "a read goes back over long housekeeping and long lines to the newest activity, also when it is the first line", run: (m) => inDir((path) => {
		const housekeeping = Array.from({ length: 3_000 }, (_, i) => notice(T0 + 10 + i)).join("");
		writeFileSync(path, message(T0) + message(T0 + 1, "가".repeat(120_000)) + housekeeping);
		strictEqual(new m.activity.SessionActivityReader().lastActivityAt(path), T0 + 1);
		writeFileSync(path, message(T0, "가".repeat(120_000)) + housekeeping);
		strictEqual(new m.activity.SessionActivityReader().lastActivityAt(path), T0);
		writeFileSync(path, housekeeping);
		strictEqual(new m.activity.SessionActivityReader().lastActivityAt(path), null);
	}) },
	{ name: "a judgement reads a large file only near its end, a grown one only its new lines, and an unchanged one not at all", run: (m) => inDir((path) => {
		let bytes = 0;
		const read = ((fd: number, buffer: Buffer, offset: number, length: number, position: number) => {
			bytes += length;
			return readSync(fd, buffer, offset, length, position);
		}) as typeof readSync;
		const reader = new m.activity.SessionActivityReader(undefined, read);
		const added = notice(T0 + 2);
		writeFileSync(path, notice(T0).repeat(20_000) + message(T0 + 1) + notice(T0 + 2));
		for (const [grow, limit] of [["", 64 * 1024], ["", 0], [added, added.length]] as const) {
			bytes = 0;
			appendFileSync(path, grow);
			strictEqual(reader.lastActivityAt(path), T0 + 1);
			strictEqual(bytes, limit);
		}
	}) },
	{ name: "a first read stops at its byte limit", run: (m) => inDir((path) => {
		const last = message(T0);
		const housekeeping = notice(T0 + 1).repeat(50);
		writeFileSync(path, notice(T0) + last + housekeeping);
		strictEqual(new m.activity.SessionActivityReader(last.length + housekeeping.length).lastActivityAt(path), T0);
		strictEqual(new m.activity.SessionActivityReader(last.length + housekeeping.length - 1).lastActivityAt(path), null);
	}) },
	{ name: "a grown file is read only from its earlier end, and an unchanged one not at all", run: (m) => inDir((path) => {
		const reader = new m.activity.SessionActivityReader();
		writeFileSync(path, message(T0) + notice(T0 + 1));
		utimesSync(path, 1_000, 1_000);
		strictEqual(reader.lastActivityAt(path), T0);
		// The same length with another time: only a read of the old part would see it.
		overwrite(path, message(T0 + 500));
		utimesSync(path, 1_000, 1_000);
		strictEqual(reader.lastActivityAt(path), T0);
		appendFileSync(path, notice(T0 + 2));
		strictEqual(reader.lastActivityAt(path), T0);
		appendFileSync(path, message(T0 + 3) + notice(T0 + 4));
		strictEqual(reader.lastActivityAt(path), T0 + 3);
		strictEqual(new m.activity.SessionActivityReader().lastActivityAt(path), T0 + 3);
	}) },
	{ name: "a line seen half written counts once it is whole", run: (m) => inDir((path) => {
		const reader = new m.activity.SessionActivityReader();
		const next = message(T0 + 5, "text");
		writeFileSync(path, message(T0) + next.slice(0, 40));
		strictEqual(reader.lastActivityAt(path), T0);
		appendFileSync(path, next.slice(40, 60));
		strictEqual(reader.lastActivityAt(path), T0);
		appendFileSync(path, next.slice(60));
		strictEqual(reader.lastActivityAt(path), T0 + 5);
	}) },
	{ name: "a rewritten, replaced or shortened file is read again, and a missing one has no activity", run: (m) => inDir((path) => {
		const reader = new m.activity.SessionActivityReader();
		strictEqual(reader.lastActivityAt(path), null);
		writeFileSync(path, message(T0 + 9) + notice(T0 + 10));
		utimesSync(path, 1_000, 1_000);
		strictEqual(reader.lastActivityAt(path), T0 + 9);
		overwrite(path, message(T0 + 8));
		utimesSync(path, 2_000, 2_000);
		strictEqual(reader.lastActivityAt(path), T0 + 8);
		writeFileSync(`${path}.new`, message(T0 + 7) + notice(T0 + 10).repeat(3));
		renameSync(`${path}.new`, path);
		strictEqual(reader.lastActivityAt(path), T0 + 7);
		truncateSync(path, message(T0).length);
		overwrite(path, message(T0 + 6));
		strictEqual(reader.lastActivityAt(path), T0 + 6);
		rmSync(path);
		strictEqual(reader.lastActivityAt(path), null);
	}) },
];

const FILE = "src/engine/session-activity.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: FILE, anchor: "function timedEntry(line: string)" },
	{ file: FILE, anchor: "function activityAt(line: string)" },
	{ file: FILE, anchor: "function newestActivity(read: typeof readSync" },
	{ file: FILE, anchor: "\tlastActivityAt(path: string): number | null {" },
];

/** Imports the module the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({ activity: await import(join(src, "engine/session-activity.ts")) });
