import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../../src/store.ts";
import { SCHEDULE_LIMIT, ScheduledRunStoreError, type OccurrenceRecord, type OccurrenceSource, type ScheduledRunInput, type ScheduledWorkStart } from "../../src/schedule/run-types.ts";

const dirs: string[] = [];
const stores = new Set<Store>();
afterEach(() => {
	for (const store of stores) store.close();
	stores.clear();
	for (const dir of dirs.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
		expect(existsSync(dir)).toBe(false);
	}
});
function tempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "zgw-sched-store-"));
	dirs.push(dir);
	return dir;
}
function open(dir = tempDir()): Store {
	const store = new Store(dir);
	stores.add(store);
	return store;
}
function close(store: Store): void {
	store.close();
	stores.delete(store);
}

const T0 = "2026-12-17T00:00:00.000Z";
const DUE1 = "2026-12-17T00:00:00.000Z";
const DUE2 = "2026-12-18T00:00:00.000Z";
const DUE3 = "2026-12-19T00:00:00.000Z";
const input: ScheduledRunInput = {
	name: "Morning check", rule: { kind: "daily", time: "09:00" }, contentKind: "script", content: "echo hello\n",
	cwd: "/work/repo", scriptTimeoutS: 60, workLimitMin: 120, enabled: true, createdBy: "web",
};
const workStart = (instructions: string): ScheduledWorkStart => ({
	title: "Scheduled: Morning check", goal: "Run the scheduled instruction", cwd: "/work/repo", instructions, sessionDir: "/sessions",
});
const claim = (store: Store, scheduleId: string, dueAt: string, slot = "a") =>
	store.claimScheduledOccurrence({ scheduleId, dueAt, source: "timer", slot, now: dueAt });
function completeWork(store: Store, workId: string): void {
	store.recordWorkUpdate(workId, { sourceKey: `report:${workId}`, kind: "completed", commandSeq: 1, summary: "Done", details: {} }, "entry:done");
}

test("create, list, update, claim, start a work, and a repeated claim finds the same occurrence", () => {
	const store = open();
	const created = store.createScheduledRun(input, T0);
	expect(created).toMatchObject({ ...input, revision: 1, createdAt: T0, updatedAt: T0 });
	expect(created.contentDigest).toBe(createHash("sha256").update(input.content).digest("hex"));
	expect(store.listScheduledRuns()).toEqual([created]);

	const updated = store.updateScheduledRun(created.id, 1, { content: "echo changed\n", enabled: false }, "2026-12-17T00:05:00.000Z");
	expect(updated).toMatchObject({ revision: 2, content: "echo changed\n", enabled: false, updatedAt: "2026-12-17T00:05:00.000Z", createdAt: T0 });
	expect(updated.contentDigest).toBe(createHash("sha256").update("echo changed\n").digest("hex"));
	expect(store.getScheduledRun(created.id)).toEqual(updated);

	const first = claim(store, created.id, DUE1, "slot-a");
	expect(first.kind).toBe("claimed");
	expect(first.occurrence).toMatchObject({ state: "running", source: "timer", ownerSlot: "slot-a", scriptTimeoutS: 60, workLimitMin: 120, recordedAt: DUE1, workId: null });

	const startedAt = "2026-12-17T00:00:03.000Z";
	const finished = store.finishScheduledOccurrence({ scheduleId: created.id, dueAt: DUE1 }, { kind: "started", work: workStart("script output: 3 new items") }, startedAt);
	expect(finished).toMatchObject({ state: "started", startedAt, finishedAt: null });
	const workId = finished?.workId ?? "";
	const work = store.getWork(workId);
	const requestKey = `schedule:${created.id}@${DUE1}`;
	expect(work).toMatchObject({ ownerConv: "main", title: "Scheduled: Morning check", cwd: "/work/repo", status: "submitted", thinkingLevel: null,
		sessionPath: join("/sessions", `zgw-work-${createHash("sha256").update(requestKey).digest("hex")}.jsonl`) });
	const commands = store["listWorkCommands"](workId);
	expect(commands).toHaveLength(1);
	expect(commands[0]).toMatchObject({ kind: "start", requestKey, sourceSessionPath: "/internal/schedule" });
	expect(JSON.stringify(commands[0]?.payload)).toContain("script output: 3 new items");

	const again = claim(store, created.id, DUE1, "slot-b");
	expect(again.kind).toBe("exists");
	expect(again.occurrence.workId).toBe(workId);
	expect(store.listWorks("main")).toHaveLength(1);
	expect(store.lastStartedOccurrence(created.id)?.dueAt).toBe(DUE1);
});

