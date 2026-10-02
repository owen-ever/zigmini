import { expect, test } from "bun:test";
import type { WorkStatusData, WorkStatusItem } from "../../src/work-status.ts";
import {
	applyWorkStatusEvent, applyWorkStatusSnapshot, beginGeneration, createWorkStatus, endGeneration, MAX_VISIBLE, parseWorkStatus,
	relativeTime, STATE_LABELS, workStatusView,
} from "../../web/workstatus.js";

const NOW = Date.parse("2026-10-03T12:00:00.000Z");
const at = (secondsAgo: number) => new Date(NOW - secondsAgo * 1000).toISOString();
const session = (state: "running" | "idle" | "unknown", rev = 0): WorkStatusItem =>
	({ kind: "session", id: "main", conv: "main", title: "main", state, updatedAt: at(rev) });
const workItem = (i: number, state: WorkStatusItem["state"] = "running"): WorkStatusItem =>
	({ kind: "work", id: `w${i}`, conv: "c2", title: `work ${i}`, state, updatedAt: at(i * 60) });
const data = (rev: number, items: WorkStatusItem[]): WorkStatusData => ({ rev, items });
const titles = new Map([["main", "main"], ["c2", "두 번째 대화"]]);

test("the snapshot is the baseline and only a strictly newer frame of the same connection replaces it", () => {
	const status = createWorkStatus();
	const generation = beginGeneration(status);
	expect(applyWorkStatusEvent(status, generation, data(5, [session("running")]))).toBe(false);
	expect(workStatusView(status, titles, NOW).mode).toBe("unavailable");
	expect(applyWorkStatusSnapshot(status, generation, { conversations: [], workStatus: data(4, [session("idle")]) })).toBe(true);
	expect(applyWorkStatusSnapshot(status, generation, { workStatus: data(9, [session("running")]) })).toBe(false);
	expect(applyWorkStatusEvent(status, generation, data(4, [session("running")]))).toBe(false);
	expect(applyWorkStatusEvent(status, generation, data(3, [session("running")]))).toBe(false);
	expect(workStatusView(status, titles, NOW).rows[0]?.state).toBe("idle");
	expect(applyWorkStatusEvent(status, generation, data(5, [session("running"), workItem(1)]))).toBe(true);
	expect(workStatusView(status, titles, NOW).rows.map((row) => row.state)).toEqual(["running", "running"]);

	const stale = generation;
	const next = beginGeneration(status);
	expect(applyWorkStatusEvent(status, stale, data(50, [session("idle")]))).toBe(false);
	expect(workStatusView(status, titles, NOW).mode).toBe("unavailable");
	expect(applyWorkStatusSnapshot(status, next, { workStatus: data(1, [session("idle")]) })).toBe(true);
	expect(workStatusView(status, titles, NOW).rows[0]?.state).toBe("idle");
	expect(endGeneration(status, stale)).toBe(false);
	expect(endGeneration(status, next)).toBe(true);
	expect(workStatusView(status, titles, NOW).mode).toBe("unavailable");
});

test("an older gateway without workStatus stays unavailable and malformed entries are dropped at the boundary", () => {
	const status = createWorkStatus();
	const generation = beginGeneration(status);
	expect(applyWorkStatusSnapshot(status, generation, { conversations: [], activity: {} })).toBe(false);
	expect(workStatusView(status, titles, NOW).mode).toBe("unavailable");
	expect(parseWorkStatus({ rev: -1, items: [] })).toBeNull();
	expect(parseWorkStatus({ rev: 1, items: "x" })).toBeNull();
	expect(parseWorkStatus({ rev: 1.5, items: [] })).toBeNull();
	const parsed = parseWorkStatus({
		rev: 2,
		extra: true,
		items: [
			{ ...workItem(1), goal: "ignored" },
			{ ...workItem(2), state: "idle" },
			{ ...session("idle"), state: "waiting" },
			{ ...workItem(3), title: 7 },
			{ ...workItem(4), kind: "thread" },
			null,
		],
	});
	expect(parsed).toEqual({ rev: 2, items: [workItem(1)] });
});

test("the list shows at most nine rows in gateway order with an explicit overflow count", () => {
	const status = createWorkStatus();
	const generation = beginGeneration(status);
	const items = [session("running"), ...Array.from({ length: 12 }, (_, i) => workItem(i + 1, i < 2 ? "running" : "completed"))];
	applyWorkStatusSnapshot(status, generation, { workStatus: data(1, items) });

	const view = workStatusView(status, titles, NOW);

	expect(MAX_VISIBLE).toBe(9);
	expect(view.mode).toBe("list");
	expect(view.rows).toHaveLength(9);
	expect(view.rows.map((row) => row.key)).toEqual(items.slice(0, 9).map((item) => `${item.kind}:${item.id}`));
	expect(view.overflow).toBe(4);
	expect(view.running).toBe(3);
	expect(view.rows[0]).toMatchObject({ kindLabel: "세션", owner: null, stateLabel: "진행 중", when: "방금" });
	expect(view.rows[1]).toMatchObject({ kindLabel: "작업", owner: "두 번째 대화", title: "work 1", when: "1분 전" });

	applyWorkStatusEvent(status, generation, data(2, items.slice(0, MAX_VISIBLE)));
	expect(workStatusView(status, titles, NOW).overflow).toBe(0);
	applyWorkStatusEvent(status, generation, data(3, []));
	expect(workStatusView(status, titles, NOW)).toEqual({ mode: "empty", rows: [], overflow: 0, running: 0 });
});

test("labels cover every state and times read as relative Korean text", () => {
	for (const state of ["running", "waiting_input", "waiting", "unknown", "idle", "completed", "failed", "cancelled"]) {
		expect(typeof (STATE_LABELS as Record<string, string>)[state]).toBe("string");
	}
	expect(relativeTime(at(5), NOW)).toBe("방금");
	expect(relativeTime(at(-30), NOW)).toBe("방금");
	expect(relativeTime(at(59 * 60), NOW)).toBe("59분 전");
	expect(relativeTime(at(2 * 3600 + 5), NOW)).toBe("2시간 전");
	expect(relativeTime(at(3 * 86400), NOW)).toBe("3일 전");
	expect(relativeTime("not a time", NOW)).toBe("");
});
