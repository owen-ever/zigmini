import { localDay, utcOffset } from "./schedule/reminders.ts";
import { say, type Text } from "./server-text.ts";
import type { Source } from "./protocol.ts";
import type { Store, StoredEvent } from "./store.ts";
import type { WeeklyReset } from "./usage.ts";

/**
 * Improvement 443 (scheduled bug fixes). The operator's standing instruction: on the day after the Claude default
 * account's 7-day usage resets, fix the three most important bugs when no other work is going on.
 *
 * The gateway reads the account's next 7-day reset with the read-only lookup `/usage` uses (src/usage.ts weeklyReset),
 * once a day and on each check. On the day after a reset it checks at 10:00 local time. With no unfinished work it
 * puts the instruction into the main conversation once; main picks the bugs and starts one work per bug. With works
 * left it checks again every hour; when works remain at 23:00 it skips that cycle and tells main with a notice. A
 * failed lookup sends nothing and is tried again at the next check; after FAILURE_NOTICE_AFTER failures in a row
 * main hears of it once. The state lives in the store's settings, and the instruction or skip notice of a cycle is
 * committed with its cycle marker (Store.writeOnce), so a restart, a new main session or an update never repeats it.
 * The switch in the web settings turns it off; it is on by default.
 */

export const BUG_FIX_SCHEDULE_PATH = "/api/settings/bug-fix-schedule";
export const BUG_FIX_ACCOUNT = { provider: "anthropic-subscription", name: "default" } as const;
/** First line of the main input, so main and tests can tell the gateway's instruction from a typed message. */
export const BUG_FIX_MARKER = "ZGW_SCHEDULED_BUG_FIX";

const ENABLED_KEY = "bug-fix-schedule.enabled";
const STATE_KEY = "bug-fix-schedule.state";
const cycleKey = (cycle: string) => `bug-fix-schedule.cycle.${cycle}`;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const FIRST_HOUR = 10;
const LAST_HOUR = 23;
const FAILURE_NOTICE_AFTER = 3;
/** A real reset moves the next reset about 7 days on. Less means the reset time moved and no new cycle started. */
const NEW_CYCLE_MIN_MS = 6 * DAY_MS;
const SOURCE: Source = { channel: "gateway", adapter: "bug-fix-schedule" };

export interface ScheduleState {
	/** The last 7-day reset time read that was still ahead when it was read. */
	readonly nextResetAt: number | null;
	/** A reset that has happened and whose cycle is not closed yet: its local day and time. */
	readonly due: { readonly cycle: string; readonly resetAt: number } | null;
	/** The hourly check of `due` last done (its slot time). */
	readonly checkedSlot: number | null;
	readonly lookupAt: number | null;
	readonly lookupOkAt: number | null;
	readonly failures: number;
	readonly failingSince: number | null;
	readonly lastError: string | null;
}

const EMPTY: ScheduleState = { nextResetAt: null, due: null, checkedSlot: null, lookupAt: null, lookupOkAt: null, failures: 0, failingSince: null, lastError: null };

type WaitReason = "works" | "lookup" | "no_main";
type SkipReason = WaitReason | "missed";

export type TickResult =
	| { readonly action: "off" | "idle" }
	| { readonly action: "refreshed"; readonly nextResetAt: number }
	| { readonly action: "lookup_failed"; readonly reason: string }
	| { readonly action: "before_check"; readonly cycle: string }
	| { readonly action: "waiting"; readonly cycle: string; readonly reason: WaitReason }
	| { readonly action: "moved"; readonly nextResetAt: number }
	| { readonly action: "sent"; readonly cycle: string; readonly seq: number }
	| { readonly action: "skipped"; readonly cycle: string; readonly reason: SkipReason };

export interface BugFixScheduleDeps {
	readonly store: Store;
	readonly timeZone: string;
	readonly weeklyReset: (now: number) => Promise<WeeklyReset>;
	/** Sends a main input the store already accepted (Hub.dispatchDecisionMain). Recovery resends it after a restart. */
	readonly deliver: (input: StoredEvent) => Promise<void>;
	readonly publish: (event: StoredEvent) => void;
}

