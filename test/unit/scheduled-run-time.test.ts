import { describe, expect, test } from "bun:test";
import { localDay, localTimeAt, occurrences, type ScheduleRule, validateRule } from "../../src/schedule/run-time.ts";

// Improvement 477: scheduled runs and the repeating reminders share one local-time rule. Every time here is fixed;
// `now` is always passed in, never read from the clock.
const SEOUL = "Asia/Seoul";
const NEW_YORK = "America/New_York";
const iso = (list: number[]) => list.map((t) => new Date(t).toISOString());

/** The local wall clock at `t` as ["YYYY-MM-DD", "HH:MM"], computed here independently of the module under test. */
function wall(t: number, timeZone: string): [string, string] {
	const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(t);
	const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
	return [`${get("year")}-${get("month")}-${get("day")}`, `${get("hour")}:${get("minute")}`];
}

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

	// Rule (orchestrator decision, attempt 2): a run for HH:MM on local date D starts at the earliest instant whose
	// local date is D and local time is HH:MM or later. A repeated time runs at its first occurrence; a skipped time
	// runs at the first instant after the gap.
	test.each([
		[NEW_YORK, "2026-03-08", "00:00", "2026-03-08T05:00:00.000Z"],
		[NEW_YORK, "2026-03-08", "00:30", "2026-03-08T05:30:00.000Z"],
		[NEW_YORK, "2026-03-08", "02:30", "2026-03-08T07:00:00.000Z"],
		[NEW_YORK, "2026-03-08", "09:00", "2026-03-08T13:00:00.000Z"],
		[NEW_YORK, "2026-11-01", "00:00", "2026-11-01T04:00:00.000Z"],
		[NEW_YORK, "2026-11-01", "00:30", "2026-11-01T04:30:00.000Z"],
		[NEW_YORK, "2026-11-01", "01:30", "2026-11-01T05:30:00.000Z"],
		["Europe/Berlin", "2026-03-29", "00:00", "2026-03-28T23:00:00.000Z"],
		["Europe/Berlin", "2026-03-29", "00:30", "2026-03-28T23:30:00.000Z"],
		["Europe/Berlin", "2026-03-29", "02:30", "2026-03-29T01:00:00.000Z"],
		["Europe/Berlin", "2026-10-25", "00:00", "2026-10-24T22:00:00.000Z"],
		["Europe/Berlin", "2026-10-25", "00:30", "2026-10-24T22:30:00.000Z"],
		["Europe/Berlin", "2026-10-25", "02:30", "2026-10-25T00:30:00.000Z"],
		["Australia/Lord_Howe", "2026-10-04", "00:00", "2026-10-03T13:30:00.000Z"],
		["Australia/Lord_Howe", "2026-10-04", "00:30", "2026-10-03T14:00:00.000Z"],
		["Australia/Lord_Howe", "2026-10-04", "02:15", "2026-10-03T15:30:00.000Z"],
		["Australia/Lord_Howe", "2026-04-05", "00:00", "2026-04-04T13:00:00.000Z"],
		["Australia/Lord_Howe", "2026-04-05", "00:30", "2026-04-04T13:30:00.000Z"],
		["Australia/Lord_Howe", "2026-04-05", "01:45", "2026-04-04T14:45:00.000Z"],
	])("daylight saving day: %s %s daily %s runs exactly once that local day, at %s", (zone, day, time, want) => {
		const from = Date.parse(`${day}T00:00:00Z`) - DAY;
		const found = occurrences({ kind: "daily", time }, from, from + 3 * DAY, zone).filter((t) => wall(t, zone)[0] === day);
		expect(iso(found)).toEqual([want]);
	});

	test.each(["Asia/Seoul", NEW_YORK, "Europe/Berlin", "Australia/Lord_Howe", "UTC"])("every day of 2026 in %s: one run per local date at the local time, or at the first instant after a gap", (zone) => {
		const from = Date.parse("2025-12-31T00:00:00Z");
		const to = Date.parse("2027-01-02T00:00:00Z");
		for (const time of ["00:00", "00:30", "01:30", "02:30", "03:00", "09:00", "23:59"]) {
			const perDay = new Map<string, number>();
			const problems: string[] = [];
			for (const t of occurrences({ kind: "daily", time }, from, to, zone)) {
				const [day, clock] = wall(t, zone);
				perDay.set(day, (perDay.get(day) ?? 0) + 1);
				if (clock < time) problems.push(`${time} ${iso([t])[0]}: runs before the time (${day} ${clock})`);
				if (clock > time && wall(t - 60_000, zone)[1] >= time) problems.push(`${time} ${iso([t])[0]}: late but not right after a gap (${day} ${clock})`);
				for (const back of [60_000, 30 * 60_000, 60 * 60_000]) {
					const [d, c] = wall(t - back, zone);
					if (d === day && c >= time) problems.push(`${time} ${iso([t])[0]}: an earlier instant ${back / 60_000} min before already reached ${time}`);
				}
			}
			for (let ms = Date.parse("2026-01-01T12:00:00Z"); ms < Date.parse("2027-01-01T00:00:00Z"); ms += DAY) {
				const day = new Date(ms).toISOString().slice(0, 10);
				if (perDay.get(day) !== 1) problems.push(`${time} ${day}: ${perDay.get(day) ?? 0} runs`);
			}
			expect(problems).toEqual([]);
		}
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
		const newYorkNow = Date.parse("2026-11-01T04:15:00Z"); // 00:15 EDT on the fall-back day
		expect(validateRule({ kind: "once", date: "2026-11-01", time: "00:00" }, newYorkNow, NEW_YORK)).toEqual({ ok: false, code: "once_in_past" });
		expect(validateRule({ kind: "once", date: "2026-11-01", time: "00:30" }, newYorkNow, NEW_YORK)).toMatchObject({ ok: true });
	});

	test("valid rules come back with only their own fields, weekdays in order", () => {
		expect(validateRule({ kind: "daily", time: "00:00", extra: 1 }, NOW, SEOUL)).toEqual({ ok: true, rule: { kind: "daily", time: "00:00" } });
		expect(validateRule({ kind: "weekly", days: [6, 0, 3], time: "23:59" }, NOW, SEOUL)).toEqual({ ok: true, rule: { kind: "weekly", days: [0, 3, 6], time: "23:59" } });
		expect(validateRule({ kind: "once", date: "2028-02-29", time: "09:00" }, NOW, SEOUL)).toEqual({ ok: true, rule: { kind: "once", date: "2028-02-29", time: "09:00" } });
	});
});
