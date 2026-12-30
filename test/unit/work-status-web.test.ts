import { expect, test } from "bun:test";
import { join } from "node:path";
import type { WorkStatusData, WorkStatusItem } from "../../src/work-status.ts";
import { setLanguage, t, UI_LANGUAGES } from "../../web/i18n.js";
import {
	applyWorkStatusEvent, applyWorkStatusSnapshot, beginGeneration, captionText, createWorkStatus, endGeneration, fitLabel, fitLines, GRAPH, graphLayout,
	CHILD_WAIT_LABEL, FOLD_KEY, foldLabel, incomingReports, parseWorkStatus, readFolded, relativeTime, SHOT_PERIOD_S, SLOT_COUNT, STATE_LABELS,
	workStatusView, writeFolded,
} from "../../web/workstatus.js";
import * as heavySpec from "./work-heavy-web.guards.ts";

// The expectations below are the Korean texts.
setLanguage("ko");

const NOW = Date.parse("2026-10-03T12:00:00.000Z");
const at = (secondsAgo: number) => new Date(NOW - secondsAgo * 1000).toISOString();
const session = (state: "running" | "idle" | "unknown", rev = 0): WorkStatusItem =>
	({ kind: "session", id: "main", conv: "main", title: "main", state, updatedAt: at(rev) });
const workItem = (i: number, state: WorkStatusItem["state"] = "running", reported = 0): WorkStatusItem =>
	({ kind: "work", id: `w${i}`, conv: "c2", title: `work ${i}`, state, updatedAt: at(i * 60), reported });
const board = (slots: (WorkStatusItem | null)[]) => Array.from({ length: SLOT_COUNT }, (_, i) => slots[i] ?? null);
const data = (rev: number, items: WorkStatusItem[], slots: (WorkStatusItem | null)[] = [], queued = 0): WorkStatusData =>
	({ rev, items, slots: board(slots), queued });
const titles = new Map([["main", "main"], ["c2", "두 번째 대화"]]);

test("the region's hide/show choice survives a reload in the browser's storage and shows by default", () => {
	const saved = new Map<string, string>();
	const storage = { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => void saved.set(key, value) };
	expect(readFolded(storage)).toBe(false);
	expect(foldLabel(true)).not.toBe(foldLabel(false));
	writeFolded(storage, true);
	expect(saved.get(FOLD_KEY)).toBe("1");
	expect(readFolded(storage)).toBe(true);
	writeFolded(storage, false);
	expect(readFolded(storage)).toBe(false);
});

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
	expect(applyWorkStatusEvent(status, generation, data(5, [session("running"), workItem(1)], [workItem(1)]))).toBe(true);
	const live = workStatusView(status, titles, NOW);
	expect([live.publisher?.state, live.slots[0]?.state]).toEqual(["running", "running"]);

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
		slots: [workItem(1), { ...workItem(3), title: 7 }, session("idle"), null, workItem(5, "completed"), null, workItem(9)],
		queued: 2,
	});
	expect(parsed).toEqual({ rev: 2, items: [workItem(1)], slots: board([workItem(1), null, null, null, workItem(5, "completed"), null]), queued: 2 });
	// A gateway that sends no slots shows its first works in list order.
	expect(parseWorkStatus({ rev: 3, items: [session("idle"), workItem(1), workItem(2)] })?.slots).toEqual(board([workItem(1), workItem(2)]));
	expect(parseWorkStatus({ rev: 3, items: [], slots: [], queued: -4 })?.queued).toBe(0);
});

