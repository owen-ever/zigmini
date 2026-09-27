import { existsSync, readFileSync } from "node:fs";
import { NotionRoutines, NotionSchedule, type ScheduleEvent } from "./notion.ts";
import type { Store } from "../store.ts";

/** What the phone gets in a `reminder` envelope (the app's contract). */
export interface ReminderPayload {
	id: string;
	title: string;
	start: string;
	end: string | null;
	allDay: boolean;
	minutesBefore: number;
	note: string;
}

export interface PlannedReminder {
	id: string;
	fireAt: number;
	data: ReminderPayload;
}

export interface ReminderOptions {
	defaultMinutes: number;
	timeZone: string;
	/** Local hour an all-day event is announced on its day. */
	allDayHour: number;
}

/** Where the host CLI stores the database it created: `<dataDir>/schedule.json`. */
export interface ScheduleConfig {
	databaseId: string;
	dataSourceId: string;
	url?: string | null;
	/** Only for end-to-end checks against a stand-in server; normally absent (api.notion.com). */
	apiBase?: string | null;
	/** The repeating-reminders database, created by `cli.ts routine-setup`. */
	routines?: { databaseId: string; dataSourceId: string; url?: string | null };
}

const LOOKBACK_MS = 60 * 60 * 1000;
const LOOKAHEAD_MS = 48 * 60 * 60 * 1000;
/** A reminder that came due longer ago than this (gateway was down) is skipped instead of shown late. */
const LATE_GRACE_MS = 30 * 60 * 1000;
const RESEND_WINDOW_MS = 12 * 60 * 60 * 1000;
/** Notices raised before this local hour are held until it. */
const QUIET_END_HOUR = 7;

/** "+09:00" for Asia/Seoul at `at`. */
export function utcOffset(timeZone: string, at: number): string {
	const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
	const m = /GMT([+-]\d{2}:\d{2})/.exec(name);
	return m ? (m[1] as string) : "+00:00";
}

/** Reminder id changes when the event's time or lead changes, so a moved event gets a fresh reminder. */
export function planReminders(events: ScheduleEvent[], opts: ReminderOptions): PlannedReminder[] {
	const planned: PlannedReminder[] = [];
	for (const e of events) {
		const minutes = e.remindMinutes ?? opts.defaultMinutes;
		if (minutes < 0) continue;
		let fireAt: number;
		if (e.allDay) {
			const day = e.start.slice(0, 10);
			const hour = String(opts.allDayHour).padStart(2, "0");
			fireAt = Date.parse(`${day}T${hour}:00:00${utcOffset(opts.timeZone, Date.parse(`${day}T12:00:00Z`))}`);
		} else {
			fireAt = Date.parse(e.start) - minutes * 60_000;
		}
		if (!Number.isFinite(fireAt)) continue;
		planned.push({
			id: `${e.id}@${new Date(fireAt).toISOString()}`,
			fireAt,
			data: { id: "", title: e.title, start: e.start, end: e.end, allDay: e.allDay, minutesBefore: e.allDay ? 0 : minutes, note: e.note },
		});
	}
	for (const p of planned) p.data.id = p.id;
	return planned;
}

/** A reminder that repeats at the same local time, e.g. the nightly study nudge. Kept in the Notion "지그미니 반복 알림" database. */
export interface Routine {
	id: string;
	/** Local "HH:MM" in the gateway's time zone. */
	time: string;
	title: string;
	note?: string;
	/** Weekdays it runs on, 0 = Sunday; every day when absent. */
	days?: number[];
}

const ROUTINE_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

function localDay(ms: number, timeZone: string): string {
	return new Intl.DateTimeFormat("sv-SE", { timeZone }).format(ms);
}

function routinePayload(r: Routine, id: string, fireAt: number, timeZone: string): ReminderPayload {
	const offset = utcOffset(timeZone, fireAt);
	const local = new Date(fireAt + offsetMinutes(offset) * 60_000).toISOString().slice(0, 19);
	return { id, title: r.title, start: `${local}${offset}`, end: null, allDay: false, minutesBefore: 0, note: r.note ?? "" };
}

function offsetMinutes(offset: string): number {
	const m = /^([+-])(\d{2}):(\d{2})$/.exec(offset);
	return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}

/** Every occurrence of the routines with a fire time in [from, to); the id carries the occurrence time. */
export function planRoutines(routines: Routine[], from: number, to: number, timeZone: string): PlannedReminder[] {
	const planned: PlannedReminder[] = [];
	const days = new Set<string>();
	for (let t = from - 24 * 60 * 60 * 1000; t <= to + 24 * 60 * 60 * 1000; t += 12 * 60 * 60 * 1000) days.add(localDay(t, timeZone));
	for (const r of routines) {
		if (!ROUTINE_TIME.test(r.time)) continue;
		for (const day of days) {
			const fireAt = Date.parse(`${day}T${r.time}:00${utcOffset(timeZone, Date.parse(`${day}T12:00:00Z`))}`);
			if (fireAt < from || fireAt >= to) continue;
			if (r.days && !r.days.includes(new Date(Date.parse(`${day}T12:00:00Z`)).getUTCDay())) continue;
			const id = `routine:${r.id}@${new Date(fireAt).toISOString()}`;
			planned.push({ id, fireAt, data: routinePayload(r, id, fireAt, timeZone) });
		}
	}
	return planned.sort((a, b) => a.fireAt - b.fireAt);
}

export type RoutineSource = () => Promise<Routine[]> | Routine[];

