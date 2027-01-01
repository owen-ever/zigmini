import { type ProcessReader, processReader, USE_SAMPLE_MS, UseMeter } from "../../src/runtime/tree-use.ts";

export interface MutantMemory {
	/**
	 * Stops reading and returns the most bytes in use at one time; undefined on a system without a reader (Linux). `maxRss` is what the
	 * system reports of the ended root: a run too short for a reading is known from it alone.
	 */
	end(maxRss: number): number | undefined;
}

/**
 * Bug 990: calls `over` once when `root` and everything below it have used more than `limitBytes`. A mutant that adds to a list
 * without end had its whole time limit to fill the computer: one reached 28.3 GiB on a Mac with 24 and still counted as killed.
 * `root` is the supervisor of a mutant's child. A process seen once stays counted when it leaves the tree (UseMeter), and the
 * kernel keeps the peak of each process, so growth between two readings counts at the next one. MemoryWatch of the heavy slots does not
 * fit here: it stops a run only while the computer is short of memory, and a mutant has to stop at the same amount in every run.
 */
export function watchMemory(root: number, limitBytes: number, over: () => void, reader: ProcessReader | null = processReader()): MutantMemory {
	if (reader === null) return { end: () => undefined };
	const meter = new UseMeter(reader, root, Date.now());
	const timer = setInterval(() => {
		if (meter.sample(Date.now()) <= limitBytes) return;
		clearInterval(timer);
		over();
	}, USE_SAMPLE_MS);
	return {
		end(maxRss) {
			clearInterval(timer);
			return Math.max(meter.sample(Date.now()), maxRss);
		},
	};
}
