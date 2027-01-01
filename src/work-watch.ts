import { blockingCompaction, COMPACTION_FAILURE_KINDS, COMPACTION_RUNNING_REFUSAL, type CompactionFailureKind, compactionOutcome, type OmoEvent } from "./omo/client.ts";
import { say, type Text } from "./server-text.ts";
import { type Decision, INSTRUCTION_RELEASED, instructionDone, type OpenWorkCard, REPLACEMENT_REJECTED, type Store, type WorkCommand, type WorkItem, type WorkUpdate } from "./store.ts";
import { asksNoReport } from "./merge/notice.ts";
import type { MergeWait } from "./merge/queue.ts";
import { brokenCardPayload, brokenCardRef, unansweredCard, WORK_BROKEN_RECOVERED, WORK_BROKEN_REPLACED } from "./work-broken-card.ts";
import { SUMMARY_DAMAGED } from "./engine/original-input.ts";
import type { ProviderRetryDisplay } from "./engine/provider-retry.ts";
import type { WorkRouterOptions } from "./work.ts";
import { mainWait } from "./main-waits.ts";
import { SessionActivityReader } from "./engine/session-activity.ts";
import { reconcileWorkId } from "./housekeeping/collectors/reconcile-work.ts";
import { STOP_MS } from "./housekeeping/reconcile/stall.ts";
import type { StopRule } from "./work-hold.ts";
import type { ReconcileConfirmReason } from "./housekeeping/reconcile/work.ts";
import { HEAVY_LIMIT_MS, heavyOwned, holderDeadline, readSessionHeader, type HeavyEnd, type HeavyHolder, type HeavySnapshot, type HeavyWait } from "./heavy-slots.ts";
import { MEMORY_STATUS } from "./heavy-use.ts";
import { sizeText } from "./heavy-words.ts";

/**
 * The work watcher: rule-based judgement of what a delegated work is doing, from the signals the gateway actually
 * receives (docs/work-watcher-design.md). The verdict is a display projection and never changes the stored work
 * status. Its two actions are durable records with deterministic keys, so neither repeats across restarts: one status
 * request command per latest command, and one alert update per stall or breakdown. It never restarts or cancels.
 */

export interface WatchConfig {
	/** Running with no activity for this long is unresponsive. */
	readonly unresponsiveMs: number;
	/** The same, while a tool call is open (long builds and tests print nothing for a while). */
	readonly toolQuietMs: number;
	/** Unresponsive for this much longer is broken. */
	readonly brokenAfterMs: number;
	/** Stopped with no report since the latest command for this long draws one status request. */
	readonly reportRequestMs: number;
	/** Stopped with the status request (or an unconfirmed command) unanswered for this long is broken. */
	readonly reportResponseMs: number;
	/** A run this short inside a sub-task wait still shows as the wait. */
	readonly childHoldMs: number;
	/**
	 * Work 567c0b80 (the stall watch main used to set by hand): a stopped work whose session record has not changed for this long is
	 * judged from its heavy slot runs and the engine lifecycle, and a heavy run that ended this long ago with no record since means
	 * the work did not wake (stallJudge).
	 */
	readonly stallMs: number;
	/** Work 567c0b80: the engine says the run goes on (a child task or a background wait) and no heavy slot run explains the quiet. */
	readonly outsideSlotMs: number;
	/** A heavy slot run this far past its deadline is overdue: the slot tool stops a run at its deadline and records its end at once. */
	readonly slotGraceMs: number;
	/** Bug 931: main hears a second time of a work that stopped without a reason this long ago. */
	readonly stopRemindMs: number;
	/** Bug 931: and such a work is closed as failed after this long (src/housekeeping/reconcile/stall.ts). */
	readonly stopCloseMs: number;
	/** Bug 931: main hears once of a work that reported that it waits and has waited for this long. */
	readonly waitRemindMs: number;
}

export const DEFAULT_WATCH: WatchConfig = {
	unresponsiveMs: 10 * 60_000,
	toolQuietMs: 60 * 60_000,
	brokenAfterMs: 20 * 60_000,
	reportRequestMs: 10 * 60_000,
	reportResponseMs: 10 * 60_000,
	childHoldMs: 30_000,
	// Work 567c0b80, operator decision 2026-12-19 ("10분+조건"): ten minutes without a session record opens the stall rules.
	stallMs: 10 * 60_000,
	// The longest legitimate quiet wait outside a slot run is a full test run that another session runs or waits for; it gets the
	// longest heavy slot limit (src/heavy-slots.ts HEAVY_LIMIT_MS, from the 2026-12-18 run times).
	outsideSlotMs: Math.max(...Object.values(HEAVY_LIMIT_MS)),
	slotGraceMs: 60_000,
	// Bug 931, operator decision 2026-12-30: main hears of a stop after ten minutes and after an hour, and it is closed after three.
	stopRemindMs: 60 * 60_000,
	stopCloseMs: STOP_MS,
	waitRemindMs: 24 * 60 * 60_000,
};

export function watchConfigFromEnv(env: Record<string, string | undefined> = process.env): WatchConfig {
	const read = (name: string, fallback: number): number => {
		const value = Number(env[name]);
		return env[name] !== undefined && Number.isFinite(value) && value > 0 ? value : fallback;
	};
	return {
		...DEFAULT_WATCH,
		unresponsiveMs: read("ZGW_WATCH_UNRESPONSIVE_MS", DEFAULT_WATCH.unresponsiveMs),
		toolQuietMs: read("ZGW_WATCH_TOOL_QUIET_MS", DEFAULT_WATCH.toolQuietMs),
		brokenAfterMs: read("ZGW_WATCH_BROKEN_AFTER_MS", DEFAULT_WATCH.brokenAfterMs),
		reportRequestMs: read("ZGW_WATCH_REPORT_REQUEST_MS", DEFAULT_WATCH.reportRequestMs),
		reportResponseMs: read("ZGW_WATCH_REPORT_RESPONSE_MS", DEFAULT_WATCH.reportResponseMs),
		childHoldMs: read("ZGW_WATCH_CHILD_HOLD_MS", DEFAULT_WATCH.childHoldMs),
	};
}

export type WatchState = "running" | "waiting" | "waiting_input" | "unresponsive" | "broken" | "completed" | "failed" | "cancelled" | "unknown";

export interface Verdict {
	readonly state: WatchState;
	/**
	 * With state waiting: its sub-tasks, or the next instruction, after a report that finished the last one (bug 767) or because main told it to
	 * wait (bug 931), or (bug 931) another work that took over the rest.
	 */
	readonly waitingFor?: "children" | "instruction" | "work";
	/** Bug 765: with state unresponsive, nothing of the work runs: it stopped before it finished. */
	readonly stopped?: true;
	/** Bug 931: with stopped, a work that reported stands still since `from` (ms) and nothing explains it, so main hears again and then it is closed. */
	readonly stop?: { readonly from: number };
	/** Machine-readable basis, e.g. no_activity, status_request_unanswered, model_error. */
	readonly reason: string;
	/** One short line for the card's name view, in the language it was judged in. */
	readonly note?: string;
	/** When the basis of this verdict began (ms). The board shows it as the card's time. */
	readonly since: number;
	/** The earliest time this verdict can change by time alone (ms); Infinity when only a signal can change it. */
	readonly next: number;
	/** Bug 931: it is judged again then (ms) too, but so late that main does not rest for it (src/main-waits.ts). */
	readonly laterAt?: number;
	readonly action?: "request_status" | "wake_main";
	/** Work 567c0b80: with action wake_main, the alert main gets (the basis: last record, heavy slot state, engine lifecycle). */
	readonly alert?: string;
	/** Bug 791: with action wake_main, the command whose session could not be opened; main gets one alert for it, for good. */
	readonly stuck?: Pick<WorkCommand, "id" | "seq">;
	/** With action wake_main: what the one alert stands for when that is not the quiet period since the last record (a cancel, a retry time). */
	readonly occurrence?: string;
	/** Bug 765: the watcher asks the merge queue this now and judges again with the answer. */
	readonly mergeRead?: MergeQuestion;
	/** Bug 847: the card shows this verdict, but the work does not wait for its open card. The watcher acts on this one, the verdict without the card. */
	readonly beside?: Verdict;
	readonly evidence?: Readonly<Record<string, unknown>>;
	/**
	 * Bug 383: failed blocking compactions since the last applied one, below the broken limit or answered by a later report.
	 * The engine kept the previous context each time, so the work goes on; the note says so on the card.
	 */
	readonly warning?: { readonly signal: "compaction_failed"; readonly failures: number; readonly kind: CompactionFailureKind; readonly at: string };
}

/** Live runtime signals reset on connection changes; safe compaction outcomes reload from work observations. */
export interface Live {
	observedSince: number;
	lastActivityAt: number;
	/** Bug 663: when this connection last saw a step of the work's own run (RUN_STEPS); null when it saw none. */
	lastStepAt: number | null;
	/** null until an event or a reconciliation tells; nothing is judged while it is null. */
	streaming: boolean | null;
	runStartedAt: number | null;
	/** The current run was seen from its agent_start, so its open tool calls are known. */
	runObserved: boolean;
	stoppedAt: number | null;
	readonly openTools: Map<string, { name: string; at: number }>;
	/** Running sub-tasks from senpi-task's `omo.task.updated` and the models of the running ones; null while unknown. */
	children: { active: number; models: readonly ChildModel[]; at: number } | null;
	readonly compactionTerminals: Set<string>;
	lastError: { kind: "model_error" | "retry_exhausted"; message: string; at: number } | null;
	providerRetry?: Exclude<ProviderRetryDisplay, "started" | null>;
	/**
	 * Bug 383: failed blocking compactions since the last applied compaction (blocking or not), the latest kind and time; null
	 * when none. A reply or a new run does not end it: the context is still not reduced. Reloads from work observations.
	 */
	compactionFailures: { count: number; kind: CompactionFailureKind; at: number } | null;
	/** Bug 453: requests the latest state read listed as waiting on a person with no gateway card, since the first read that did. */
	uncardedSeen: { readonly ids: readonly string[]; readonly since: number } | null;
	/**
	 * Bug 453: of those, the ones the read before listed the same way. A card can follow its state read by a moment (the
	 * bridge sends a dialog it learned from that read right after it), so one read alone is no evidence.
	 */
	uncardedHuman: { readonly ids: readonly string[]; readonly since: number } | null;
	/**
	 * Agent isolation todo 18: the engine's latest session lifecycle (a `session_lifecycle` event or a state read) as `quiet` (nothing of
	 * the session runs and it owns no live child task or background source), its state (work 567c0b80) and when this connection
	 * observed it; null while unread.
	 */
	lifecycle: { readonly quiet: boolean; readonly at: number; readonly state?: string } | null;
	/**
	 * Bugs 646, 651: when this connection saw the engine's wait (engineActive) end; the work gets its time to wake from then. Bug 673: the
	 * first end since the work's last record, so waits that start and end again with no record in between give that time only once.
	 */
	waitEndedAt: number | null;
	/**
	 * The same for a wait alone (engineWaiting). `waitEndedAt` also takes the end of the work's own run, which comes a moment after its last
	 * record; after a waiting report that end says nothing about what the work waits for.
	 */
	ownWaitEndedAt: number | null;
	/** Bug 791: the command whose session could not be opened, and when an evaluation on this connection first saw that; null when none. */
	stuck: { readonly id: string; readonly at: number } | null;
}

/** One model the engine applied to running sub-tasks of a work, with how many of them run on it. */
export interface ChildModel {
	readonly provider: string;
	readonly id: string;
	readonly count: number;
}

/**
 * Work 3b1ff69b: the models of the running tasks in a senpi-task list, grouped in first-seen order. Each comes from the
 * task's `effective_model`, which the engine sets from the child session it started and moves with the provider and
 * model of each reply and each fallback switch; a task without one yet is left out, never guessed from its request.
 */
export function runningChildModels(tasks: readonly unknown[]): ChildModel[] {
	const models: { provider: string; id: string; count: number }[] = [];
	for (const task of tasks) {
		if (!record(task) || task.status !== "running" || !record(task.effective_model)) continue;
		const { provider, model_id: id } = task.effective_model;
		if (typeof provider !== "string" || !provider || typeof id !== "string" || !id) continue;
		const same = models.find((model) => model.provider === provider && model.id === id);
		if (same) same.count++;
		else models.push({ provider, id, count: 1 });
	}
	return models;
}

export function newLive(now: number): Live {
	return { observedSince: now, lastActivityAt: now, lastStepAt: null, streaming: null, runStartedAt: null, runObserved: false, stoppedAt: null, openTools: new Map(), children: null, compactionTerminals: new Set(), lastError: null, compactionFailures: null, uncardedSeen: null, uncardedHuman: null, lifecycle: null, waitEndedAt: null, ownWaitEndedAt: null, stuck: null };
}

const OWNED_RUNNING = new Set(["running", "waiting_children", "waiting_background"]);
/**
 * Agent isolation todo 18: whether an engine lifecycle snapshot shows the session quiet: no run, no live child task and no live
 * background source (terminal sessions and watches, eval cells, timers). null when the snapshot is missing or unreadable.
 */
export function ownedQuiet(lifecycle: unknown): boolean | null {
	if (!record(lifecycle) || typeof lifecycle.state !== "string" || !record(lifecycle.waitingOn)) return null;
	const { children, background } = lifecycle.waitingOn;
	if (typeof children !== "number" || !Array.isArray(background)) return null;
	return !OWNED_RUNNING.has(lifecycle.state) && children === 0 &&
		background.every((source) => record(source) && source.activeCount === 0);
}

/** One owned execution in an engine Stop receipt: what it was and, for a failed stop, why. */
export interface OwnedStopItem {
	readonly kind: string;
	readonly id: string;
	readonly reason?: string;
}
/** Agent isolation todo 18: the engine's receipt of a session Stop, as the work router stores it (`owned-stop:<command id>`). */
export interface OwnedStopReceipt {
	readonly stopped: readonly OwnedStopItem[];
	readonly failed: readonly OwnedStopItem[];
}
export const OWNED_STOP_KEY = "owned-stop:";

function stopItems(value: unknown): OwnedStopItem[] | null {
	if (!Array.isArray(value)) return null;
	const items: OwnedStopItem[] = [];
	for (const item of value) {
		if (!record(item) || typeof item.kind !== "string" || typeof item.id !== "string") return null;
		items.push({ kind: item.kind, id: item.id, ...(typeof item.reason === "string" ? { reason: item.reason } : {}) });
	}
	return items;
}
/**
 * The receipt of an engine `interrupt { background: "session" }` answer. An answer without a readable receipt is one failed item:
 * nothing it did not name can count as stopped.
 */
export function ownedStopReceipt(answer: unknown): OwnedStopReceipt {
	const background = record(answer) ? answer.background : undefined;
	const stopped = record(background) ? stopItems(background.stopped) : null;
	const failed = record(background) ? stopItems(background.failed) : null;
	if (stopped === null || failed === null) return { stopped: [], failed: [{ kind: "engine", id: "receipt", reason: "stop_receipt_unreadable" }] };
	return { stopped, failed };
}

/** The stored Stop receipt of one cancel command and when it was stored; null before it arrived. */
function storedStopReceipt(updates: readonly WorkUpdate[], commandId: string): (OwnedStopReceipt & { readonly at: number }) | null {
	const update = updates.find((candidate) => candidate.kind === "observation" && candidate.sourceKey === `${OWNED_STOP_KEY}${commandId}`);
	if (!update) return null;
	return { ...ownedStopReceipt({ background: update.details }), at: Date.parse(update.receivedAt) };
}