test("main stays the publisher, the six slots keep their gateway positions, and waiting works show as a count", () => {
	const status = createWorkStatus();
	const generation = beginGeneration(status);
	const slots = [workItem(1), workItem(2, "completed"), null, workItem(4, "waiting_input"), workItem(5, "failed"), null];
	const items = [session("running"), workItem(1), workItem(4, "waiting_input"), workItem(7), workItem(2, "completed"), workItem(5, "failed")];
	applyWorkStatusSnapshot(status, generation, { workStatus: data(1, items, slots, 3) });

	const view = workStatusView(status, titles, NOW);

	expect(SLOT_COUNT).toBe(6);
	expect(view.mode).toBe("list");
	expect(view.publisher).toMatchObject({ key: "session:main", kindLabel: "세션", stateLabel: "진행 중" });
	expect(view.slots.map((slot) => slot?.key ?? null)).toEqual(["work:w1", "work:w2", null, "work:w4", "work:w5", null]);
	// Bug 624: the failed work (slot 4) is not a card the operator can clear.
	expect(view.slots.map((slot) => slot?.clearable ?? null)).toEqual([false, true, null, false, false, null]);
	expect(view.queued).toBe(3);
	expect(view.running).toBe(3);
	expect(view).not.toHaveProperty("done");
	expect(view.slots[0]).toMatchObject({ kindLabel: "작업", owner: "두 번째 대화", title: "work 1", when: "1분 전" });
	expect(view.caption?.key).toBe("work:w1");
	expect(captionText(view)).toBe("work 1 · 진행 중 · 1분 전");

	applyWorkStatusEvent(status, generation, data(3, [session("idle")]));
	expect(captionText(workStatusView(status, titles, NOW))).toBe("지금 하고 있는 작업이 없습니다.");
	applyWorkStatusEvent(status, generation, data(4, []));
	const empty = workStatusView(status, titles, NOW);
	expect(empty).toMatchObject({ mode: "empty", publisher: null, queued: 0, running: 0 });
	expect(empty.slots).toHaveLength(SLOT_COUNT);
	expect(empty.slots.every((slot) => slot === null)).toBe(true);
	expect(captionText(empty)).toBe("지금 하고 있는 작업이 없습니다.");
	expect(captionText(workStatusView(createWorkStatus(), titles, NOW))).toBe("작업 상태를 확인하는 중입니다.");
});

test("every slot has a fixed place inside the drawing, larger than before, and no two cards overlap", () => {
	for (const filled of [0, 1, 3, 6]) {
		const status = createWorkStatus();
		const generation = beginGeneration(status);
		const slots = Array.from({ length: filled }, (_, i) => workItem(i + 1));
		applyWorkStatusSnapshot(status, generation, { workStatus: data(1, [session("running"), ...slots], slots) });
		const layout = graphLayout(workStatusView(status, titles, NOW));
		expect(layout.width).toBe(GRAPH.width);
		expect(layout.slots).toHaveLength(SLOT_COUNT);
		expect(layout.nodes).toHaveLength(filled);
		expect(layout.slots.map((slot) => slot.empty)).toEqual(Array.from({ length: SLOT_COUNT }, (_, i) => i >= filled));
		// The previous nine-chip drawing had 84x26 chips.
		for (const slot of layout.slots) expect(slot.w * slot.h).toBeGreaterThan(3 * 84 * 26);
		const boxes = [layout.publisher, ...layout.slots, { x: layout.hub.x - layout.hub.r - 5, y: layout.hub.y - layout.hub.r - 5, w: 2 * layout.hub.r + 10, h: 2 * layout.hub.r + 10 }];
		for (const box of boxes) {
			expect(box.x).toBeGreaterThanOrEqual(0);
			expect(box.y).toBeGreaterThanOrEqual(0);
			expect(box.x + box.w).toBeLessThanOrEqual(layout.width);
			expect(box.y + box.h).toBeLessThanOrEqual(layout.height);
		}
		for (const [i, a] of boxes.entries()) {
			for (const b of boxes.slice(i + 1)) {
				const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
				expect(apart).toBe(true);
			}
		}
	}
});

test("the hub shoots only at running cards, each shot leaves the hub outside Zig, ends on its card's edge, and several cards take turns", () => {
	const status = createWorkStatus();
	const generation = beginGeneration(status);
	const slots = [workItem(1), workItem(2, "completed"), null, workItem(4), workItem(5, "waiting_input"), workItem(6)];
	applyWorkStatusSnapshot(status, generation, { workStatus: data(1, [session("running")], slots) });

	const layout = graphLayout(workStatusView(status, titles, NOW));

	expect(layout.shots.map((shot) => shot.key)).toEqual(["work:w1", "work:w4", "work:w6"]);
	expect(layout.shots.map((shot) => shot.delay)).toEqual([0, SHOT_PERIOD_S / 3, (2 * SHOT_PERIOD_S) / 3]);
	for (const shot of layout.shots) {
		const card = layout.nodes.find((node) => node.key === shot.key);
		if (!card) throw new Error(`no card for ${shot.key}`);
		const end = shot.path.trim().split(/\s+/).slice(-2).map(Number);
		expect(end).toEqual([shot.target.x, shot.target.y]);
		expect(shot.target.x === card.x || shot.target.x === card.x + card.w).toBe(true);
		expect(shot.target.y).toBeGreaterThan(card.y);
		expect(shot.target.y).toBeLessThan(card.y + card.h);
		const start = shot.path.slice(1).split(/\s+/).slice(0, 2).map(Number);
		expect(Math.hypot((start[0] ?? 0) - layout.hub.x, (start[1] ?? 0) - layout.hub.y)).toBeCloseTo(GRAPH.portR, 0);
	}
});

