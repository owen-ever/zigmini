/**
 * Local wall-clock math shared by the repeating reminders and the scheduled runs (improvement 477), so both
 * agree on what "09:00 every day" means in the gateway's time zone.
 */

/** Local "HH:MM", 00:00 to 23:59. */
export const ROUTINE_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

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

/**
 * `hhmm` on `day` in the zone. The offset is the one in force at 12:00 UTC that day, so a daylight saving day
 * still gets exactly one moment: a skipped or repeated local time maps to a single instant.
 */
export function localTimeAt(day: string, hhmm: string, timeZone: string): number {
	return Date.parse(`${day}T${hhmm}:00${utcOffset(timeZone, Date.parse(`${day}T12:00:00Z`))}`);
}

function weekday(day: string): number {
	return new Date(Date.parse(`${day}T12:00:00Z`)).getUTCDay();
}

/** Due times in [from, to), ascending, at most one per local day. */
export function occurrences(rule: ScheduleRule, from: number, to: number, timeZone: string): number[] {
	switch (rule.kind) {
		case "once": {
			const at = localTimeAt(rule.date, rule.time, timeZone);
			return at >= from && at < to ? [at] : [];
		}
		case "daily":
		case "weekly": {
			const days = new Set<string>();
			for (let t = from - DAY_MS; t <= to + DAY_MS; t += DAY_MS / 2) days.add(localDay(t, timeZone));
			const out: number[] = [];
			for (const day of days) {
				const at = localTimeAt(day, rule.time, timeZone);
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
			return localTimeAt(date, time, timeZone) <= now ? { ok: false, code: "once_in_past" } : { ok: true, rule: { kind, date, time } };
		}
		default:
			return invalid;
	}
}