export interface JudgeInput {
	readonly work: WorkItem;
	readonly commands: readonly WorkCommand[];
	readonly updates: readonly WorkUpdate[];
	/** Work 5417268e: when the user stopped the answer of the work, while that stands (Store.standingAnswerStop). */
	readonly answerStopped?: string | null;
	/** Decisions of this work a person must act on now (pending, needs_review); an answered one waiting for its receipt is not (bug 427). */
	readonly openDecisions: number;
	/** Decisions are open and none of them is required: the run goes on without the answer, so they do not explain its quiet. */
	readonly optionalOnly?: boolean;
	/** Bug 847: the facts of those decisions (cardWait); absent, the work waits for them. */
	readonly cards?: readonly OpenWorkCard[];
	/** Bug 931: why the work stands still, as main said it, while that is true. */
	readonly hold?: HoldFacts | null;
	/** Bug 931: when such a reason ended without a new instruction (ms); null when none did. */
	readonly holdEndedAt?: number | null;
	/** Bug 649: when a question or permission of this work last ended (ms: answer delivered, card deleted or closed, or its wait over); null when none did. */
	readonly decisionEndedAt?: number | null;
	readonly live: Live;
	/** The OMO connection is ready and the works were reconciled. */
	readonly ready: boolean;
	readonly now: number;
	/** Work 567c0b80: the facts the stall rules read; absent, they see no session record and no heavy slot run. */
	readonly stall?: StallFacts;
	/** Bug 791: main already knows of the command whose session could not be opened, or that the engine refuses to read the work (WorkWatcher.told). */
	readonly told?: boolean;
}

/** Bug 931: Store.standingHold with the work that took over the rest (null: the work waits for main). `asked`: a question of the work, or an answer on its way to it, holds back its end. */
export interface HoldFacts {
	readonly at: number;
	readonly to: Pick<WorkItem, "id" | "title" | "status" | "updatedAt"> | null;
	readonly asked: boolean;
}

/** Work 567c0b80: the last activity in the work session file and the work's heavy slot runs (src/heavy-slots.ts heavyOwned). */
export interface StallFacts {
	/** The last activity in the work session file (ms, src/engine/session-activity.ts); null when it shows none or cannot be read. */
	readonly recordAt: number | null;
	readonly mine: { readonly holding: readonly HeavyHolder[]; readonly waiting: readonly HeavyWait[]; readonly ended: readonly HeavyEnd[] };
	/** Every holder now: a wait for a slot is judged by the runs that hold the slots. */
	readonly holders: readonly HeavyHolder[];
	/** Bug 765: the merge queue's last answer for the work; null before the first one, absent without a merge queue. */
	readonly merge?: MergeAnswer | null;
}

/** Bug 765: `record` is the last record that began the quiet period, `since` the instruction the work answers (src/merge/queue.ts waitOf). */
export interface MergeQuestion { readonly record: number; readonly since: string }
export interface MergeAnswer { readonly record: number; readonly at: number; readonly wait: MergeWait | null }

const TERMINAL = new Set(["completed", "failed", "cancelled"]);
const UNSETTLED = new Set(["pending", "sending", "unknown"]);
const ERROR_LABELS = {
	model_error: { en: "Model error", ko: "모델 오류" },
	compaction_failed: { en: "Context compaction failed", ko: "컨텍스트 압축 실패" },
	retry_exhausted: { en: "Retry failed", ko: "재시도 실패" },
} as const satisfies Record<string, Text>;
const MODEL_RESPONSE_ERROR: Text = { en: "Model response error", ko: "모델 응답 오류" };
/** The engine never sends a request with a damaged summary (HUB_TEXT.summaryDamaged is the same for a chat), so the work can't go on. */
const SUMMARY_DAMAGED_WORK: Text = { en: "The saved summary is damaged, so this work can't go on. Start a new work.", ko: "저장된 요약이 손상되어 이 작업을 이어 갈 수 없습니다. 새 작업을 시작해 주세요." };
function modelError(message: string): string {
	return message.includes(SUMMARY_DAMAGED) ? say(SUMMARY_DAMAGED_WORK) : message;
}
/**
 * Bug 383: failed blocking compactions in a row that make a stopped work broken. One failure is not: the engine keeps the
 * previous context, and its next required compaction applies a fallback checkpoint after the same failure. The limit is
 * the one main uses to open a fresh session (hub.ts FRESH_SESSION_COMPACTION_FAILURES, bug 224 operator decision).
 */
const BROKEN_COMPACTION_FAILURES = 2;
const NOTE_COMPACTION_WARNING: Text = {
	en: "Context compaction failed ({kind}, failures: {count}); the work goes on with its previous context",
	ko: "컨텍스트 압축 실패({kind}, {count}번): 이전 맥락으로 계속합니다",
};
const NOTE_COMPACTION_IN_ROW: Text = { en: "{count} in a row", ko: "연속 {count}번" };
const NOTE_COMPACTION_NOT_RUN: Text = { en: "the command did not start", ko: "명령이 시작되지 않음" };
const NOTE_CHILDREN: Text = { en: "Running child tasks: {count}", ko: "하위 작업 {count}개 실행 중" };
const NOTE_QUIET: Text = { en: "No activity for over {duration}", ko: "{duration} 넘게 활동이 없습니다" };
const NOTE_QUIET_IN_TOOL: Text = { en: "No activity for over {duration} while a tool ({tool}) was running", ko: "도구 실행({tool}) 중 {duration} 넘게 활동이 없습니다" };
const NOTE_SILENT: Text = { en: "Running, but no record for {duration}", ko: "실행 중인데 {duration}째 기록이 없습니다" };
const NOTE_SILENT_IN_TOOL: Text = { en: "Using a tool ({tool}), but no record for {duration}", ko: "도구({tool})를 쓰는 중인데 {duration}째 기록이 없습니다" };
const NOTE_MERGE_WAIT: Readonly<Record<MergeWait["kind"], Text>> = {
	bundle: { en: "Finished its part. Waiting for the work it is bundled with to go into {target}: {title}", ko: "맡은 일을 마치고, 함께 묶인 작업이 {target}에 들어가기를 기다립니다: {title}" },
	turn: { en: "Finished its part. Waiting for its turn to go into {target}, after: {title}", ko: "맡은 일을 마치고, {target}에 들어갈 차례를 기다립니다. 앞 작업: {title}" },
};
/** Bug 931: the card of a work whose rest another work took over, and what main is told when that work did not do it. */
const NOTE_HANDED_OVER: Text = { en: "Another work took over the rest: {title}", ko: "남은 일을 다른 작업이 맡았습니다: {title}" };
const NOTE_HANDOVER_LOST = {
	failed: { en: "The work that took over the rest failed: {title}", ko: "남은 일을 맡은 작업이 실패했습니다: {title}" },
	cancelled: { en: "The work that took over the rest was cancelled: {title}", ko: "남은 일을 맡은 작업이 취소됐습니다: {title}" },
} as const satisfies Record<string, Text>;
const HANDOVER_LOST_ALERT: Text = {
	en: "Work watcher: {note} (work ID {id}). This work was not closed. If another work does the rest now, call zgw_work_hold with its ID in handed_to. " +
		"If this work goes on, instruct it with zgw_work_send. If the goal is met, close it with zgw_work_close.",
	ko: "작업 감시자: {note} (작업 ID {id}). 이 작업은 닫지 않았습니다. 이제 다른 작업이 남은 일을 하면 zgw_work_hold의 handed_to에 그 작업의 ID를 넣으세요. " +
		"이 작업이 이어서 하면 zgw_work_send로 지시하세요. 목표를 이뤘으면 zgw_work_close로 닫으세요.",
};
const NOTE_HANDOVER_OPEN: Text = { en: "The work that took over the rest is done, but something of this work is still open: {title}", ko: "남은 일을 맡은 작업은 끝났지만, 이 작업에 끝나지 않은 것이 있습니다: {title}" };
const HANDOVER_OPEN_ALERT: Text = {
	en: "Work watcher: {note} (work ID {id}). A background command of this work still runs, or it did not confirm a command, so the gateway did not close it. Check it, then close it with zgw_work_close or stop it with zgw_work_cancel.",
	ko: "작업 감시자: {note} (작업 ID {id}). 이 작업의 백그라운드 명령이 아직 돌거나, 수신을 확인하지 못한 명령이 있어서 게이트웨이가 닫지 않았습니다. 확인한 뒤 zgw_work_close로 닫거나 zgw_work_cancel로 멈추세요.",
};
/** Bug 931: why a handed over work is closed as completed; the store keeps it as the reason of its status. */
const HANDOVER_DONE: Text = { en: "Another work finished the rest: {title} ({id})", ko: "다른 작업이 남은 일을 끝냈습니다: {title} ({id})" };
const NOTE_CANCEL_STOPPED: Text = { en: "The run stopped after the cancel command", ko: "취소 명령 뒤 실행이 멈췄습니다" };
const NOTE_CANCEL_STOP_FAILED: Text = { en: "The cancel could not stop {count} execution(s) of the work", ko: "취소가 작업의 실행 {count}개를 멈추지 못했습니다" };
const NOTE_UNDELIVERED: Text = { en: "The command was not confirmed as received", ko: "명령 수신을 확인하지 못했습니다" };
const NOTE_DELIVERY_CHECKING: Text = { en: "Confirming that the command was received", ko: "명령 수신을 확인하는 중입니다" };
const NOTE_ADMISSION_FAILED: Text = { en: "The command could not be delivered to the work session: {cause}", ko: "명령을 작업 세션에 전달하지 못했습니다: {cause}" };
/** Bug 791: the engine's refusals of an open that pass by themselves, in words. Any other error is shown as it was stored. */
const ADMISSION_CAUSES: Readonly<Record<string, Text>> = {
	host_memory_pressure: { en: "the computer is short of memory", ko: "컴퓨터의 메모리가 부족합니다" },
	session_closing: { en: "the session is closing", ko: "세션이 닫히는 중입니다" },
};
/** Bug 791: true for a refusal that passes and for one that does not, so it names what starts another try and promises no delivery. */
const ADMISSION_ALERT: Text = {
	en: "Work watcher: command {seq} could not be delivered to the work session ({cause}). It has been failing since {since} or earlier. " +
		"The command is kept, and the later commands wait behind it. The gateway tries again by itself if the error is one that can pass. After any error it tries again on a new instruction or a cancel for this work, " +
		"an engine reconnect or a gateway restart. The same error can come back. The stored work status was not changed. Check the cause, then send the work a new instruction or a cancel if it is still needed. Don't ask the operator about this notice.",
	ko: "작업 감시자: 명령 {seq}을(를) 작업 세션에 전달하지 못했습니다({cause}). 늦어도 {since}부터 계속 실패하고 있습니다. " +
		"이 명령은 지워지지 않았고, 뒤의 명령은 이 명령 뒤에서 기다립니다. 저절로 풀릴 수 있는 오류이면 게이트웨이가 스스로 다시 시도합니다. 어떤 오류든 이 작업에 새 지시나 취소를 보내거나, " +
		"엔진이 다시 연결되거나, 게이트웨이가 다시 시작하면 다시 시도합니다. 그래도 같은 오류가 다시 날 수 있습니다. 저장된 작업 상태는 바꾸지 않았습니다. 원인을 확인하고, 아직 필요하면 작업에 새 지시나 취소를 보내세요. 이 알림 때문에 운영자에게 묻지는 마세요.",
};
const NOTE_AFTER_COMPACTION: Text = {
	en: "The conversation is being summarized. The instruction goes to the work when the summary is done",
	ko: "대화를 요약하는 중입니다. 요약이 끝나면 지시를 보냅니다",
};
/** Closures by housekeeping reconcile (bug 282): the stored reason says why, the note says it on the card. */
const RECONCILE_NOTES: Readonly<Record<string, Text>> = {
	reconcile_session_closed: { en: "Closed because the work session ended without a report", ko: "작업 세션이 보고 없이 닫혀 실패로 정리했습니다" },
	reconcile_cancel_unreachable: { en: "Cancelled because the cancel command could not reach a work that was not running", ko: "실행 중이 아닌 작업에 취소 명령이 닿지 못해 취소로 정리했습니다" },
	reconcile_stalled: { en: "Closed because the work session record shows it stopped for over 3 hours without finishing", ko: "작업 세션 기록상 끝나지 않은 채 3시간 넘게 멈춰 실패로 정리했습니다" },
};
/** What main is told when housekeeping closes a work that stood still for too long; its other closures are recorded only. */
export const RECONCILE_STALLED_ALERT: Text = {
	en: "The gateway closed this work as failed. Its session record shows that it stopped for over 3 hours without finishing. If the work is still needed, send it a new instruction.",
	ko: "게이트웨이가 이 작업을 실패로 닫았습니다. 세션 기록을 보면 작업이 끝나지 않은 채 3시간 넘게 멈춰 있었습니다. 아직 필요한 작업이면 새 지시를 보내세요.",
};
/** Confirm alerts from housekeeping reconcile (bug 282): main reads the summary and asks the operator; the stored reason stays the key. */
const CONFIRM_TAIL: Text = {
	en: "Ask the operator whether to cancel this work or send a new instruction. If the new instruction returns prior_command_unknown, send the cancel first.",
	ko: "운영자에게 이 작업을 취소할지, 새 지시를 보낼지 물어봐 주세요. 새 지시가 prior_command_unknown으로 거부되면 취소를 먼저 보내 주세요.",
};
export const RECONCILE_CONFIRM_SUMMARIES: Readonly<Record<string, Text>> = {
	reconcile_confirm_undelivered: {
		en: `The last command was not confirmed as received by the work session. ${CONFIRM_TAIL.en}`,
		ko: `마지막 명령을 작업 세션이 받았는지 확인하지 못했습니다. ${CONFIRM_TAIL.ko}`,
	},
	reconcile_confirm_no_report: {
		en: `The work session stopped after receiving the command, but it sent no report. ${CONFIRM_TAIL.en}`,
		ko: `작업 세션이 명령을 받은 뒤 보고 없이 멈췄습니다. ${CONFIRM_TAIL.ko}`,
	},
	reconcile_confirm_unreachable: {
		en: `The last command could not reach the work session. ${CONFIRM_TAIL.en}`,
		ko: `마지막 명령이 작업 세션에 닿지 못했습니다. ${CONFIRM_TAIL.ko}`,
	},
	reconcile_confirm_stalled: {
		en: `The work stopped for over 3 hours, but its session record does not show clearly whether it can be closed. ${CONFIRM_TAIL.en}`,
		ko: `작업이 3시간 넘게 멈췄지만, 세션 기록만으로는 정리해도 되는지 분명하지 않습니다. ${CONFIRM_TAIL.ko}`,
	},
};
const CONFIRM_REASONS = Object.keys(RECONCILE_CONFIRM_SUMMARIES) as ReconcileConfirmReason[];
/**
 * Bug 720: the alert for one command the engine refused for good. Main can send it again itself, so it asks the operator nothing. Some
 * refusals (session_closing) do not prove that nothing ran, so main looks first.
 */
