import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as older from "../fixtures/heavy-slots-481993b38.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

type Module = typeof import("../../src/heavy-slots.ts");
const FILE = "src/heavy-slots.ts";
const START = "2026-12-03T00:00:00.000Z";
const INFO = { v: 1, kind: "test", command: "bun test", startedAt: START, session: "work.jsonl" };
const fields = { command: INFO.command, startedAt: START, session: INFO.session, root: null };
const legacy = { command: null, startedAt: null, session: null, root: null };
/** A holder whose kind slot has no run record (one started by an older copy of the tool). */
const noRun = { claimedAt: null, deadline: null, inputChangedAt: null };
const NOW = Date.parse("2026-12-03T01:00:00.000Z");
const RUN = { v: 1, limitMs: 5_400_000, deadline: "2026-12-03T01:30:00.000Z" };
const END = { ...INFO, endedAt: "2026-12-03T00:40:00.000Z", exitCode: 0, signal: null, timedOut: false, limitMs: 5_400_000 };

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	"const KINDS", "export const HEAVY_LIMIT_MS",
	"function commandStart", "export function slotInfo", "function infoOf", "function readInfo", "export function slotOwner",
	"function byStart", "export function readHeavySlots", "export class HeavySlotWatch", "export function readSessionHeader",
	"function sessionName", "export function slotRun", "function readRun", "function isoTime", "function isLimit", "export function endRecordName",
	"function endMemory", "export function readEndRecord", "export function holderDeadline", "export function heavyOwned", "function readInputChanged",
	"function exclusiveKind", "export function slotsInUse",
].map((anchor) => ({ file: FILE, anchor }));

const endName = (startedAt: string, pid: number) => `.end-${Date.parse(startedAt)}-${pid}.json`;