function readNotionConfig(tokenFile: string, configFile: string): { token: string; cfg: ScheduleConfig } | null {
	if (!existsSync(tokenFile) || !existsSync(configFile)) return null;
	const token = readFileSync(tokenFile, "utf8").trim();
	return token ? { token, cfg: JSON.parse(readFileSync(configFile, "utf8")) as ScheduleConfig } : null;
}

/** Active routines from Notion, read on every call (so edits in Notion apply within a minute); none until set up. */
export function notionRoutineSource(tokenFile: string, configFile: string): RoutineSource {
	return async () => {
		const found = readNotionConfig(tokenFile, configFile);
		const ds = found?.cfg.routines?.dataSourceId;
		return found && ds ? new NotionRoutines(found.token, ds, found.cfg.apiBase ?? undefined).list() : [];
	};
}

export type ScheduleSource = () => Pick<NotionSchedule, "list"> | null;

/** Reads the token and the created database on every call, so running the setup CLI needs no gateway restart. */
export function fileScheduleSource(tokenFile: string, configFile: string): ScheduleSource {
	return () => {
		const found = readNotionConfig(tokenFile, configFile);
		return found?.cfg.dataSourceId ? new NotionSchedule(found.token, found.cfg.dataSourceId, found.cfg.apiBase ?? undefined) : null;
	};
}

/**
 * Polls the schedule, keeps the planned reminders in the store, and pushes the ones that come due.
 * Every fired reminder stays "unacked" until a phone confirms it, and is re-sent when an app connects.
 */
export class ReminderLoop {
	lastError: string | null = null;

	constructor(
		private readonly store: Store,
		private readonly source: ScheduleSource,
		private readonly push: (reminder: ReminderPayload) => void,
		private readonly opts: ReminderOptions,
		private readonly routines: RoutineSource = () => [],
	) {}

	async tick(now: number): Promise<void> {
		const from = now - LOOKBACK_MS;
		const to = now + LOOKAHEAD_MS;
		const errors: string[] = [];
		let events: PlannedReminder[] | null = [];
		try {
			const schedule = this.source();
			// All-day events start at local midnight; widen the query by a day so today's are included.
			if (schedule) events = planReminders(await schedule.list(new Date(from - 24 * 60 * 60 * 1000), new Date(to)), this.opts);
		} catch (error) {
			events = null;
			errors.push(`schedule: ${error instanceof Error ? error.message : String(error)}`);
		}
		let routines: PlannedReminder[] | null;
		try {
			routines = planRoutines(await this.routines(), from, to, this.opts.timeZone);
		} catch (error) {
			routines = null;
			errors.push(`routines: ${error instanceof Error ? error.message : String(error)}`);
		}
		const planned = [...(events ?? []), ...(routines ?? [])].filter((p) => p.fireAt >= from && p.fireAt < to);
		// A source that failed this round must not have its pending reminders dropped: then only add, never prune.
		if (events && routines) this.store.syncReminders(planned, from, to);
		else this.store.upsertReminders(planned);
		this.lastError = errors.length ? errors.join("; ") : null;
		if (this.lastError) console.error(`reminders: ${this.lastError}`);
		for (const due of this.store.dueReminders(now)) {
			if (now - due.fireAt > LATE_GRACE_MS) {
				this.store.markReminderFired(due.id, now, true);
				continue;
			}
			this.store.markReminderFired(due.id, now);
			this.push(due.data as ReminderPayload);
		}
	}

	pending(now: number): ReminderPayload[] {
		return this.store.unackedReminders(now - RESEND_WINDOW_MS).map((r) => r.data as ReminderPayload);
	}

	/** Sends one occurrence of a routine right now (to see how it looks on the phone); null if there is no such routine. */
	async testRoutine(routineId: string, now: number): Promise<ReminderPayload | null> {
		const routine = (await this.routines()).find((r) => r.id === routineId);
		if (!routine) return null;
		return this.sendNow(`test:${routine.id}@${new Date(now).toISOString()}`, routine.title, routine.note ?? "", now);
	}

	/**
	 * A one-off phone notification (e.g. the nightly omo check), re-offered until a phone acks it.
	 * redacted wants nothing at night: one raised before 07:00 local time waits until 07:00.
	 */
	notify(title: string, note: string, now: number): { sent: ReminderPayload; deferredUntil: string | null } {
		const id = `notice:${new Date(now).toISOString()}`;
		const day = localDay(now, this.opts.timeZone);
		const quietEnd = Date.parse(`${day}T${String(QUIET_END_HOUR).padStart(2, "0")}:00:00${utcOffset(this.opts.timeZone, now)}`);
		if (now < quietEnd) {
			const data = routinePayload({ id, time: "00:00", title, note }, id, quietEnd, this.opts.timeZone);
			this.store.upsertReminders([{ id, fireAt: quietEnd, data }]);
			return { sent: data, deferredUntil: new Date(quietEnd).toISOString() };
		}
		return { sent: this.sendNow(id, title, note, now), deferredUntil: null };
	}

	private sendNow(id: string, title: string, note: string, now: number): ReminderPayload {
		const data = routinePayload({ id, time: "00:00", title, note }, id, now, this.opts.timeZone);
		this.store.upsertReminders([{ id, fireAt: now, data }]);
		this.store.markReminderFired(id, now);
		this.push(data);
		return data;
	}

	ack(id: string, now: number): boolean {
		return this.store.ackReminder(id, now);
	}
}