test("the 51st schedule is refused with schedule_limit", () => {
	const store = open();
	for (let i = 0; i < SCHEDULE_LIMIT; i++) store.createScheduledRun({ ...input, name: `run ${i}` }, T0);
	expect(() => store.createScheduledRun(input, T0)).toThrow(new ScheduledRunStoreError("schedule_limit"));
	expect(store.listScheduledRuns()).toHaveLength(SCHEDULE_LIMIT);
});

test("an old revision is refused with revision_conflict and an unknown id with schedule_not_found", () => {
	const store = open();
	const run = store.createScheduledRun(input, T0);
	store.updateScheduledRun(run.id, 1, { name: "Renamed" }, T0);
	expect(() => store.updateScheduledRun(run.id, 1, { name: "Stale" }, T0)).toThrow(new ScheduledRunStoreError("revision_conflict", run.id));
	expect(store.getScheduledRun(run.id)).toMatchObject({ name: "Renamed", revision: 2 });
	expect(() => store.updateScheduledRun("missing", 1, { name: "x" }, T0)).toThrow(new ScheduledRunStoreError("schedule_not_found", "missing"));
	expect(() => claim(store, "missing", DUE1)).toThrow(new ScheduledRunStoreError("schedule_not_found", "missing"));
	expect(store.getScheduledRun("missing")).toBeNull();
});

test("turning a once schedule off keeps its revision, so an edit made from that revision still applies", () => {
	const store = open();
	const run = store.createScheduledRun({ ...input, rule: { kind: "once", date: "2026-12-18", time: "09:00" } }, T0);
	const later = "2026-12-18T00:00:30.000Z";
	expect(store.turnOffScheduledRun(run.id, later)).toBe(true);
	expect(store.getScheduledRun(run.id)).toEqual({ ...run, enabled: false, updatedAt: later });
	expect(store.turnOffScheduledRun(run.id, "2026-12-18T00:01:00.000Z")).toBe(false);
	expect(store.getScheduledRun(run.id)?.updatedAt).toBe(later);
	expect(store.updateScheduledRun(run.id, run.revision, { name: "Renamed" }, later)).toMatchObject({ revision: run.revision + 1, enabled: false });
	expect(store.turnOffScheduledRun("missing", later)).toBe(false);
});

test("a running earlier occurrence makes the next claim an overlap without a work id", () => {
	const store = open();
	const run = store.createScheduledRun(input, T0);
	expect(claim(store, run.id, DUE1).kind).toBe("claimed");
	const next = claim(store, run.id, DUE2);
	expect(next).toMatchObject({ kind: "overlap", blockingWorkId: null, firstForWork: false });
	expect(next.occurrence).toMatchObject({ state: "skipped_overlap", dueAt: DUE2, finishedAt: DUE2 });
});

test("an unfinished started work blocks later occurrences; only the first skip it causes is marked first", () => {
	const store = open();
	const run = store.createScheduledRun(input, T0);
	claim(store, run.id, DUE1);
	const workId = store.finishScheduledOccurrence({ scheduleId: run.id, dueAt: DUE1 }, { kind: "started", work: workStart("do it") }, DUE1)?.workId ?? "";
	const second = claim(store, run.id, DUE2);
	expect(second).toMatchObject({ kind: "overlap", blockingWorkId: workId, firstForWork: true });
	expect(second.occurrence.reason).toBe(`blocked_by:${workId}`);
	expect(claim(store, run.id, DUE3)).toMatchObject({ kind: "overlap", blockingWorkId: workId, firstForWork: false });
	completeWork(store, workId);
	expect(claim(store, run.id, "2026-12-20T00:00:00.000Z").kind).toBe("claimed");
});

test("finish changes only a running occurrence", () => {
	const store = open();
	const run = store.createScheduledRun(input, T0);
	const key = { scheduleId: run.id, dueAt: DUE1 };
	expect(store.finishScheduledOccurrence(key, { kind: "skipped_empty" }, DUE1)).toBeNull();
	claim(store, run.id, DUE1);
	expect(store.finishScheduledOccurrence(key, { kind: "skipped_empty" }, "2026-12-17T00:00:01.000Z"))
		.toMatchObject({ state: "skipped_empty", finishedAt: "2026-12-17T00:00:01.000Z", workId: null });
	expect(store.finishScheduledOccurrence(key, { kind: "started", work: workStart("late") }, DUE1)).toBeNull();
	expect(store.finishScheduledOccurrence(key, { kind: "failed", reason: "script_exit:1" }, DUE1)).toBeNull();
	expect(store.recentScheduledOccurrences(run.id, 5)).toEqual([expect.objectContaining({ state: "skipped_empty", reason: null })]);
	expect(store.listWorks("main")).toEqual([]);
});

