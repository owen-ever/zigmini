/**
 * Agent isolation todo 18: the engine's per-session registry of owned executions (the candidate engine's run-background-jobs.js puts it on
 * globalThis). A gateway extension that owns executions in the engine process registers one source per session; a user Stop of the session
 * (`interrupt { background: "session" }`) asks every source and returns one receipt per execution. Absent on an engine without it.
 */
import { OmoCommandError, type OmoClient } from "../omo/client.ts";

export interface OwnedStopReceipt {
	readonly stopped: readonly { readonly id: string }[];
	readonly failed: readonly { readonly id: string; readonly reason: string }[];
}
interface OwnedExecutionRegistry {
	register(sessionId: string, kind: string, stop: () => Promise<OwnedStopReceipt>): () => void;
}

/** Registers `stop` as the session's `kind` source; the returned function unregisters it. undefined: the engine has no registry. */
export function registerOwnedExecution(sessionId: string, kind: string, stop: () => Promise<OwnedStopReceipt>): (() => void) | undefined {
	return (globalThis as Record<symbol, OwnedExecutionRegistry | undefined>)[Symbol.for("senpi.ownedExecution")]?.register(sessionId, kind, stop);
}

/** Bug 1001: the engine's message that tells the model how an eval cell in the background ended. It names the cell. */
export const EVAL_CELL_NOTICE = "senpi-codemode:notification";

/** The failed item of a Stop sent to an engine that has no session Stop (the shipped engine before the candidate t18 patch). */
export const SESSION_STOP_UNSUPPORTED = "engine_without_session_stop";

/** Whether the engine refused the interrupt because it does not know the value of its `background` field. */
function modeRefused(error: unknown): boolean {
	return error instanceof OmoCommandError && error.code.startsWith("background must be ");
}

/**
 * Bug 768: holds a session. It starts no turn by itself until `resume_session` releases it; its queue, background shells and watches stay.
 * False: the engine has no such mode (before the ended-work-hold patch) and did nothing. stopSession is no replacement: it ends all of those.
 */
export async function holdSession(omo: Pick<OmoClient, "command">, sessionId: string): Promise<boolean> {
	try {
		await omo.command("interrupt", { sessionId, background: "hold" });
		return true;
	} catch (error) {
		if (!modeRefused(error)) throw error;
		return false;
	}
}

/**
 * The engine's Stop of a session: `background: "session"` (the owner's Stop: the turn and every owned execution) or `"stop"` (the running turn
 * and the background jobs it started). An engine that refuses the field gets the old turn abort; its answer is a receipt with one failed item
 * naming the gap, so nothing reads that Stop as proof that owned execution ended.
 */
export async function stopSession(omo: Pick<OmoClient, "command">, sessionId: string, background: "session" | "stop"): Promise<unknown> {
	try {
		return await omo.command<unknown>("interrupt", { sessionId, background });
	} catch (error) {
		if (!modeRefused(error)) throw error;
		await omo.command("abort", { sessionId });
		return { interrupted: null, background: { stopped: [], failed: [{ kind: "engine", id: "session-stop", reason: SESSION_STOP_UNSUPPORTED }] } };
	}
}