function withDir(run: (dir: string) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-heavy-reader-"));
	try { run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

function header(dir: string, name: string, line: string): string {
	const path = join(dir, name);
	writeFileSync(path, `${line}\n{"type":"model_change","id":"m1"}\n`);
	return path;
}

function held(dir: string, name: string, pid: number, info?: unknown, run?: unknown): void {
	const path = join(dir, name);
	mkdirSync(path);
	writeFileSync(join(path, "pid"), `${pid}\n`);
	if (info !== undefined) writeFileSync(join(path, "info.json"), JSON.stringify(info));
	if (run !== undefined) writeFileSync(join(path, "run.json"), typeof run === "string" ? run : JSON.stringify(run));
}

export const GUARDS: readonly Guard<Module>[] = [
	{ name: "formats the display command after env options and assignments", run: ({ slotInfo }) => {
		const now = new Date(START);
		deepStrictEqual(slotInfo("test", ["env", "-i", "-u", "TOKEN", "--", "A=secret", "bun", "/var/qa-base/a", "/var/qa-base/b"],
			{ HOME: "/var/qa-base", USERPROFILE: "/var/qa-base", PI_SESSION_FILE: "/run/sessions/work.jsonl" }, now),
		{ v: 1, kind: "test", command: "bun ~/a ~/b", startedAt: START, session: "work.jsonl" });
		strictEqual(slotInfo("test", ["VAR=secret", "bun", "-u", "keep"], { PI_SESSION_FILE: "" }, now).command, "bun -u keep");
		strictEqual(slotInfo("test", ["env", "bun"], {}, now).session, null);
		strictEqual(slotInfo("test", ["x".repeat(80)], {}, now).command, "x".repeat(80));
		strictEqual(slotInfo("test", ["x".repeat(81)], {}, now).command, `${"x".repeat(79)}…`);
	} },
	{ name: "groups only live recognized slots without changing the directory", run: ({ readHeavySlots }) => withDir((dir) => {
		held(dir, "test-1", 12, INFO);
		held(dir, "total-2", 12, { ...INFO, command: "not the kind record" });
		held(dir, "android-1", 11);
		held(dir, "total-1", 11);
		held(dir, "omo-check-2", 9, { ...INFO, kind: "omo-check", startedAt: "2026-12-04T00:00:00.000Z" });
		held(dir, "test-2", 7, INFO);
		held(dir, "unknown-1", 13);
		held(dir, ".claim-test-1-14", 14);
		held(dir, ".reap-total-2", 15);
		held(dir, "test-0", 0);
		const names = readdirSync(dir).sort();
		deepStrictEqual(readHeavySlots(dir, (pid) => pid !== 7), { holders: [
			{ pid: 11, kind: "android", slots: ["android-1", "total-1"], ...legacy, ...noRun },
			{ pid: 12, kind: "test", slots: ["test-1", "total-2"], ...fields, ...noRun },
			{ pid: 9, kind: "omo-check", slots: ["omo-check-2"], ...fields, startedAt: "2026-12-04T00:00:00.000Z", ...noRun },
		], waiting: [], ended: [] });
		deepStrictEqual(readdirSync(dir).sort(), names);
		deepStrictEqual(readHeavySlots(join(dir, "missing")), { holders: [], waiting: [], ended: [] });
	}) },
	{ name: "bug 520: a slot folder left without its pid and a private folder of a release are not holders", run: ({ readHeavySlots }) => withDir((dir) => {
		held(dir, "test-1", 12, INFO);
		held(dir, "total-1", 12, INFO);
		mkdirSync(join(dir, "total-2"));
		writeFileSync(join(dir, "total-2", "info.json"), JSON.stringify({ ...INFO, kind: "mutation" }));
		held(dir, ".gone-test-2-13", 13, INFO);
		deepStrictEqual(readHeavySlots(dir, () => true), { holders: [{ pid: 12, kind: "test", slots: ["test-1", "total-1"], ...fields, ...noRun }], waiting: [], ended: [] });
	}) },
	{ name: "reads wait records in time and PID order and falls back for legacy exclusive waiters", run: ({ readHeavySlots }) => withDir((dir) => {
		const marker = (name: string, value: unknown) => writeFileSync(join(dir, `.wait-${name}`), JSON.stringify(value));
		held(dir, "exclusive-wait", 23);
		marker("25.json", INFO);
		marker("9.json", INFO);
		marker("22.json", INFO);
		marker("26.tmp", INFO);
		const names = readdirSync(dir).sort();
		const alive = (pid: number) => pid !== 22;
		deepStrictEqual(readHeavySlots(dir, alive).waiting, [
			{ pid: 23, kind: "mutation", ...legacy }, { pid: 9, kind: "test", ...fields }, { pid: 25, kind: "test", ...fields },
		]);
		deepStrictEqual(readdirSync(dir).sort(), names);
		marker("23.json", { ...INFO, kind: "mutation" });
		deepStrictEqual(readHeavySlots(dir, alive).waiting.map(({ pid, command }) => [pid, command]), [[9, "bun test"], [23, "bun test"], [25, "bun test"]]);
	}) },
	{ name: "ignores malformed info as a whole and never uses total-slot metadata as a fallback", run: ({ readHeavySlots }) => withDir((dir) => {
		const variants = [null, [], { ...INFO, v: 2 }, { ...INFO, kind: "other" }, { ...INFO, kind: "android" }, { ...INFO, command: 9 },
			{ ...INFO, startedAt: "2026-12-03" }, { ...INFO, startedAt: "invalid" }, { ...INFO, startedAt: 42 }, { ...INFO, session: false },
			{ ...INFO, session: "path/work.jsonl" }, { ...INFO, extra: true }, { ...INFO, session: undefined, extra: true }];
		for (const [i, variant] of variants.entries()) {
			held(dir, `test-${i}`, i + 30, variant);
			held(dir, `total-${i}`, i + 30, INFO);
		}
		writeFileSync(join(dir, ".wait-101.json"), "{");
		const snapshot = readHeavySlots(dir, () => true);
		deepStrictEqual(snapshot.holders.map(({ command, startedAt, session, root }) => ({ command, startedAt, session, root })), variants.map(() => legacy));
		deepStrictEqual(snapshot.waiting, []);
	}) },
	{ name: "bug 558: reads the session id and the root of a spawned session from the first line only", run: ({ readSessionHeader }) => withDir((dir) => {
		const spawned = { type: "session", id: "child-id", spawnedBy: { parentSessionId: "parent-id", rootSessionId: "root-id", taskId: "st_1" } };
		deepStrictEqual(readSessionHeader(header(dir, "child.jsonl", JSON.stringify(spawned))), { id: "child-id", root: "root-id" });
		deepStrictEqual(readSessionHeader(header(dir, "top.jsonl", JSON.stringify({ type: "session", id: "top-id" }))), { id: "top-id", root: null });
		const none = { id: null, root: null };
		deepStrictEqual(readSessionHeader(header(dir, "other.jsonl", JSON.stringify({ ...spawned, type: "model_change" }))), none);
		deepStrictEqual(readSessionHeader(header(dir, "bad-root.jsonl", JSON.stringify({ ...spawned, spawnedBy: { rootSessionId: "a/b" } }))), { id: "child-id", root: null });
		deepStrictEqual(readSessionHeader(header(dir, "bad-id.jsonl", JSON.stringify({ ...spawned, id: "" }))), { id: null, root: "root-id" });
		deepStrictEqual(readSessionHeader(header(dir, "broken.jsonl", "{\"type\":\"session\"")), none);
		deepStrictEqual(readSessionHeader(join(dir, "missing.jsonl")), none);
	}) },
	{ name: "bug 558: records the root only for a spawned session and reads it back as the sixth key", run: ({ slotInfo, readHeavySlots }) => withDir((dir) => {
		const now = new Date(START);
		const child = header(dir, "child.jsonl", JSON.stringify({ type: "session", id: "child-id", spawnedBy: { rootSessionId: "root-id" } }));
		const top = header(dir, "top.jsonl", JSON.stringify({ type: "session", id: "top-id" }));
		const spawned = slotInfo("test", ["bun", "test"], { PI_SESSION_FILE: child }, now);
		deepStrictEqual(spawned, { v: 1, kind: "test", command: "bun test", startedAt: START, session: "child.jsonl", root: "root-id" });
		// A top-level session keeps the five-key record that older gateways read.
		deepStrictEqual(Object.keys(slotInfo("test", ["bun"], { PI_SESSION_FILE: top }, now)), ["v", "kind", "command", "startedAt", "session"]);
		strictEqual("root" in slotInfo("test", ["bun"], { PI_SESSION_FILE: join(dir, "gone.jsonl") }, now), false);
		const slots = join(dir, "slots");
		mkdirSync(slots);
		held(slots, "test-1", 12, spawned);
		held(slots, "total-1", 12, spawned);
		writeFileSync(join(slots, ".wait-13.json"), JSON.stringify({ ...spawned, kind: "android" }));
		deepStrictEqual(readHeavySlots(slots, () => true), {
			holders: [{ pid: 12, kind: "test", slots: ["test-1", "total-1"], command: "bun test", startedAt: START, session: "child.jsonl", root: "root-id", ...noRun }],
			waiting: [{ pid: 13, kind: "android", command: "bun test", startedAt: START, session: "child.jsonl", root: "root-id" }],
			ended: [],
		});
		// An invalid root, and a valid root beside a seventh key, make the whole record unreadable.
		const invalid = [...(["", "a/b", 7, null] as const).map((root) => ({ ...spawned, kind: "omo-check", root })), { ...spawned, kind: "omo-check", extra: true }];
		for (const [i, info] of invalid.entries()) held(slots, `omo-check-${i}`, 20 + i, info);
		deepStrictEqual(readHeavySlots(slots, () => true).holders.filter(({ kind }) => kind === "omo-check").map(({ command, root }) => ({ command, root })),
			invalid.map(() => ({ command: null, root: null })));
	}) },
	{ name: "notifies only when the snapshot changes across watcher starts", run: ({ HeavySlotWatch }) => {
		let changes = 0;
		let occupied = false;
		const watch = new HeavySlotWatch("/unused", () => changes++, 2_000, () => ({
			holders: occupied ? [{ pid: 50, kind: "test", slots: ["test-1"], ...fields, ...noRun }] : [], waiting: [], ended: [],
		}));
		const scan = () => { watch.start(); watch.stop(); };
		try {
			scan();
			strictEqual(changes, 0);
			occupied = true;
			scan();
			scan();
			strictEqual(changes, 1);
			strictEqual(watch.snapshot().holders[0]?.command, "bun test");
			occupied = false;
			scan();
			strictEqual(changes, 2);
			deepStrictEqual(watch.snapshot(), { holders: [], waiting: [], ended: [] });
		} finally { watch.stop(); }
	} },
	// Work 567c0b80: the run record of a slot and the end record of a run, read by the gateway work watcher.
	{ name: "writes the run record of a claim as the limit and the ISO deadline", run: ({ slotRun, endRecordName }) => {
		deepStrictEqual(slotRun(90_000, new Date(START)), { v: 1, limitMs: 90_000, deadline: "2026-12-03T00:01:30.000Z" });
		strictEqual(endRecordName(START, 42), endName(START, 42));
	} },
	{ name: "reads each holder's claim time and deadline from the run record of its kind slot only", run: ({ readHeavySlots }) => withDir((dir) => {
		// Bug 653: a 60-minute limit puts the claim 30 minutes after the start in info.json: the run waited for its slot.
		held(dir, "test-1", 12, INFO, { ...RUN, limitMs: 3_600_000 });
		held(dir, "total-1", 12, INFO, { ...RUN, deadline: "2026-12-03T09:00:00.000Z" });
		held(dir, "android-1", 11, { ...INFO, kind: "android" });
		held(dir, "total-2", 11, undefined, RUN);
		const invalid: unknown[] = [null, [], { ...RUN, v: 2 }, { ...RUN, limitMs: 0 }, { ...RUN, limitMs: -1 }, { ...RUN, limitMs: "5" },
			{ ...RUN, deadline: "2026-12-03" }, { ...RUN, deadline: 7 }, { ...RUN, extra: true }, { v: 1, limitMs: 5 }, "{"];
		for (const [i, run] of invalid.entries()) held(dir, `omo-check-${i + 1}`, 30 + i, { ...INFO, kind: "omo-check" }, run);
		const runs = Object.fromEntries(readHeavySlots(dir, () => true).holders.map(({ pid, startedAt, claimedAt, deadline }) => [pid, { startedAt, claimedAt, deadline }]));
		const unknown = { startedAt: START, claimedAt: null, deadline: null };
		deepStrictEqual(runs, { 11: unknown, 12: { startedAt: START, claimedAt: "2026-12-03T00:30:00.000Z", deadline: RUN.deadline },
			...Object.fromEntries(invalid.map((_, i) => [30 + i, unknown])) });
	}) },
	{ name: "holderDeadline uses the recorded deadline, else the start plus the kind limit, else nothing", run: ({ holderDeadline, HEAVY_LIMIT_MS, END_KEEP_MS }) => {
		strictEqual(END_KEEP_MS, 86_400_000);
		strictEqual(holderDeadline({ kind: "test", startedAt: START, deadline: RUN.deadline }), Date.parse(RUN.deadline));
		for (const kind of ["test", "android", "mutation", "omo-check"] as const) {
			ok(HEAVY_LIMIT_MS[kind] >= 60_000, kind);
			strictEqual(holderDeadline({ kind, startedAt: START, deadline: null }), Date.parse(START) + HEAVY_LIMIT_MS[kind], kind);
		}
		strictEqual(holderDeadline({ kind: null, startedAt: START, deadline: null }), null);
		strictEqual(holderDeadline({ kind: "test", startedAt: null, deadline: null }), null);
	} },
	{ name: "reads valid end records within the keep time in end order and nothing else", run: ({ readHeavySlots, END_KEEP_MS }) => withDir((dir) => {
		const write = (name: string, value: unknown) => writeFileSync(join(dir, name), typeof value === "string" ? value : JSON.stringify(value));
		const alarm = { ...END, root: "root-id", endedAt: "2026-12-03T00:20:00.000Z", exitCode: null, signal: "SIGALRM", timedOut: true };
		const edge = { ...END, endedAt: new Date(NOW - END_KEEP_MS).toISOString(), exitCode: 3 };
		write(endName(START, 21), END);
		write(endName(START, 22), alarm);
		write(endName(START, 23), edge);
		write(endName(START, 24), { ...END, endedAt: new Date(NOW - END_KEEP_MS - 1).toISOString() });
		const invalid: unknown[] = [{ ...END, v: 2 }, { ...END, kind: "total" }, { ...END, exitCode: "0" }, { ...END, exitCode: 1.5 }, { ...END, signal: 9 },
			{ ...END, signal: "" }, { ...END, timedOut: "no" }, { ...END, limitMs: 0 }, { ...END, endedAt: "2026-12-03" }, { ...END, extra: 1 },
			{ ...END, root: "a/b" }, { ...END, session: "a/b.jsonl" }, { ...END, startedAt: "2026-12-02T00:00:00.000Z" }, "{",
			Object.fromEntries(Object.entries(END).filter(([key]) => key !== "timedOut"))];
		for (const [i, value] of invalid.entries()) write(endName(START, 40 + i), value);
		write(`.end-${Date.parse(START)}-0.json`, END);
		write(`.end-${Date.parse(START)}-25.tmp`, END);
		const fields = (pid: number, record: Omit<typeof END, "exitCode" | "signal"> & { root?: string; exitCode: number | null; signal: string | null }) => ({
			pid, kind: record.kind, command: record.command, startedAt: record.startedAt, session: record.session, root: record.root ?? null,
			endedAt: record.endedAt, exitCode: record.exitCode, signal: record.signal, timedOut: record.timedOut, limitMs: record.limitMs,
		});
		deepStrictEqual(readHeavySlots(dir, () => false, NOW).ended, [fields(23, edge), fields(22, alarm), fields(21, END)]);
	}) },
	{ name: "991: an end record tells the memory a run was stopped for; a malformed one is no record, and an older gateway skips such a record and reads the others", run: ({ readHeavySlots, readEndRecord }) => withDir((dir) => {
		const memory = { bytes: 19_542_101_196, limitBytes: 19_327_352_832 }, stopped = { ...END, exitCode: null, memory };
		const write = (pid: number, value: unknown) => writeFileSync(join(dir, endName(START, pid)), JSON.stringify(value));
		write(21, END);
		write(22, stopped);
		const invalid = [null, 5, "x", [], {}, { bytes: 1 }, { ...memory, bytes: 0 }, { ...memory, limitBytes: "1" }, { ...memory, more: 1 }];
		for (const [i, value] of invalid.entries()) write(40 + i, { ...stopped, memory: value });
		deepStrictEqual(invalid.map((_, i) => readEndRecord(join(dir, endName(START, 40 + i)))), invalid.map(() => null));
		deepStrictEqual(readHeavySlots(dir, () => false, NOW).ended.map((end) => [end.pid, end.memory]), [[21, undefined], [22, memory]]);
		deepStrictEqual(older.readHeavySlots(dir, () => false, NOW).ended.map((end) => [end.pid, end.exitCode]), [[21, 0]]);
	}) },
	{ name: "heavyOwned matches by session file name, or by the root session id read only when needed", run: ({ heavyOwned }) => {
		const holder = { pid: 1, kind: "test" as const, slots: ["test-1"], ...fields, ...noRun };
		const wait = { pid: 2, kind: "android" as const, ...fields };
		const ended = { pid: 3, kind: "mutation" as const, ...fields, endedAt: END.endedAt, exitCode: 0, signal: null, timedOut: false, limitMs: 1 };
		const other = { session: "other.jsonl" };
		const snapshot = { holders: [holder, { ...holder, pid: 4, ...other }], waiting: [wait, { ...wait, pid: 5, ...other }], ended: [ended, { ...ended, pid: 6, ...other }] };
		const reads: string[] = [];
		const sessionId = (path: string) => { reads.push(path); return "root-id"; };
		deepStrictEqual(heavyOwned(snapshot, "/run/sessions/work.jsonl", sessionId), { holding: [holder], waiting: [wait], ended: [ended] });
		deepStrictEqual(reads, [], "the session file was read without a root to match");
		const rooted = { holders: [{ ...holder, session: "child.jsonl", root: "root-id" }], waiting: [{ ...wait, root: "elsewhere" }],
			ended: [{ ...ended, session: "x.jsonl", root: "root-id" }] };
		deepStrictEqual(heavyOwned(rooted, "/run/sessions/top.jsonl", sessionId), { holding: rooted.holders, waiting: [], ended: rooted.ended });
		deepStrictEqual(reads, ["/run/sessions/top.jsonl"], "the session id is read once and only when a root is present");
		deepStrictEqual(heavyOwned(rooted, "/run/sessions/top.jsonl", () => null), { holding: [], waiting: [], ended: [] });
	} },
	// Improvement 514 todo 7: builds take slots of their own kind, with a 60-minute default limit.
	{ name: "514: build slots are read like the other kinds and a build has a 60-minute limit", run: ({ readHeavySlots, isKind, HEAVY_LIMIT_MS }) => withDir((dir) => {
		held(dir, "build-1", 41, { ...INFO, kind: "build" });
		held(dir, "total-1", 41);
		deepStrictEqual(readHeavySlots(dir, () => true).holders.map(({ pid, kind, slots, command }) => ({ pid, kind, slots, command })),
			[{ pid: 41, kind: "build", slots: ["build-1", "total-1"], command: INFO.command }]);
		strictEqual(isKind("build"), true);
		strictEqual(HEAVY_LIMIT_MS.build, 3_600_000);
	}) },
	// Improvement 514 todo 8/9: the runner marks its kind slot when the input of its folder changed.
	{ name: "514 A: a holder carries the time from input-changed.json of its kind slot; a missing or malformed marker gives null", run: ({ readHeavySlots }) => withDir((dir) => {
		const at = "2026-12-03T00:20:00.000Z";
		const markers: unknown[] = [{ at }, { at: "2026-12-03" }, { at, extra: 1 }, "oops", undefined];
		for (const [i, marker] of markers.entries()) {
			held(dir, `test-${i + 1}`, 50 + i, INFO);
			held(dir, `total-${i + 1}`, 50 + i);
			if (marker !== undefined) writeFileSync(join(dir, `test-${i + 1}`, "input-changed.json"), typeof marker === "string" ? marker : JSON.stringify(marker));
		}
		writeFileSync(join(dir, "total-5", "input-changed.json"), JSON.stringify({ at }));
		deepStrictEqual(readHeavySlots(dir, () => true).holders.map(({ pid, inputChangedAt }) => [pid, inputChangedAt]),
			[[50, at], [51, null], [52, null], [53, null], [54, null]]);
	}) },
	{ name: "514: a pid holding total-1 and total-2 without a kind slot is an old exclusive mutation holder", run: ({ readHeavySlots }) => withDir((dir) => {
		held(dir, "total-1", 61);
		held(dir, "total-2", 61);
		held(dir, "total-3", 62);
		held(dir, "total-4", 62);
		held(dir, "test-1", 62, INFO);
		held(dir, "total-5", 63);
		deepStrictEqual(readHeavySlots(dir, () => true).holders.map(({ pid, kind }) => [pid, kind]).sort(), [[61, "mutation"], [62, "test"], [63, null]]);
	}) },
	{ name: "514 F4: slots in use count every total slot: an exclusive run of four is 4, an older one 2, a holder between its claims 1", run: (m) => withDir((dir) => {
		for (const name of ["total-1", "total-2", "total-3", "total-4", "mutation-1"]) held(dir, name, 71);
		strictEqual(m.slotsInUse(m.readHeavySlots(dir, () => true), 4), 4);
		// An exclusive run holds at least total-1 and total-2, also when only one slot is allowed: that is one of one, not two of one.
		strictEqual(m.slotsInUse(m.readHeavySlots(dir, () => true), 1), 1);
		for (const name of ["total-1", "total-2", "total-3", "total-4", "mutation-1"]) rmSync(join(dir, name), { recursive: true });
		for (const name of ["total-1", "total-2", "mutation-1"]) held(dir, name, 72);
		held(dir, "test-2", 73, INFO);
		held(dir, "total-3", 74);
		held(dir, "test-3", 74, INFO);
		strictEqual(m.slotsInUse(m.readHeavySlots(dir, () => true), 4), 4);
		// After the total shrank the runs beside each other still count.
		strictEqual(m.slotsInUse(m.readHeavySlots(dir, () => true), 1), 3);
	}) },
];

export const load = async (_src: string, root: string): Promise<Module> => import(join(root, FILE));
