import type { Verdict } from "./work-watch.ts";

/**
 * Work 0f5a41be: main's goal rests while the gateway watches its works. The engine's goal feature knows only the engine's own wake
 * sources, so it woke main again and again for works that run outside of it. A work counts while the gateway will wake main for it
 * by itself; the number goes to main's open session (host/omo-bridge/main-waits.ts), which lets the goal rest while it is not 0.
 *
 * Bug 1024: a work's session gets the same message with the number of its required questions that still wait for the user.
 */
export const MAIN_WAITS_RPC = "zgw.main_waits";
/** The answer of a tool that hands a work something waits this long for main's session to hear of it. A slow engine must not hold main. */
export const MAIN_WAITS_HEARD_MS = 1_000;
/** A failed send is tried again after this long, then after twice as long each time, up to the maximum: a number that never arrives would leave the goal at rest. */
export const MAIN_WAITS_RETRY_MS = 1_000;
export const MAIN_WAITS_RETRY_MAX_MS = 60_000;
/** A send without an answer for this long counts as failed. The number is only stated, so a second one does no harm. */
export const MAIN_WAITS_ANSWER_MS = 30_000;
/** The engine's answer when the session has no such part, because its bridge is older. Its goal never rests, so there is nothing to try again. */
export const MAIN_WAITS_UNKNOWN = "unknown_extension_request";
/** The event with which a bridge that just started asks for the number: a reload of the extensions inside an open session starts it at 0. */
export const MAIN_WAITS_WANTED = "zgw.main_waits_wanted";
/** The name of the gateway's wake source and hold in the engine. */
export const WORKS_SOURCE = "zigmini-works";

export interface MainWaitInput {
	readonly verdict: Pick<Verdict, "state" | "waitingFor" | "reason" | "since" | "next" | "action">;
	/** A card about the work waits for the operator: its own question or permission, or the card of a broken work. */
	readonly card: boolean;
	/** Main booked a check of the work, so the gateway wakes main at that time. */
	readonly booked: boolean;
	readonly now: number;
	/** The time a command has to be confirmed (WatchConfig.reportResponseMs). */
	readonly confirmMs: number;
}

export interface MainWait {
	readonly counts: boolean;
	/** When time alone can change `counts` (ms); Infinity when only a signal, a person or a booked check can. */
	readonly until: number;
}

const ENDED: ReadonlySet<Verdict["state"]> = new Set(["completed", "failed", "cancelled"]);
const NO: MainWait = { counts: false, until: Infinity };

/**
 * Whether the gateway will wake main by itself for this work. A work counts without a deadline only while a person has a card to
 * answer or a check is booked; anything else that counts has a time at which it is judged again, so main never rests for nothing.
 */
export function mainWait({ verdict, card, booked, now, confirmMs }: MainWaitInput): MainWait {
	if (ENDED.has(verdict.state)) return NO;
	if (booked) return { counts: true, until: Infinity };
	// Main was told about this one, so its next step is main's.
	if (verdict.action === "wake_main") return NO;
	if (card && (verdict.state === "waiting_input" || verdict.state === "broken")) return { counts: true, until: Infinity };
	if (Number.isFinite(verdict.next)) return { counts: true, until: verdict.next };
	if (verdict.waitingFor === "instruction") return NO;
	// Nothing says yet what the work does: its runtime is unread, its command is being sent, or its answer is on the way. It gets the time a
	// command has to be confirmed, and no more.
	if (verdict.state !== "running" && verdict.state !== "waiting_input" && verdict.reason !== "runtime_unknown") return NO;
	const until = verdict.since + confirmMs;
	return now < until ? { counts: true, until } : NO;
}