test("a failed occurrence keeps its reason and failure detail without secret values", () => {
	const store = open();
	const run = store.createScheduledRun(input, T0);
	claim(store, run.id, DUE1);
	const detail = { stderrHead: "permission denied", stderrFindings: [{ kind: "token", count: 2 }] };
	expect(store.finishScheduledOccurrence({ scheduleId: run.id, dueAt: DUE1 }, { kind: "failed", reason: "script_exit:2", detail }, DUE1))
		.toMatchObject({ state: "failed", reason: "script_exit:2", detail, finishedAt: DUE1 });
	expect(store.recordScheduledOccurrence({ scheduleId: run.id, dueAt: DUE2, source: "timer", state: "failed", reason: "secret_found", detail: { findings: [{ kind: "token", count: 1 }] }, now: DUE2 })).toBe(true);
	expect(store.recentScheduledOccurrences(run.id, 1)[0]).toMatchObject({ dueAt: DUE2, state: "failed", detail: { findings: [{ kind: "token", count: 1 }] } });
});

test("record refuses a second row for the same occurrence and the cursor reads timer rows only", () => {
	const store = open();
	const run = store.createScheduledRun(input, T0);
	expect(store.lastRecordedDue(run.id)).toBeNull();
	expect(store.recordScheduledOccurrence({ scheduleId: run.id, dueAt: DUE1, source: "timer", state: "missed", reason: null, now: DUE2 })).toBe(true);
	expect(store.recordScheduledOccurrence({ scheduleId: run.id, dueAt: DUE1, source: "timer", state: "failed", reason: "x", now: DUE2 })).toBe(false);
	expect(store.recentScheduledOccurrences(run.id, 5)).toEqual([expect.objectContaining({ state: "missed", finishedAt: DUE2 })]);
	store.claimScheduledOccurrence({ scheduleId: run.id, dueAt: DUE3, source: "manual", slot: "a", now: DUE3 });
	expect(store.lastRecordedDue(run.id)).toBe(DUE1);
	expect(claim(store, run.id, DUE2).kind).toBe("overlap");
	expect(store.lastRecordedDue(run.id)).toBe(DUE2);
});

test("an occurrence that breaks a CHECK throws and is never reported as claimed or recorded", () => {
	const store = open();
	const run = store.createScheduledRun(input, T0);
	const source = "cron" as string as OccurrenceSource;
	expect(() => store.claimScheduledOccurrence({ scheduleId: run.id, dueAt: DUE1, source, slot: "a", now: DUE1 })).toThrow();
	const state = "done" as string as OccurrenceRecord["state"];
	expect(() => store.recordScheduledOccurrence({ scheduleId: run.id, dueAt: DUE2, source: "timer", state, reason: null, now: DUE2 })).toThrow();
	expect(store.recentScheduledOccurrences(run.id, 5)).toEqual([]);
	expect(claim(store, run.id, DUE1).kind).toBe("claimed");
});

test("recent occurrences come newest first and stop at the limit", () => {
	const store = open();
	const run = store.createScheduledRun(input, T0);
	for (const due of [DUE1, DUE2, DUE3]) store.recordScheduledOccurrence({ scheduleId: run.id, dueAt: due, source: "timer", state: "missed", reason: null, now: due });
	expect(store.recentScheduledOccurrences(run.id, 2).map((o) => o.dueAt)).toEqual([DUE3, DUE2]);
});

test("stale running rows, open started works and a cancel sent once", () => {
	const store = open();
	const run = store.createScheduledRun(input, T0);
	claim(store, run.id, DUE1);
	expect(store.staleRunningOccurrences(DUE1).map((o) => o.dueAt)).toEqual([]);
	expect(store.staleRunningOccurrences(DUE2).map((o) => o.dueAt)).toEqual([DUE1]);
	const key = { scheduleId: run.id, dueAt: DUE1 };
	const workId = store.finishScheduledOccurrence(key, { kind: "started", work: workStart("go") }, DUE1)?.workId ?? "";
	expect(store.staleRunningOccurrences(DUE3)).toEqual([]);
	expect(store.openStartedOccurrences().map((o) => o.workId)).toEqual([workId]);
	expect(store.markScheduledCancelSent(key, DUE2)).toBe(true);
	expect(store.markScheduledCancelSent(key, DUE3)).toBe(false);
	expect(store.recentScheduledOccurrences(run.id, 1)[0]?.workCancelSentAt).toBe(DUE2);
	expect(store.openStartedOccurrences()).toEqual([]);
});