export const COMMAND_REFUSED: Text = {
	en: "The work session refused command {seq} ({error}), and the gateway won't send it again by itself. Check what the work has done, and if the command is still needed, send it to the work again.",
	ko: "작업 세션이 명령 {seq}을(를) 거절했고({error}), 게이트웨이는 이 명령을 다시 보내지 않습니다. 작업이 어디까지 했는지 확인하고, 아직 필요한 명령이면 작업에 다시 보내 주세요.",
};
const NOTE_ANSWER_STOPPED: Text = { en: "The user stopped the answer", ko: "사용자가 답을 멈췄습니다" };
const NOTE_REPORT: Text = { en: "Report: {summary}", ko: "보고: {summary}" };
const NOTE_REQUEST_UNANSWERED: Text = { en: "The status report request got no response", ko: "상태 보고 요청에 응답이 없습니다" };
const NOTE_REQUESTED: Text = { en: "Stopped without a report, so a status report was requested", ko: "보고 없이 멈춰 상태 보고를 요청했습니다" };
const NOTE_STOPPED: Text = { en: "Stopped without a report", ko: "보고 없이 멈췄습니다" };
const NOTE_UNCARDED: Text = { en: "The work waits for an answer, but no card is open for it", ko: "작업이 답을 기다리지만 답할 카드가 없습니다" };
/** Work 567c0b80: the stall rules' card notes and the alert that wakes main. */
const NOTE_SESSION_ACTIVE: Text = { en: "The engine still runs the work (a background wait)", ko: "엔진에서 작업이 계속됩니다(백그라운드 기다림)" };
const NOTE_HEAVY: Readonly<Record<SlotFact["state"], Text>> = {
	running: { en: "Heavy command running ({kind})", ko: "무거운 명령 실행 중({kind})" },
	waiting: { en: "Waiting for a heavy slot ({kind})", ko: "헤비슬롯을 기다리는 중({kind})" },
	ended: { en: "The heavy command ended ({kind}); waiting for the work to continue", ko: "무거운 명령이 끝났습니다({kind}). 작업이 이어 가기를 기다립니다" },
	overdue: { en: "The heavy command ({kind}) ran past its time limit", ko: "무거운 명령({kind})이 시간 상한을 넘겼습니다" },
	blocked: { en: "The heavy slot the work waits for is held past its time limit ({kind})", ko: "작업이 기다리는 헤비슬롯을 다른 명령이 상한을 넘겨 잡고 있습니다({kind})" },
	queued: { en: "Waiting too long for a heavy slot ({kind})", ko: "헤비슬롯을 너무 오래 기다리고 있습니다({kind})" },
};
const NOTE_RETRY: Text = { en: "Provider limit. Retry at {time}", ko: "공급자 한도. {time}에 다시 시도" };
const STALL_NOTES: Readonly<Record<StallReason, Text>> = {
	stall_slot_ended: { en: "The heavy command ended, but the work did not continue ({duration} without a record)", ko: "무거운 명령이 끝났는데 작업이 이어지지 않았습니다({duration} 동안 기록 없음)" },
	stall_slot_overdue: { en: "The heavy command ran past its time limit ({duration} without a record)", ko: "무거운 명령이 시간 상한을 넘겼습니다({duration} 동안 기록 없음)" },
	stall_slot_blocked: { en: "The heavy slot it waits for is held past its time limit ({duration} without a record)", ko: "기다리는 헤비슬롯이 시간 상한을 넘겨 잡혀 있습니다({duration} 동안 기록 없음)" },
	stall_slot_queued: { en: "Still waiting for a heavy slot ({duration} without a record)", ko: "아직 헤비슬롯을 기다리고 있습니다({duration} 동안 기록 없음)" },
	stall_wait_ended: { en: "What it waited for ended, but the work did not continue ({duration} without a record)", ko: "기다리던 것이 끝났는데 작업이 이어지지 않았습니다({duration} 동안 기록 없음)" },
	stall_cancel: { en: "The cancel is not confirmed yet", ko: "취소가 아직 확인되지 않았습니다" },
	stall_retry_far: NOTE_RETRY,
	stall_retry_late: { en: "The retry did not start at its time ({duration} without a record)", ko: "예정한 시각에 다시 시도하지 않았습니다({duration} 동안 기록 없음)" },
	stall_unread: { en: "The state of the work could not be read ({duration} without a record)", ko: "작업의 상태를 읽지 못했습니다({duration} 동안 기록 없음)" },
	stall_unsent: { en: "A command is still waiting to be sent ({duration} without a record)", ko: "명령이 아직 전송을 기다립니다({duration} 동안 기록 없음)" },
	stall_unconfirmed: { en: "Stopped without a report, and an unconfirmed command holds back the status request ({duration} without a record)", ko: "보고 없이 멈췄는데, 수신을 확인하지 못한 명령이 있어 상태를 물을 수 없습니다({duration} 동안 기록 없음)" },
	stall_compaction: NOTE_AFTER_COMPACTION,
	stall_outside_slot: NOTE_SILENT,
	stall_long_wait: { en: "Still waiting ({duration} without a record)", ko: "아직 기다립니다({duration} 동안 기록 없음)" },
	stall_stopped: { en: "Stopped {duration} ago. Last report: {report}", ko: "{duration} 전에 멈췄습니다. 마지막 보고: {report}" },
};
/** Bug 765: the stalls in which nothing of the work runs. In the others a command or the engine still holds it. */
const STOPPED: ReadonlySet<StallReason> = new Set(["stall_slot_ended", "stall_wait_ended", "stall_unconfirmed", "stall_unsent", "stall_stopped"]);
const STALL_WHY: Readonly<Record<StallReason, Text>> = {
	stall_slot_ended: { en: "The heavy command ({kind}) ended at {ended} (exit {exit}), but the work did not continue.", ko: "무거운 명령({kind})이 {ended}에 끝났는데(종료 {exit}) 작업이 이어지지 않았습니다." },
	stall_slot_overdue: { en: "The heavy command ({kind}) still runs past its time limit ({deadline}).", ko: "무거운 명령({kind})이 시간 상한({deadline})을 넘겨 아직 실행 중입니다." },
	stall_slot_blocked: { en: "The work waits for a heavy slot that another command ({kind}) holds past its time limit ({deadline}).", ko: "작업이 기다리는 헤비슬롯을 다른 명령({kind})이 시간 상한({deadline})을 넘겨 잡고 있습니다." },
	stall_slot_queued: { en: "The work has waited for a heavy slot ({kind}) for {waited}.", ko: "작업이 헤비슬롯({kind})을 {waited}째 기다리고 있습니다." },
	stall_wait_ended: { en: "The work reported that it waits. The child task or background command it ran has ended, but the work did not continue.", ko: "작업이 기다린다고 보고했습니다. 작업이 돌리던 하위 작업이나 백그라운드 명령은 끝났는데 작업이 이어지지 않았습니다." },
	stall_cancel: { en: "The work received the cancel (command {command}), but there is no proof yet that everything it runs has stopped.", ko: "작업이 취소(명령 {command})를 받았지만, 작업이 돌리던 것이 모두 멈췄다는 증거가 아직 없습니다." },
	stall_retry_far: { en: "The next retry is more than {limit} away, and the work does nothing until then.", ko: "다음 재시도까지 {limit}보다 오래 남았고, 그때까지 작업은 아무것도 하지 않습니다." },
	stall_retry_late: { en: "The time of the scheduled retry has passed, but the retry did not start.", ko: "예정한 재시도 시각이 지났는데 재시도가 시작되지 않았습니다." },
	stall_unread: { en: "The gateway could not read the state of the work from the engine.", ko: "게이트웨이가 엔진에서 작업의 상태를 읽지 못했습니다." },
	stall_unsent: { en: "Command {command} is still waiting to be sent to the work.", ko: "명령 {command}이(가) 아직 작업에 전송되지 않고 기다립니다." },
	stall_unconfirmed: { en: "The work stopped without a report. It cannot be asked for its state: command {command} was not confirmed as received ({error}).", ko: "작업이 보고 없이 멈췄습니다. 명령 {command}의 수신을 확인하지 못해({error}) 작업에 상태를 물을 수 없습니다." },
	stall_compaction: { en: "The engine is still summarizing the work's conversation, and command {command} waits for the end of the summary.", ko: "엔진이 아직 작업의 대화를 요약하고 있고, 명령 {command}은(는) 요약이 끝나기를 기다립니다." },
	stall_outside_slot: { en: "The engine says the work goes on, but no heavy command explains the quiet for {limit}.", ko: "엔진은 작업이 계속된다고 하지만, {limit} 동안 무거운 명령 없이 기록이 없습니다." },
	stall_long_wait: {
		en: "The work reported that it waits, and nothing has come since. The gateway does not close it. If it has something to do, instruct it with zgw_work_send. " +
			"If another work took over the rest, call zgw_work_hold with its ID in handed_to. If the goal is met, close it with zgw_work_close.",
		ko: "작업이 기다린다고 보고한 뒤 아무것도 오지 않았습니다. 게이트웨이는 이 작업을 닫지 않습니다. 할 일이 있으면 zgw_work_send로 이어서 지시하세요. " +
			"남은 일을 다른 작업이 맡았으면 zgw_work_hold의 handed_to에 그 작업의 ID를 넣으세요. 목표를 이뤘으면 zgw_work_close로 닫으세요.",
	},
	stall_stopped: { en: "The work reported progress, then the engine stopped (nothing runs), and no heavy command runs.", ko: "작업이 진행 중이라고 보고한 뒤 엔진이 멈췄고(실행 중인 것 없음) 무거운 명령도 없습니다." },
};
/** Improvement 991: the {exit} of a heavy command that was stopped for its memory. */
const EXIT_MEMORY: Text = { en: "{status}, stopped for using {size} of memory", ko: "{status}, 메모리를 {size} 써서 헤비슬롯이 멈춤" };
const STALL_ALERT: Text = {
	en: "Work watcher: the work's last activity in its session record was at {last} ({quiet} ago). {why} Heavy command: {slot}. Engine lifecycle: {lifecycle}. " +
		"The stored work status was not changed, and no automatic restart or cancel was done. Check the work; if it is stuck, send it a new instruction or a cancel.",
	ko: "작업 감시자: 작업 세션 기록에서 마지막 활동은 {last}이고, 그 뒤 {quiet} 동안 활동이 없습니다. {why} 무거운 명령: {slot}. 엔진 상태: {lifecycle}. " +
		"저장된 작업 상태는 바꾸지 않았고 자동 재시작·취소는 하지 않았습니다. 작업을 확인하고, 멈췄으면 새 지시나 취소를 보내세요.",
};
/** Bug 931: what main can do about a stop that nothing explains. The alert says all of it, so it needs no rule of an installation. */
const STOP_WAYS: Text = {
	en: "If the work has something left to do, instruct it with zgw_work_send. If it waits for your next instruction, call zgw_work_hold with wait: true. " +
		"If another work took over the rest, call zgw_work_hold with its ID in handed_to. If the goal is met, close it with zgw_work_close.",
	ko: "할 일이 남았으면 zgw_work_send로 이어서 지시하세요. 작업이 다음 지시를 기다리는 것이면 zgw_work_hold에 wait: true를 넣으세요. " +
		"남은 일을 다른 작업이 맡았으면 zgw_work_hold의 handed_to에 그 작업의 ID를 넣으세요. 목표를 이뤘으면 zgw_work_close로 닫으세요.",
};
const STOP_FIRST: Text = {
	en: "Otherwise the gateway tells you again an hour after the stop. Three hours after it, it reads the session record and closes the work as failed if nothing of it runs and none of its cards is open.",
	ko: "아무것도 하지 않으면 게이트웨이가 멈춘 지 1시간 뒤에 다시 알립니다. 3시간 뒤에는 세션 기록을 읽고, 도는 것도 열린 카드도 없으면 실패로 닫습니다.",
};
const STOP_AGAIN: Text = {
	en: "Work watcher: this work is still stopped, and nothing says why. Its last activity was at {last}. If nothing changes, the gateway reads the session record at {close} and closes the work as failed if nothing of it runs and none of its cards is open.",
	ko: "작업 감시자: 이 작업은 아직 멈춰 있고, 까닭을 알 수 없습니다. 마지막 활동은 {last}입니다. 그대로 두면 게이트웨이가 {close}에 세션 기록을 읽고, 도는 것도 열린 카드도 없으면 실패로 닫습니다.",
};
/** Bug 676: a command main or the operator sent waits behind one whose receipt is unknown. */
const NOTE_BLOCKED: Text = {
	en: "A command could not be sent because the one before it was not confirmed as received ({duration} without a record)",
	ko: "앞 명령의 수신을 확인하지 못해 명령을 보내지 못했습니다({duration} 동안 기록 없음)",
};
const WHY_BLOCKED: Text = {
	en: "The command for the work ({blocked}) is held behind command {command}, which was not confirmed as received ({error}).",
	ko: "작업에 보낼 명령({blocked})이 앞 명령({command}) 뒤에 막혀 있습니다. 앞 명령의 수신을 확인하지 못했습니다({error}).",
};
const SLOT_NONE: Text = { en: "none", ko: "없음" };
const LIFECYCLE_UNKNOWN: Text = { en: "unknown", ko: "모름" };
/** After a wake, the verdict is judged again this often, so a session record without an engine event clears it. */
const STALL_RECHECK_MS = 60_000;
const SECONDS: Text = { en: "{count} sec", ko: "{count}초" };
const MINUTES: Text = { en: "{count} min", ko: "{count}분" };
const ALERT_SUMMARY: Text = {
	en: "Work watcher verdict: failed ({note}). The stored work status was not changed, and no automatic restart or cancel was done. " +
		"The gateway opened an action card in the operator's inbox (decision {decision}). Do not ask the operator yourself; when the answer " +
		"arrives as a ZGW_DECISION_COMMAND, act on it.",
	ko: "작업 감시자 판정: 고장 ({note}). 저장된 작업 상태는 바꾸지 않았고 자동 재시작·취소는 하지 않았습니다. " +
		"게이트웨이가 운영자 확인함에 조치 카드(결정 {decision})를 열었습니다. 운영자에게 따로 묻지 말고, 답이 ZGW_DECISION_COMMAND로 오면 그 답대로 처리하세요.",
};

/** Bug 847: the end of an alert about a work with an open card, so main does not take the card for the reason of the quiet. */
const CARD_OPEN: Text = { en: "A card this work raised is still open in the operator's inbox.", ko: "이 작업이 올린 카드가 아직 운영자 확인함에 열려 있습니다." };

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isStatusRequest(command: WorkCommand | undefined): boolean {
	return record(command?.payload) && command.payload.watcher === "status_request";
}

export function isWatchAlert(update: WorkUpdate): boolean {
	return record(update.details) && update.details.source === "watcher";
}

/**
 * A merge notice (work 3680071a) and main's no-report instruct (work 567c0b80) ask for no report, so the latest command a work
 * answers is the one before them.
 */
function judgedCommand(commands: readonly WorkCommand[]): WorkCommand | undefined {
	return commands.filter((candidate) => !asksNoReport(candidate.payload)).at(-1);
}

/**
 * Bug 791: the session of this command could not be opened, and the command still waits to be sent or is being sent again. A refusal
 * during a summary is another wait (bug 720), and one whose receipt is unknown went out.
 */
function admissionFailed(command: WorkCommand): boolean {
	return command.error !== null && command.error !== COMPACTION_RUNNING_REFUSAL && command.delivery !== "unknown";
}

/** Bug 791: names the stuck command, not the last record, whose time moves with every connection while the session has no file. */
function stuckKey(workId: string, commandId: string): string {
	return `watch:stall:${workId}:${commandId}`;
}

/**
 * Bug 663: the engine events that are steps of a run of the work: it starts, the model replies, a tool runs. The engine also sends events
 * about a session in which nothing runs: its state again after a reconnect, its own session lines, its parking. Those closed the card
 * of a work that still did not answer and opened a second one (bug 654), so the steps are named and any other event is none.
 */
const RUN_STEPS: ReadonlySet<string> = new Set(["agent_start", "message_start", "message_update", "message_end",
	"tool_execution_start", "tool_execution_update", "tool_execution_end"]);

/** The details.source of the observations that keep a work's last error (bug 654). */
const ERROR_SOURCE = "error-watcher";

/** A reply that ended on an error. An aborted one did not, even with errorMessage set (bug 23). */
function failedReply(message: Record<string, unknown>): boolean {
	return message.stopReason !== "aborted" && (message.stopReason === "error" || typeof message.errorMessage === "string");
}

/** The work's own reports: status observations and the watcher's alerts are not. */
function workReports(updates: readonly WorkUpdate[]): WorkUpdate[] {
	return updates.filter((update) => update.kind !== "observation" && !isWatchAlert(update));
}

/** Only a report on [command] or a later one answers it: a later no-report command (a notice) is answered too, as the store's `current` rule and reconcile read it. */
function reportOn(updates: readonly WorkUpdate[], command: WorkCommand): WorkUpdate | undefined {
	return workReports(updates).filter((update) => update.commandSeq !== null && update.commandSeq >= command.seq).at(-1);
}

/** Bug 847: after these the owner went on without the card: a newer instruction came, or a recheck that brought no new question. */
const CARD_PASSED: ReadonlySet<string | null> = new Set(["context_changed", "recheck_incomplete", REPLACEMENT_REJECTED]);

/**
 * Bug 847: whether the work still waits for a person at one of its open cards. An answered card is no wait. It waits while the engine's
 * request behind the card is open (`live`), or when it reported a question after that request ended and the card can still be answered.
 * Both are stored, so a restart changes neither. A lost connection leaves a card `unknown` until the engine lists its request again.
 *
 * Bug 1024: an instruction that wants no report ended the request, and the work rests again after it. It owes no report then: the
 * instruction it asked under is the one that waits for the answer.
 */
function cardWait({ cards, commands, updates, live }: JudgeInput): "yes" | "no" | "unknown" {
	if (!cards) return "yes";
	const command = judgedCommand(commands);
	const report = command && reportOn(updates, command);
	const askedAt = report?.kind === "question" ? Date.parse(report.receivedAt) : -Infinity;
	const open = cards.filter((card) => !card.answered);
	if (open.some((card) => card.binding === "live" || (card.status === "pending" && card.changedAt <= askedAt))) return "yes";
	if (command && !live.streaming && open.some((card) => card.reason === INSTRUCTION_RELEASED && (card.commandSeq ?? 0) >= command.seq)) return "yes";
	return command?.kind !== "cancel" && open.some((card) => card.binding === "unknown" && !CARD_PASSED.has(card.reason)) ? "unknown" : "no";
}

