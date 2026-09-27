import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { toNotionTime } from "../../host/schedule/cli.ts";
import { createRoutinesDatabase, createScheduleDatabase, NotionRoutines, NotionSchedule, notionId, PROP, ROUTINE_PROP, type ScheduleEvent } from "../../src/schedule/notion.ts";
import { planReminders, planRoutines, type ReminderPayload, ReminderLoop, type Routine, utcOffset } from "../../src/schedule/reminders.ts";
import { Store } from "../../src/store.ts";

type Call = { method: string; path: string; body: Record<string, unknown> | null; version: string | null; auth: string | null };

/** A stand-in for api.notion.com that records requests and keeps pages in memory. */
function fakeNotion() {
	const calls: Call[] = [];
	const pages = new Map<string, Record<string, unknown>>();
	let next = 1;
	const server = Bun.serve({
		port: 0,
		async fetch(req) {
			const url = new URL(req.url);
			const body = req.method === "GET" ? null : ((await req.json()) as Record<string, unknown>);
			calls.push({ method: req.method, path: url.pathname, body, version: req.headers.get("notion-version"), auth: req.headers.get("authorization") });
			if (url.pathname === "/v1/databases") return Response.json({ id: "db1", url: "https://notion.so/db1", data_sources: [{ id: "ds1", name: "지그미니 일정" }] });
			if (url.pathname === "/v1/pages" && req.method === "POST") {
				const id = `page${next++}`;
				const ds = (body?.parent as { data_source_id?: string } | undefined)?.data_source_id;
				const page = { id, ds, url: `https://notion.so/${id}`, properties: toStored(body?.properties as Record<string, unknown>) };
				pages.set(id, page);
				return Response.json(page);
			}
			const m = /^\/v1\/pages\/(\w+)$/.exec(url.pathname);
			if (m) {
				const page = pages.get(m[1] as string);
				if (!page) return Response.json({ code: "object_not_found", message: "no page" }, { status: 404 });
				if (req.method === "PATCH") {
					if (body?.in_trash) page.in_trash = true;
					Object.assign(page.properties as object, toStored((body?.properties as Record<string, unknown>) ?? {}));
				}
				return Response.json(page);
			}
			const query = /^\/v1\/data_sources\/(\w+)\/query$/.exec(url.pathname);
			if (query) {
				const all = [...pages.values()].filter((p) => !p.in_trash && p.ds === query[1]);
				const cursor = Number(body?.start_cursor ?? 0);
				const slice = all.slice(cursor, cursor + 2);
				const more = cursor + 2 < all.length;
				return Response.json({ results: slice, has_more: more, next_cursor: more ? String(cursor + 2) : null });
			}
			return Response.json({ code: "not_found", message: url.pathname }, { status: 404 });
		},
	});
	return { calls, pages, base: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) };
}

/** Request property values -> what Notion returns (rich text gains plain_text). */
function toStored(props: Record<string, unknown>): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(props)) {
		const value = v as Record<string, unknown>;
		const rich = (value.title ?? value.rich_text) as { text: { content: string } }[] | undefined;
		if (rich) out[k] = { [value.title ? "title" : "rich_text"]: rich.map((r) => ({ plain_text: r.text.content })) };
		else out[k] = value;
	}
	return out;
}

let notion: ReturnType<typeof fakeNotion>;
beforeAll(() => {
	notion = fakeNotion();
});
afterAll(() => notion.stop());