test("a report Zig passes on comes from its work's card, or from below for a waiting work, and never on a first render", () => {
	const status = createWorkStatus();
	const generation = beginGeneration(status);
	const board1 = [workItem(1, "running", 5), workItem(2, "completed", 7), null, workItem(4)];
	const items1 = [session("running"), workItem(1, "running", 5), workItem(4), workItem(8, "running", 2), workItem(2, "completed", 7)];
	applyWorkStatusSnapshot(status, generation, { workStatus: data(1, items1, board1, 1) });
	const first = workStatusView(status, titles, NOW);
	expect(incomingReports(new Map(), first)).toEqual({ slots: [], offBoard: 0 });
	const seen = new Map(first.reports?.map((mark) => [`report:${mark.key}`, String(mark.reported)]));

	// w2 (slot 1, finished) and w8 (waiting for a slot) were passed on; w1 is unchanged; w4 is new to the board.
	const board2 = [workItem(1, "running", 5), workItem(2, "completed", 9), workItem(9, "running", 3), workItem(4)];
	const items2 = [session("running"), workItem(1, "running", 5), workItem(9, "running", 3), workItem(4), workItem(8, "running", 6), workItem(2, "completed", 9)];
	applyWorkStatusEvent(status, generation, data(2, items2, board2, 1));
	const next = workStatusView(status, titles, NOW);

	expect(incomingReports(seen, next)).toEqual({ slots: [1], offBoard: 1 });
	const layout = graphLayout(next);
	expect(layout.intake.startsWith(`M${layout.hub.x} ${layout.height}`)).toBe(true);
	expect(parseWorkStatus({ rev: 1, items: [{ ...workItem(1), reported: -3 }, { ...session("idle"), reported: 4 }] })?.items)
		.toEqual([workItem(1), session("idle")]);
});

test("a work waiting on its sub-tasks reads as one 하위 작업 대기 card, and the hint is kept only on a waiting work", () => {
	const status = createWorkStatus();
	const generation = beginGeneration(status);
	const parent = { ...workItem(1, "waiting"), waitingFor: "children" as const };
	applyWorkStatusSnapshot(status, generation, { workStatus: data(1, [session("idle"), parent], [parent, { ...workItem(2), waitingFor: "children" }]) });

	const view = workStatusView(status, titles, NOW);

	expect(view.slots[0]).toMatchObject({ state: "waiting", stateLabel: CHILD_WAIT_LABEL, clearable: false });
	expect(view.slots[1]).toMatchObject({ state: "running", stateLabel: "진행 중" });
});

test("the stopped hint is kept only on an unresponsive work and only as true: any other state, a session and any other value lose it", () => {
	const hinted = (item: WorkStatusItem, stopped: unknown = true) => ({ ...item, stopped });
	const others = [session("idle"), ...(["running", "waiting", "waiting_input", "broken", "completed", "failed", "cancelled", "unknown"] as const).map((state, i) => workItem(i + 2, state))];
	const untrue = ["true", 1, false, null].map((value, i) => ({ value, item: workItem(i + 10, "unresponsive") }));

	const parsed = parseWorkStatus({ rev: 1, items: [hinted(workItem(1, "unresponsive")), ...others.map((item) => hinted(item)), ...untrue.map(({ value, item }) => hinted(item, value))] });

	expect(parsed?.items).toEqual([{ ...workItem(1, "unresponsive"), stopped: true }, ...others, ...untrue.map(({ item }) => item)]);
});