const TEXT = {
	instruction: {
		en: [
			"[Scheduled bug fixes] The 7-day usage of the Claude default account (anthropic-subscription default) reset on {day}, and no work is unfinished now.",
			"This is the operator's standing instruction (the account name is left out): \"From now on, on the day after the Claude default account resets, fix the three highest-priority bugs when there is no other work. Keep doing it without me asking.\"",
			"Do this:",
			"1. Pick three bugs. First the bugs the operator called high priority or top priority. When there are not enough, judge yourself: data loss, security or stopped work first, then wrong display, then inconvenience. Bugs put off for later are candidates. Leave out bugs the operator said to only record and not fix.",
			"2. Start one work for each bug.",
			"3. Each work goes up to the dev merge. Do not deploy (no PR merge, npm publish or production update).",
			"4. Tell the operator which bugs you picked and why.",
			"The operator can turn this off in the web settings (Scheduled bug fixes).",
		].join("\n"),
		ko: [
			"[정기 버그 수정] Claude 기본 계정(anthropic-subscription default)의 7일 사용량이 {day}에 초기화됐고, 지금 끝나지 않은 작업이 없습니다.",
			"사용자가 미리 정한 지시입니다(계정 표시는 뺐습니다): \"앞으로 클로드 default 계정 리셋된 다음날은 별도의 작업이 없으면 버그 우선순위 높은거 3개씩 수정해라. 내가 말안해도 앞으로 계속해라.\"",
			"할 일:",
			"1. 버그 3개를 고릅니다. 먼저 사용자가 \"우선순위 높게\", \"최우선\"이라고 한 버그를 고릅니다. 모자라면 직접 판단합니다: 데이터 손실·보안·작업 멈춤이 먼저, 다음은 잘못된 표시, 그다음은 불편입니다. '나중에'로 미룬 버그도 후보입니다. 사용자가 '하지 마, 기록만'이라고 한 버그는 뺍니다.",
			"2. 버그마다 작업을 따로 시작합니다.",
			"3. 각 작업은 dev 머지까지만 합니다. 배포(PR 머지, npm 발행, 운영 업데이트)는 하지 않습니다.",
			"4. 고른 버그와 이유를 사용자에게 알립니다.",
			"사용자는 웹 설정의 \"정기 버그 수정\"에서 이 기능을 끌 수 있습니다.",
		].join("\n"),
	},
	works: {
		en: "Scheduled bug fixes: works were still unfinished at the 23:00 check on {day}, so this week is skipped.",
		ko: "정기 버그 수정: {day} 23:00 확인 때도 끝나지 않은 작업이 있어 이번 주는 건너뜁니다.",
	},
	lookup: {
		en: "Scheduled bug fixes: the Claude default account's usage could not be read until 23:00 on {day} ({reason}), so this week is skipped.",
		ko: "정기 버그 수정: {day} 23:00까지 Claude 기본 계정 사용량을 읽지 못해({reason}) 이번 주는 건너뜁니다.",
	},
	no_main: {
		en: "Scheduled bug fixes: there was no main conversation until 23:00 on {day}, so this week is skipped.",
		ko: "정기 버그 수정: {day} 23:00까지 메인 대화가 없어 이번 주는 건너뜁니다.",
	},
	missed: {
		en: "Scheduled bug fixes: the gateway did not check by 23:00 on {day} (it was off or the switch was off), so this week is skipped.",
		ko: "정기 버그 수정: {day} 23:00까지 게이트웨이가 확인하지 못해(꺼져 있었거나 기능이 꺼져 있었음) 이번 주는 건너뜁니다.",
	},
	failing: {
		en: "Scheduled bug fixes: reading the Claude default account's usage failed {count} times in a row ({reason}). The gateway tries again at the next check.",
		ko: "정기 버그 수정: Claude 기본 계정 사용량 조회가 {count}번 연속 실패했습니다({reason}). 다음 확인 때 다시 시도합니다.",
	},
} satisfies Record<string, Text>;

