import { instructionDone, type WorkUpdate } from "./store.ts";

/** ee398023 checked this candidate, including the known versions-contract failure. */
export const OMO_CHECK_BASELINE = "5.1.19";
export const OMO_CHECK_VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*)?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;

export function omoCheckDaytime(now: number): boolean {
	return Number(new Intl.DateTimeFormat("en-GB", {
		timeZone: "Asia/Seoul", hour: "2-digit", hourCycle: "h23",
	}).format(now)) >= 7;
}

/** Silence is opt-in for a complete, successful candidate report, never inferred from prose. */
export function omoCheckActionable(update: WorkUpdate): boolean {
	// Bug 767: a report that finished only its instruction is still the candidate's result, so it is silent under the same rule.
	const kind = instructionDone(update) ? "completed" : update.kind;
	switch (kind) {
		case "progress":
		case "observation":
		case "cancelled":
			return false;
		case "failed":
		case "question":
			return true;
		case "waiting":
			return typeof update.details === "object" && update.details !== null
				&& "requiresUserAction" in update.details && update.details.requiresUserAction === true;
		case "completed":
			return !(typeof update.details === "object" && update.details !== null
				&& "verdict" in update.details && update.details.verdict === "가능"
				&& "requiresUserAction" in update.details && update.details.requiresUserAction === false);
		default: {
			const exhaustive: never = kind;
			return exhaustive;
		}
	}
}
