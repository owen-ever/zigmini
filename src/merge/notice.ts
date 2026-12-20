/**
 * Merge notices (work 3680071a) are informational work commands the gateway sends to other works of the same repository
 * and target. They are not instructions that need a report: a terminal report on an older command_seq still closes the
 * work (bug 75 rule), the work watcher does not wait for a report on them, and they do not raise the queued-instruction
 * notice (bug 236). This module has no imports so the store and the watcher can use it.
 */
export const MERGE_NOTICE = "merge";

export function isMergeNotice(payload: unknown): boolean {
	return typeof payload === "object" && payload !== null && !Array.isArray(payload) && (payload as Record<string, unknown>).notice === MERGE_NOTICE;
}

/**
 * Work 567c0b80: a work command that asks for no report: a merge notice, or main's instruct sent with `no_report` (payload
 * `report: "none"`, such as "wait for a later instruction"). Reconcile and the work watcher judge the command before it. A no-report
 * instruct is still main's own command everywhere else, so the merge-only rules keep using `isMergeNotice`.
 */
export function asksNoReport(payload: unknown): boolean {
	return isMergeNotice(payload) || (typeof payload === "object" && payload !== null && !Array.isArray(payload) && (payload as Record<string, unknown>).report === "none");
}