describe("Notion schedule client", () => {
	test("setup creates the database under the page and returns its data source", async () => {
		const created = await createScheduleDatabase("tok", "abc", notion.base);
		expect(created).toEqual({ databaseId: "db1", dataSourceId: "ds1", url: "https://notion.so/db1" });
		const call = notion.calls.at(-1) as Call;
		expect(call.version).toBe("2025-09-03");
		expect(call.auth).toBe("Bearer tok");
		expect(call.body?.parent).toEqual({ type: "page_id", page_id: "abc" });
		const props = (call.body?.initial_data_source as { properties: Record<string, unknown> }).properties;
		expect(Object.keys(props).sort()).toEqual(Object.values(PROP).sort());
	});

	test("add, list across pages, move keeping the length, cancel hides it, delete trashes it", async () => {
		const s = new NotionSchedule("tok", "ds1", notion.base);
		const a = await s.add({ title: "치과", start: "2026-09-28T15:00:00+09:00", end: "2026-09-28T16:00:00+09:00", remindMinutes: 30, note: "스케일링" });
		expect(a).toMatchObject({ title: "치과", allDay: false, remindMinutes: 30, note: "스케일링", status: "예정", end: "2026-09-28T16:00:00+09:00" });
		const b = await s.add({ title: "휴가", start: "2026-09-30" });
		const c = await s.add({ title: "회의", start: "2026-09-29T10:00:00+09:00" });
		const listed = await s.list(new Date("2026-09-27T00:00:00Z"), new Date("2026-10-01T00:00:00Z"));
		expect(listed.map((e) => e.title)).toEqual(["치과", "휴가", "회의"]);
		expect(listed[1]).toMatchObject({ allDay: true, remindMinutes: null });

		const moved = await s.update(a.id, { start: "2026-09-28T17:30:00+09:00" });
		expect(moved.start).toBe("2026-09-28T17:30:00+09:00");
		expect(moved.end).toBe("2026-09-28T18:30:00+09:00");

		await s.update(c.id, { status: "취소" });
		await s.remove(b.id);
		const after = await s.list(new Date("2026-09-27T00:00:00Z"), new Date("2026-10-01T00:00:00Z"));
		expect(after.map((e) => e.title)).toEqual(["치과"]);
	});

	test("errors carry Notion's status and code", async () => {
		const s = new NotionSchedule("tok", "ds1", notion.base);
		await expect(s.update("missing", { title: "x" })).rejects.toMatchObject({ status: 404, code: "object_not_found" });
	});

	test("page ids come from urls, dashed ids and bare ids", () => {
		expect(notionId("https://www.notion.so/me/지그미니-일정-1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d?pvs=4")).toBe("1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d");
		expect(notionId("1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d")).toBe("1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d");
		expect(notionId("not an id")).toBeNull();
	});
});

describe("CLI time input", () => {
	test("local times get the Seoul offset, dates stay all-day, ISO passes through", () => {
		expect(toNotionTime("2026-09-28 15:00", "Asia/Seoul")).toBe("2026-09-28T15:00:00+09:00");
		expect(toNotionTime("2026-09-28 9:05", "Asia/Seoul")).toBe("2026-09-28T09:05:00+09:00");
		expect(toNotionTime("2026-09-28", "Asia/Seoul")).toBe("2026-09-28");
		expect(toNotionTime("2026-09-28T15:00:00Z", "Asia/Seoul")).toBe("2026-09-28T15:00:00Z");
		expect(utcOffset("Asia/Seoul", Date.parse("2026-09-28T00:00:00Z"))).toBe("+09:00");
	});
});

const OPTS = { defaultMinutes: 10, timeZone: "Asia/Seoul", allDayHour: 8 };

function event(over: Partial<ScheduleEvent>): ScheduleEvent {
	return { id: "p1", title: "치과", start: "2026-09-28T15:00:00+09:00", end: null, allDay: false, remindMinutes: null, status: "예정", note: "", url: null, ...over };
}

describe("reminder planning", () => {
	test("timed events use their own lead or the default; negative means none; all-day fires at 08:00 local", () => {
		const planned = planReminders(
			[event({}), event({ id: "p2", remindMinutes: 60 }), event({ id: "p3", remindMinutes: -1 }), event({ id: "p4", start: "2026-09-30", allDay: true })],
			OPTS,
		);
		expect(planned.map((p) => [p.data.title, new Date(p.fireAt).toISOString(), p.data.minutesBefore])).toEqual([
			["치과", "2026-09-28T05:50:00.000Z", 10],
			["치과", "2026-09-28T05:00:00.000Z", 60],
			["치과", "2026-09-29T23:00:00.000Z", 0],
		]);
		expect(planned[0]?.data.id).toBe(planned[0]?.id as string);
	});
});

