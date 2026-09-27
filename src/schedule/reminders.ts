import { existsSync, readFileSync } from "node:fs";
import { NotionSchedule, type ScheduleEvent } from "./notion.ts";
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
}

const LOOKBACK_MS = 60 * 60 * 1000;
const LOOKAHEAD_MS = 48 * 60 * 60 * 1000;
/** A reminder that came due longer ago than this (gateway was down) is skipped instead of shown late. */
const LATE_GRACE_MS = 30 * 60 * 1000;
const RESEND_WINDOW_MS = 12 * 60 * 60 * 1000;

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

export type ScheduleSource = () => Pick<NotionSchedule, "list"> | null;

/** Reads the token and the created database on every call, so running the setup CLI needs no gateway restart. */
export function fileScheduleSource(tokenFile: string, configFile: string): ScheduleSource {
	return () => {
		if (!existsSync(tokenFile) || !existsSync(configFile)) return null;
		const token = readFileSync(tokenFile, "utf8").trim();
		if (!token) return null;
		const cfg = JSON.parse(readFileSync(configFile, "utf8")) as ScheduleConfig;
		return cfg.dataSourceId ? new NotionSchedule(token, cfg.dataSourceId, cfg.apiBase ?? undefined) : null;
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
	) {}

	async tick(now: number): Promise<void> {
		try {
			const schedule = this.source();
			if (!schedule) return;
			const from = now - LOOKBACK_MS;
			const to = now + LOOKAHEAD_MS;
			// All-day events start at local midnight; widen the query by a day so today's are included.
			const events = await schedule.list(new Date(from - 24 * 60 * 60 * 1000), new Date(to));
			const planned = planReminders(events, this.opts).filter((p) => p.fireAt >= from && p.fireAt < to);
			this.store.syncReminders(planned, from, to);
			this.lastError = null;
		} catch (error) {
			this.lastError = error instanceof Error ? error.message : String(error);
			console.error(`reminders: schedule sync failed: ${this.lastError}`);
		}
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

	ack(id: string, now: number): boolean {
		return this.store.ackReminder(id, now);
	}
}
