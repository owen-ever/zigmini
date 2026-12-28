import { openWorks } from "./heavy-capacity-publisher.ts";
import type { HeavyHolder, HeavyWait } from "./heavy-slots.ts";
import { occurrences } from "./schedule/run-time.ts";
import { say, type Text } from "./server-text.ts";
import type { Store, WorkItem } from "./store.ts";
import type { Verdict, WatchState } from "./work-watch.ts";

/**
 * Work 0f5a41be: main books one look at a work for a set time (the tool zgw_work_check) instead of a timer or monitor of its own.
 * The gateway keeps the bookings, so they outlive a new main session, a restart and an update. At its time it judges the work by
 * rules, records one update and wakes main as a watcher alert does; the state of the work never changes here.
 */
export const WORK_CHECK_SETTING = "works.checks";
export const CHECK_REASON_MAX = 300;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const MINUTES_MAX = DAY_MS / MINUTE_MS;
/** A check this far behind its time says so: the gateway was off or the engine was away. */
const LATE_MS = MINUTE_MS;
/** A row of zgw_work_list stays small. */
const ROW_TEXT_MAX = 120;

export interface CheckEntry {
	readonly work: string;
	/** When the gateway looks at the work (ISO). */
	readonly at: string;
	readonly reason: string;
}

export class WorkCheckError extends Error {
	constructor(readonly code: string, readonly status: number, readonly detail: string) {
		super(code);
	}
}

const refuse = (code: string, detail: string): never => { throw new WorkCheckError(code, 400, detail); };

/** An ISO time names its zone: without one it would silently mean the zone of the gateway's process. */
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function checkTime({ in_minutes: minutes, at }: Readonly<Record<string, unknown>>, now: number, timeZone: string): number {
	if ((minutes === undefined) === (at === undefined)) return refuse("invalid_check_time", "Give exactly one of in_minutes and at.");
	if (minutes !== undefined) {
		if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 1 || minutes > MINUTES_MAX) {
			return refuse("invalid_check_time", `in_minutes is a whole number above zero and at most ${MINUTES_MAX}.`);
		}
		return now + minutes * MINUTE_MS;
	}
	const text = typeof at === "string" ? at.trim() : "";
	// Two days hold the next time the clock shows it, also when a clock change makes a day longer. Now itself is not next.
	if (CLOCK_TIME.test(text)) return occurrences({ kind: "daily", time: text }, now + 1, now + 2 * DAY_MS, timeZone)[0]!;
	const time = ISO_TIME.test(text) ? Date.parse(text) : Number.NaN;
	if (Number.isNaN(time)) return refuse("invalid_check_time", `at is HH:MM (time zone ${timeZone}) or an ISO time with its zone, such as ${new Date(now + MINUTE_MS).toISOString()}.`);
	if (time <= now || time > now + DAY_MS) return refuse("check_time_out_of_range", "An ISO time in at must be later than now and at most a day away.");
	return time;
}

/** What a zgw_work_check call asks for: a booking, or null for `cancel: true`. */
export function checkRequest(payload: Readonly<Record<string, unknown>>, now: number, timeZone: string): { readonly at: number; readonly reason: string } | null {
	const { cancel, reason } = payload;
	if (cancel !== undefined && typeof cancel !== "boolean") return refuse("invalid_check_cancel", "cancel is a boolean.");
	if (cancel === true) {
		if (payload.in_minutes !== undefined || payload.at !== undefined) return refuse("invalid_check_cancel", "Give cancel without a time. A new booking replaces the old one by itself.");
		return null;
	}
	const at = checkTime(payload, now, timeZone);
	const why = typeof reason === "string" ? reason.trim() : "";
	if (why === "" || why.length > CHECK_REASON_MAX) return refuse("invalid_check_reason", `reason says what to look at then, in ${CHECK_REASON_MAX} characters at most.`);
	return { at, reason: why };
}

/** Throws for null; parse() below, the only caller, reads that as no entries too. */
function isEntry(value: unknown): value is CheckEntry {
	const { work, at, reason } = value as Partial<Record<keyof CheckEntry, unknown>>;
	return typeof work === "string" && typeof at === "string" && !Number.isNaN(Date.parse(at)) && typeof reason === "string";
}

/** A broken value reads as no bookings: the watcher still wakes main for every work. */
function parse(text: string | null): CheckEntry[] {
	try {
		const value: unknown = JSON.parse(text ?? "[]");
		return Array.isArray(value) && value.every(isEntry) ? value : [];
	} catch {
		return [];
	}
}

