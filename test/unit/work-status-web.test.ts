import { expect, test } from "bun:test";
import type { WorkStatusData, WorkStatusItem } from "../../src/work-status.ts";
import {
	applyWorkStatusEvent, applyWorkStatusSnapshot, beginGeneration, captionText, createWorkStatus, endGeneration, fitLabel, GRAPH, graphLayout,
	MAX_VISIBLE, parseWorkStatus, relativeTime, STATE_LABELS, workStatusView,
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
	expect(workStatusView(status, titles, NOW).publisher?.state).toBe("idle");
	expect(applyWorkStatusEvent(status, generation, data(5, [session("running"), workItem(1)]))).toBe(true);
	const live = workStatusView(status, titles, NOW);
	expect([live.publisher?.state, ...live.rows.map((row) => row.state)]).toEqual(["running", "running"]);

	const stale = generation;
	const next = beginGeneration(status);
	expect(applyWorkStatusEvent(status, stale, data(50, [session("idle")]))).toBe(false);
	expect(workStatusView(status, titles, NOW).mode).toBe("unavailable");
	expect(applyWorkStatusSnapshot(status, next, { workStatus: data(1, [session("idle")]) })).toBe(true);
	expect(workStatusView(status, titles, NOW).publisher?.state).toBe("idle");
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

test("main is the publisher, at most nine other items become nodes in gateway order, and the rest is +N", () => {
	const status = createWorkStatus();
	const generation = beginGeneration(status);
	const items = [session("running"), ...Array.from({ length: 12 }, (_, i) => workItem(i + 1, i < 2 ? "running" : "completed"))];
	applyWorkStatusSnapshot(status, generation, { workStatus: data(1, items) });

	const view = workStatusView(status, titles, NOW);

	expect(MAX_VISIBLE).toBe(9);
	expect(view.mode).toBe("list");
	expect(view.publisher).toMatchObject({ key: "session:main", kindLabel: "세션", stateLabel: "진행 중" });
	expect(view.rows.map((row) => row.key)).toEqual(items.slice(1, 10).map((item) => `${item.kind}:${item.id}`));
	expect(view.overflow).toBe(3);
	expect(view.running).toBe(3);
	expect(view.done).toBe(10);
	expect(view.rows[0]).toMatchObject({ kindLabel: "작업", owner: "두 번째 대화", title: "work 1", when: "1분 전" });
	expect(view.caption?.key).toBe("work:w1");
	expect(captionText(view)).toBe("work 1 · 진행 중 · 1분 전");

	applyWorkStatusEvent(status, generation, data(2, items.slice(0, MAX_VISIBLE + 1)));
	expect(workStatusView(status, titles, NOW).overflow).toBe(0);
	applyWorkStatusEvent(status, generation, data(3, [session("idle")]));
	expect(captionText(workStatusView(status, titles, NOW))).toBe("지금 하고 있는 작업이 없습니다.");
	applyWorkStatusEvent(status, generation, data(4, []));
	const empty = workStatusView(status, titles, NOW);
	expect(empty).toMatchObject({ mode: "empty", publisher: null, rows: [], overflow: 0, running: 0 });
	expect(captionText(empty)).toBe("지금 하고 있는 작업이 없습니다.");
	expect(captionText(workStatusView(createWorkStatus(), titles, NOW))).toBe("작업 상태를 확인하는 중입니다.");
});

test("every part of the diagram stays inside the fixed region drawing, with no two node chips overlapping", () => {
	for (const count of [0, 1, 2, 5, 8, 9, 12]) {
		const status = createWorkStatus();
		const generation = beginGeneration(status);
		applyWorkStatusSnapshot(status, generation, { workStatus: data(1, [session("running"), ...Array.from({ length: count }, (_, i) => workItem(i + 1))]) });
		const layout = graphLayout(workStatusView(status, titles, NOW));
		expect(layout.width).toBe(GRAPH.width);
		expect(layout.nodes).toHaveLength(Math.min(count, MAX_VISIBLE));
		const boxes = [layout.publisher, ...layout.nodes, { x: layout.hub.x - layout.hub.r - 5, y: layout.hub.y - layout.hub.r - 5, w: 2 * layout.hub.r + 10, h: 2 * layout.hub.r + 10 }];
		for (const box of boxes) {
			expect(box.x).toBeGreaterThanOrEqual(0);
			expect(box.y).toBeGreaterThanOrEqual(0);
			expect(box.x + box.w).toBeLessThanOrEqual(layout.width);
			expect(box.y + box.h).toBeLessThanOrEqual(layout.height);
		}
		for (const [i, a] of layout.nodes.entries()) {
			for (const b of layout.nodes.slice(i + 1)) {
				const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
				expect(apart).toBe(true);
			}
			expect(a.link.startsWith("M")).toBe(true);
		}
	}
});

test("chip labels are shortened to fit and keep short titles whole", () => {
	expect(fitLabel("STT 지연 조사", 6.2)).toBe("STT 지연 조…");
	expect(fitLabel("백업 검증", 6.2)).toBe("백업 검증");
	expect(fitLabel("로그인 화면 리팩터링", 6.2)).toBe("로그인 화면…");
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