describe("reminder loop", () => {
	const dirs: string[] = [];
	afterEach(() => {
		for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
	});

	function setup(events: ScheduleEvent[]) {
		const dir = mkdtempSync(join(tmpdir(), "zgw-rem-"));
		dirs.push(dir);
		const store = new Store(dir);
		const pushed: ReminderPayload[] = [];
		const list = { events };
		const loop = new ReminderLoop(store, () => ({ list: async () => list.events }), (r) => pushed.push(r), OPTS);
		return { loop, pushed, list };
	}

	const START = Date.parse("2026-09-28T06:00:00Z");

	test("fires once when due, re-offers until a phone acks, and never fires twice", async () => {
		const { loop, pushed } = setup([event({})]);
		await loop.tick(START - 20 * 60_000);
		expect(pushed).toHaveLength(0);
		await loop.tick(START - 10 * 60_000);
		expect(pushed.map((r) => r.title)).toEqual(["치과"]);
		await loop.tick(START - 9 * 60_000);
		expect(pushed).toHaveLength(1);
		const id = pushed[0]?.id as string;
		expect(loop.pending(START).map((r) => r.id)).toEqual([id]);
		expect(loop.ack(id, START)).toBe(true);
		expect(loop.pending(START)).toEqual([]);
	});

	test("a moved event replaces its unfired reminder; a deleted one drops it", async () => {
		const { loop, pushed, list } = setup([event({})]);
		await loop.tick(START - 60 * 60_000);
		list.events = [event({ start: "2026-09-28T16:00:00+09:00" })];
		await loop.tick(START - 10 * 60_000);
		expect(pushed).toHaveLength(0);
		await loop.tick(START + 50 * 60_000);
		expect(pushed.map((r) => r.start)).toEqual(["2026-09-28T16:00:00+09:00"]);

		list.events = [event({ id: "p9", start: "2026-09-28T18:00:00+09:00" })];
		await loop.tick(START + 60 * 60_000);
		list.events = [];
		await loop.tick(START + 170 * 60_000);
		expect(pushed).toHaveLength(1);
	});

	test("a reminder that came due long ago (gateway down) is skipped, not shown late", async () => {
		const { loop, pushed } = setup([event({})]);
		await loop.tick(START - 60 * 60_000);
		await loop.tick(START + 30 * 60_000);
		expect(pushed).toHaveLength(0);
		expect(loop.pending(START + 30 * 60_000)).toEqual([]);
	});

	test("a failing schedule keeps already planned reminders firing", async () => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-rem-"));
		dirs.push(dir);
		const store = new Store(dir);
		const pushed: ReminderPayload[] = [];
		let fail = false;
		const loop = new ReminderLoop(
			store,
			() => ({
				list: async () => {
					if (fail) throw new Error("notion down");
					return [event({})];
				},
			}),
			(r) => pushed.push(r),
			OPTS,
		);
		await loop.tick(START - 60 * 60_000);
		fail = true;
		await loop.tick(START - 10 * 60_000);
		expect(loop.lastError).toBe("schedule: notion down");
		expect(pushed).toHaveLength(1);
	});
});

describe("daily routines", () => {
	const STUDY: Routine = { id: "study", time: "21:00", title: "외국어 공부할 시간", note: "지그미니 앱으로 공부하세요" };
	const FROM = Date.parse("2026-09-28T00:00:00Z");

	test("each local day in the window gets one occurrence at the routine's local time; weekdays filter", () => {
		const planned = planRoutines([STUDY, { ...STUDY, id: "mon", days: [1] }, { ...STUDY, id: "bad", time: "25:00" }], FROM, FROM + 48 * 3600_000, "Asia/Seoul");
		expect(planned.map((p) => [p.id, p.data.start])).toEqual([
			["routine:study@2026-09-28T12:00:00.000Z", "2026-09-28T21:00:00+09:00"],
			["routine:mon@2026-09-28T12:00:00.000Z", "2026-09-28T21:00:00+09:00"],
			["routine:study@2026-09-29T12:00:00.000Z", "2026-09-29T21:00:00+09:00"],
		]);
		expect(planned[0]?.data).toMatchObject({ title: "외국어 공부할 시간", note: "지그미니 앱으로 공부하세요", allDay: false, minutesBefore: 0 });
	});

	function loopWith(routines: Routine[]) {
		const dir = mkdtempSync(join(tmpdir(), "zgw-rt-"));
		loopDirs.push(dir);
		const pushed: ReminderPayload[] = [];
		const loop = new ReminderLoop(new Store(dir), () => null, (r) => pushed.push(r), OPTS, () => routines);
		return { loop, pushed };
	}
	const loopDirs: string[] = [];
	afterEach(() => {
		for (const d of loopDirs.splice(0)) rmSync(d, { recursive: true, force: true });
	});

	test("a routine fires at its time without any Notion schedule, once, and is offered again until acked", async () => {
		const { loop, pushed } = loopWith([STUDY]);
		const nine = Date.parse("2026-09-28T12:00:00Z");
		await loop.tick(nine - 60_000);
		expect(pushed).toHaveLength(0);
		await loop.tick(nine + 5_000);
		await loop.tick(nine + 65_000);
		expect(pushed.map((r) => r.title)).toEqual(["외국어 공부할 시간"]);
		expect(loop.pending(nine + 70_000).map((r) => r.id)).toEqual([pushed[0]?.id as string]);
		loop.ack(pushed[0]?.id as string, nine + 80_000);
		expect(loop.pending(nine + 90_000)).toEqual([]);
	});

	test("a test send goes out right away as its own reminder, and unknown routines are refused", async () => {
		const { loop, pushed } = loopWith([STUDY]);
		const now = Date.parse("2026-09-28T01:30:00Z");
		const sent = await loop.testRoutine("study", now);
		expect(sent).toMatchObject({ title: "외국어 공부할 시간", start: "2026-09-28T10:30:00+09:00" });
		expect(pushed).toEqual([sent as ReminderPayload]);
		expect(loop.pending(now).map((r) => r.id)).toEqual([sent?.id as string]);
		expect(await loop.testRoutine("nope", now)).toBeNull();
	});
});

