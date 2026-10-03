import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import type { SttProvider } from "../../src/adapters/voice/stt.ts";
import { Hub } from "../../src/hub.ts";
import type { ConversationActivity } from "../../src/protocol.ts";
import { Store, type WorkReport } from "../../src/store.ts";
import { projectWorkStatus, RECENT_FINISHED_WORKS, type WorkStatusData, WorkStatusFeed } from "../../src/work-status.ts";

const dirs: string[] = [];
const stores: Store[] = [];
afterEach(() => {
	for (const store of stores.splice(0)) store.close();
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function open(): Store {
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-status-"));
	dirs.push(dir);
	const store = new Store(dir);
	stores.push(store);
	if (!store.getConversation("main")) store.createConversation("main", "main");
	return store;
}

let keys = 0;
function work(store: Store, title: string, conv = "main") {
	keys += 1;
	return store.createWork({
		ownerConv: conv, title, goal: `secret goal ${title}`, cwd: "/secret/cwd", sessionPath: `/secret/sessions/${keys}.jsonl`,
		requestKey: `status-${keys}`, sourceSessionPath: "/secret/sessions/main.jsonl", payload: { instructions: "private instructions" },
	});
}

function report(store: Store, created: ReturnType<typeof work>, kind: WorkReport["kind"]): void {
	keys += 1;
	store.recordWorkUpdate(created.work.id, { sourceKey: `r${keys}`, kind, commandSeq: created.command.seq, summary: kind, details: {} });
}

const idle = (): ConversationActivity => ({ main: false, works: 0, state: "idle", rev: 1 });

test("sessions and works map to display states, running first and finished last, with no private fields", () => {
	const store = open();
	store.createConversation("c2", "second");
	const running = work(store, "running work");
	report(store, running, "progress");
	const submitted = work(store, "submitted work", "c2");
	const asking = work(store, "asking work");
	report(store, asking, "question");
	const waiting = work(store, "waiting work");
	report(store, waiting, "waiting");
	const lost = work(store, "lost work");
	store.observeWork(lost.work.id, "unknown", "session_closed");
	const done = work(store, "done work");
	report(store, done, "completed");
	const broken = work(store, "broken work");
	report(store, broken, "failed");
	const stopped = work(store, "stopped work");
	report(store, stopped, "cancelled");
	const activity = {
		activity: (conv: string): ConversationActivity => conv === "main"
			? { main: true, works: 2, state: "busy", rev: 2 }
			: { main: false, works: 1, state: "unknown", rev: 3 },
	};

	const items = projectWorkStatus(store, activity);

	const byTitle = Object.fromEntries(items.map((item) => [item.title, item]));
	expect(byTitle.main).toMatchObject({ kind: "session", id: "main", conv: "main", state: "running" });
	expect(byTitle.second).toMatchObject({ kind: "session", id: "c2", conv: "c2", state: "unknown" });
	expect(byTitle["running work"]).toMatchObject({ kind: "work", id: running.work.id, conv: "main", state: "running" });
	expect(byTitle["submitted work"]).toMatchObject({ conv: "c2", state: "running" });
	expect(byTitle["asking work"]?.state).toBe("waiting_input");
	expect(byTitle["waiting work"]?.state).toBe("waiting");
	expect(byTitle["lost work"]?.state).toBe("unknown");
	expect(byTitle["done work"]?.state).toBe("completed");
	expect(byTitle["broken work"]?.state).toBe("failed");
	expect(byTitle["stopped work"]?.state).toBe("cancelled");
	const rank = ["running", "waiting_input", "waiting", "unknown", "idle", "finished"];
	const ranks = items.map((item) => rank.indexOf(["completed", "failed", "cancelled"].includes(item.state) ? "finished" : item.state));
	expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
	expect(items.slice(0, 3).map((item) => item.state)).toEqual(["running", "running", "running"]);
	for (const item of items) expect(Object.keys(item).sort()).toEqual(["conv", "id", "kind", "state", "title", "updatedAt"]);
	const wire = JSON.stringify(items);
	for (const secret of ["secret", "private", "/sessions/"]) expect(wire).not.toContain(secret);
});

test("finished works keep only the most recent ones while unfinished works are never dropped", () => {
	const store = open();
	const finished = Array.from({ length: RECENT_FINISHED_WORKS + 3 }, (_, i) => work(store, `finished ${i}`));
	for (const created of finished) report(store, created, "completed");
	const open1 = work(store, "still running");
	report(store, open1, "progress");

	const items = projectWorkStatus(store, { activity: idle });

	const shownFinished = items.filter((item) => item.state === "completed");
	expect(shownFinished).toHaveLength(RECENT_FINISHED_WORKS);
	const oldestShown = shownFinished.at(-1)?.updatedAt ?? "";
	const hidden = finished.map((created) => store.getWork(created.work.id)).filter((w) => !shownFinished.some((item) => item.id === w?.id));
	for (const w of hidden) expect((w?.updatedAt ?? "") <= oldestShown).toBe(true);
	expect(items.some((item) => item.title === "still running")).toBe(true);
	expect(items.some((item) => item.kind === "session" && item.state === "idle")).toBe(true);
});

test("the feed publishes one frame per actual change with an increasing revision and coalesces triggers", async () => {
	const store = open();
	const published: WorkStatusData[] = [];
	const feed = new WorkStatusFeed(store, { activity: idle }, (data) => published.push(data));

	const first = feed.refresh();
	expect(published).toEqual([first]);
	expect(feed.refresh()).toBe(first);
	feed.schedule();
	feed.schedule();
	await Promise.resolve();
	expect(published).toHaveLength(1);

	const created = work(store, "new work");
	report(store, created, "progress");
	feed.schedule();
	feed.schedule();
	feed.schedule();
	await Promise.resolve();
	expect(published).toHaveLength(2);
	expect(published[1]?.rev).toBeGreaterThan(first.rev);
	expect(published[1]?.items.some((item) => item.id === created.work.id && item.state === "running")).toBe(true);

	report(store, created, "completed");
	const last = feed.refresh();
	expect(published).toHaveLength(3);
	expect(last.rev).toBeGreaterThan(published[1]?.rev ?? Infinity);
	expect(last.items.find((item) => item.id === created.work.id)?.state).toBe("completed");
});

test("a real Hub reports its main session as unknown until activity recovery completes, then idle", async () => {
	const store = open();
	const stt: SttProvider = { name: "fake", transcribe: async () => "" };
	const hub = new Hub(store, new DialogGate(60_000), stt, { cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko" }, () => {});
	expect(projectWorkStatus(store, hub).find((item) => item.id === "main")?.state).toBe("unknown");

	const recovery = await hub.onOmoStatus("ready");
	if (recovery === null) throw new Error("activity_recovery_failed");
	expect(hub.finishActivityRecovery(recovery)).toBe(true);

	expect(projectWorkStatus(store, hub).find((item) => item.id === "main")).toMatchObject({ kind: "session", state: "idle" });
});
