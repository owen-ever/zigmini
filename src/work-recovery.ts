import type { WorkWatcher } from "./work-watch.ts";
import type { WorkRouter } from "./work.ts";

/**
 * Bug 655: how long the works wait for the main conversation's recovery. It reads whole sessions and may send prompts, so it gets
 * more time than one command; the works still come back well inside the 10 minute stall time.
 */
export const MAIN_RECOVERY_WAIT_MS = 120_000;

/** The engine did not answer within the bound. It is not a refusal: the command is still pending and may be answered later. */
export class UnansweredError extends Error {
	constructor(what: string) { super(`omo_unanswered: ${what}`); }
}

/**
 * Bug 655: an engine command ends only with its answer or its connection (src/omo/client.ts), so whoever must go on waits through
 * this bound. It limits the wait, not the command: `answer` stays pending, and what its owner attached to it still runs.
 */
export async function answered<T>(answer: Promise<T>, what: string, ms: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const missed = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new UnansweredError(what)), ms); });
	return Promise.race([answer, missed]).finally(() => clearTimeout(timer));
}

/**
 * The order in which the works come back once the engine is ready, for both paths of src/main.ts (a reconnect and a maintenance
 * release): main's recovery first, then the works, then the watcher. Bug 655: a main recovery without an answer, or a failed one,
 * must not keep the works unwatched, so the works stop waiting for it after MAIN_RECOVERY_WAIT_MS and the watcher starts whatever
 * happened. Resolves only when main's recovery really ended (and rejects with its error), because the caller then finishes main's
 * activity and replays the UI. False: the engine was no longer `current` when the works' turn came.
 */
export async function recoverWorks(order: {
	readonly main: Promise<unknown>;
	readonly current: () => boolean;
	readonly watcher: Pick<WorkWatcher, "beginObserving" | "resume">;
	readonly works: Pick<WorkRouter, "onStatus">;
	readonly report: (error: unknown) => void;
}): Promise<boolean> {
	try {
		await answered(order.main, "main recovery", MAIN_RECOVERY_WAIT_MS);
	} catch (error) {
		// A failed main recovery is thrown to the caller below, after the works.
		if (error instanceof UnansweredError) order.report(error);
	}
	const started = order.current();
	if (started) {
		order.watcher.beginObserving();
		try {
			await order.works.onStatus("ready");
		} finally {
			if (order.current()) order.watcher.resume();
		}
	}
	await order.main;
	return started;
}
