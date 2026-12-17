/**
 * Local wall-clock math shared by the repeating reminders and the scheduled runs (improvement 477), so both
 * agree on what "09:00 every day" means in the gateway's time zone.
 */

/** Local "HH:MM", 00:00 to 23:59. */
export const ROUTINE_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
/** No zone is more than 14 hours from UTC, so a local wall time on a day is within this of the same digits read as UTC. */
const ZONE_REACH_MS = 14 * 60 * 60 * 1000;

/** When a scheduled run comes due; weekdays are 0 = Sunday. */
export type ScheduleRule =
	| { readonly kind: "once"; readonly date: string; readonly time: string }
	| { readonly kind: "daily"; readonly time: string }
	| { readonly kind: "weekly"; readonly days: readonly number[]; readonly time: string };

export type RuleCheck = { readonly ok: true; readonly rule: ScheduleRule } | { readonly ok: false; readonly code: "invalid_rule" | "once_in_past" };

/** "+09:00" for Asia/Seoul at `at`. */
export function utcOffset(timeZone: string, at: number): string {
	const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
	const m = /GMT([+-]\d{2}:\d{2})/.exec(name);
	return m ? (m[1] as string) : "+00:00";
}

/** The calendar day ("YYYY-MM-DD") `ms` falls on in the zone. */
export function localDay(ms: number, timeZone: string): string {
	return new Intl.DateTimeFormat("sv-SE", { timeZone }).format(ms);
}

// Reminders keep this 12:00Z-offset method; it misplaces 00:00-00:59 on daylight saving days (bug 623).
/** `hhmm` on `day` in the zone, using the offset in force at 12:00 UTC that day. */
export function localTimeAt(day: string, hhmm: string, timeZone: string): number {
	return Date.parse(`${day}T${hhmm}:00${utcOffset(timeZone, Date.parse(`${day}T12:00:00Z`))}`);
}

const wallFormats = new Map<string, Intl.DateTimeFormat>();

/** How far the zone's wall clock is ahead of UTC at `at`, in ms. */
function offsetMs(at: number, timeZone: string): number {
	let format = wallFormats.get(timeZone);
	if (!format) {
		format = new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
		wallFormats.set(timeZone, format);
	}
	const whole = Math.floor(at / 1000) * 1000;
	return Date.parse(`${format.format(whole).replace(" ", "T")}Z`) - whole;
}

/**
 * When a scheduled run for `hhmm` on local date `day` starts: the earliest instant whose local date is `day` and
 * local time is `hhmm` or later. A repeated time (clocks go back) gives its first occurrence; a skipped time
 * (clocks go forward) gives the first instant after the gap. Assumes at most one clock change within 14 hours.
 */
export function firstLocalInstant(day: string, hhmm: string, timeZone: string): number {
	const digits = Date.parse(`${day}T${hhmm}:00Z`);
	const before = offsetMs(digits - ZONE_REACH_MS, timeZone);
	const after = offsetMs(digits + ZONE_REACH_MS, timeZone);
	const exact = [digits - before, digits - after].filter((t) => offsetMs(t, timeZone) === digits - t);
	if (exact.length > 0) return Math.min(...exact);
	let lo = Math.floor((digits - ZONE_REACH_MS) / MINUTE_MS);
	let hi = Math.ceil((digits + ZONE_REACH_MS) / MINUTE_MS);
	while (hi - lo > 1) {
		const mid = Math.floor((lo + hi) / 2);
		if (offsetMs(mid * MINUTE_MS, timeZone) === before) lo = mid;
		else hi = mid;
	}
	return hi * MINUTE_MS;
}

/** Every local date that can hold an instant in [from, to), in order. */
export function localDaysAround(from: number, to: number, timeZone: string): Set<string> {
	const days = new Set<string>();
	for (let t = from - DAY_MS; t <= to + DAY_MS; t += DAY_MS / 2) days.add(localDay(t, timeZone));
	return days;
}

/** 0 = Sunday. */
export function weekday(day: string): number {
	return new Date(Date.parse(`${day}T12:00:00Z`)).getUTCDay();
}

/** Due times in [from, to), ascending, at most one per local day. */
export function occurrences(rule: ScheduleRule, from: number, to: number, timeZone: string): number[] {
	switch (rule.kind) {
		case "once": {
			const at = firstLocalInstant(rule.date, rule.time, timeZone);
			return at >= from && at < to ? [at] : [];
		}
		case "daily":
		case "weekly": {
			const out: number[] = [];
			for (const day of localDaysAround(from, to, timeZone)) {
				const at = firstLocalInstant(day, rule.time, timeZone);
				if (at < from || at >= to) continue;
				if (rule.kind === "weekly" && !rule.days.includes(weekday(day))) continue;
				out.push(at);
			}
			return out.sort((a, b) => a - b);
		}
		default:
			return assertNever(rule);
	}
}

function assertNever(value: never): never {
	throw new Error(`unknown schedule rule: ${JSON.stringify(value)}`);
}

function isCalendarDate(date: string): boolean {
	if (!DATE.test(date)) return false;
	const ms = Date.parse(`${date}T00:00:00Z`);
	return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === date;
}

function isWeekdayList(days: unknown): days is number[] {
	return Array.isArray(days) && days.length > 0 && new Set(days).size === days.length && days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6);
}

/** Parses an untrusted rule; a `once` rule whose moment is at or before `now` is refused as `once_in_past`. */
export function validateRule(input: unknown, now: number, timeZone: string): RuleCheck {
	const invalid: RuleCheck = { ok: false, code: "invalid_rule" };
	if (typeof input !== "object" || input === null || !("kind" in input) || !("time" in input)) return invalid;
	const { kind, time } = input;
	if (typeof time !== "string" || !ROUTINE_TIME.test(time)) return invalid;
	switch (kind) {
		case "daily":
			return { ok: true, rule: { kind, time } };
		case "weekly": {
			const days = "days" in input ? input.days : undefined;
			return isWeekdayList(days) ? { ok: true, rule: { kind, days: [...days].sort((a, b) => a - b), time } } : invalid;
		}
		case "once": {
			const date = "date" in input ? input.date : undefined;
			if (typeof date !== "string" || !isCalendarDate(date)) return invalid;
			return firstLocalInstant(date, time, timeZone) <= now ? { ok: false, code: "once_in_past" } : { ok: true, rule: { kind, date, time } };
		}
		default:
			return invalid;
	}
}
