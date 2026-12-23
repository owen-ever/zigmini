/**
 * Gateway notices are informational work commands the gateway sends on its own: a merge notice (work 3680071a) to other
 * works of the same repository and target, and a heavy input notice (improvement 514) to the work whose running heavy
 * command saw files in its folder change. They are not instructions that need a report: a terminal report on an older
 * command_seq still closes the work (bug 75 rule), the work watcher does not wait for a report on them, they do not raise
 * the queued-instruction notice (bug 236) and they do not change an open card's context (bug 508). This module has no
 * imports so the store and the watcher can use it.
 */
export const MERGE_NOTICE = "merge";
export const HEAVY_INPUT_NOTICE = "heavy_input";

export function isGatewayNotice(payload: unknown): boolean {
	if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return false;
	const notice = (payload as Record<string, unknown>).notice;
	return notice === MERGE_NOTICE || notice === HEAVY_INPUT_NOTICE;
}

/**
 * Work 567c0b80: a work command that asks for no report: a gateway notice, or main's instruct sent with `no_report` (payload
 * `report: "none"`, such as "wait for a later instruction"). Reconcile and the work watcher judge the command before it. A no-report
 * instruct is still main's own command everywhere else, so the gateway-notice rules keep using `isGatewayNotice`.
 */
export function asksNoReport(payload: unknown): boolean {
	return isGatewayNotice(payload) || (typeof payload === "object" && payload !== null && !Array.isArray(payload) && (payload as Record<string, unknown>).report === "none");
}
