// allow: SIZE_OK - one state machine: the tick and its background runs share the held, pending and running-script state.
import { statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { findingSummary, type SecurityFinding } from "../security-check.ts";
import { say, SCHEDULED_RUN_GOAL as GOAL, SCHEDULED_RUN_NOTICE as NOTICE, SCHEDULED_RUN_PREFACE as PREFACE, SCHEDULED_RUN_SECRETS as SECRETS,
	SCHEDULED_RUN_TITLE as TITLE } from "../server-text.ts";
import { WorkStoreError, type Store } from "../store.ts";
import { occurrences } from "./run-time.ts";
import type { ClaimResult, OccurrenceDetail, OccurrenceKey, OccurrenceSource, ScheduledOccurrence, ScheduledRun, ScheduledWorkStart } from "./run-types.ts";
import type { ContentInput, ContentResult } from "./script-runner.ts";

/**
 * Improvement 477: the gateway's scheduled-run loop. On each minute tick it turns due occurrences into script runs and
 * non-empty output into one work, records missed, skipped and failed occurrences, and sends the work time-limit cancel.
 * It never touches the main conversation: it gets only the work admission gate, never the hub (IS-9).
 */

/** A due occurrence later than this is recorded `missed` instead of run (like the reminders' late grace). */
export const LATE_GRACE_MS = 30 * 60_000;
const LOOK_BACK_MS = 8 * 24 * 60 * 60_000;
/** The longest script time limit (600 s) plus a minute: a running row older than this lost its gateway. */
const STALE_RUNNING_MS = (600 + 60) * 1000;
export const MAX_RUNNING_SCRIPTS = 4;
const MAX_CLAIMS_PER_TICK = 4;

type ScheduleStore = Pick<Store, "listScheduledRuns" | "getScheduledRun" | "turnOffScheduledRun" | "lastRecordedDue" | "lastStartedOccurrence"
	| "claimScheduledOccurrence" | "finishScheduledOccurrence" | "recordScheduledOccurrence" | "staleRunningOccurrences" | "openStartedOccurrences"
	| "markScheduledCancelSent" | "purgeOrphanOccurrences" | "getWork" | "addWorkCommand">;

export interface ScheduledRunEvent {
	readonly type: "scheduled-runs.updated";
	readonly conv: "*";
}

export interface ScheduledRunDeps {
	readonly store: ScheduleStore;
	readonly timeZone: string;
	/** The engine session folder for the works it creates. */
	readonly sessionDir: string;
	readonly slot: string;
	/** Time for a run that ends between ticks; tick(now) gets its own. */
	readonly clock: () => number;
	readonly runContent: (input: ContentInput) => Promise<ContentResult>;
	/** hub.admitWorkRequest: refused (503 maintenance_held, 409 session_rotating) means try again next tick. */
	readonly admit: (operation: () => Promise<Response>) => Promise<Response>;
	readonly dispatch: (workId: string) => void;
	/** reminders.notify with a key, so notices from one tick never share an id. */
	readonly notify: (title: string, note: string, now: number, key: string) => void;
	readonly publish: (event: ScheduledRunEvent) => void;
}

/** Output that is ready to become a work but has not been admitted yet. */
interface PendingStart {
	readonly key: OccurrenceKey;
	readonly name: string;
	readonly claimedAt: number;
	readonly work: ScheduledWorkStart;
}

const keyText = (key: OccurrenceKey) => `${key.scheduleId}@${key.dueAt}`;
const iso = (ms: number) => new Date(ms).toISOString();
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
const counts = (findings: readonly SecurityFinding[]) => findings.map(({ kind, count }) => ({ kind, count }));

function failureDetail(result: Extract<ContentResult, { kind: "failed" }>): OccurrenceDetail | null {
	const detail: OccurrenceDetail = {
		...(result.stderrHead !== undefined ? { stderrHead: result.stderrHead } : {}),
		...(result.stderrFindings ? { stderrFindings: counts(result.stderrFindings) } : {}),
		...(result.findings ? { findings: counts(result.findings) } : {}),
	};
	return Object.keys(detail).length > 0 ? detail : null;
}

function directory(path: string): boolean {
	return isAbsolute(path) && statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
}

export class ScheduledRunLoop {
	private ticking: Promise<void> | null = null;
	/** Occurrences this process still owns (script running or start pending); stale cleanup leaves them alone. */
	private readonly held = new Set<string>();
	private readonly pending = new Map<string, PendingStart>();
	private readonly background = new Set<Promise<void>>();
	private runningScripts = 0;

	constructor(private readonly deps: ScheduledRunDeps) {}

	/** One tick at a time: a call while one is in flight gets that same promise. Errors are logged and retried next tick. */
	tick(now: number): Promise<void> {
		if (this.ticking) return this.ticking;
		const run = this.step(now)
			.catch((error: unknown) => { console.error(`scheduled runs: ${errorText(error)}`); })
			.finally(() => { this.ticking = null; });
		this.ticking = run;
		return run;
	}

	/** Scripts this loop is running now (the settings list shows it next to the limit). */
	get scriptsRunning(): number {
		return this.runningScripts;
	}

	/**
	 * "Run now" from the settings API: the timer path's claim and run as a `manual` occurrence due `now`. A refused
	 * admission comes back as that Response. A `once` schedule stays on: only its own timer occurrence turns it off.
	 */
	async runNow(run: ScheduledRun, now: number): Promise<Response | ClaimResult["kind"] | "scripts_busy"> {
		return this.claimWithSlot(run, { scheduleId: run.id, dueAt: iso(now) }, now, "manual");
	}

	/**
	 * Takes a script slot at the moment of the decision (IS-5: at most four scripts at once, timer, run now and test run
	 * together), so requests that arrive together cannot all pass the check before any of them starts. Null when all are
	 * taken. Text needs no slot. The returned release frees the slot once, however often it is called.
	 */
	reserveScriptSlot(kind: ScheduledRun["contentKind"]): (() => void) | null {
		if (kind === "text") return () => {};
		if (this.runningScripts >= MAX_RUNNING_SCRIPTS) return null;
		this.runningScripts++;
		let held = true;
		return () => {
			if (!held) return;
			held = false;
			this.runningScripts--;
		};
	}

	/** Resolves once every content run and work start this loop began has settled; tests and the QA script wait on it. */
	async idle(): Promise<void> {
		while (this.background.size > 0) await Promise.allSettled([...this.background]);
	}

	private async step(now: number): Promise<void> {
		this.reapStale(now);
		for (const start of [...this.pending.values()]) {
			if (now - start.claimedAt > LATE_GRACE_MS) this.endStart(start, "admission_timeout", now);
			else await this.tryStart(start, now);
		}
		await this.startDue(now);
		this.enforceWorkLimits(now);
		this.deps.store.purgeOrphanOccurrences();
	}

	private changed(): void {
		this.deps.publish({ type: "scheduled-runs.updated", conv: "*" });
	}

	private notice(kind: keyof typeof NOTICE, key: OccurrenceKey, values: Readonly<Record<string, string | number>>, now: number, extra = ""): void {
		this.deps.notify(say(NOTICE[kind].title, values), say(NOTICE[kind].note, values) + extra, now, `scheduled-run:${keyText(key)}:${kind}`);
	}

	private localDue(dueAt: string): string {
		return new Intl.DateTimeFormat("sv-SE", { timeZone: this.deps.timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
			.format(Date.parse(dueAt));
	}

	private nameOf(scheduleId: string): string {
		return this.deps.store.getScheduledRun(scheduleId)?.name ?? scheduleId;
	}

	/** Running rows no process owns any more end as `interrupted` and are never run again; one notice per schedule. */
	private reapStale(now: number): void {
		const latest = new Map<string, ScheduledOccurrence>();
		for (const occurrence of this.deps.store.staleRunningOccurrences(iso(now - STALE_RUNNING_MS))) {
			if (this.held.has(keyText(occurrence))) continue;
			if (!this.deps.store.finishScheduledOccurrence(occurrence, { kind: "failed", reason: "interrupted" }, iso(now))) continue;
			latest.set(occurrence.scheduleId, occurrence);
			this.changed();
		}
		for (const occurrence of latest.values()) {
			this.notice("interrupted", occurrence, { name: this.nameOf(occurrence.scheduleId), local: this.localDue(occurrence.dueAt) }, now);
		}
	}

	/** Due times after the schedule's cursor: its last edit or last recorded timer occurrence, at most 8 days back. */
	private dueTimes(run: ScheduledRun, now: number): number[] {
		const last = this.deps.store.lastRecordedDue(run.id);
		const from = Math.max(Date.parse(run.updatedAt), last === null ? -Infinity : Date.parse(last) + 1, now - LOOK_BACK_MS);
		return occurrences(run.rule, from, now + 1, this.deps.timeZone);
	}

	private async startDue(now: number): Promise<void> {
		const candidates: { readonly run: ScheduledRun; readonly dueAt: number }[] = [];
		for (const run of this.deps.store.listScheduledRuns()) {
			if (!run.enabled) continue;
			const due = this.dueTimes(run, now);
			const lastLate = due.filter((dueAt) => now - dueAt > LATE_GRACE_MS).at(-1);
			if (lastLate !== undefined) this.recordMissed(run, lastLate, now);
			for (const dueAt of due) if (now - dueAt <= LATE_GRACE_MS) candidates.push({ run, dueAt });
		}
		candidates.sort((a, b) => a.dueAt - b.dueAt);
		let claimed = 0;
		for (const { run, dueAt } of candidates) {
			if (claimed >= MAX_CLAIMS_PER_TICK) return;
			const key = { scheduleId: run.id, dueAt: iso(dueAt) };
			try {
				if (!directory(run.cwd)) {
					this.recordFailed(run, key, "cwd_missing", now);
					continue;
				}
				const outcome = await this.claimWithSlot(run, key, now, "timer");
				if (outcome === "scripts_busy") continue;
				if (outcome instanceof Response) return;
				if (outcome === "claimed") claimed++;
			} catch (error) {
				console.error(`scheduled runs: ${keyText(key)}: ${errorText(error)}`);
			}
		}
	}

	private recordMissed(run: ScheduledRun, dueAt: number, now: number): void {
		const key = { scheduleId: run.id, dueAt: iso(dueAt) };
		if (!this.deps.store.recordScheduledOccurrence({ ...key, source: "timer", state: "missed", reason: null, now: iso(now) })) return;
		this.changed();
		this.notice("missed", key, { name: run.name, local: this.localDue(key.dueAt) }, now);
		if (run.rule.kind === "once") this.turnOff(run.id, now);
	}

	private recordFailed(run: ScheduledRun, key: OccurrenceKey, reason: string, now: number): void {
		if (!this.deps.store.recordScheduledOccurrence({ ...key, source: "timer", state: "failed", reason, now: iso(now) })) return;
		this.changed();
		this.notice("failed", key, { name: run.name, local: this.localDue(key.dueAt), reason }, now);
	}

	/** A `once` schedule is off after its one occurrence (claimed or missed); its revision stays. */
	private turnOff(scheduleId: string, now: number): void {
		if (this.deps.store.turnOffScheduledRun(scheduleId, iso(now))) this.changed();
	}

	/** Reserves the slot before admission; only a claimed occurrence keeps it (its run releases it when it settles). */
	private async claimWithSlot(run: ScheduledRun, key: OccurrenceKey, now: number, source: OccurrenceSource): Promise<Response | ClaimResult["kind"] | "scripts_busy"> {
		const release = this.reserveScriptSlot(run.contentKind);
		if (!release) return "scripts_busy";
		let outcome: Response | ClaimResult["kind"] | undefined;
		try {
			outcome = await this.claim(run, key, now, { source, release });
			return outcome;
		} finally {
			if (outcome !== "claimed") release();
		}
	}

	private async claim(run: ScheduledRun, key: OccurrenceKey, now: number, { source, release }: { readonly source: OccurrenceSource; readonly release: () => void }): Promise<Response | ClaimResult["kind"]> {
		const box: { claim?: ClaimResult } = {};
		const response = await this.deps.admit(async () => {
			box.claim = this.deps.store.claimScheduledOccurrence({ ...key, source, slot: this.deps.slot, now: iso(now) });
			return Response.json({ claim: box.claim.kind });
		});
		const claim = box.claim;
		if (!response.ok || !claim) return response;
		switch (claim.kind) {
			case "exists":
				break;
			case "overlap":
				this.changed();
				if (claim.firstForWork && claim.blockingWorkId !== null) {
					const work = this.deps.store.getWork(claim.blockingWorkId)?.title ?? claim.blockingWorkId;
					this.notice("blocked", key, { name: run.name, work }, now);
				}
				break;
			case "claimed":
				this.changed();
				if (run.rule.kind === "once" && source === "timer") this.turnOff(run.id, now);
				this.launch(run, claim.occurrence, release);
				break;
		}
		return claim.kind;
	}

	/** Runs the content in the background so the tick never waits for a script. */
	private launch(run: ScheduledRun, occurrence: ScheduledOccurrence, release: () => void): void {
		const id = keyText(occurrence);
		this.held.add(id);
		const input: ContentInput = { contentKind: run.contentKind, content: run.content, cwd: run.cwd, timeoutS: occurrence.scriptTimeoutS,
			schedule: { id: run.id, name: run.name, dueAt: occurrence.dueAt, lastStartedAt: this.deps.store.lastStartedOccurrence(run.id)?.dueAt ?? "" } };
		const task: Promise<void> = this.deps.runContent(input)
			.finally(release)
			.then((result) => this.settle(run, occurrence, result))
			.catch((error: unknown) => {
				this.held.delete(id);
				console.error(`scheduled runs: ${id}: ${errorText(error)}`);
			})
			.finally(() => { this.background.delete(task); });
		this.background.add(task);
	}

	private async settle(run: ScheduledRun, occurrence: ScheduledOccurrence, result: ContentResult): Promise<void> {
		const now = this.deps.clock();
		const local = this.localDue(occurrence.dueAt);
		switch (result.kind) {
			case "empty":
				this.deps.store.finishScheduledOccurrence(occurrence, { kind: "skipped_empty" }, iso(now));
				this.held.delete(keyText(occurrence));
				this.changed();
				return;
			case "failed": {
				if (result.reason === "script_stopped") {
					// Gateway shutdown stopped it (plan row "게이트웨이 종료"): the row stays running and the stale rule makes it
					// interrupted at the next start, with that rule's one notice; it is never run again.
					this.held.delete(keyText(occurrence));
					return;
				}
				this.deps.store.finishScheduledOccurrence(occurrence, { kind: "failed", reason: result.reason, detail: failureDetail(result) }, iso(now));
				this.held.delete(keyText(occurrence));
				this.changed();
				const secrets = [...(result.findings ?? []), ...(result.stderrFindings ?? [])];
				this.notice("failed", occurrence, { name: run.name, local, reason: result.reason }, now,
					secrets.length > 0 ? say(SECRETS, { summary: findingSummary(secrets) }) : "");
				return;
			}
			case "output": {
				const values = { name: run.name, local, minutes: occurrence.workLimitMin };
				await this.tryStart({ key: occurrence, name: run.name, claimedAt: Date.parse(occurrence.recordedAt), work: {
					title: say(TITLE, values), goal: say(GOAL, values), cwd: run.cwd, sessionDir: this.deps.sessionDir,
					instructions: `${say(PREFACE, values)}\n\n${result.text}`,
				} }, now);
			}
		}
	}

	private endStart(start: PendingStart, reason: "admission_timeout" | "request_key_conflict", now: number): void {
		const id = keyText(start.key);
		this.deps.store.finishScheduledOccurrence(start.key, { kind: "failed", reason }, iso(now));
		this.pending.delete(id);
		this.held.delete(id);
		this.changed();
		this.notice("failed", start.key, { name: start.name, local: this.localDue(start.key.dueAt), reason }, now);
	}

	/** Creates the work inside the admission gate; a refusal keeps the output for the next tick (step ends it 30 minutes after the claim). */
	private async tryStart(start: PendingStart, now: number): Promise<void> {
		const id = keyText(start.key);
		const box: { finished?: ScheduledOccurrence | null } = {};
		let response: Response;
		try {
			response = await this.deps.admit(async () => {
				box.finished = this.deps.store.finishScheduledOccurrence(start.key, { kind: "started", work: start.work }, iso(now));
				return Response.json({ started: box.finished?.workId ?? null });
			});
		} catch (error) {
			if (!(error instanceof WorkStoreError && error.code === "request_key_conflict")) throw error;
			console.error(`scheduled runs: ${id}: request_key_conflict`);
			return this.endStart(start, "request_key_conflict", now);
		}
		if (!response.ok) {
			this.pending.set(id, start);
			return;
		}
		this.pending.delete(id);
		this.held.delete(id);
		const workId = box.finished?.workId;
		if (workId) this.deps.dispatch(workId);
		this.changed();
	}

	/** Past its time limit (counted from when the work was made), an unfinished work gets one cooperative cancel and one notice. */
	private enforceWorkLimits(now: number): void {
		for (const occurrence of this.deps.store.openStartedOccurrences()) {
			if (occurrence.startedAt === null || occurrence.workId === null) continue;
			if (now <= Date.parse(occurrence.startedAt) + occurrence.workLimitMin * 60_000) continue;
			const work = this.deps.store.getWork(occurrence.workId);
			if (!work) continue;
			this.deps.store.addWorkCommand(work.id, { kind: "cancel", requestKey: `schedule-timeout:${keyText(occurrence)}`, sourceSessionPath: work.sessionPath,
				payload: { reason: "scheduled_run_time_limit", mode: "cooperative" } });
			this.deps.dispatch(work.id);
			if (!this.deps.store.markScheduledCancelSent(occurrence, iso(now))) continue;
			this.changed();
			this.notice("timeout", occurrence, { work: work.title, minutes: occurrence.workLimitMin }, now);
		}
	}
}
