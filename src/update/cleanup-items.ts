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

export const CLEANUP_ITEMS: readonly CleanupItem[] = [
	{
		// The package's own rule 15 asked for the first habit until 2.5.0-beta (6c04e89b6, taken out in 0e1a4d323).
		id: "work-watch",
		now: "The gateway watches the works you started and wakes you when one stops or ends. " +
			"To look at a work at a set time, book it with zgw_work_check. An open goal waits for running works by itself.",
		outdated: [
			"You start a monitor yourself that wakes you when the record of a work has not changed for some minutes, for example 30.",
			"You start a monitor to look at a work at a promised time.",
			"You keep a monitor running so that the goal feature wakes you less often.",
		],
		keep: "Monitors on anything that is not a work, such as a pull request, a login, a pipeline or a file. " +
			"Monitors that a work session sets for its own commands. " +
			"Reading the last record of a work before you tell the user that it still runs.",
		// A monitor, on a work or for the goal, and either its reason (a time, a quiet record, a wake-up) or a word for setting it.
		// Measured on the memories of one main (229 files): 21 sentences. The first two words alone, on a line, found 179.
		find: [
			/감시|모니터|\bmonitor(?:s|ed|ing)?\b|\bwatch(?:es|er|ers|ed|ing)?\b/i,
			/작업|목표|\bgoals?\b|\bworks?\b|zgw_work/i,
			/\d+\s*분|시각|기록이|멈추|멈춘|조용|깨우|깨움|약속|걸어|걸고|걸기|건다|겁니다|거는|띄우|띄운|\bmin(?:ute)?s?\b|\brecord|\bstall|\bquiet|\bsilent|\bwak(?:e|es|ing)\b|\bpromis|\bdeadline|\bset(?:s|ting)?\b|\barm(?:s|ed)?\b|\bstart|\bkeep/i,
		],
	},
];
