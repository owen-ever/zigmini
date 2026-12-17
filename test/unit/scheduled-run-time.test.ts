import { describe, expect, test } from "bun:test";
import { localDay, localTimeAt, occurrences, type ScheduleRule, validateRule } from "../../src/schedule/run-time.ts";

// Improvement 477: scheduled runs and the repeating reminders share one local-time rule. Every time here is fixed;
// `now` is always passed in, never read from the clock.
const SEOUL = "Asia/Seoul";
const NEW_YORK = "America/New_York";
const iso = (list: number[]) => list.map((t) => new Date(t).toISOString());

describe("local time math", () => {
	test("localDay is the calendar day in the zone; localTimeAt is that day's HH:MM in the zone", () => {
		expect(localDay(Date.parse("2026-12-06T15:30:00Z"), SEOUL)).toBe("2026-12-07");
		expect(localDay(Date.parse("2026-12-06T15:30:00Z"), NEW_YORK)).toBe("2026-12-06");
		expect(new Date(localTimeAt("2026-12-07", "09:00", SEOUL)).toISOString()).toBe("2026-12-07T00:00:00.000Z");
		expect(new Date(localTimeAt("2026-07-01", "09:00", NEW_YORK)).toISOString()).toBe("2026-07-01T13:00:00.000Z");
	});
});

describe("occurrences", () => {
	const FROM = Date.parse("2026-12-07T00:00:00+09:00"); // a Monday in Seoul
	const DAY = 24 * 60 * 60 * 1000;

	test("daily 09:00 over three Seoul days: one run per day at 09:00+09:00, in order", () => {
		const rule: ScheduleRule = { kind: "daily", time: "09:00" };
		expect(iso(occurrences(rule, FROM, FROM + 3 * DAY, SEOUL))).toEqual(["2026-12-07T00:00:00.000Z", "2026-12-08T00:00:00.000Z", "2026-12-09T00:00:00.000Z"]);
	});

	test("the window is from inclusive, to exclusive", () => {
		const rule: ScheduleRule = { kind: "daily", time: "09:00" };
		const nine = Date.parse("2026-12-07T09:00:00+09:00");
		expect(iso(occurrences(rule, nine, nine + DAY, SEOUL))).toEqual(["2026-12-07T00:00:00.000Z"]);
		expect(occurrences(rule, nine + 1, nine + DAY, SEOUL)).toEqual([]);
	});

	test("weekly Monday and Wednesday over one week: two runs", () => {
		const rule: ScheduleRule = { kind: "weekly", days: [1, 3], time: "09:00" };
		expect(iso(occurrences(rule, FROM, FROM + 7 * DAY, SEOUL))).toEqual(["2026-12-07T00:00:00.000Z", "2026-12-09T00:00:00.000Z"]);
	});

	test("once runs only when its moment is in the window; a past date gives none", () => {
		expect(iso(occurrences({ kind: "once", date: "2026-12-08", time: "18:30" }, FROM, FROM + 3 * DAY, SEOUL))).toEqual(["2026-12-08T09:30:00.000Z"]);
		expect(occurrences({ kind: "once", date: "2026-12-01", time: "09:00" }, FROM, FROM + 3 * DAY, SEOUL)).toEqual([]);
	});

	test.each([
		["spring forward, 09:00 exists once", "2026-03-08", "2026-03-09", "09:00", ["2026-03-08T13:00:00.000Z"]],
		["spring forward, 02:30 does not exist locally", "2026-03-08", "2026-03-09", "02:30", ["2026-03-08T06:30:00.000Z"]],
		["fall back, 01:30 happens twice locally", "2026-11-01", "2026-11-02", "01:30", ["2026-11-01T06:30:00.000Z"]],
	])("daylight saving day in New York (%s): exactly one run that local day", (_name, day, next, time, want) => {
		const from = localTimeAt(day, "00:00", NEW_YORK);
		const to = localTimeAt(next, "00:00", NEW_YORK);
		expect(iso(occurrences({ kind: "daily", time }, from, to, NEW_YORK))).toEqual(want);
	});
});

describe("validateRule", () => {
	const NOW = Date.parse("2026-12-07T10:00:00+09:00");

	test.each([
		["hour 24", { kind: "daily", time: "24:00" }],
		["one-digit hour", { kind: "daily", time: "9:00" }],
		["no weekdays", { kind: "weekly", days: [], time: "09:00" }],
		["weekday 7", { kind: "weekly", days: [7], time: "09:00" }],
		["repeated weekday", { kind: "weekly", days: [1, 1], time: "09:00" }],
		["fractional weekday", { kind: "weekly", days: [1.5], time: "09:00" }],
		["days not a list", { kind: "weekly", days: "1,3", time: "09:00" }],
		["no such calendar date", { kind: "once", date: "2026-02-30", time: "09:00" }],
		["badly shaped date", { kind: "once", date: "2026-2-3", time: "09:00" }],
		["unknown kind", { kind: "hourly", time: "09:00" }],
		["not an object", "daily 09:00"],
		["null", null],
	])("%s is invalid_rule", (_name, input) => {
		expect(validateRule(input, NOW, SEOUL)).toEqual({ ok: false, code: "invalid_rule" });
	});

	test("a once rule at or before now is once_in_past; a later one is accepted", () => {
		expect(validateRule({ kind: "once", date: "2026-12-07", time: "10:00" }, NOW, SEOUL)).toEqual({ ok: false, code: "once_in_past" });
		expect(validateRule({ kind: "once", date: "2026-12-06", time: "23:00" }, NOW, SEOUL)).toEqual({ ok: false, code: "once_in_past" });
		expect(validateRule({ kind: "once", date: "2026-12-07", time: "10:01" }, NOW, SEOUL)).toEqual({ ok: true, rule: { kind: "once", date: "2026-12-07", time: "10:01" } });
	});

	test("valid rules come back with only their own fields, weekdays in order", () => {
		expect(validateRule({ kind: "daily", time: "00:00", extra: 1 }, NOW, SEOUL)).toEqual({ ok: true, rule: { kind: "daily", time: "00:00" } });
		expect(validateRule({ kind: "weekly", days: [6, 0, 3], time: "23:59" }, NOW, SEOUL)).toEqual({ ok: true, rule: { kind: "weekly", days: [0, 3, 6], time: "23:59" } });
		expect(validateRule({ kind: "once", date: "2028-02-29", time: "09:00" }, NOW, SEOUL)).toEqual({ ok: true, rule: { kind: "once", date: "2028-02-29", time: "09:00" } });
	});
});
