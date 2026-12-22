/**
 * Bug 684: contract tests count their own processes by command line on the whole Mac, with markers unique to the test run.
 *
 * The count searches the whole Mac on purpose: a process the test started still counts after it left the test's process tree
 * (an orphan after a stop that missed it), so a check that something stopped keeps seeing a leak wherever it runs. So a marker
 * must be unique to the test run, not only to the test: two `test:all` runs on one Mac (the heavy command slot allows two test
 * runs at once) start the same commands, and with a marker that was the same in every run each run also counted the other
 * run's processes (agent-terminal-handles QA-T13, forced-takeover). A fixed marker gets a run id; a world's temp root is
 * already unique to its run.
 */
import { randomInt } from "node:crypto";

/** A new run id: nine digits, so a marker can also be the fraction of a sleep duration (`sleep 40.<id>`). */
export const runId = (): string => String(randomInt(10 ** 8, 10 ** 9));

/** The processes whose command line names `marker` (a world's temp root, or a marker with a run id), the calling process excluded. */
export function processesNaming(marker: string): number[] {
	return Bun.spawnSync(["ps", "-axww", "-o", "pid=,command="]).stdout.toString().split("\n").flatMap((line) => {
		const match = /^\s*(\d+)\s+(.*)$/.exec(line);
		return match && Number(match[1]) !== process.pid && match[2]!.includes(marker) ? [Number(match[1])] : [];
	});
}
