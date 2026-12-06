import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

type Module = typeof import("../../src/heavy-slots.ts");
const FILE = "src/heavy-slots.ts";
const START = "2026-12-03T00:00:00.000Z";
const INFO = { v: 1, kind: "test", command: "bun test", startedAt: START, session: "work.jsonl" };
const fields = { command: INFO.command, startedAt: START, session: INFO.session, root: null };
const legacy = { command: null, startedAt: null, session: null, root: null };

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	"function commandStart", "export function slotInfo", "function readInfo", "export function slotOwner",
	"function byStart", "export function readHeavySlots", "export class HeavySlotWatch", "export function readSessionHeader",
	"function sessionName",
].map((anchor) => ({ file: FILE, anchor }));

function withDir(run: (dir: string) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-heavy-reader-"));
	try { run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

function header(dir: string, name: string, line: string): string {
	const path = join(dir, name);
	writeFileSync(path, `${line}\n{"type":"model_change","id":"m1"}\n`);
	return path;
}

function held(dir: string, name: string, pid: number, info?: unknown): void {
	const path = join(dir, name);
	mkdirSync(path);
	writeFileSync(join(path, "pid"), `${pid}\n`);
	if (info !== undefined) writeFileSync(join(path, "info.json"), JSON.stringify(info));
}

export const GUARDS: readonly Guard<Module>[] = [
	{ name: "formats the display command after env options and assignments", run: ({ slotInfo }) => {
		const now = new Date(START);
		deepStrictEqual(slotInfo("test", ["env", "-i", "-u", "TOKEN", "--", "A=secret", "bun", "/var/qa-base/a", "/var/qa-base/b"],
			{ HOME: "/var/qa-base", PI_SESSION_FILE: "/run/sessions/work.jsonl" }, now),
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
			{ pid: 11, kind: "android", slots: ["android-1", "total-1"], ...legacy },
			{ pid: 12, kind: "test", slots: ["test-1", "total-2"], ...fields },
			{ pid: 9, kind: "omo-check", slots: ["omo-check-2"], ...fields, startedAt: "2026-12-04T00:00:00.000Z" },
		], waiting: [] });
		deepStrictEqual(readdirSync(dir).sort(), names);
		deepStrictEqual(readHeavySlots(join(dir, "missing")), { holders: [], waiting: [] });
	}) },
	{ name: "bug 520: a slot folder left without its pid and a private folder of a release are not holders", run: ({ readHeavySlots }) => withDir((dir) => {
		held(dir, "test-1", 12, INFO);
		held(dir, "total-1", 12, INFO);
		mkdirSync(join(dir, "total-2"));
		writeFileSync(join(dir, "total-2", "info.json"), JSON.stringify({ ...INFO, kind: "mutation" }));
		held(dir, ".gone-test-2-13", 13, INFO);
		deepStrictEqual(readHeavySlots(dir, () => true), { holders: [{ pid: 12, kind: "test", slots: ["test-1", "total-1"], ...fields }], waiting: [] });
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
			holders: [{ pid: 12, kind: "test", slots: ["test-1", "total-1"], command: "bun test", startedAt: START, session: "child.jsonl", root: "root-id" }],
			waiting: [{ pid: 13, kind: "android", command: "bun test", startedAt: START, session: "child.jsonl", root: "root-id" }],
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
			holders: occupied ? [{ pid: 50, kind: "test", slots: ["test-1"], ...fields }] : [], waiting: [],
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
			deepStrictEqual(watch.snapshot(), { holders: [], waiting: [] });
		} finally { watch.stop(); }
	} },
];

export const load = async (_src: string, root: string): Promise<Module> => import(join(root, FILE));
