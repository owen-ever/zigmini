/**
 * Improvement 1028: what a person can do about a failed installation. The installer's errors name a cause for the one who repairs zigmini
 * (`engine_download_failed: registry.npmjs.org: ConnectionRefused`). The setup page shows a sentence for the kind of problem instead, with
 * the next step, and keeps the error under "Details" for whoever helps.
 */
export type SetupProblem = "offline" | "disk" | "blocked" | "other";

/** In this order: a full disk also breaks downloads, and a broken download also leaves programs that do not start. */
const KINDS: readonly (readonly [SetupProblem, RegExp])[] = [
	["disk", /setup_disk_low|disk_full|ENOSPC|EDQUOT|NoSpaceLeft|no space left/i],
	["offline", /download_failed|engine_command_timeout|Connection(?:Refused|Reset|Closed|Timeout)|FailedToOpenSocket|ENOTFOUND|EAI_AGAIN|ECONN(?:REFUSED|RESET)|ETIMEDOUT|stalled|http_\d{3}|unable to connect|failed to resolve/i],
	// What a virus scanner does: it takes a file away, keeps it open, or does not let it start.
	["blocked", /hash_mismatch|engine_smoke|engine_entry_missing|engine_candidate_executable|git_does_not_run|git_unpack_failed|EPERM|EACCES|EBUSY/i],
];

export function problemOf(error: string): SetupProblem {
	return KINDS.find(([, pattern]) => pattern.test(error))?.[0] ?? "other";
}