test("deleting a schedule keeps open occurrences until their work ends, then the purge removes them", () => {
	const store = open();
	const run = store.createScheduledRun(input, T0);
	const scripted = store.createScheduledRun({ ...input, name: "Scripted" }, T0);
	const other = store.createScheduledRun({ ...input, name: "Other" }, T0);
	claim(store, run.id, DUE1);
	const workId = store.finishScheduledOccurrence({ scheduleId: run.id, dueAt: DUE1 }, { kind: "started", work: workStart("go") }, DUE1)?.workId ?? "";
	store.recordScheduledOccurrence({ scheduleId: run.id, dueAt: "2026-12-16T00:00:00.000Z", source: "timer", state: "missed", reason: null, now: DUE1 });
	expect(claim(store, run.id, DUE2).kind).toBe("overlap");
	claim(store, scripted.id, DUE1);
	store.recordScheduledOccurrence({ scheduleId: other.id, dueAt: DUE1, source: "timer", state: "missed", reason: null, now: DUE1 });

	expect(store.deleteScheduledRun(run.id)).toBe(true);
	expect(store.deleteScheduledRun(run.id)).toBe(false);
	expect(store.deleteScheduledRun(scripted.id)).toBe(true);
	expect(store.getScheduledRun(run.id)).toBeNull();
	expect(store.recentScheduledOccurrences(run.id, 10).map((o) => o.state)).toEqual(["started"]);
	expect(store.recentScheduledOccurrences(scripted.id, 10).map((o) => o.state)).toEqual(["running"]);
	expect(store.getWork(workId)?.status).toBe("submitted");

	expect(store.purgeOrphanOccurrences()).toBe(0);
	completeWork(store, workId);
	store.finishScheduledOccurrence({ scheduleId: scripted.id, dueAt: DUE1 }, { kind: "failed", reason: "interrupted" }, DUE3);
	expect(store.purgeOrphanOccurrences()).toBe(2);
	expect(store.recentScheduledOccurrences(run.id, 10)).toEqual([]);
	expect(store.recentScheduledOccurrences(scripted.id, 10)).toEqual([]);
	expect(store.recentScheduledOccurrences(other.id, 10)).toHaveLength(1);
});

test("two Store objects on one database file claim the same occurrence exactly once", () => {
	const dir = tempDir();
	const a = open(dir);
	const b = open(dir);
	const run = a.createScheduledRun(input, T0);
	const results = [claim(a, run.id, DUE1, "slot-a"), claim(b, run.id, DUE1, "slot-b")];
	expect(results.map((r) => r.kind)).toEqual(["claimed", "exists"]);
	expect(results[1]?.occurrence.ownerSlot).toBe("slot-a");
	expect(b.finishScheduledOccurrence({ scheduleId: run.id, dueAt: DUE1 }, { kind: "started", work: workStart("once") }, DUE1)?.state).toBe("started");
	expect(a.finishScheduledOccurrence({ scheduleId: run.id, dueAt: DUE1 }, { kind: "started", work: workStart("once") }, DUE1)).toBeNull();
	expect(a.listWorks("main")).toHaveLength(1);
});

test("closing and reopening keeps schedules and occurrences, and an older database gains the tables", () => {
	const dir = tempDir();
	const first = open(dir);
	first.setSetting("model", "keep-model");
	const run = first.createScheduledRun(input, T0);
	claim(first, run.id, DUE1);
	close(first);
	const reopened = open(dir);
	expect(reopened.getScheduledRun(run.id)).toEqual(run);
	expect(reopened.recentScheduledOccurrences(run.id, 5)).toEqual([expect.objectContaining({ dueAt: DUE1, state: "running" })]);
	close(reopened);

	const db = new Database(join(dir, "gateway.sqlite"));
	db.exec("DROP TABLE scheduled_runs; DROP TABLE scheduled_run_occurrences;");
	db.close();
	const upgraded = open(dir);
	expect(upgraded.listScheduledRuns()).toEqual([]);
	expect(upgraded.getSetting("model")).toBe("keep-model");
});