const STATES: Readonly<Record<WatchState, Text>> = {
	running: { en: "running", ko: "실행 중" },
	waiting: { en: "waiting", ko: "대기 중" },
	waiting_input: { en: "waiting for a person's answer", ko: "사람의 답을 기다리는 중" },
	unresponsive: { en: "no response", ko: "응답 없음" },
	broken: { en: "failed", ko: "고장" },
	completed: { en: "completed", ko: "완료" },
	failed: { en: "failed", ko: "실패" },
	cancelled: { en: "cancelled", ko: "취소됨" },
	unknown: { en: "not known yet", ko: "아직 모름" },
};
const SUMMARY: Text = {
	en: "Booked check: {reason}\nState: {state}. Last record: {last}. Child tasks running: {children}. Heavy command: {heavy}.",
	ko: "예약한 확인: {reason}\n상태: {state}. 마지막 기록: {last}. 실행 중인 하위 작업: {children}. 무거운 명령: {heavy}.",
};
const LATE: Text = {
	en: "The check was due at {due}. The gateway or its engine was not running then.",
	ko: "확인 예정 시각은 {due}이었습니다. 그때 게이트웨이나 엔진이 실행 중이 아니었습니다.",
};
const UNKNOWN: Text = { en: "unknown", ko: "모름" };
const NONE: Text = { en: "none", ko: "없음" };
const HEAVY_RUNNING: Text = { en: "running ({kind})", ko: "실행 중({kind})" };
const HEAVY_WAITING: Text = { en: "waiting for a slot ({kind})", ko: "슬롯 대기 중({kind})" };

function shorten(text: string): string {
	return text.length > ROW_TEXT_MAX ? `${text.slice(0, ROW_TEXT_MAX - 1)}…` : text;
}

const iso = (ms: number | null): string | null => ms === null || !Number.isFinite(ms) ? null : new Date(ms).toISOString();

export interface WorkCheckDeps {
	readonly store: Pick<Store, "getSetting" | "setSetting" | "listConversations" | "openWorks" | "latestWorkCommand" | "recordWatchAlert">;
	/** The watcher's judgement now; its reason is omo_not_ready while the engine is away. */
	readonly verdict: (work: WorkItem) => Verdict;
	/** Running sub-tasks of a work, null while unknown. */
	readonly children: (workId: string) => number | null;
	readonly heavy: (work: WorkItem) => { readonly holding: readonly Pick<HeavyHolder, "kind">[]; readonly waiting: readonly Pick<HeavyWait, "kind">[] };
	/** The last activity in the work's session file (ms), null while unknown. */
	readonly lastRecordAt: (work: WorkItem) => number | null;
	/** Wakes main for a recorded update, the same way as a watcher alert. */
	readonly wake: (work: WorkItem) => void;
	/** A booking was made or taken back: whether main may rest for the work is judged again (src/main-waits.ts). */
	readonly changed?: () => void;
	readonly timeZone: string;
	readonly now: () => number;
	readonly log: (line: string) => void;
	/** Runs `run` once after `ms`; the answer takes it back. */
	readonly after?: (run: () => void, ms: number) => () => void;
}

function afterTimeout(run: () => void, ms: number): () => void {
	const timer = setTimeout(run, ms);
	timer.unref?.();
	return () => clearTimeout(timer);
}

export class WorkChecks {
	private disarm: (() => void) | null = null;
	private stopped = false;

	constructor(private readonly deps: WorkCheckDeps) {}

	/** Whether main booked a look at this work that is still to come. */
	pending(workId: string): boolean {
		return this.entry(workId) !== undefined;
	}

	/** The tool call of main for its own work: books, replaces or cancels the one check of the work. */
	apply(work: WorkItem, payload: Readonly<Record<string, unknown>>) {
		const request = checkRequest(payload, this.deps.now(), this.deps.timeZone);
		const entries = this.entries();
		const previous = entries.find((entry) => entry.work === work.id);
		const others = entries.filter((entry) => entry.work !== work.id);
		const replaced = previous ? { at: previous.at, reason: previous.reason } : null;
		if (request === null) {
			this.save(others);
			this.run();
			this.deps.changed?.();
			return { work_id: work.id, booked: false, cancelled: replaced };
		}
		if (!openWorks(this.deps.store).some(({ id }) => id === work.id)) {
			throw new WorkCheckError("work_already_finished", 409, "This work has ended, so nothing more happens in it. Read its result with zgw_work_get.");
		}
		const at = new Date(request.at).toISOString();
		this.save([...others, { work: work.id, at, reason: request.reason }]);
		this.run();
		this.deps.changed?.();
		return { work_id: work.id, booked: true, at, local_time: `${this.clockTime(request.at)} (${this.deps.timeZone})`, reason: request.reason, replaced };
	}