function shorten(text: string, max: number): string {
	const line = text.replace(/\s+/g, " ").trim();
	return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

function duration(ms: number): string {
	return ms < 60_000 ? say(SECONDS, { count: Math.round(ms / 1000) }) : say(MINUTES, { count: Math.round(ms / 60_000) });
}

function iso(ms: number): string {
	return new Date(ms).toISOString();
}

/** The stored record as the verdict, while nothing confirms or changes it. A late report on an older command does not end a stored wait. */
function stored({ work, updates }: JudgeInput, reason: string): Verdict {
	const report = workReports(updates).reverse().find((update) => update.kind === "waiting");
	return { state: work.status === "submitted" ? "running" : work.status, ...(work.status === "waiting" && report ? instructionWait(report) : {}),
		reason, since: Date.parse(work.updatedAt), next: Infinity };
}

/** Bug 767: what a work waits for whose standing report finished its instruction. */
function instructionWait(report: WorkUpdate): Pick<Verdict, "waitingFor"> {
	return instructionDone(report) ? { waitingFor: "instruction" } : {};
}

/**
 * Work 567c0b80: a run, child task or background source of the session goes on; null while the lifecycle is unread. Bug 651: what the
 * lifecycle counts decides, not its state name alone. The engine ranks a person's wait above a background wait, so a work whose
 * question was answered can stay `waiting_human` while its background command runs (src/work.ts sessionWaiting, bug 475).
 */
function engineActive(live: Live): boolean | null {
	if ((live.children?.active ?? 0) > 0) return true;
	return live.lifecycle === null ? null : !live.lifecycle.quiet;
}

/** The engine waits for a child task or a background source of the session. While the work's own run goes on, the lifecycle says `running`. */
function engineWaiting({ children, lifecycle }: Live): boolean {
	return (children?.active ?? 0) > 0 || (lifecycle !== null && !lifecycle.quiet && lifecycle.state !== "running");
}

/**
 * Bugs 646, 649, 651, 931: when the last thing that explained the stop ended, the engine's wait, a question or main's reason. The work gets
 * the full window from then: it is about to wake, or it just lost what it waited for. -Infinity when nothing did.
 */
function waitEnd({ live, decisionEndedAt, holdEndedAt }: JudgeInput): number {
	return Math.max(live.waitEndedAt ?? -Infinity, decisionEndedAt ?? -Infinity, holdEndedAt ?? -Infinity);
}

/** Bugs 646, 647: when the work's latest heavy run ended (ms), a sign of work the session record does not show; -Infinity without one. */
function heavyEnd(stall: StallFacts | undefined): number {
	const end = stall?.mine.ended.at(-1);
	return end ? Date.parse(end.endedAt) : -Infinity;
}

/**
 * Bugs 648, 672: when a command not confirmed as received starts its time to be confirmed. One still to be sent (pending, sending) can go
 * only while the engine is connected, and the router sends it right after this connection's recovery, so its time counts from the later of
 * its making and this connection. One whose receipt is unknown went out, so its time counts from its making.
 */
function confirmFrom(command: WorkCommand, live: Live): number {
	const made = Date.parse(command.createdAt);
	return command.delivery === "unknown" ? made : Math.max(made, live.observedSince);
}

/**
 * Work 567c0b80: when the work last left a record. The last activity in its session file survives a gateway restart and the lines
 * the engine writes by itself (bug 645), so one quiet period keeps one start (and one wake key); without it, the last engine event
 * this connection observed or its start.
 */
function lastRecord(live: Live, recordAt: number | null | undefined): number {
	return recordAt ?? Math.max(live.lastActivityAt, live.observedSince);
}

/** Work 567c0b80: what the work's heavy slot runs say about its quiet session. */
type SlotRun = { readonly kind: string; readonly command: string | null };
type SlotFact =
	| SlotRun & { readonly state: "running"; readonly until: number }
	| SlotRun & { readonly state: "waiting"; readonly until: number }
	| SlotRun & { readonly state: "overdue"; readonly until: number; readonly deadline: number }
	| SlotRun & { readonly state: "blocked"; readonly until: number; readonly deadline: number }
	| SlotRun & { readonly state: "queued"; readonly until: number; readonly since: number }
	| SlotRun & { readonly state: "ended"; readonly end: HeavyEnd };

/**
 * A run of the work before its deadline (plus grace) is running; past it, overdue. A wait for a slot is judged by the runs that
 * hold the slots: waiting while they are before their deadlines, blocked once one is past. Bug 664: a wait explains the quiet for
 * outsideSlotMs from its start at most, whoever holds the slots; after that it is queued. Without either, the work's latest ended
 * run counts only when the session left no record after it ended. `until` is the end of the time the run explains, past or ahead.
 */
function slotFact(stall: StallFacts | undefined, record: number, now: number, { slotGraceMs: graceMs, outsideSlotMs }: WatchConfig): SlotFact | null {
	if (!stall) return null;
	const due = (holder: HeavyHolder) => (holderDeadline(holder) ?? Infinity) + graceMs;
	const own = stall.mine.holding;
	const overdue = own.find((run) => now >= due(run));
	if (overdue) return { state: "overdue", kind: overdue.kind ?? "total", command: overdue.command, until: due(overdue), deadline: due(overdue) - graceMs };
	if (own.length > 0) return { state: "running", kind: own[0]!.kind ?? "total", command: own[0]!.command, until: Math.min(...own.map(due)) };
	const wait = stall.mine.waiting[0];
	if (wait) {
		const since = wait.startedAt === null ? record : Date.parse(wait.startedAt);
		const limit = since + outsideSlotMs;
		const blocker = stall.holders.find((holder) => now >= due(holder));
		// A run that goes past its deadline later never moves the end of the wait: one after the other could hold the alert off for good.
		if (blocker) return { state: "blocked", kind: blocker.kind ?? "total", command: blocker.command, until: Math.min(limit, due(blocker)), deadline: due(blocker) - graceMs };
		if (now >= limit) return { state: "queued", kind: wait.kind, command: wait.command, until: limit, since };
		return { state: "waiting", kind: wait.kind, command: wait.command, until: Math.min(limit, ...stall.holders.map(due)) };
	}
	const end = stall.mine.ended.at(-1);
	return end && Date.parse(end.endedAt) > record ? { state: "ended", kind: end.kind, command: end.command, end } : null;
}

type StallReason = "stall_slot_ended" | "stall_slot_overdue" | "stall_slot_blocked" | "stall_slot_queued" | "stall_outside_slot" | "stall_stopped" | "stall_wait_ended" |
	"stall_unconfirmed" | "stall_unsent" | "stall_unread" | "stall_compaction" | "stall_cancel" | "stall_retry_far" | "stall_retry_late" | "stall_long_wait";

/** What else keeps a stopped work going, or should have (stallJudge). */
type Owes = "lifecycle" | "progress" | "unread" | "wait" | "none";

/**
 * What a stopped work owes, from the engine's activity and its standing report. Main heard a waiting report itself, so that report owes
 * something only when a wait of the engine ended after the last record: the work should have gone on. One that finished its instruction
 * waits for main, whatever else ends.
 */
function owed({ live, stall }: JudgeInput, active: boolean | null, standing: WorkUpdate | undefined): Owes {
	if (active === true) return "lifecycle";
	if (standing?.kind === "progress") return active === null ? "unread" : "progress";
	const ended = active === false && live.ownWaitEndedAt !== null && live.ownWaitEndedAt > lastRecord(live, stall?.recordAt);
	return ended && standing?.kind === "waiting" && !instructionDone(standing) ? "wait" : "none";
}

/**
 * When main is told that the engine's state of a work was never read: outsideSlotMs after [from]. A record from before this connection can
 * be older than that already, so the reads get the time a command has to be confirmed first.
 */
function unreadAt(live: Live, config: WatchConfig, from: number): number {
	return Math.max(from + config.outsideSlotMs, live.observedSince + config.reportResponseMs);
}

/**
 * Work 567c0b80, operator decision 2026-12-19: the stall rules for a stopped work, which replace the stall watch main used to set
 * by hand (docs/work-watcher-design.md 5.2). `owes` says what else keeps the work going: `lifecycle` (the engine runs a child task or
 * a background wait), `progress` (the engine is not active after the work reported progress), `unread` (the same report, but the engine's
 * state was not read), `wait` (what the work reported to wait for ended) or `none` (only the heavy slot facts can wake main).
 * Bug 646: a heavy run that ended inside a wait that goes on is a step of it, so the end counts only once the wait is over.
 * Returns a verdict that wakes main once, or `held` (a heavy slot fact explains the quiet: no status request is sent) and the time
 * it can next change. Time alone never closes or cancels anything here. Bug 931: a work with a `standing` report that is stopped says since when.
 */
function stallJudge(input: JudgeInput, config: WatchConfig, owes: Owes, standing?: WorkUpdate):
	{ readonly verdict: Verdict } | { readonly held: SlotFact | null; readonly next: number } {
	const { live, now } = input;
	const record = lastRecord(live, input.stall?.recordAt);
	const slot = slotFact(input.stall, record, now, config);
	const quietAt = record + config.stallMs;
	const waited = waitEnd(input);
	const wake = (reason: StallReason) => ({ verdict: stallVerdict(input, config, reason, record, slot) });
	// Bug 931: a reason of main that ended is a new quiet period, so main hears of the stop again although the session recorded nothing since.
	const holdEnded = input.holdEndedAt ?? -Infinity;
	const stop = (reason: StallReason, from: number) => ({ verdict: { ...wake(reason).verdict, ...(standing ? { stop: { from } } : {}),
		...(holdEnded > record ? { occurrence: iso(holdEnded) } : {}) } });
	if (slot?.state === "running" || slot?.state === "waiting") return { held: slot, next: slot.until };
	if (slot?.state === "overdue" || slot?.state === "blocked" || slot?.state === "queued") return now >= quietAt ? wake(`stall_slot_${slot.state}`) : { held: slot, next: quietAt };
	if (owes === "lifecycle") {
		const at = Math.max(record, heavyEnd(input.stall), waited) + config.outsideSlotMs;
		return now >= at ? wake("stall_outside_slot") : { held: null, next: at };
	}
	if (slot?.state === "ended") {
		const from = Math.max(Date.parse(slot.end.endedAt), waited);
		const at = from + config.stallMs;
		return now >= at ? stop("stall_slot_ended", from) : { held: slot, next: at };
	}
	if (owes === "progress") {
		const from = Math.max(record, waited);
		const at = from + config.stallMs;
		return now >= at ? stop("stall_stopped", from) : { held: null, next: at };
	}
	if (owes === "unread") {
		const at = unreadAt(live, config, Math.max(record, waited));
		return now >= at ? wake("stall_unread") : { held: null, next: at };
	}
	if (owes === "wait") {
		const from = Math.max(live.ownWaitEndedAt!, waited);
		const at = from + config.stallMs;
		return now >= at ? stop("stall_wait_ended", from) : { held: null, next: at };
	}
	return { held: null, next: Infinity };
}

function slotEvidence(slot: SlotFact): Record<string, unknown> {
	const base = { state: slot.state, kind: slot.kind, command: slot.command };
	if (slot.state === "running" || slot.state === "waiting") return { ...base, until: Number.isFinite(slot.until) ? iso(slot.until) : null };
	if (slot.state === "ended") {
		const { endedAt, exitCode, signal, timedOut, memory } = slot.end;
		return { ...base, ended_at: endedAt, exit_code: exitCode, signal, timed_out: timedOut,
			...(memory ? { memory_bytes: memory.bytes, memory_limit_bytes: memory.limitBytes } : {}) };
	}
	if (slot.state === "queued") return { ...base, waiting_since: iso(slot.since) };
	return { ...base, deadline: iso(slot.deadline) };
}

/** How a heavy run ended, as the alert to main says it. */
function exitText({ exitCode, signal, memory }: HeavyEnd): string | number {
	return memory ? say(EXIT_MEMORY, { status: MEMORY_STATUS, size: sizeText(memory.bytes) }) : exitCode ?? signal ?? "-";
}

function slotNote(slot: SlotFact): string {
	return say(NOTE_HEAVY[slot.state], { kind: slot.kind });
}

/**
 * The wake verdict: one alert to main per quiet period (src/work-watch.ts WorkWatcher.wakeMain), with the facts it was judged on. Bug 676:
 * [blocked] is the command that waits to be sent behind [unconfirmed].
 */
function stallVerdict(input: JudgeInput, config: WatchConfig, reason: StallReason, record: number, slot: SlotFact | null, unconfirmed?: WorkCommand, blocked?: WorkCommand): Verdict {
	const { live, now } = input;
	const quiet = duration(now - record);
	const why = reason === "stall_slot_ended" && slot?.state === "ended"
		? say(STALL_WHY.stall_slot_ended, { kind: slot.kind, ended: slot.end.endedAt, exit: exitText(slot.end) })
		: blocked && unconfirmed ? say(WHY_BLOCKED, { blocked: blocked.seq, command: unconfirmed.seq, error: unconfirmed.error ?? unconfirmed.delivery })
		: say(STALL_WHY[reason], { kind: slot?.kind ?? "-", deadline: slot?.state === "overdue" || slot?.state === "blocked" ? iso(slot.deadline) : "-", limit: duration(config.outsideSlotMs),
			waited: slot?.state === "queued" ? duration(now - slot.since) : "-", command: unconfirmed?.seq ?? "-", error: unconfirmed?.error ?? unconfirmed?.delivery ?? "-" });
	const children = live.children?.active ?? 0;
	const lifecycle = `${live.lifecycle?.state ?? say(LIFECYCLE_UNKNOWN)}${children > 0 ? `, ${say(NOTE_CHILDREN, { count: children })}` : ""}`;
	return {
		state: "unresponsive", ...(STOPPED.has(reason) ? { stopped: true } : {}), reason,
		note: say(blocked ? NOTE_BLOCKED : STALL_NOTES[reason], { duration: quiet, report: shorten(workReports(input.updates).at(-1)?.summary ?? "-", 80) }),
		since: record, next: now + STALL_RECHECK_MS, action: "wake_main",
		...(unconfirmed && admissionFailed(unconfirmed) ? { stuck: unconfirmed } : {}),
		alert: say(STALL_ALERT, { last: iso(record), quiet, why, slot: slot ? slotNote(slot) : say(SLOT_NONE), lifecycle }),
		evidence: { signal: "stall", last_record_at: iso(record), record: input.stall?.recordAt != null ? "session_file" : "events", quiet_ms: now - record,
			lifecycle: live.lifecycle?.state ?? null, children: live.children?.active ?? null, slot: slot ? slotEvidence(slot) : null,
			...(unconfirmed ? { unconfirmed: { command_seq: unconfirmed.seq, delivery: unconfirmed.delivery, error: unconfirmed.error } } : {}),
			...(blocked ? { blocked: { command_seq: blocked.seq, delivery: blocked.delivery } } : {}) },
	};
}

/** The card of a stopped work whose report still stands. */
function reportVerdict(report: WorkUpdate, next: number): Verdict {
	return { state: "waiting", ...instructionWait(report), reason: `reported_${report.kind}`, note: say(NOTE_REPORT, { summary: shorten(report.summary, 80) }), since: Date.parse(report.receivedAt), next };
}

/**
 * Bug 765: a work that waits keeps its waiting card however long that takes. Main still gets the stall's one alert, because the gateway
 * can't see whether what the work waits for will come.
 */
function longWait(waiting: Verdict, stall: Verdict): Verdict {
	const { next, action, alert, evidence } = stall;
	return { ...waiting, note: (waiting.note ?? stall.note)!, next, action: action!, alert: waiting.note ? `${waiting.note} · ${alert}` : alert!, evidence: { ...waiting.evidence, ...evidence } };
}

/**
 * The engine never told this connection what the work does. The card goes on showing [shown], and main is told once (unreadAt). A heavy
 * command of the work and a newer [command] are signs of the work too. While that command waits to be sent, the alert stands for it.
 */
function unread(input: JudgeInput, config: WatchConfig, shown: Verdict, command?: WorkCommand): Verdict {
	const { live, now, stall } = input;
	const record = lastRecord(live, stall?.recordAt);
	const slot = slotFact(stall, record, now, config);
	const from = Math.max(record, heavyEnd(stall), command ? Date.parse(command.createdAt) : -Infinity);
	const wakeAt = input.told ? Infinity : Math.max(unreadAt(live, config, from), slot !== null && slot.state !== "ended" ? slot.until : -Infinity);
	if (now < wakeAt) return { ...shown, next: wakeAt };
	const unsent = command?.delivery === "pending" || command?.delivery === "sending";
	return { ...longWait(shown, stallVerdict(input, config, "stall_unread", record, slot)), ...(unsent ? { stuck: command } : {}) };
}

/**
 * Bug 765: a work that reported progress and stopped either finished its part and waits for its merge, or stopped midway. The report says
 * neither, so the merge queue decides, and no proof is a stop. It is asked when the work first looks stopped, and again every stallMs: a
 * bundle can take the work in later, or end without it. Until the first answer the report stands and main is not woken.
 */
function mergeJudge(input: JudgeInput, config: WatchConfig, stopped: Verdict, report: WorkUpdate): Verdict {
	const { stall, now } = input;
	if (stall?.merge === undefined) return stopped;
	const answer = stall.merge?.record === stopped.since ? stall.merge : null;
	// Every work has its start command (Store.createWork), so an instruction always exists.
	const instruction = judgedCommand(input.commands.filter((command) => !isStatusRequest(command)))!;
	const stale = answer === null || now >= answer.at + config.stallMs;
	const ask = stale ? { mergeRead: { record: stopped.since, since: instruction.createdAt } } : {};
	if (answer === null) return { ...reportVerdict(report, Infinity), ...ask };
	if (answer.wait === null) return { ...stopped, ...ask };
	const { kind, title, target } = answer.wait;
	const tellAt = stopped.since + config.outsideSlotMs;
	const waiting: Verdict = { state: "waiting", reason: "merge_wait", note: say(NOTE_MERGE_WAIT[kind], { title: shorten(title, 60), target }), since: stopped.since,
		next: Math.min(stale ? Infinity : answer.at + config.stallMs, tellAt), ...ask };
	return now < tellAt ? waiting : longWait(waiting, stopped);
}

/**
 * Bug 931: main said why the work stands still, so its quiet is no stop, however long it takes. A work whose rest another work took over is
 * done with that work. It then closes once it is at rest itself; what holds back a completed report holds that back too, and main is told
 * once when that lasts. Main is also told when the other work ended without doing the rest: only main knows who does it now.
 */
function heldVerdict({ live, commands, updates, now }: JudgeInput, config: WatchConfig, { at, to, asked }: HoldFacts): Verdict {
	if (to === null) {
		const report = workReports(updates).at(-1);
		return { ...(report ? reportVerdict(report, Infinity) : {}), state: "waiting", waitingFor: "instruction", reason: "told_to_wait", since: at, next: Infinity };
	}
	const title = shorten(to.title, 60);
	const waiting: Verdict = { state: "waiting", waitingFor: "work", reason: "handed_over", note: say(NOTE_HANDED_OVER, { title }), since: at, next: Infinity };
	const tell = (reason: string, note: string, alert: Text) => ({ reason, note, next: Infinity, action: "wake_main" as const, alert: say(alert, { note, id: to.id }),
		occurrence: `${reason}:${to.id}:${to.updatedAt}`, evidence: { signal: reason, handed_to: to.id, status: to.status } });
	if (to.status === "failed" || to.status === "cancelled") {
		return { state: "unresponsive", stopped: true, since: Date.parse(to.updatedAt), ...tell("handover_lost", say(NOTE_HANDOVER_LOST[to.status], { title }), HANDOVER_LOST_ALERT) };
	}
	if (to.status !== "completed") return waiting;
	const atRest = live.streaming === false && engineActive(live) === false;
	if (atRest && !asked && !commands.some(({ delivery }) => UNSETTLED.has(delivery))) {
		return { state: "completed", reason: "handover_done", note: say(HANDOVER_DONE, { title: to.title, id: to.id }), since: at, next: Infinity };
	}
	const tellAt = Math.max(at, Date.parse(to.updatedAt)) + config.stallMs;
	const note = say(NOTE_HANDOVER_OPEN, { title });
	return now < tellAt ? { ...waiting, note, next: tellAt } : { ...waiting, ...tell("handover_open", note, HANDOVER_OPEN_ALERT) };
}

export function judge(input: JudgeInput, config: WatchConfig = DEFAULT_WATCH): Verdict {
	const verdict = judgeRun(input, config);
	const failures = input.live.compactionFailures;
	// Bug 383: a failed compaction the work goes on from is a warning on its live verdict, never a state of its own.
	if (!failures || verdict.state === "broken" || TERMINAL.has(verdict.state)) return verdict;
	const warning = say(NOTE_COMPACTION_WARNING, { kind: failures.kind, count: failures.count });
	return { ...verdict, note: verdict.note ? `${verdict.note} · ${warning}` : warning,
		warning: { signal: "compaction_failed", failures: failures.count, kind: failures.kind, at: iso(failures.at) } };
}

function judgeRun(input: JudgeInput, config: WatchConfig): Verdict {
	const { work, commands, updates, live, now } = input;
	const base = Date.parse(work.updatedAt);
	if (TERMINAL.has(work.status)) {
		const reconciled = work.statusReason?.startsWith("reconcile_") ? RECONCILE_NOTES[work.statusReason] : undefined;
		return { state: work.status as WatchState, reason: "reported", ...(reconciled ? { note: say(reconciled) } : {}), since: base, next: Infinity };
	}
	const { hold } = input;
	const held = hold ? heldVerdict(input, config, hold) : null;
	// While OMO is away nothing new can be observed: show the record, judge nothing.
	if (!input.ready) return held ?? stored(input, "omo_not_ready");
	if (held?.reason === "handover_done") return held;
	// An open question explains the quiet of a stopped work. A run goes on beside its optional questions, so only a required one explains
	// the quiet of a run; without one the running rules below judge it.
	if ((input.openDecisions > 0 || work.status === "waiting_input") && !(input.optionalOnly && live.streaming)) {
		const waiting: Verdict = { state: "waiting_input", reason: "decision_pending", since: base, next: Infinity };
		const waits = input.openDecisions > 0 ? cardWait(input) : "yes";
		if (waits !== "yes") {
			// Unknown gets the time of a state that was not read: the engine may still list the request, and main is told if it does not.
			const from = waits === "unknown" ? unreadAt(live, config, lastRecord(live, input.stall?.recordAt)) : -Infinity;
			if (now < from) return { ...waiting, next: from };
			const beside = judgeRun({ ...input, openDecisions: 0, work: { ...work, status: "running" } }, config);
			return { ...waiting, next: beside.next, ...(beside.action ? { action: beside.action } : {}), beside };
		}
		return input.optionalOnly && live.streaming === null ? unread(input, config, waiting) : waiting;
	}
	// Bug 453: the engine waits on a person's answer that no card asks for; nothing but main can unblock the work.
	const uncarded = live.uncardedHuman;
	if (uncarded !== null) {
		return { state: "broken", reason: "human_request_without_card", note: say(NOTE_UNCARDED), since: uncarded.since, next: Infinity,
			evidence: { signal: "human_request_without_card", request_ids: [...uncarded.ids], since: iso(uncarded.since) } };
	}
	const command = judgedCommand(commands);
	if (!command) return stored(input, "no_command");
	const commandAt = Date.parse(command.createdAt);
	const reports = workReports(updates);
	const latestReport = reportOn(updates, command);
	const children = live.children?.active ?? 0;
	// A sub-task wait keeps its time across the wait's short wakes: the work's last report, or its start.
	const waitSince = Date.parse(reports.at(-1)?.receivedAt ?? work.createdAt);
	const childWait = (next: number): Verdict => ({
		state: "waiting", waitingFor: "children", reason: "children_running",
		note: say(NOTE_CHILDREN, { count: children }), since: waitSince, next,
	});
	// Bug 765: the engine's quiet wait is no stall of a work that reported that it waits.
	const stalled = (stall: Verdict, waiting: Verdict): Verdict =>
		stall.reason === "stall_outside_slot" && latestReport?.kind === "waiting" ? longWait(waiting, stall) : stall;
	// Bug 720: refused while the engine summarizes the conversation, a command waits for the end of the summary and then goes by itself, and
	// the later ones wait behind it. Main is told once when that takes longer than a command has to be confirmed (as in bug 676).
	const refused = command.delivery === "pending" ? commands.find((one) => one.delivery === "pending" && one.error === COMPACTION_RUNNING_REFUSAL) : undefined;
	if (refused) {
		const wakeAt = confirmFrom(refused, live) + config.reportResponseMs;
		const waiting: Verdict = { state: "waiting", reason: "compaction_running", note: say(NOTE_AFTER_COMPACTION), since: base, next: wakeAt };
		return now >= wakeAt ? longWait(waiting, stallVerdict(input, config, "stall_compaction", lastRecord(live, input.stall?.recordAt), null, refused)) : waiting;
	}
	// Bug 282: an admission failure leaves the command pending with its error, so it is not being sent; this holds with or without
	// runtime evidence (right after a restart there is none). Bug 791: the later commands wait behind it, so theirs is the same failure.
	const stuck = command.delivery === "pending" ? commands.find((one) => one.delivery === "pending" && admissionFailed(one)) : undefined;
	if (stuck) {
		// Main is told once when the failure lasts longer than a command has to be confirmed, the limit of every other command that waits
		// (bugs 648, 676, 720). It counts from the first failure: a command that waited behind another one and fails now is no old failure.
		const since = live.stuck?.id === stuck.id ? live.stuck.at : Infinity;
		const wakeAt = input.told ? Infinity : since + config.reportResponseMs;
		const cause = ADMISSION_CAUSES[stuck.error!] ? say(ADMISSION_CAUSES[stuck.error!]!) : shorten(stuck.error!, 80);
		const failed: Verdict = { state: "unresponsive", stopped: true, reason: "command_admission_failed", note: say(NOTE_ADMISSION_FAILED, { cause }), since: base, next: wakeAt };
		if (now < wakeAt) return failed;
		return { ...failed, next: now + STALL_RECHECK_MS, action: "wake_main", stuck, alert: say(ADMISSION_ALERT, { seq: stuck.seq, cause, since: iso(since) }),
			evidence: { signal: "command_admission_failed", command_seq: stuck.seq, error: stuck.error, since: iso(since) } };
	}
	// Without confirmed runtime evidence (no event, no reconciliation yet) the watcher shows the record. It tells main once when that lasts.
	if (live.streaming === null) return unread(input, config, held ?? stored(input, "runtime_unknown"), command);

	if (live.streaming) {
		const runStart = live.runStartedAt;
		if (children > 0 && runStart !== null && live.stoppedAt !== null && now < runStart + config.childHoldMs) {
			return childWait(runStart + config.childHoldMs);
		}
		const tools = [...live.openTools.values()];
		// A run already under way when observation began may have a tool call open that no event announced.
		const inTool = tools.length > 0 || !live.runObserved;
		const allowed = inTool ? config.toolQuietMs : config.unresponsiveMs;
		// Bug 673: a heavy run explains the quiet only while the work is inside a tool call, which runs one or waits for a sub-task that does.
		// A quiet model call waits for no heavy run, so the runs of its sub-tasks must not hold off its breakdown.
		const heavy = inTool ? input.stall : undefined;
		// Bug 647: the end of a heavy run is activity of the tool call that ran it, and its end event can come after this judgement.
		// Bug 847: a question can hold a tool call for hours; the call gets its full time from the end of that wait.
		const quietFrom = Math.max(live.lastActivityAt, live.observedSince, heavyEnd(heavy), input.decisionEndedAt ?? -Infinity);
		// Work 567c0b80: a heavy slot run of the work, or its wait for a slot, explains a quiet tool call until the run's deadline. Bug 647:
		// also once the deadline passed, so the work is unresponsive from there and broken only brokenAfterMs later.
		const record = lastRecord(live, input.stall?.recordAt);
		const slot = slotFact(heavy, record, now, config);
		const explained = slot !== null && slot.state !== "ended" ? slot.until : -Infinity;
		const unresponsiveAt = Math.max(quietFrom + allowed, explained);
		const brokenAt = unresponsiveAt + config.brokenAfterMs;
		const evidence = { signal: "no_activity", last_activity_at: iso(quietFrom), open_tools: tools.map((tool) => tool.name), observed_since: iso(live.observedSince) };
		const quiet = (alone: Text, withTool: Text, ms: number): string => say(tools.length > 0 ? withTool : alone, { duration: duration(ms), tool: shorten(tools[0]?.name ?? "", 24) });
		if (now >= brokenAt) {
			return { state: "broken", reason: "no_activity", note: quiet(NOTE_QUIET, NOTE_QUIET_IN_TOOL, allowed + config.brokenAfterMs), since: quietFrom, next: Infinity, evidence };
		}
		if (now >= unresponsiveAt) {
			// Bug 765: the card says how long it has been quiet, so it is judged again every minute.
			return { state: "unresponsive", reason: "no_activity", note: quiet(NOTE_SILENT, NOTE_SILENT_IN_TOOL, now - quietFrom), since: quietFrom, next: Math.min(brokenAt, now + STALL_RECHECK_MS), evidence };
		}
		// Engine events alone do not show that the run gets anywhere: tool output, retries and memory status go on in a hung one. A run that
		// leaves no session record for as long as the longest quiet wait outside a slot is told to main. A run seen from its start counts from
		// there, because its first record follows the start.
		const from = Math.max(record, heavyEnd(heavy), waitEnd(input), live.runObserved ? runStart ?? -Infinity : -Infinity);
		const hungAt = Math.max(from + config.outsideSlotMs, explained);
		if (now >= hungAt) return stallVerdict(input, config, "stall_outside_slot", record, slot);
		return { state: "running", reason: "active", since: base, next: Math.min(unresponsiveAt, hungAt) };
	}

	// Bug 931: what main said last about the quiet work counts, not a stop, an error or a failed summary it knew of then.
	const isNews = (at: number) => at > (hold?.at ?? -Infinity);
	const answerStopped = input.answerStopped && isNews(Date.parse(input.answerStopped)) ? input.answerStopped : null;
	// A model error after the stop is news all the same: the user asked something and got no answer.
	if (answerStopped && !(live.lastError && live.lastError.at > Date.parse(answerStopped))) {
		return { state: "waiting", waitingFor: "instruction", reason: "answer_stopped", note: say(NOTE_ANSWER_STOPPED), since: Date.parse(answerStopped), next: Infinity };
	}
	// Stopped. Its start can never precede what this gateway connection has observed.
	const stoppedAt = Math.max(live.stoppedAt ?? base, live.observedSince);
	if (children > 0) {
		// Work 567c0b80: a child task wait is the engine's run going on; only the stall rules wake main from it.
		const stall = stallJudge(input, config, "lifecycle");
		return "verdict" in stall ? stalled(stall.verdict, childWait(Infinity)) : childWait(stall.next);
	}
	if (command.kind === "cancel" && command.delivery === "accepted") {
		const at = Math.max(stoppedAt, Date.parse(command.acceptedAt ?? command.createdAt));
		// A cancel without that evidence stays open, but main believes that the work ended, so main is told once when it lasts.
		const open = (reason: string): Verdict => {
			const held: Verdict = { state: "unknown", reason, since: at, next: at + config.reportResponseMs };
			if (now < held.next) return held;
			const record = lastRecord(live, input.stall?.recordAt);
			return { ...longWait(held, stallVerdict(input, config, "stall_cancel", record, slotFact(input.stall, record, now, config), command)), occurrence: `cancel:${command.id}` };
		};
		// Usage leak 14: an unknown child count is not zero. Closing then could leave child tasks running unseen. The engine's lifecycle
		// counts the session's child tasks itself, so a lifecycle read is a known count too.
		if (live.children === null && live.lifecycle === null) return open("children_unknown");
		// Agent isolation todo 18: a cancel closes the work only on evidence that everything the session owns stopped, never on elapsed
		// time. An interrupt needs the engine's Stop receipt, with no execution it failed to stop; then (both modes) a lifecycle read
		// after the cancel's acceptance, the run's stop and that receipt must show nothing running or owned live.
		const interrupt = record(command.payload) && command.payload.mode === "interrupt";
		const receipt = interrupt ? storedStopReceipt(updates, command.id) : null;
		if (interrupt && receipt === null) return open("cancel_receipt_pending");
		if (receipt && receipt.failed.length > 0) {
			return { state: "broken", reason: "cancel_stop_failed", note: say(NOTE_CANCEL_STOP_FAILED, { count: receipt.failed.length }), since: receipt.at, next: Infinity,
				evidence: { signal: "cancel_stop_failed", command_seq: command.seq, failed: receipt.failed.slice(0, 8) } };
		}
		const after = Math.max(at, receipt?.at ?? 0);
		if (live.lifecycle === null || live.lifecycle.at < after) return open("cancel_unconfirmed");
		if (!live.lifecycle.quiet) return open("cancel_owned_running");
		return { state: "cancelled", reason: "cancel_stopped", note: say(NOTE_CANCEL_STOPPED), since: after, next: Infinity };
	}
	const error = live.lastError && isNews(live.lastError.at) ? live.lastError : null;
	if (typeof live.providerRetry === "number" && command.kind !== "cancel" && command.delivery === "accepted") {
		const retryAt = iso(live.providerRetry);
		// Bug 660: a held retry stays scheduled for good, so its time is compared with now. The gateway can start it only while it is connected.
		const lateAt = Math.max(live.providerRetry, live.observedSince) + config.stallMs;
		const far = live.providerRetry - now > config.outsideSlotMs;
		const waiting: Verdict = { state: "waiting", reason: "provider_retry_scheduled", since: stoppedAt, next: lateAt,
			note: say(NOTE_RETRY, { time: retryAt }),
			evidence: { retryAt } };
		if (!far && now < lateAt) return waiting;
		const stall = stallVerdict(input, config, far ? "stall_retry_far" : "stall_retry_late", lastRecord(live, input.stall?.recordAt), null);
		return { ...longWait(waiting, stall), note: far ? waiting.note! : stall.note!, occurrence: `${far ? "retry-far" : "retry-late"}:${retryAt}` };
	}
	if (error && error.at >= commandAt && !(latestReport && Date.parse(latestReport.receivedAt) > error.at)) {
		if (live.providerRetry === "settling") {
			return unread(input, config, { state: "unknown", reason: "provider_retry_settling", since: stoppedAt, next: Infinity });
		}
		return {
			state: "broken", reason: error.kind, note: `${say(ERROR_LABELS[error.kind])}: ${shorten(error.message, 80)}`, since: error.at, next: Infinity,
			evidence: { signal: error.kind, at: iso(error.at), message: shorten(error.message, 300) },
		};
	}
	const failures = live.compactionFailures && isNews(live.compactionFailures.at) ? live.compactionFailures : null;
	// A failed required compaction before a prompt stops that turn: the engine rejects the command, and nothing sends it
	// again (no status request follows a rejected command), so that alone is broken.
	const turnStopped = command.delivery === "rejected";
	if (failures && (failures.count >= BROKEN_COMPACTION_FAILURES || turnStopped) && failures.at >= commandAt &&
		!(latestReport && Date.parse(latestReport.receivedAt) > failures.at)) {
		return {
			state: "broken", reason: "compaction_failed", since: failures.at, next: Infinity,
			note: `${say(ERROR_LABELS.compaction_failed)}: ${failures.kind} (${failures.count >= BROKEN_COMPACTION_FAILURES
				? say(NOTE_COMPACTION_IN_ROW, { count: failures.count }) : say(NOTE_COMPACTION_NOT_RUN)})`,
			evidence: { signal: "compaction_failed", at: iso(failures.at), message: failures.kind, failures: failures.count, command_rejected: turnStopped },
		};
	}
	if (command.delivery === "pending" || command.delivery === "sending") {
		// Bug 676: a command waits to be sent behind every earlier one, and behind one whose receipt is unknown for good (src/work.ts transmit:
		// nothing sends that one again). Main is told once the waiting command's time to be confirmed is over, as when the status request
		// waits behind such a command (bug 648).
		const blocker = command.kind === "cancel" ? undefined : commands.find((candidate) => candidate.seq < command.seq && candidate.delivery === "unknown");
		const wakeAt = blocker ? Math.max(confirmFrom(command, live), confirmFrom(blocker, live)) + config.reportResponseMs : Infinity;
		if (now >= wakeAt) return stallVerdict(input, config, "stall_unconfirmed", lastRecord(live, input.stall?.recordAt), null, blocker, command);
		// A command with nothing before it goes out at once. One that still waits after the longest quiet wait will not go by itself.
		const record = lastRecord(live, input.stall?.recordAt);
		const unsentAt = Math.max(record, confirmFrom(command, live)) + config.outsideSlotMs;
		if (now >= unsentAt) return { ...stallVerdict(input, config, "stall_unsent", record, null, command), stuck: command };
		return { state: "running", reason: "command_sending", since: base, next: Math.min(wakeAt, unsentAt) };
	}
	if (command.delivery === "unknown") {
		const at = Math.max(stoppedAt, commandAt);
		const brokenAt = at + config.reportResponseMs;
		const evidence = { signal: "command_delivery_unknown", command_seq: command.seq, error: command.error, since: iso(at) };
		if (now >= brokenAt) return { state: "broken", reason: "command_undelivered", note: say(NOTE_UNDELIVERED), since: at, next: Infinity, evidence };
		return { state: "unknown", reason: "command_delivery_unknown", note: say(NOTE_DELIVERY_CHECKING), since: at, next: brokenAt };
	}
	if (held) return held;
	if (command.delivery !== "accepted") return { state: "unknown", reason: `command_${command.delivery}`, since: base, next: Infinity };
	// Work 567c0b80: the engine lifecycle and the work's heavy slot runs judge a quiet stopped work before any status request. While the
	// engine says the run goes on, or a heavy slot run explains the quiet, the work is not asked for a status; the stall rules wake main.
	// Bug 650: a question report says the work waits for an answer. Here it waits for no question any more, so it reports nothing.
	const standing = latestReport?.kind === "question" ? undefined : latestReport;
	const active = engineActive(live);
	const stall = stallJudge(input, config, owed(input, active, standing), standing);
	if ("verdict" in stall) {
		const { verdict } = stall;
		if (!standing) return verdict;
		return verdict.reason === "stall_stopped" ? mergeJudge(input, config, verdict, standing) : stalled(verdict, reportVerdict(standing, Infinity));
	}
	if (standing) {
		const waiting = reportVerdict(standing, stall.next);
		// Bug 931: a work that reported that it waits is never closed for that. Main hears of it once, in case nothing will come. The alert has the
		// key of every long wait, so one main heard of in the same quiet period is not told again. After a progress report the rules above speak long before.
		const record = lastRecord(live, input.stall?.recordAt);
		const laterAt = record + config.waitRemindMs;
		return now < laterAt ? { ...waiting, laterAt } : longWait(waiting, stallVerdict(input, config, "stall_long_wait", record, stall.held));
	}
	if (stall.held !== null) return { state: "waiting", reason: `heavy_${stall.held.state}`, note: slotNote(stall.held), since: stoppedAt, next: stall.next };
	if (active === true) return { state: "waiting", reason: "session_active", note: say(NOTE_SESSION_ACTIVE), since: stoppedAt, next: stall.next };
	if (isStatusRequest(command)) {
		// Bug 668: what explained the stop after the request ended (a question the work asked back, its background wait), so the work gets
		// its time to answer from that end, as before the request (5.2 principle 2).
		const at = Math.max(stoppedAt, Date.parse(command.acceptedAt ?? command.createdAt), waitEnd(input));
		const brokenAt = at + config.reportResponseMs;
		if (now >= brokenAt) {
			return {
				state: "broken", reason: "status_request_unanswered", note: say(NOTE_REQUEST_UNANSWERED), since: at, next: Infinity,
				evidence: { signal: "status_request_unanswered", command_seq: command.seq, requested_at: command.createdAt, stopped_since: iso(at) },
			};
		}
		return { state: "unknown", reason: "status_requested", note: say(NOTE_REQUESTED), since: at, next: brokenAt };
	}
	// The latest command gets the full window from its own acceptance, however long the work had been stopped before it.
	const requestFrom = Math.max(stoppedAt, Date.parse(command.acceptedAt ?? command.createdAt), waitEnd(input));
	// Bug 108: a turn the OMO connection cut (an update or bridge restart) will not report by itself; ask at once.
	const interrupted = work.statusReason === "omo_disconnected";
	const requestAt = interrupted ? requestFrom : requestFrom + config.reportRequestMs;
	// Bug 648: the request would wait behind a command that is not confirmed, such as a merge notice. That command gets the time a
	// command has to be confirmed; after it main is told instead of the work being asked.
	const unconfirmed = commands.find((candidate) => UNSETTLED.has(candidate.delivery));
	if (unconfirmed) {
		const wakeAt = Math.max(requestAt, confirmFrom(unconfirmed, live) + config.reportResponseMs);
		if (now >= wakeAt) return stallVerdict(input, config, "stall_unconfirmed", lastRecord(live, input.stall?.recordAt), null, unconfirmed);
		return { state: "unknown", reason: "stopped", since: requestFrom, next: wakeAt };
	}
	if (now >= requestAt) {
		return { state: "unknown", reason: "stopped_without_report", note: say(NOTE_STOPPED), since: requestFrom, next: Infinity, action: "request_status" };
	}
	return { state: "unknown", reason: "stopped", since: requestFrom, next: requestAt };
}

export const STATUS_REQUEST_INSTRUCTIONS =
	"Gateway work watcher: this work stopped without a zgw_work_report since the previous instruction. Do not redo finished work. " +
	"Report the current state of this work now with zgw_work_report, using this command's command_seq: completed with scope \"work\" (the goal of the whole work is met, with the verified outcome), " +
	"completed with scope \"instruction\" (the last instruction is done and the work stays open for the next one), " +
	"failed (with the cause), progress or waiting (what is still running or awaited, e.g. sub-tasks or terminal monitors), or question if you are blocked on the user. " +
	"(게이트웨이 작업 감시자: 지난 지시 뒤 보고 없이 멈췄습니다. 현재 상태(완료·실패·진행 중·차단)를 zgw_work_report로 보고하세요.)";

export interface WorkWatcherHooks {
	/** Add the status request as an instruct command through the normal command path. Idempotent per key. */
	requestStatus(workId: string, requestKey: string, instructions: string): void;
	/** A broken alert was recorded: wake main and refresh the board. */
	alerted(work: WorkItem): void;
	/** Bug 597: the watcher opened or closed a broken-work card, or a work ended: refresh and publish the decisions. */
	cardsChanged?(): void;
	/** A verdict changed: refresh the board. */
	changed(): void;
	/** Bug 383: one gateway log line per failed blocking compaction and per deterministic fallback, like main's. */
	compactionLog?(line: "compaction_failed" | "compaction_fallback", fields: Record<string, unknown>): void;
	/** The loggable fields of a compaction failure (sanitized error, listed provider/model, counts); raw text never leaves it. */
	describeCompactionFailure?(kind: string, failure: unknown): Record<string, unknown>;
	/** Work 567c0b80: the heavy slot snapshot (src/heavy-slots.ts HeavySlotWatch); absent, the stall rules see no slot run. */
	heavySlots?(): HeavySnapshot;
	/** Bug 765: what a stopped work waits for in the merge queue (src/merge/queue.ts waitOf); absent, the stall rules see no merge. */
	mergeWait?(workId: string, since: string): Promise<MergeWait | null>;
	/** Bug 931: closes a work whose rest another work finished; absent, it stays open. */
	completeHandedOver?(work: WorkItem, summary: string): void;
	/** Bug 931: the time of a work that stopped without a reason is over; its session record decides whether it is closed. */
	stopOver?(workId: string): void;
	/** Bug 645: the last activity in a work session file (ms), null when unknown; default: read from the file. */
	sessionActivityAt?(path: string): number | null;
	/**
	 * Work 0f5a41be: for how many works of a conversation the gateway will wake main by itself (src/main-waits.ts). Told for every
	 * conversation at the end of each evaluation while the engine is connected, so 0 is told too when the last work ended.
	 */
	mainWaits?(convId: string, works: number): void;
	/** Work 0f5a41be: main booked a check of this work; absent, none is booked. */
	booked?(workId: string): boolean;
}

const COMPACTION_ROUTE = /^[a-z_-]{1,32}$/;

/** Keeps the live signals, re-judges on signals and deadlines, and performs the durable actions (status request, broken alert, cancel close). */
export class WorkWatcher {
	private readonly lives = new Map<string, Live>();
	/** Set by apply() for the one compaction_end being observed; consumed by observe(). */
	private pendingCompaction: { line: "compaction_failed" | "compaction_fallback"; kind: string; failure: unknown } | null = null;
	private observing = false;
	private ready = false;
	private stopped = false;
	private scheduled = false;
	private timer: ReturnType<typeof setTimeout> | null = null;
	private readonly lastKeys = new Map<string, string>();
	private readonly activity = new SessionActivityReader();
	private readonly replies = SessionActivityReader.modelReplies();
	/** Bug 765: the merge queue's last answer per work, and the works whose question is on its way. */
	private readonly mergeAnswers = new Map<string, MergeAnswer>();
	private readonly mergeAsked = new Set<string>();
	/** Bug 931: when the session record of a stopped work is asked for again (ms). Its first answer can be that it can't be read. */
	private readonly closeAskAt = new Map<string, number>();

	constructor(
		private readonly store: Store,
		private readonly hooks: WorkWatcherHooks,
		readonly config: WatchConfig = DEFAULT_WATCH,
		private readonly clock: () => number = Date.now,
	) {}

	private live(workId: string): Live {
		let live = this.lives.get(workId);
		if (!live) {
			live = newLive(this.clock());
			for (const update of this.store.workSignals(workId)) {
				const details = update.details;
				if (!record(details) ||
					typeof details.at !== "number" || !Number.isFinite(new Date(details.at).getTime())) continue;
				if (details.source === ERROR_SOURCE) {
					const kind = details.kind === "model_error" || details.kind === "retry_exhausted" ? details.kind : null;
					live.lastError = kind === null ? null : { kind, message: String(details.message), at: details.at };
				}
				if (details.source !== "compaction-watcher") continue;
				if (typeof details.requestId === "string") live.compactionTerminals.add(details.requestId);
				// Each failure observation adds one to the run; a null one ended it (an applied compaction, or before bug 383
				// direction 3, a new run or a clean reply).
				const failureKind = COMPACTION_FAILURE_KINDS.find((kind) => kind === details.failureKind);
				if (failureKind) live.compactionFailures = { count: (live.compactionFailures?.count ?? 0) + 1, kind: failureKind, at: details.at };
				else if (details.failureKind === null) live.compactionFailures = null;
			}
			this.lives.set(workId, live);
		}
		return live;
	}

	/** Active child tasks of a work from its live signals; null when none were seen since OMO came back (unknown). */
	children(workId: string): number | null {
		return this.lives.get(workId)?.children?.active ?? null;
	}

	/** Work 3b1ff69b: the models of a work's running sub-tasks, judged like a verdict (none before reconciliation finished). */
	childModels(workId: string): readonly ChildModel[] {
		return this.ready ? this.lives.get(workId)?.children?.models ?? [] : [];
	}

	/** OMO is away: forget every live signal; judge and act on nothing. */
	pause(): void {
		if (this.stopped) return;
		this.lives.clear();
		this.observing = false;
		this.ready = false;
		this.schedule();
	}

	/** OMO is back and its works are being reconciled: collect signals from now, still without acting. */
	beginObserving(): void {
		if (this.stopped) return;
		this.lives.clear();
		this.observing = true;
		this.ready = false;
	}

	/** Reconciliation finished: judge and act, keeping the signals collected while it ran. */
	resume(): void {
		if (this.stopped) return;
		if (!this.observing) this.beginObserving();
		this.ready = true;
		this.schedule();
	}

	/** Every event of a bound work session. */
	observe(workId: string, event: OmoEvent): void {
		if (!this.observing) return;
		const now = this.clock();
		const live = this.live(workId);
		// The engine redraws its status line every minute, also while a model call hangs, so that is no sign of the work.
		if (event.type !== "extension_ui_request") live.lastActivityAt = now;
		if (RUN_STEPS.has(event.type)) live.lastStepAt = now;
		const previousFailures = live.compactionFailures;
		const previousError = live.lastError;
		this.pendingCompaction = null;
		const changed = this.apply(workId, live, event, now);
		this.keepError(workId, live, previousError);
		const described = this.pendingCompaction ? this.emitCompaction(workId, event, this.pendingCompaction) : null;
		if (previousFailures !== live.compactionFailures) {
			this.store.recordWorkUpdate(workId, {
				sourceKey: `watch:compaction:${crypto.randomUUID()}`,
				kind: "observation",
				commandSeq: null,
				summary: "compaction_state",
				details: { source: "compaction-watcher", at: now,
					failureKind: live.compactionFailures?.kind ?? null,
					requestId: event.type === "compaction_end" && typeof event.requestId === "string" ? event.requestId : null,
					// Only the described (sanitized) strings; never the event's own error text.
					...(described ? Object.fromEntries(["error", "provider", "model"].flatMap((key) =>
						typeof described[key] === "string" ? [[key, described[key]]] : [])) : {}) },
			});
		}
		// Plain activity changes a verdict only when it clears an unresponsive or broken one.
		if (changed || this.flagged(workId)) this.schedule();
	}

	/**
	 * Bug 654: a work that stopped on an error is broken by that error alone, so the error, and its end, is stored when it changes and
	 * live() reads it back. In memory only, a restart made the work "stopped without a report", and asking it closed the operator's card.
	 */
	private keepError(workId: string, live: Live, before: Live["lastError"]): void {
		if (live.lastError === before) return;
		const error = live.lastError;
		this.store.recordWorkUpdate(workId, { sourceKey: `watch:error:${crypto.randomUUID()}`, kind: "observation", commandSeq: null, summary: "error_state",
			details: { source: ERROR_SOURCE, at: error?.at ?? this.clock(), kind: error?.kind ?? null, message: error ? shorten(error.message, 300) : null } });
	}

	/** The kept error is answered: a new run began, or a reply followed it. */
	private endError(workId: string, live: Live): void {
		const error = live.lastError;
		live.lastError = null;
		this.keepError(workId, live, error);
	}

	/**
	 * Bug 654: the session entries a reconciliation read, before its runtime() judges the work again. A reply that is newer than the
	 * kept error means the work got past it while the gateway was away.
	 */
	entriesRead(workId: string, entries: readonly unknown[]): void {
		if (!this.observing) return;
		const live = this.live(workId);
		const error = live.lastError;
		const reply = entries.filter((entry) => record(entry) && entry.type === "message" && record(entry.message) && entry.message.role === "assistant").at(-1);
		if (error === null || !record(reply) || !record(reply.message) || failedReply(reply.message) || !(Date.parse(String(reply.timestamp)) > error.at)) return;
		this.endError(workId, live);
	}

	/** Logs one line for the pending compaction outcome and returns its described fields; a log failure never stops the watcher. */
	private emitCompaction(workId: string, event: OmoEvent,
		pending: { line: "compaction_failed" | "compaction_fallback"; kind: string; failure: unknown }): Record<string, unknown> | null {
		try {
			const described = this.hooks.describeCompactionFailure?.(pending.kind, pending.failure) ?? {};
			const route = typeof event.reason === "string" && COMPACTION_ROUTE.test(event.reason) ? event.reason : "unknown";
			this.hooks.compactionLog?.(pending.line, { workId, route, ...described });
			return described;
		} catch (error) {
			console.error("compaction_log_failed", error instanceof Error ? error.name : "error");
			return null;
		}
	}

	private flagged(workId: string): boolean {
		const key = this.lastKeys.get(workId) ?? "";
		// A run without a session record goes on sending events, and none of them clears that verdict; it is judged again every minute.
		return (key.startsWith("unresponsive|") && !key.startsWith("unresponsive||stall_outside_slot|")) || key.startsWith("broken|");
	}

	/** Folds one event into the live signals; true when it can change a verdict by itself. */
	private apply(workId: string, live: Live, event: OmoEvent, now: number): boolean {
		switch (event.type) {
			case "agent_start":
				live.streaming = true;
				live.runStartedAt = now;
				live.runObserved = true;
				live.lastError = null;
				return true;
			case "agent_settled":
				this.markStopped(live, now);
				return true;
			case "session_closed":
				if (event.reason === "handoff_parked") return false;
				this.markStopped(live, now);
				return true;
			case "tool_execution_start":
				if (typeof event.toolCallId === "string") live.openTools.set(event.toolCallId, { name: String(event.toolName ?? "tool"), at: now });
				return false;
			case "tool_execution_end":
				if (typeof event.toolCallId === "string") live.openTools.delete(event.toolCallId);
				return false;
			case "message_end": {
				const message = record(event.message) ? event.message : null;
				if (message?.role !== "assistant") return false;
				// An aborted reply (user interrupt, an OMO rule restarting the turn, a bridge restart) is not a model error,
				// even with errorMessage set; a work that really stops afterwards is judged by the status request (bug 23).
				if (message.stopReason === "aborted") return false;
				if (failedReply(message)) {
					live.lastError = { kind: "model_error", message: typeof message.errorMessage === "string" ? modelError(message.errorMessage) : say(MODEL_RESPONSE_ERROR), at: now };
				} else {
					live.lastError = null;
				}
				return true;
			}
			case "compaction_end": {
				const blocking = blockingCompaction(event);
				if (blocking && typeof event.requestId === "string") {
					if (live.compactionTerminals.has(event.requestId)) return false;
					live.compactionTerminals.add(event.requestId);
				}
				const outcome = compactionOutcome(event);
				if (outcome.status === "completed") {
					if (blocking && record(event.fallback)) {
						this.pendingCompaction = { line: "compaction_fallback", kind: String(event.fallback.kind), failure: event.fallback };
					}
					// Bug 383: an applied compaction, blocking or not (an idle or speculative summary), reduced the context.
					if (live.compactionFailures === null) return false;
					live.compactionFailures = null;
					return true;
				}
				if (!blocking || outcome.status !== "failed") return false;
				this.pendingCompaction = { line: "compaction_failed", kind: outcome.failureKind, failure: event.failure };
				live.compactionFailures = { count: (live.compactionFailures?.count ?? 0) + 1, kind: outcome.failureKind, at: now };
				return true;
			}
			case "auto_retry_end":
				// A user abort cancels a pending retry; that is not a breakdown.
				if (event.success !== false || event.finalError === "Retry cancelled") return false;
				live.lastError = { kind: "retry_exhausted", message: typeof event.finalError === "string" ? event.finalError : say(ERROR_LABELS.retry_exhausted), at: now };
				return true;
			case "session_lifecycle":
				return this.setLifecycle(workId, live, event.lifecycle, now);
			case "extension_event":
				if (event.name !== "omo.task.updated" || !record(event.data) || !Array.isArray(event.data.tasks)) return false;
				return this.setChildren(workId, live, event.data.tasks, now);
			default:
				return false;
		}
	}

	/** Counts the running sub-tasks of a task list and keeps their models; true when the count or a model changed. */
	private setChildren(workId: string, live: Live, tasks: readonly unknown[], now: number): boolean {
		const wasActive = engineActive(live);
		const waited = engineWaiting(live);
		const active = tasks.filter((task) => record(task) && (task.status === "pending" || task.status === "running")).length;
		const models = runningChildModels(tasks);
		const before = live.children;
		live.children = { active, models, at: now };
		if (wasActive && !engineActive(live)) this.waitEnded(workId, live, now, waited);
		return before?.active !== active || JSON.stringify(before.models) !== JSON.stringify(models);
	}

	/**
	 * Agent isolation todo 18: keeps a readable lifecycle snapshot as the latest; true when it is quiet, the only evidence that can close a
	 * cancel, or when its state changed, which can change the stall rules (work 567c0b80).
	 */
	private setLifecycle(workId: string, live: Live, lifecycle: unknown, now: number): boolean {
		const quiet = ownedQuiet(lifecycle);
		if (quiet === null) return false;
		const before = live.lifecycle?.state;
		const wasActive = engineActive(live);
		const waited = engineWaiting(live);
		const { state } = lifecycle as { readonly state: string };
		live.lifecycle = { quiet, at: now, state };
		if (wasActive && !engineActive(live)) this.waitEnded(workId, live, now, waited);
		return quiet || before !== state;
	}

	/**
	 * Bugs 646, 651: the engine's wait ended, so the work gets its time to wake from now. Bug 673: once per quiet period. An end with no record
	 * of the work since the kept one keeps that one, or waits that start and end again and again with nothing recorded hold main off for good.
	 * [waited]: a wait ended, not the work's own run.
	 */
	private waitEnded(workId: string, live: Live, now: number, waited: boolean): void {
		const work = this.store.getWork(workId);
		const record = lastRecord(live, work ? this.recordAt(work) : null);
		if (live.waitEndedAt === null || live.waitEndedAt <= record) live.waitEndedAt = now;
		if (waited && (live.ownWaitEndedAt === null || live.ownWaitEndedAt <= record)) live.ownWaitEndedAt = now;
	}

	/** Agent isolation todo 18: the lifecycle a state read returned (the work router reads one after each Stop receipt and at reconcile). */
	lifecycle(workId: string, lifecycle: unknown): void {
		if (!this.observing) return;
		if (this.setLifecycle(workId, this.live(workId), lifecycle, this.clock())) this.schedule();
	}

	/**
	 * Bug 636: the work router hooks that feed this watcher, kept in one place so the gateway (src/main.ts) and the tests wire the
	 * same set. `onLifecycle` carries the state read the router makes after a Stop receipt; without it an interrupt cancel never closes.
	 */
	routerHooks(): Required<Pick<WorkRouterOptions, "onWorkEvent" | "onEntriesRead" | "onRuntime" | "onLifecycle" | "onProviderRetry" | "children" | "onChildTasks" | "stopRule" | "onHeld">> {
		return {
			onWorkEvent: (workId, event) => this.observe(workId, event),
			onEntriesRead: (workId, entries) => this.entriesRead(workId, entries),
			onRuntime: (workId, streaming) => this.runtime(workId, streaming),
			onLifecycle: (workId, lifecycle) => this.lifecycle(workId, lifecycle),
			onProviderRetry: (workId, value) => this.providerRetry(workId, value),
			children: (workId) => this.children(workId),
			onChildTasks: (workId, tasks) => this.childTasks(workId, tasks),
			stopRule: (workId) => this.stopRule(workId),
			onHeld: () => this.evaluate(),
		};
	}

	/** OMO's child-task list answered at a bind (bug 282, F3 F-1): sets the count like `omo.task.updated`, not activity. */
	childTasks(workId: string, tasks: readonly unknown[]): void {
		if (!this.observing) return;
		if (this.setChildren(workId, this.live(workId), tasks, this.clock())) this.schedule();
	}

	/** Bug 453: a state read listed these waiting requests without a gateway card (empty: none). */
	humanRequests(workId: string, uncarded: readonly string[]): void {
		if (!this.observing) return;
		const live = this.live(workId);
		const previous = live.uncardedSeen;
		const still = uncarded.filter((id) => previous?.ids.includes(id) === true);
		const since = previous !== null && still.length > 0 ? previous.since : this.clock();
		live.uncardedSeen = uncarded.length === 0 ? null : { ids: [...uncarded], since };
		live.uncardedHuman = still.length === 0 ? null : { ids: still, since };
		this.schedule();
	}

	/** A reconciliation read the native isStreaming. */
	runtime(workId: string, streaming: boolean): void {
		if (!this.observing) return;
		const now = this.clock();
		const live = this.live(workId);
		if (streaming && live.streaming !== true) {
			// A run seen first here started unobserved: its open tool calls are unknown.
			live.streaming = true;
			live.runStartedAt = now;
			live.runObserved = false;
			// A new run ends the error of the one before it, as agent_start does (bug 654: the kept error outlives the connection).
			this.endError(workId, live);
		} else if (!streaming) {
			this.markStopped(live, now);
		}
		this.schedule();
	}

	private markStopped(live: Live, now: number): void {
		live.openTools.clear();
		if (live.streaming === false) return;
		live.streaming = false;
		live.stoppedAt = now;
	}

	providerRetry(workId: string, value: ProviderRetryDisplay): void {
		if (!this.observing) return;
		const live = this.live(workId);
		if (value === "started") {
			// Native admitted this exact failed run; the old error is handled, even if agent_start follows the reply.
			this.endError(workId, live);
			live.stoppedAt = this.clock();
			delete live.providerRetry;
		} else if (value === null) delete live.providerRetry;
		else live.providerRetry = value;
		this.schedule();
	}

	verdict(work: WorkItem, now = this.clock()): Verdict {
		const terminal = TERMINAL.has(work.status);
		const commands = terminal ? [] : this.store.currentWorkCommands(work.id);
		const cards = terminal ? [] : this.store.openWorkCards(work.id);
		const openDecisions = terminal ? 0 : this.store.awaitingWorkDecisions(work.id);
		const waitsEnded = cards.filter((card) => card.answered || card.binding !== "live").map((card) => card.changedAt);
		const hold = terminal ? null : this.store.standingHold(work.id);
		const asked = () => this.store.requiredWorkDecisionIds(work.id).length > 0;
		return judge({
			work,
			commands,
			updates: this.judgedUpdates(work.id, judgedCommand(commands)),
			answerStopped: terminal ? null : this.store.standingAnswerStop(work.id),
			openDecisions,
			optionalOnly: openDecisions > 0 && !asked(),
			cards,
			hold: hold && { at: Date.parse(hold.at), to: hold.toWork === null ? null : this.store.getWork(hold.toWork)!, asked: asked() },
			holdEndedAt: terminal ? null : this.store.workHoldEndedAt(work.id),
			decisionEndedAt: terminal ? null : Math.max(this.store.workDecisionEndedAt(work.id) ?? -Infinity, ...waitsEnded),
			live: terminal || !this.ready ? newLive(now) : this.live(work.id),
			ready: this.ready,
			now,
			...(terminal ? {} : { stall: this.stallFacts(work) }),
			told: this.told(work.id, commands),
		}, this.config);
	}

	/**
	 * Bug 791: main got this watcher's alert for the stuck command, or reconcile asked main about a command that waits to be sent. The same
	 * for a work whose state was never read: a read the engine refuses for good is asked by reconcile too.
	 */
	private told(workId: string, commands: readonly WorkCommand[]): boolean {
		const pending = commands.filter((command) => command.delivery === "pending");
		const stuck = pending.find(admissionFailed);
		const known = (key: string) => this.store.workUpdateBySource(workId, key) !== null;
		const asked = ({ id }: WorkCommand) => CONFIRM_REASONS.some((reason) => known(reconcileWorkId({ reason, commandId: id })));
		if (stuck !== undefined) return known(stuckKey(workId, stuck.id)) || pending.some(asked);
		const judged = judgedCommand(commands);
		return judged !== undefined && this.lives.get(workId)?.streaming === null && asked(judged);
	}

	/** Bug 791: keeps when the stuck command first failed. Another try that fails too is the same failure. */
	private seeStuck(workId: string, now: number): void {
		const live = this.live(workId);
		const stuck = this.store.unsettledWorkCommands(workId).find(admissionFailed);
		if (stuck?.id !== live.stuck?.id) live.stuck = stuck ? { id: stuck.id, at: now } : null;
	}

	/** The updates a verdict reads: the reports on the judged command or a later one, the newest report, and the command's Stop receipt. */
	private judgedUpdates(workId: string, command: WorkCommand | undefined): WorkUpdate[] {
		if (!command) return [];
		return [this.store.workUpdateBySource(workId, `${OWNED_STOP_KEY}${command.id}`), ...this.store.workReportsSince(workId, command.seq), this.store.latestWorkReport(workId)]
			.filter((update) => update !== null);
	}

	/** Work 567c0b80: the last activity in the work session file and the heavy slot runs of the work (by its session file, or its root id). */
	private stallFacts(work: WorkItem): StallFacts {
		const snapshot = this.hooks.heavySlots?.() ?? { holders: [], waiting: [], ended: [] };
		return {
			recordAt: this.recordAt(work),
			mine: heavyOwned(snapshot, work.sessionPath, (path) => readSessionHeader(path).id),
			holders: snapshot.holders,
			...(this.hooks.mergeWait ? { merge: this.mergeAnswers.get(work.id) ?? null } : {}),
		};
	}

	/** Bug 645: the last activity in the work session file (ms), null when unknown. */
	private recordAt(work: WorkItem): number | null {
		return this.hooks.sessionActivityAt ? this.hooks.sessionActivityAt(work.sessionPath) : this.activity.lastActivityAt(work.sessionPath);
	}

	/** Coalesces triggers in one tick into one evaluation. */
	schedule(): void {
		if (this.scheduled || this.stopped) return;
		this.scheduled = true;
		queueMicrotask(() => {
			this.scheduled = false;
			try {
				this.evaluate();
			} catch (error) {
				console.error("work watcher:", error);
			}
		});
	}

	/** Judges every unfinished work, acts at most once per latest command, and arms one timer for the next deadline. */
	evaluate(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		if (this.stopped) return;
		const now = this.clock();
		let next = Infinity;
		let changed = false;
		let cards = false;
		const seen = new Set<string>();
		const waits = new Map<string, number>();
		for (const conv of this.store.listConversations()) {
			waits.set(conv.id, 0);
			for (const work of this.store.openWorks(conv.id)) {
				seen.add(work.id);
				if (this.ready) {
					this.seeStuck(work.id, now);
					next = Math.min(next, this.followWait(work, now));
				}
				let verdict = this.verdict(work, now);
				let acted = verdict.beside ?? verdict;
				// Bug 72: a cancel confirmed stopped is stored as cancelled, so it stops holding main session rotation.
				if (acted.reason === "cancel_stopped" && this.store.closeStoppedCancel(work.id, work.latestCommandSeq)) {
					this.lastKeys.delete(work.id);
					this.lives.delete(work.id);
					changed = cards = true;
					continue;
				}
				// Bug 931: another work finished the rest. A work that handed its own rest over to this one is judged after it.
				if (acted.reason === "handover_done" && this.hooks.completeHandedOver) {
					this.hooks.completeHandedOver(work, acted.note!);
					continue;
				}
				if (acted.action === "request_status") {
					this.requestStatus(work);
					verdict = this.verdict(this.store.getWork(work.id) ?? work, now);
					acted = verdict.beside ?? verdict;
				}
				if (acted.action === "wake_main") this.wakeMain(work, acted);
				if (acted.stop) this.followStop(work, acted, acted.stop.from, now);
				if (acted.mergeRead) this.askMerge(work.id, acted.mergeRead);
				if (acted.state === "broken") {
					if (this.brokenCard(work, acted)) cards = true;
					this.alert(work, acted);
				} else if (this.ready && acted.reason !== "runtime_unknown" && this.recovered(work)) {
					cards = true;
				}
				const wait = mainWait({ verdict: acted, card: this.cardOpen(work, acted), booked: this.hooks.booked?.(work.id) === true, now, confirmMs: this.config.reportResponseMs });
				if (wait.counts) waits.set(conv.id, waits.get(conv.id)! + 1);
				next = Math.min(next, verdict.next, verdict.laterAt ?? Infinity, wait.until);
				// The card shows the running sub-tasks' models too, so a change of them alone refreshes the board.
				// The key starts with the verdict the watcher acts on, because flagged() reads it.
				const key = `${acted.state}|${acted.waitingFor ?? ""}|${acted.reason}|${acted.note ?? ""}|${JSON.stringify(this.childModels(work.id))}|${verdict.state}|${verdict.note ?? ""}`;
				if (this.lastKeys.get(work.id) !== key) {
					this.lastKeys.set(work.id, key);
					changed = true;
				}
			}
		}
		for (const id of this.mergeAnswers.keys()) if (!seen.has(id)) this.mergeAnswers.delete(id);
		for (const id of this.closeAskAt.keys()) if (!seen.has(id)) this.closeAskAt.delete(id);
		for (const id of new Set([...this.lastKeys.keys(), ...this.lives.keys()])) {
			if (seen.has(id)) continue;
			const work = this.store.getWork(id);
			const ended = work !== null && TERMINAL.has(work.status);
			// A work that just ended closes its open broken-work card through the decision service (its context ends).
			if (this.lastKeys.delete(id) && ended) changed = cards = true;
			if (ended) this.lives.delete(id);
		}
		if (changed) this.hooks.changed();
		if (cards) this.hooks.cardsChanged?.();
		if (this.ready) for (const [convId, works] of waits) this.hooks.mainWaits?.(convId, works);
		if (this.ready && Number.isFinite(next)) {
			this.timer = setTimeout(() => this.schedule(), Math.max(0, next - now) + 25);
			this.timer.unref?.();
		}
	}

	/**
	 * Work 567c0b80: one alert per quiet period of a work, keyed by the time of its last session record, so a restart or a later
	 * evaluation never wakes main again for the same stall. It wakes main like a broken alert; it opens no operator card. Bug 791: the
	 * alert for a command whose session could not be opened is keyed by that command, and one with an occurrence of its own by that: main can
	 * already have an alert for the quiet period in which a cancel or a retry goes wrong.
	 */
	private wakeMain(work: WorkItem, verdict: Verdict): void {
		const command = verdict.stuck ?? this.store.latestWorkCommand(work.id);
		if (!command) return;
		const alert = verdict.alert ?? verdict.reason;
		this.tell(work, verdict, verdict.stuck ? stuckKey(work.id, verdict.stuck.id) : this.alertKey(work, verdict), command.seq,
			verdict.stop ? `${alert} ${say(STOP_WAYS)} ${say(STOP_FIRST)}` : alert);
	}

	/** Bug 765: a long wait has its own key, so a stop later in the same quiet period still wakes main. */
	private alertKey(work: WorkItem, { state, occurrence, evidence }: Verdict): string {
		return `watch:${state === "waiting" ? "wait" : "stall"}:${work.id}:${occurrence ?? evidence?.last_record_at}`;
	}

	private tell(work: WorkItem, verdict: Verdict, sourceKey: string, commandSeq: number, summary: string): void {
		const recorded = this.store.recordWatchAlert(work.id, {
			sourceKey,
			commandSeq,
			summary: this.withCard(work, summary),
			details: { source: "watcher", verdict: "stalled", reason: verdict.reason, judged_at: iso(this.clock()), evidence: verdict.evidence ?? null },
		});
		if (recorded) this.hooks.alerted(work);
	}

	/**
	 * Bug 931: a work that stopped without a reason. Main hears of it a second time, with the time at which it is closed, and then its session
	 * record decides. The first alert and the second both count from when main could hear them, so a work that stood still for long before an
	 * update, or while the computer slept, is not closed before main had its time.
	 */
	private followStop(work: WorkItem, verdict: Verdict, from: number, now: number): void {
		const { stallMs, stopRemindMs, stopCloseMs } = this.config;
		const first = this.store.workUpdateBySource(work.id, this.alertKey(work, verdict))!;
		if (now < Math.max(from, Date.parse(first.receivedAt) - stallMs) + stopRemindMs) return;
		this.tell(work, verdict, this.secondKey(work, verdict), first.commandSeq!, `${say(STOP_AGAIN, { last: String(verdict.evidence?.last_record_at), close: iso(now + stopCloseMs - stopRemindMs) })} ${say(STOP_WAYS)}`);
		if (now < this.closeAt(work, verdict) || now < (this.closeAskAt.get(work.id) ?? -Infinity)) return;
		this.closeAskAt.set(work.id, now + stopRemindMs);
		this.hooks.stopOver?.(work.id);
	}

	private secondKey(work: WorkItem, verdict: Verdict): string {
		return `${this.alertKey(work, verdict)}:again`;
	}

	private closeAt(work: WorkItem, verdict: Verdict): number {
		const second = this.store.workUpdateBySource(work.id, this.secondKey(work, verdict));
		return second === null ? Infinity : Date.parse(second.receivedAt) + this.config.stopCloseMs - this.config.stopRemindMs;
	}

	/** Bug 931: when a quiet work may be closed for standing still. A work that waits has a reason, so never; null while the watcher can't tell. */
	private stopRule(workId: string): StopRule | null {
		const work = this.store.getWork(workId)!;
		const verdict = this.verdict(work);
		const acted = verdict.beside ?? verdict;
		if (acted.state !== "waiting" && !acted.stop) return null;
		return { closeAt: acted.stop ? this.closeAt(work, acted) : Infinity, stallMs: this.config.stopCloseMs };
	}

	/**
	 * Bug 931: a wait main ordered is over when the work reports or does something new by itself. What it still did when main told it to wait is
	 * not new, so it comes to rest first; a gateway notice or a no-report instruction only wakes it for a moment, and it rests again. The
	 * session record tells, so a restart changes nothing. Returns when to look again (ms).
	 */
	private followWait(work: WorkItem, now: number): number {
		const hold = this.store.standingHold(work.id);
		const record = (hold?.kind === "wait" ? this.recordAt(work) : null) ?? Infinity;
		const live = this.live(work.id);
		if (live.streaming !== false || engineActive(live) !== false) return Infinity;
		if (now < record + STALL_RECHECK_MS) return record + STALL_RECHECK_MS;
		const command = this.store.latestWorkCommand(work.id)!;
		const given = Date.parse(command.createdAt);
		// The work has not taken its last command yet.
		if (UNSETTLED.has(command.delivery) || given > record) return Infinity;
		// Before the first rest this is no time, and no comparison with it is true.
		const rested = Date.parse(hold!.restedAt ?? "");
		if (Date.parse(this.store.latestWorkReport(work.id)?.receivedAt ?? "") >= rested) this.store.endWorkHold(work.id, "report", iso(now));
		else if (record >= rested && given < rested) this.store.endWorkHold(work.id, "activity", iso(now));
		else if (!(record < rested)) this.store.restWorkHold(work.id, iso(now));
		return Infinity;
	}

	private withCard(work: WorkItem, alert: string): string {
		return this.store.unresolvedWorkDecisions(work.id) > 0 ? `${alert} ${say(CARD_OPEN)}` : alert;
	}

	/** Bug 765: one question at a time per work. A question that fails is no proof of a wait, so the work counts as stopped and main is woken. */
	private askMerge(workId: string, { record, since }: MergeQuestion): void {
		if (!this.hooks.mergeWait || this.mergeAsked.has(workId)) return;
		this.mergeAsked.add(workId);
		void this.hooks.mergeWait(workId, since).catch((error: unknown) => {
			console.error("work watcher merge wait:", error);
			return null;
		}).then((wait) => {
			this.mergeAsked.delete(workId);
			this.mergeAnswers.set(workId, { record, at: this.clock(), wait });
			this.schedule();
		});
	}

	private requestStatus(work: WorkItem): void {
		// The verdict that asks for this names a judged command that is not a status request itself.
		const command = judgedCommand(this.store.currentWorkCommands(work.id))!;
		this.hooks.requestStatus(work.id, `watch:status:${work.id}:${command.seq}`, STATUS_REQUEST_INSTRUCTIONS);
	}

	/**
	 * The seq of the command whose breakage a broken verdict is, which names its one alert and its card. Bug 652: a merge notice or a
	 * no-report instruct is not that command. Bug 654: nor is the watcher's own status request while a card still covers a breakage
	 * of the command before it (a reconnect cut a stuck run and the work was asked): the work that does not answer is the same breakage.
	 */
	private breakage(work: WorkItem): number {
		// Every work has its start command (Store.createWork), so both judged commands always exist.
		const commands = this.store.currentWorkCommands(work.id);
		const judged = judgedCommand(commands)!;
		const asked = judgedCommand(commands.filter((command) => !isStatusRequest(command)))!;
		const card = this.store.workBrokenCards(work.ownerConv, work.id).filter((each) => brokenCardRef(each)!.commandSeq === asked.seq).at(-1);
		return card && this.covers(work, card) ? asked.seq : judged.seq;
	}

	/**
	 * Bug 597: an unanswered card covers its breakage; an answered or deleted one covers it until the work shows life again. Bug 669: "again"
	 * counts from the operator's answer (its operation), not from main's receipt of it, which can come after the work ran and stopped again.
	 */
	private covers(work: WorkItem, card: Decision): boolean {
		return unansweredCard(card) || (card.reason !== WORK_BROKEN_RECOVERED &&
			!this.alive(work, Date.parse(this.store.latestDecisionOperation(card.id)?.ts ?? card.updatedAt)));
	}

	/**
	 * One alert per breakdown, named by its card (brokenCard has just opened or kept it). The first card of a command keeps the key alerts had
	 * before they were named so, or an update would tell main again of every work that is broken at that moment.
	 */
	private alert(work: WorkItem, verdict: Verdict): void {
		const seq = this.breakage(work);
		const { id: card, ...source } = this.store.workBrokenCards(work.ownerConv, work.id).filter((each) => brokenCardRef(each)!.commandSeq === seq).at(-1)!;
		const recorded = this.store.recordWatchAlert(work.id, {
			sourceKey: brokenCardRef(source)!.number === 1 ? `watch:broken:${work.id}:${seq}` : source.sourceRequestId,
			commandSeq: seq,
			summary: this.withCard(work, say(ALERT_SUMMARY, { note: verdict.note ?? verdict.reason, decision: card })),
			details: { source: "watcher", verdict: "broken", reason: verdict.reason, judged_at: iso(this.clock()), evidence: verdict.evidence ?? null, decision_id: card },
		});
		if (recorded) this.hooks.alerted(work);
	}

	/**
	 * Bug 597: one gateway card per breakage of a work's command (src/work-broken-card.ts): while a card covers it, "keep waiting"
	 * is not asked again, and a new breakage after the work moved is. Open cards of an older command close. True when a card changed.
	 */
	private brokenCard(work: WorkItem, verdict: Verdict): boolean {
		const seq = this.breakage(work);
		const cards = this.store.workBrokenCards(work.ownerConv, work.id);
		const changed = this.closeCards(cards.filter((card) => brokenCardRef(card)!.commandSeq < seq), WORK_BROKEN_REPLACED);
		const latest = cards.filter((card) => brokenCardRef(card)!.commandSeq === seq).at(-1);
		if (latest && this.covers(work, latest)) return changed;
		this.store.createWorkBrokenCard(work, seq, brokenCardPayload(work, seq, verdict));
		return true;
	}

	/**
	 * Bug 597: a work that is not broken now closes its unanswered cards once it showed life after a card opened or got a
	 * newer command. A verdict alone is no life: right after a restart the watcher starts its windows again. True when a card closed.
	 */
	private recovered(work: WorkItem): boolean {
		const open = this.store.workBrokenCards(work.ownerConv, work.id).filter(unansweredCard);
		if (open.length === 0) return false;
		const seq = this.breakage(work);
		const replaced = this.closeCards(open.filter((card) => brokenCardRef(card)!.commandSeq < seq), WORK_BROKEN_REPLACED);
		const revived = this.closeCards(open.filter((card) => brokenCardRef(card)!.commandSeq >= seq &&
			this.alive(work, Date.parse(card.createdAt))), WORK_BROKEN_RECOVERED);
		return replaced || revived;
	}

	/**
	 * Bug 597: the work showed life after [since]: a step of its run this connection observed after it, a model reply in its session file
	 * (bugs 669, 670), or a report of its own.
	 * Stored times have millisecond resolution, so a report in the same millisecond counts: whichever came first, the work
	 * reported. A step must be strictly later, so the event that broke the work is not its recovery.
	 */
	private alive(work: WorkItem, since: number): boolean {
		if ((this.lives.get(work.id)?.lastStepAt ?? -Infinity) > since) return true;
		// Bugs 669, 670: a model reply in the session file is a step too. It outlives a reconnect and a gateway restart, and the work's state
		// reads cannot stand in for it: each one reads only the entries after the one before.
		if ((this.replies.lastActivityAt(work.sessionPath) ?? -Infinity) > since) return true;
		return Date.parse(this.store.latestWorkReport(work.id)?.receivedAt ?? "") >= since;
	}

	/** Work 0f5a41be: a card about the work waits for the operator. The card of a broken work belongs to main's conversation, not to the work. */
	private cardOpen(work: WorkItem, verdict: Verdict): boolean {
		return verdict.state === "broken" ? this.store.workBrokenCards(work.ownerConv, work.id).some(unansweredCard) : this.store.awaitingWorkDecisions(work.id) > 0;
	}

	private closeCards(cards: readonly Decision[], reason: string): boolean {
		let closed = false;
		for (const card of cards) {
			if (!unansweredCard(card)) continue;
			this.store.transitionDecision(card.id, card.revision, { status: "closed", reason });
			closed = true;
		}
		return closed;
	}

	stop(): void {
		this.stopped = true;
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		this.lives.clear();
	}
}