describe("routines in Notion", () => {
	test("setup makes the repeating-reminders database with time, weekday, note and on/off columns", async () => {
		await createRoutinesDatabase("tok", "home", notion.base);
		const call = notion.calls.at(-1) as Call;
		const props = (call.body?.initial_data_source as { properties: Record<string, { multi_select?: { options: { name: string }[] } }> }).properties;
		expect(Object.keys(props).sort()).toEqual(Object.values(ROUTINE_PROP).sort());
		expect(props[ROUTINE_PROP.days]?.multi_select?.options.map((o) => o.name)).toEqual(["일", "월", "화", "수", "목", "금", "토"]);
	});

	test("routines round-trip through Notion; switched-off ones are left out unless asked for", async () => {
		const r = new NotionRoutines("tok", "ds2", notion.base);
		const study = await r.add({ title: "외국어 공부할 시간", time: "21:00", note: "앱으로 공부", days: [1, 3, 5] });
		expect(study).toMatchObject({ title: "외국어 공부할 시간", time: "21:00", note: "앱으로 공부", days: [1, 3, 5], active: true });
		const off = await r.add({ title: "쉬는 알림", time: "07:00" });
		await r.update(off.id, { active: false });
		expect((await r.list()).map((x) => x.title)).toEqual(["외국어 공부할 시간"]);
		expect((await r.list(true)).map((x) => x.title)).toEqual(["외국어 공부할 시간", "쉬는 알림"]);
		expect(planRoutines(await r.list(), Date.parse("2026-09-28T00:00:00Z"), Date.parse("2026-09-29T00:00:00Z"), "Asia/Seoul").map((p) => p.data.title)).toEqual(["외국어 공부할 시간"]);
	});
});

describe("notices respect the night", () => {
	test("a notice raised at 04:00 waits until 07:00 and survives the schedule sync; one at 09:00 goes out now", async () => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-quiet-"));
		const pushed: ReminderPayload[] = [];
		const loop = new ReminderLoop(new Store(dir), () => null, (r) => pushed.push(r), OPTS, () => []);
		const four = Date.parse("2026-09-28T19:00:00Z");
		const held = loop.notify("omo 5.0.2 시험 실패", "확인 필요", four);
		expect(held.deferredUntil).toBe("2026-09-28T22:00:00.000Z");
		await loop.tick(four + 60_000);
		expect(pushed).toHaveLength(0);
		await loop.tick(Date.parse("2026-09-28T22:00:30Z"));
		expect(pushed.map((r) => r.title)).toEqual(["omo 5.0.2 시험 실패"]);
		expect(loop.notify("낮 알림", "", Date.parse("2026-09-29T00:00:00Z")).deferredUntil).toBeNull();
		expect(pushed).toHaveLength(2);
		rmSync(dir, { recursive: true, force: true });
	});
});