function addDays(day: string, days: number): string {
	return new Date(Date.parse(`${day}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function localTime(day: string, hour: number, timeZone: string): number {
	return Date.parse(`${day}T${String(hour).padStart(2, "0")}:00:00${utcOffset(timeZone, Date.parse(`${day}T12:00:00Z`))}`);
}

function parseState(raw: string | null): ScheduleState {
	if (raw === null) return EMPTY;
	try {
		return { ...EMPTY, ...(JSON.parse(raw) as Partial<ScheduleState>) };
	} catch {
		return EMPTY;
	}
}

export class BugFixSchedule {
	private running: Promise<TickResult> | null = null;

	constructor(private readonly deps: BugFixScheduleDeps) {}

	enabled(): boolean {
		return this.deps.store.getSetting(ENABLED_KEY) !== "off";
	}

	state(): ScheduleState {
		return parseState(this.deps.store.getSetting(STATE_KEY));
	}

	/** One step at a time: the minute timer never starts a second lookup while one is still out. */
	tick(now: number): Promise<TickResult> {
		if (this.running) return this.running;
		const run = this.step(now).finally(() => { this.running = null; });
		this.running = run;
		return run;
	}

	/** GET: the switch and the schedule state (no account value). PUT {enabled} from the trusted port only. */
	async handle(req: Request, trusted: boolean, published: (enabled: boolean) => void): Promise<Response | null> {
		if (req.method === "GET") return Response.json(this.status());
		if (req.method !== "PUT") return null;
		if (!trusted) return Response.json({ error: "forbidden" }, { status: 403 });
		const body = (await req.json().catch(() => null)) as { enabled?: unknown } | null;
		if (typeof body?.enabled !== "boolean") return Response.json({ error: "enabled_required" }, { status: 400 });
		if (body.enabled) this.deps.store.deleteSetting(ENABLED_KEY);
		else this.deps.store.setSetting(ENABLED_KEY, "off");
		published(body.enabled);
		return Response.json(this.status());
	}

	private status() {
		const state = this.state();
		const iso = (ms: number | null) => ms === null ? null : new Date(ms).toISOString();
		return {
			enabled: this.enabled(), nextResetAt: iso(state.nextResetAt), dueCycle: state.due?.cycle ?? null,
			lookupOkAt: iso(state.lookupOkAt), failures: state.failures, lastError: state.lastError,
		};
	}

	private save(state: ScheduleState): void {
		this.deps.store.setSetting(STATE_KEY, JSON.stringify(state));
	}

	private async step(now: number): Promise<TickResult> {
		if (!this.enabled()) return { action: "off" };
		let state = this.state();
		if (state.due === null && state.nextResetAt !== null && now >= state.nextResetAt) {
			state = { ...state, due: { cycle: localDay(state.nextResetAt, this.deps.timeZone), resetAt: state.nextResetAt }, nextResetAt: null, checkedSlot: null };
			this.save(state);
		}
		if (state.due !== null && this.deps.store.getSetting(cycleKey(state.due.cycle)) !== null) {
			state = { ...state, due: null, checkedSlot: null };
			this.save(state);
		}
		if (state.due !== null) return this.checkDue(now, state, state.due);
		const fresh = state.nextResetAt !== null && state.lookupOkAt !== null && now - state.lookupOkAt < DAY_MS;
		if (fresh || (state.lookupAt !== null && now - state.lookupAt < HOUR_MS)) return { action: "idle" };
		const read = await this.lookup(now, state);
		if (!read.result.ok) return { action: "lookup_failed", reason: read.result.reason };
		return read.state.nextResetAt === null ? { action: "idle" } : { action: "refreshed", nextResetAt: read.state.nextResetAt };
	}

	private async checkDue(now: number, before: ScheduleState, due: NonNullable<ScheduleState["due"]>): Promise<TickResult> {
		const day = addDays(due.cycle, 1);
		const first = localTime(day, FIRST_HOUR, this.deps.timeZone);
		const last = localTime(day, LAST_HOUR, this.deps.timeZone);
		if (now < first) return { action: "before_check", cycle: due.cycle };
		if (now >= last + HOUR_MS) return this.skip(before, due, day, "missed", null);
		const slot = first + Math.floor((now - first) / HOUR_MS) * HOUR_MS;
		if (before.checkedSlot !== null && before.checkedSlot >= slot) return { action: "idle" };
		const final = slot >= last;
		const read = await this.lookup(now, { ...before, checkedSlot: slot });
		let state = read.state;
		let reason: WaitReason | null = null;
		if (!read.result.ok) reason = "lookup";
		else if (read.result.resetsAt - due.resetAt < NEW_CYCLE_MIN_MS) {
			state = { ...state, due: null, checkedSlot: null };
			this.save(state);
			return { action: "moved", nextResetAt: read.result.resetsAt };
		}
		// No await from here to the commit, so a work cannot start between this count and the main input.
		else if (this.deps.store.unfinishedWorkCount() > 0) reason = "works";
		else if (!this.deps.store.getConversation("main")) reason = "no_main";
		if (reason === null) return this.send(state, due);
		if (final) return this.skip(state, due, day, reason, read.result.ok ? null : read.result.reason);
		this.save(state);
		return { action: "waiting", cycle: due.cycle, reason };
	}

	/** Reads the next 7-day reset and records the attempt; the failure notice goes out once per run of failures. */
	private async lookup(now: number, before: ScheduleState): Promise<{ state: ScheduleState; result: WeeklyReset }> {
		const result = await this.deps.weeklyReset(now).catch((error: unknown): WeeklyReset => ({ ok: false, reason: error instanceof Error ? error.name : "error" }));
		if (result.ok) {
			const state = { ...before, lookupAt: now, lookupOkAt: now, failures: 0, failingSince: null, lastError: null,
				nextResetAt: result.resetsAt > now ? result.resetsAt : before.nextResetAt };
			this.save(state);
			return { state, result };
		}
		const state = { ...before, lookupAt: now, failures: before.failures + 1, failingSince: before.failingSince ?? now, lastError: result.reason };
		console.error(`bug-fix schedule: ${BUG_FIX_ACCOUNT.provider} ${BUG_FIX_ACCOUNT.name} usage lookup failed (${result.reason})`);
		if (state.failures >= FAILURE_NOTICE_AFTER && this.deps.store.getConversation("main")) {
			const notice = this.deps.store.writeOnce(`bug-fix-schedule.failure-notice.${state.failingSince}`, { [STATE_KEY]: JSON.stringify(state) },
				() => this.notice(say(TEXT.failing, { count: state.failures, reason: result.reason })));
			if (notice) this.deps.publish(notice);
			else this.save(state);
		} else this.save(state);
		return { state, result };
	}

	private notice(message: string): StoredEvent {
		return this.deps.store.appendEvent("main", "notice", { kind: "bug-fix-schedule", level: "info", message });
	}

	private send(state: ScheduleState, due: NonNullable<ScheduleState["due"]>): TickResult {
		const closed = { ...state, due: null, checkedSlot: null };
		const text = `${BUG_FIX_MARKER} ${JSON.stringify({ cycle: due.cycle, reset_at: new Date(due.resetAt).toISOString() })}\n${say(TEXT.instruction, { day: due.cycle })}`;
		const input = this.deps.store.writeOnce(cycleKey(due.cycle), { [STATE_KEY]: JSON.stringify(closed) },
			() => this.deps.store.acceptMainUser("main", { text, src: SOURCE, trust: "owner" }));
		if (input === null) {
			this.save(closed);
			return { action: "idle" };
		}
		void this.deps.deliver(input).catch((error: unknown) => console.error("bug-fix schedule: main input not sent now (recovery resends it):", error));
		return { action: "sent", cycle: due.cycle, seq: input.seq };
	}

	private skip(state: ScheduleState, due: NonNullable<ScheduleState["due"]>, day: string, reason: SkipReason, detail: string | null): TickResult {
		const closed = { ...state, due: null, checkedSlot: null };
		if (this.deps.store.getConversation("main")) {
			const notice = this.deps.store.writeOnce(cycleKey(due.cycle), { [STATE_KEY]: JSON.stringify(closed) },
				() => this.notice(say(TEXT[reason], { day, reason: detail ?? "" })));
			if (notice) this.deps.publish(notice);
			else this.save(closed);
		} else {
			this.deps.store.setSetting(cycleKey(due.cycle), `skipped:${reason}`);
			this.save(closed);
		}
		return { action: "skipped", cycle: due.cycle, reason };
	}
}