	/** What the watcher sees of a work, for its row in zgw_work_list; null for an ended work, which nothing watches any more. */
	watch(work: WorkItem) {
		if (["completed", "failed", "cancelled"].includes(work.status)) return null;
		const { state, reason, note, next } = this.deps.verdict(work);
		const check = this.entry(work.id);
		return { last_record_at: iso(this.deps.lastRecordAt(work)), verdict: state, reason, note: note === undefined ? null : shorten(note), next_judgement_at: iso(next),
			check: check ? { at: check.at, reason: shorten(check.reason) } : null };
	}

	/**
	 * Delivers every check whose time came and arms one timer for the earliest one to come. Called at start, by that timer and on every
	 * change the watcher sees. A due check that finds the engine away stays without a timer: the watcher's verdicts change when the
	 * engine is back, and that change calls this again.
	 */
	run(): void {
		this.disarm?.();
		this.disarm = null;
		if (this.stopped) return;
		const entries = this.entries();
		if (entries.length === 0) return;
		const now = this.deps.now();
		const works = new Map(openWorks(this.deps.store).map((work) => [work.id, work]));
		for (const entry of entries) {
			if (Date.parse(entry.at) > now) continue;
			try {
				this.deliver(works.get(entry.work)!, entry, now);
			} catch (error) {
				// The booking stays and is tried again at the next change; the other bookings still get their turn.
				this.deps.log(`work check ${entry.work}: ${error instanceof Error ? error.message : String(error)}`);
			}
		}
		const next = Math.min(...entries.map((entry) => Date.parse(entry.at)).filter((at) => at > now));
		if (Number.isFinite(next)) this.disarm = (this.deps.after ?? afterTimeout)(() => this.run(), next - now);
	}

	stop(): void {
		this.stopped = true;
		this.disarm?.();
		this.disarm = null;
	}

	/** The update is stored before the booking leaves, and its key names the booking: a crash between the two repeats neither. */
	private deliver(work: WorkItem, entry: CheckEntry, now: number): void {
		const verdict = this.deps.verdict(work);
		if (verdict.reason === "omo_not_ready") return;
		const last = this.deps.lastRecordAt(work);
		const children = this.deps.children(work.id);
		const { holding, waiting } = this.deps.heavy(work);
		const due = Date.parse(entry.at);
		const heavy = holding[0] ? say(HEAVY_RUNNING, { kind: holding[0].kind ?? "total" }) : waiting[0] ? say(HEAVY_WAITING, { kind: waiting[0].kind }) : say(NONE);
		const summary = say(SUMMARY, { reason: entry.reason, state: `${say(STATES[verdict.state])}${verdict.note ? ` (${verdict.note})` : ""}`,
			last: last === null ? say(UNKNOWN) : this.clockTime(last), children: children ?? say(UNKNOWN), heavy });
		const recorded = this.deps.store.recordWatchAlert(work.id, {
			sourceKey: `watch:check:${work.id}:${entry.at}`,
			kind: "progress",
			// Every work has its start command (Store.createWork).
			commandSeq: this.deps.store.latestWorkCommand(work.id)!.seq,
			summary: now - due > LATE_MS ? `${summary}\n${say(LATE, { due: this.clockTime(due) })}` : summary,
			details: { source: "watcher", verdict: "check", reason: entry.reason, checked_at: iso(now), due_at: entry.at,
				state: verdict.state, state_reason: verdict.reason, note: verdict.note ?? null, next_judgement_at: iso(verdict.next), last_record_at: iso(last), children,
				heavy: { running: holding.map(({ kind }) => kind), waiting: waiting.map(({ kind }) => kind) } },
		});
		this.save(this.entries().filter((kept) => kept.work !== work.id));
		if (recorded) this.deps.wake(work);
	}

	private entry(workId: string): CheckEntry | undefined {
		return this.entries().find((entry) => entry.work === workId);
	}

	/** The bookings of open works; those of ended works leave the setting here, without a wake. */
	private entries(): CheckEntry[] {
		const stored = parse(this.deps.store.getSetting(WORK_CHECK_SETTING));
		if (stored.length === 0) return stored;
		const open = new Set(openWorks(this.deps.store).map((work) => work.id));
		const kept = stored.filter((entry) => open.has(entry.work));
		if (kept.length !== stored.length) this.save(kept);
		return kept;
	}

	private save(entries: readonly CheckEntry[]): void {
		this.deps.store.setSetting(WORK_CHECK_SETTING, JSON.stringify(entries));
	}

	private clockTime(ms: number): string {
		return new Intl.DateTimeFormat("sv-SE", { timeZone: this.deps.timeZone, dateStyle: "short", timeStyle: "short" }).format(ms);
	}
}
