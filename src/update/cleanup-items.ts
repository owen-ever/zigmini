/**
 * What a version of zigmini made outdated in main's memories and in the rule files of an installation (work 3733c3bb).
 * An update does not touch those files, so main would keep doing what they say. A later feature that replaces a habit adds
 * one entry here; src/update/cleanup.ts does the rest. An id is never used again for something else.
 */
export interface CleanupItem {
	readonly id: string;
	/** What zigmini does now. */
	readonly now: string;
	/** What a memory or a rule may still tell main to do. */
	readonly outdated: readonly string[];
	/** What looks similar and stays right. */
	readonly keep: string;
	/** A sentence that matches every pattern is shown to main. No such sentence: main is not woken. */
	readonly find: readonly RegExp[];
}

const MONITOR = /감시|모니터|\bmonitor(?:s|ed|ing)?\b|\bwatch(?:es|er|ers|ed|ing|dogs?)?\b/i;
/** The reason of a monitor (a time, a quiet record, a wake-up) or a word for setting it. */
const REASON = /\d+\s*분|시각|기록이|멈추|멈춘|조용|깨우|깨움|깨어|남겨|약속|걸어|걸고|걸기|건다|겁니다|거는|띄우|띄운|\bmin(?:ute)?s?\b|\brecord|\bstall|\bquiet|\bsilent|\bwak(?:e|es|ing)\b|\bpromis|\bdeadline|\bset(?:s|ting)?\b|\barm(?:s|ed)?\b|\bstart|\bkeep|\bleav(?:e|es|ing)\b/i;

export const CLEANUP_ITEMS: readonly CleanupItem[] = [
	{
		// The package's own rule 15 asked for the first habit until 2.5.0-beta (6c04e89b6, taken out in 0e1a4d323).
		id: "work-watch",
		now: "The gateway watches the works you started and wakes you when one reports, ends, fails, stops or asks something. " +
			"To look at a work at a set time, book it with zgw_work_check.",
		outdated: [
			"You start a monitor yourself that wakes you when the record of a work has not changed for some minutes, for example 30.",
			"You start a monitor to look at a work at a promised time.",
		],
		keep: "Monitors on anything that is not a work, such as a pull request, a login, a pipeline or a file. " +
			"Monitors that a work session sets for its own commands. " +
			"Reading the last record of a work before you tell the user that it still runs.",
		// Nothing stops the old habit but this notice, so the words are rather too wide: main judges each sentence.
		find: [MONITOR, /작업|\bmain\b|\bworks?\b|zgw_work/i, REASON],
	},
	{
		id: "goal-monitor",
		now: "While a work you started runs, an open goal does not wake you, and the gateway itself makes the wake-up that keeps your prompt cache.",
		outdated: ["You keep a monitor running so that the goal feature wakes you less often, or so that the prompt cache stays warm."],
		keep: "Everything else about goals, and monitors that you need for another reason.",
		find: [MONITOR, /목표|캐시|\bgoals?\b|\bcache\b/i, REASON],
	},
];
