import type { AccountsDocument, AccountsElement, RequestInitLike, Send } from "./accounts.js";
import type { Sentence } from "./i18n.js";

export type { RequestInitLike, Send };

export const SCHEDULED_RUNS_PATH: string;
export const WEEKDAYS: readonly number[];

/** When a schedule comes due (src/schedule/run-time.ts ScheduleRule); weekdays are 0 = Sunday. */
export type ScheduleRule =
	| { readonly kind: "once"; readonly date: string; readonly time: string }
	| { readonly kind: "daily"; readonly time: string }
	| { readonly kind: "weekly"; readonly days: readonly number[]; readonly time: string };
export type ContentKind = "text" | "script";
export interface LimitRange { readonly min: number; readonly max: number; readonly default: number }
/** `limits` of GET /api/settings/scheduled-runs. */
export interface Limits {
	readonly nameChars: number;
	readonly textChars: number;
	readonly scriptBytes: number;
	readonly scriptTimeoutS: LimitRange;
	readonly workLimitMin: LimitRange;
	readonly maxSchedules: number;
	readonly maxRunningScripts: number;
}
/** One recorded run, as far as the page reads it (src/schedule/run-types.ts ScheduledOccurrence). */
export interface Occurrence {
	readonly dueAt: string;
	readonly state: string;
	readonly reason: string | null;
	readonly workId: string | null;
}
export interface Schedule {
	readonly id: string;
	readonly name: string;
	readonly rule: ScheduleRule;
	readonly contentKind: ContentKind;
	readonly content: string;
	readonly cwd: string;
	readonly scriptTimeoutS: number;
	readonly workLimitMin: number;
	readonly enabled: boolean;
	readonly revision: number;
	readonly nextAt: string | null;
	/** Newest first. */
	readonly recent: readonly Occurrence[];
}
export interface Listing {
	readonly timeZone: string;
	readonly limits: Limits;
	readonly runningScripts: number;
	readonly defaultCwd: string;
	readonly schedules: readonly Schedule[];
	/** What this gateway cannot run, each with its sentence (improvement 700); absent where it runs everything. */
	readonly unsupported?: { readonly script?: Sentence };
}
export interface SecretFinding { readonly kind: string; readonly count: number }
/** The answer of POST /api/settings/scheduled-runs/<id>/test. */
export interface TestResult {
	readonly kind: "output" | "empty" | "failed";
	readonly text: string | null;
	readonly reason: string | null;
	/** null when the gateway withheld it for a secret; then stderrFindings names kinds and counts. */
	readonly stderrHead: string | null;
	readonly stderrFindings: readonly SecretFinding[];
	readonly findings: readonly SecretFinding[];
	readonly durationMs: number;
}
/** What a test run shows: a headline, the text it produced (the output, or a failed script's stderr) and a note. */
export interface TestView {
	readonly headline: string;
	readonly error: boolean;
	readonly text: string | null;
	readonly note: string | null;
}

/** What the form holds; the two limits are text, as typed. */
export interface FormValues {
	readonly name: string;
	readonly contentKind: ContentKind;
	readonly content: string;
	readonly cadence: ScheduleRule["kind"];
	readonly date: string;
	readonly days: readonly number[];
	readonly time: string;
	readonly cwd: string;
	readonly scriptTimeoutS: string;
	readonly workLimitMin: string;
}
export type FormField = "name" | "content" | "date" | "days" | "time" | "scriptTimeoutS" | "workLimitMin";
export type FormErrorCode = "name_required" | "name_too_long" | "content_required" | "content_too_long" | "date_required" | "days_required" | "time_required"
	| "script_timeout_range" | "work_limit_range";
/** The body of a create or an edit; a fixed text sends no script limit and an empty folder means the gateway's default. */
export interface ScheduleBody {
	readonly name: string;
	readonly rule: ScheduleRule;
	readonly contentKind: ContentKind;
	readonly content: string;
	readonly cwd: string;
	readonly scriptTimeoutS?: number;
	readonly workLimitMin: number;
}
export type FormCheck = { readonly ok: true; readonly body: ScheduleBody } | { readonly ok: false; readonly field: FormField; readonly code: FormErrorCode };

export function emptyForm(limits: Limits): FormValues;
export function formOf(schedule: Schedule, defaultCwd: string): FormValues;
export function validateForm(form: FormValues, limits: Limits): FormCheck;
export function ruleSummary(rule: ScheduleRule): string;
export function nextRunText(schedule: Pick<Schedule, "enabled" | "nextAt">, locale: string, timeZone: string): string;
export function stateText(occurrence: Pick<Occurrence, "state" | "reason">): string;
export function errorText(status: number, body: unknown, limits: Limits | null): string;
export function testView(result: TestResult): TestView;
export function blockingWork(schedule: Pick<Schedule, "recent">): string | null;

/** The DOM members the section uses beyond the accounts section's; an HTMLElement fits. */
export interface SchedulesElement<Self> extends AccountsElement<Self> {
	checked: boolean;
	rows: number;
	noValidate: boolean;
	onchange: ((event: never) => unknown) | null;
	readonly parentNode: Self | null;
	readonly firstChild: Self | null;
	readonly classList: { toggle(name: string, force?: boolean): boolean };
	removeAttribute(name: string): void;
}
export interface SchedulesDocument<E extends SchedulesElement<E>> extends AccountsDocument<E> {
	readonly body: E;
}
export interface ScheduledRunsDeps<E extends SchedulesElement<E>> {
	readonly document: SchedulesDocument<E>;
	readonly body: E;
	/** Sends with the page's owner proof: the gateway takes no change without it. Reading the list goes through `fetch`. */
	readonly request: Send;
	readonly fetch: Send;
	readonly locale: () => string;
	/** The title of a work the page knows, or null. */
	readonly workTitle: (workId: string) => string | null;
	/** Copies a work id to the clipboard; resolves false when the browser refused. */
	readonly copyWorkId: (workId: string) => Promise<boolean>;
}
export interface ScheduledRunsPanel {
	/** The settings were opened: reads the list. */
	start(): Promise<void>;
	/** The gateway said the schedules changed. */
	reload(): Promise<void>;
	/** Stops following the page language: a view that is no longer shown must not be redrawn for ever. */
	unmount(): void;
}
export function mountScheduledRuns<E extends SchedulesElement<E>>(deps: ScheduledRunsDeps<E>): ScheduledRunsPanel;
