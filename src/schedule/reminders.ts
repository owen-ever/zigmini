import type { Store } from "../store.ts";
import { utcOffset } from "./run-time.ts";

/**
 * What the phone gets in a `reminder` envelope (the app's contract). Installed apps read every field, and a newer app
 * still shows the calendar reminders an older gateway sends, so the shape stays as it is.
 */
export interface ReminderPayload {
	id: string;
	title: string;
	start: string;
	end: string | null;
	allDay: boolean;
	minutesBefore: number;
	note: string;
}

/** A sent notice no phone acked is offered again on an app's hello for this long. */
const RESEND_WINDOW_MS = 12 * 60 * 60 * 1000;

function offsetMinutes(offset: string): number {
	const m = /^([+-])(\d{2}):(\d{2})$/.exec(offset);
	return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}

/** `at` as local time with its offset in the zone, e.g. "2026-09-28T04:00:00+09:00". */
function localStart(at: number, timeZone: string): string {
	const offset = utcOffset(timeZone, at);
	return `${new Date(at + offsetMinutes(offset) * 60_000).toISOString().slice(0, 19)}${offset}`;
}

/**
 * One-off phone notices (POST /api/notify, scheduled runs, the engine schema notice, the omo check). Each is pushed at
 * once and stays "unacked" until a phone confirms it; an app that connects meanwhile gets it again. Muting at night is
 * the app's job.
 */
export class PhoneReminders {
	constructor(
		private readonly store: Store,
		private readonly push: (reminder: ReminderPayload) => void,
		private readonly timeZone: string,
	) {}

	// Improvement 477: a caller that sends several notices in one tick passes a key, so their ids (notice:<key>) never collide.
	notify(title: string, note: string, now: number, key: string = new Date(now).toISOString()): { sent: ReminderPayload } {
		const id = `notice:${key}`;
		const sent: ReminderPayload = { id, title, start: localStart(now, this.timeZone), end: null, allDay: false, minutesBefore: 0, note };
		this.store.recordSentReminder(id, now, sent);
		this.push(sent);
		return { sent };
	}

	pending(now: number): ReminderPayload[] {
		return this.store.unackedReminders(now - RESEND_WINDOW_MS).map((r) => r.data as ReminderPayload);
	}

	ack(id: string, now: number): boolean {
		return this.store.ackReminder(id, now);
	}
}
