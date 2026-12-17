import type { ScheduleRule } from "./run-time.ts";

/**
 * Improvement 477: the stored shape of scheduled runs and their occurrences. The Store owns the rows; the loop, the API
 * and the main tools read and change them only through the Store functions that use these types.
 */

/** Most schedules one install keeps (IS-5). */
export const SCHEDULE_LIMIT = 50;

export type ScheduleContentKind = "text" | "script";
export type ScheduleCreator = "web" | "main";

export interface ScheduledRun {
	readonly id: string;
	readonly name: string;
	readonly rule: ScheduleRule;
	readonly contentKind: ScheduleContentKind;
	readonly content: string;
	/** sha256 hex of `content`, so a confirm card and the stored body can be compared. */
	readonly contentDigest: string;
	readonly cwd: string;
	readonly scriptTimeoutS: number;
	readonly workLimitMin: number;
	readonly enabled: boolean;
	readonly createdBy: ScheduleCreator;
	readonly createdAt: string;
	readonly updatedAt: string;
	/** Starts at 1 and goes up by one on every change; an edit names the revision it was made from. */
	readonly revision: number;
}

export type ScheduledRunInput = Pick<ScheduledRun, "name" | "rule" | "contentKind" | "content" | "cwd" | "scriptTimeoutS" | "workLimitMin" | "enabled" | "createdBy">;
export type ScheduledRunPatch = Partial<Pick<ScheduledRun, "name" | "rule" | "contentKind" | "content" | "cwd" | "scriptTimeoutS" | "workLimitMin" | "enabled">>;

export class ScheduledRunStoreError extends Error {
	constructor(readonly code: "schedule_limit" | "revision_conflict" | "schedule_not_found", readonly id: string | null = null) {
		super(code);
	}
}

/** `timer` occurrences come from the rule; `manual` ones from "run now", keyed by the time they were asked for. */
export type OccurrenceSource = "timer" | "manual";
/**
 * running: the script (or text) is being turned into an instruction. started: a work was created. The other four are final
 * and never make a work.
 */
export type OccurrenceState = "running" | "started" | "missed" | "skipped_overlap" | "skipped_empty" | "failed";

/** A secret finding by kind and count; the value itself is never stored. */
export interface SecretFindingCount {
	readonly kind: string;
	readonly count: number;
}

/** Why a run failed, beyond its reason code: the script's stderr head (first 4 KiB) or secret findings as kind and count. */
export interface OccurrenceDetail {
	readonly stderrHead?: string | null;
	readonly stderrFindings?: readonly SecretFindingCount[];
	readonly findings?: readonly SecretFindingCount[];
}

export interface ScheduledOccurrence {
	readonly scheduleId: string;
	/** UTC ISO time the occurrence was due; for a manual run, the time it was asked for. */
	readonly dueAt: string;
	readonly source: OccurrenceSource;
	readonly state: OccurrenceState;
	readonly reason: string | null;
	readonly detail: OccurrenceDetail | null;
	readonly workId: string | null;
	readonly ownerSlot: string | null;
	/** Copied from the schedule at claim time, so a later edit or delete does not change this occurrence. */
	readonly scriptTimeoutS: number;
	readonly workLimitMin: number;
	readonly recordedAt: string;
	/** When its work was created; the work time limit counts from here. */
	readonly startedAt: string | null;
	/** When it reached a final state other than `started`. */
	readonly finishedAt: string | null;
	readonly workCancelSentAt: string | null;
}

export interface OccurrenceKey {
	readonly scheduleId: string;
	readonly dueAt: string;
}

export interface OccurrenceClaim extends OccurrenceKey {
	readonly source: OccurrenceSource;
	readonly slot: string;
	readonly now: string;
}

export type ClaimResult =
	| { readonly kind: "claimed"; readonly occurrence: ScheduledOccurrence }
	/** This occurrence already has a row: it ran, or is running, somewhere. */
	| { readonly kind: "exists"; readonly occurrence: ScheduledOccurrence }
	/**
	 * An earlier occurrence of the same schedule is still running or its work is unfinished; a `skipped_overlap` row was
	 * recorded. `blockingWorkId` is null while the earlier one is still a running script. `firstForWork` is true only for the
	 * first skip that work caused.
	 */
	| { readonly kind: "overlap"; readonly occurrence: ScheduledOccurrence; readonly blockingWorkId: string | null; readonly firstForWork: boolean };

/** The work a started occurrence creates. The Store adds the request key, the source and the session file. */
export interface ScheduledWorkStart {
	readonly title: string;
	readonly goal: string;
	readonly cwd: string;
	readonly instructions: string;
	/** The engine session folder; the work's session file name comes from its request key. */
	readonly sessionDir: string;
}

export type OccurrenceOutcome =
	| { readonly kind: "skipped_empty" }
	| { readonly kind: "failed"; readonly reason: string; readonly detail?: OccurrenceDetail | null }
	| { readonly kind: "started"; readonly work: ScheduledWorkStart };

/** A final state recorded without a claim: a missed occurrence, or one that failed before it could start. */
export interface OccurrenceRecord extends OccurrenceKey {
	readonly source: OccurrenceSource;
	readonly state: "missed" | "failed";
	readonly reason: string | null;
	readonly detail?: OccurrenceDetail | null;
	readonly now: string;
}