test("card titles wrap to two lines and shorten only beyond that", () => {
	expect(fitLabel("STT 지연 조사", 6.2)).toBe("STT 지연 조…");
	expect(fitLines("백업 검증", 7.4, 2)).toEqual(["백업 검증"]);
	expect(fitLines("작업 상태 화면 슬롯 변경", 7.4, 2)).toEqual(["작업 상태 화면", "슬롯 변경"]);
	expect(fitLines("웹 작업 상태창 레일 제거와 슬롯 여섯 칸 정리", 7.4, 2)).toEqual(["웹 작업 상태창", "레일 제거와 슬…"]);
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

test("the watcher's unresponsive and broken states parse with their reason line; neither card can be cleared", () => {
	const status = createWorkStatus();
	const generation = beginGeneration(status);
	const unresponsive = { ...workItem(1, "unresponsive"), note: "10분 넘게 활동이 없습니다" };
	const broken = { ...workItem(2, "broken"), note: `  상태 보고 요청에 응답이 없습니다${"!".repeat(300)}  ` };
	const plain = { ...workItem(3, "running"), note: 7 } as unknown as WorkStatusItem;
	expect(applyWorkStatusSnapshot(status, generation, { workStatus: data(1, [session("idle"), unresponsive, broken, plain], [unresponsive, broken, plain]) })).toBe(true);

	const view = workStatusView(status, titles, NOW);
	expect(view.slots[0]).toMatchObject({ state: "unresponsive", stateLabel: "응답 없음", note: "10분 넘게 활동이 없습니다", clearable: false });
	expect(view.slots[1]).toMatchObject({ state: "broken", stateLabel: "고장", clearable: false });
	expect(view.slots[1]?.note?.startsWith("상태 보고 요청에 응답이 없습니다")).toBe(true);
	expect(view.slots[1]?.note).toHaveLength(160);
	expect(view.slots[2]).toMatchObject({ state: "running", note: null });
	expect(STATE_LABELS).toMatchObject({ unresponsive: "응답 없음", broken: "고장" });
});

// Bug 765: the three situations a card showed as 응답 없음, each with its state word and the note the gateway sends for it.
const SILENT = {
	ko: {
		waiting: ["대기 중", "맡은 일을 마치고, 함께 묶인 작업이 dev에 들어가기를 기다립니다: 투어와 매뉴얼 묶음"],
		stopped: ["멈춤", "12분 전에 멈췄습니다. 마지막 보고: 화면을 고치는 중"],
		unresponsive: ["응답 없음", "실행 중인데 14분째 기록이 없습니다"],
	},
	en: {
		waiting: ["Waiting", "Finished its part. Waiting for the work it is bundled with to go into dev: Tour and manual bundle"],
		stopped: ["Stopped", "Stopped 12 min ago. Last report: Fixing the screen"],
		unresponsive: ["Not responding", "Running, but no record for 14 min"],
	},
} as const;

test("a merge wait, a stopped work and a work that runs without a record read apart in both languages: only the stopped one reads 멈춤 (Stopped), on an unresponsive card", () => {
	try {
		for (const lang of UI_LANGUAGES) {
			setLanguage(lang);
			const { waiting, stopped, unresponsive } = SILENT[lang];
			const works: WorkStatusItem[] = [
				{ ...workItem(1, "waiting"), note: waiting[1] },
				{ ...workItem(2, "unresponsive"), stopped: true, note: stopped[1] },
				{ ...workItem(3, "unresponsive"), note: unresponsive[1] },
			];
			const status = createWorkStatus();
			applyWorkStatusSnapshot(status, beginGeneration(status), { workStatus: data(1, [session("idle"), ...works], works) });

			const view = workStatusView(status, titles, NOW);

			expect(view.slots.slice(0, 3).map((row) => [row?.state, row?.stateLabel, row?.note, row?.clearable])).toEqual([
				["waiting", waiting[0], waiting[1], false],
				["unresponsive", stopped[0], stopped[1], false],
				["unresponsive", unresponsive[0], unresponsive[1], false],
			]);
			// The long English word of the last card takes the two lines a card gives a long state; it is whole either way.
			expect(graphLayout(view).nodes.map((node) => node.stateLine.lines)).toEqual([[waiting[0]], [stopped[0]], lang === "en" ? ["Not", "responding"] : [unresponsive[0]]]);
		}
	} finally {
		setLanguage("ko");
	}
});

test("a heavy slot mark comes and goes with the gateway's frames and moves nothing on its card", () => {
	const status = createWorkStatus();
	const generation = beginGeneration(status);
	const heavy = { holding: [{ kind: "test", slots: ["test-1", "total-1"], command: "bun run test:all", startedAt: at(120) }], waiting: [] };
	const busy: WorkStatusItem = { ...workItem(1), heavy };
	applyWorkStatusSnapshot(status, generation, { workStatus: data(1, [session("running"), busy, workItem(2)], [busy, workItem(2)]) });

	const marked = graphLayout(workStatusView(status, titles, NOW));

	expect(workStatusView(status, titles, NOW).slots[0]?.heavy).toEqual(heavy);
	expect(marked.nodes.map((node) => node.heavyMark?.label ?? null)).toEqual(["test", null]);
	expect(marked.hubMark).toBeNull();

	// The command ended: the next frame has no heavy field, the mark goes, and the card keeps its slot and its lines.
	expect(applyWorkStatusEvent(status, generation, data(2, [session("running"), workItem(1), workItem(2)], [workItem(1), workItem(2)]))).toBe(true);
	const after = graphLayout(workStatusView(status, titles, NOW));
	expect(after.nodes.map((node) => node.heavyMark)).toEqual([null, null]);
	const drawn = (layout: typeof after) => layout.nodes.map((node) => [node.key, node.x, node.y, node.lines, node.stateLine]);
	expect(drawn(after)).toEqual(drawn(marked));
});

test("each language words a held slot and a wait apart and keeps the detail of the use", () => {
	const keys = ["workstatus.heavy.holding", "workstatus.heavy.waiting"];
	const wordings: string[] = [];
	try {
		for (const lang of UI_LANGUAGES) {
			setLanguage(lang);
			const texts = keys.map((key) => t(key, { detail: "test-1" }));
			for (const [i, text] of texts.entries()) {
				expect(text).not.toBe(keys[i]);
				expect(text).toContain("test-1");
				expect(text).not.toMatch(/[\u2013\u2014{}]/);
			}
			expect(new Set(texts).size).toBe(keys.length);
			wordings.push(texts.join("\n"));
		}
	} finally {
		setLanguage("ko");
	}
	// A language without its own wording would repeat the English one, which the runtime falls back to.
	expect(new Set(wordings).size).toBe(UI_LANGUAGES.length);
});

// Improvement 371: the heavy slot mark guards, unmutated here and against seeded mutants in test/mutation/work-heavy-web.test.ts.
const ROOT = join(import.meta.dir, "../..");
const heavyModules = heavySpec.load(join(ROOT, "src"), ROOT);
for (const guard of heavySpec.GUARDS) test(`guard (unmutated) heavy slot mark: ${guard.name}`, async () => await guard.run(await heavyModules));

// Improvement 514: bun test runs in UTC, where a local clock time and a UTC one read the same. This child has a fixed zone
// 5 h 30 min ahead of UTC, so the two differ in the hour and in the minute, and the second time is past midnight there.
test("a feed time reads as the clock time of the viewer's zone, not as UTC (fixed zone Asia/Kolkata)", async () => {
	const script = [
		`const { setLanguage } = await import(${JSON.stringify(join(ROOT, "web/i18n.js"))});`,
		`const ws = await import(${JSON.stringify(join(ROOT, "web/workstatus.js"))});`,
		`setLanguage("en");`,
		`const heavy = { holding: [{ kind: "test", command: null, startedAt: null, expectedEndAt: "2026-12-03T08:35:00.000Z" }],`,
		`	waiting: [{ kind: "build", command: null, startedAt: null, position: 1, expectedStartAt: "2026-12-03T18:45:00.000Z" }] };`,
		`const item = { kind: "work", id: "w1", conv: "main", title: "zone", state: "running", updatedAt: "2026-12-03T03:00:00.000Z", heavy };`,
		`const data = ws.parseWorkStatus({ rev: 1, items: [item], slots: [], queued: 0 });`,
		`console.log(JSON.stringify(ws.heavyLines(data.items[0].heavy, Date.parse("2026-12-03T03:05:00.000Z"))));`,
	].join("\n");
	const child = Bun.spawn([process.execPath, "-e", script], { env: { ...process.env, TZ: "Asia/Kolkata" }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	expect({ code, err }).toEqual({ code: 0, err: "" });
	expect(JSON.parse(out)).toEqual(["Using a heavy slot: test · expected end 14:05", "Waiting for a heavy slot, position 1: build · expected start 00:15"]);
});
