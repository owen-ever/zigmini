// Work 52664c6d: a cost is only worth something while no other heavy command runs on this Mac. The heavy slots say who runs; nothing is
// written there. The run that measures holds a slot as well, so the runner among the ancestors of this process does not count.
import { homedir } from "node:os";
import { join } from "node:path";
import { readHeavySlots } from "../../../../src/heavy-slots.ts";

const DIR = join(homedir(), ".zigmini", "heavy-slots");
/** The exit code of a run that gave way to others; what it measured until then is kept. */
export const GAVE_WAY = 75;

const parents = new Map(Bun.spawnSync(["ps", "-axo", "pid=,ppid="], { env: process.env }).stdout.toString().trim().split("\n").map((line) => line.trim().split(/\s+/).map(Number) as [number, number]));
const ours = new Set<number>();
for (let pid: number | undefined = process.pid; pid !== undefined && pid > 1 && !ours.has(pid); pid = parents.get(pid)) ours.add(pid);

const name = (one: { kind: string | null; command: string | null }) => `${one.kind} ${(one.command ?? "?").slice(0, 60)}`;
export const running = (): string[] => readHeavySlots(DIR).holders.filter((one) => !ours.has(one.pid)).map(name);
export const queued = (): string[] => readHeavySlots(DIR).waiting.filter((one) => !ours.has(one.pid)).map(name);

/** Notes every other heavy command that runs from now until `stop`, also one that came and went between two looks. */
export function watchOthers(): { stop(): string[] } {
	const from = Date.now(), met = new Set(running());
	const timer = setInterval(() => { for (const one of running()) met.add(one); }, 1000);
	return { stop() {
		clearInterval(timer);
		for (const one of running()) met.add(one);
		for (const one of readHeavySlots(DIR).ended) if (!ours.has(one.pid) && Date.parse(one.endedAt) >= from) met.add(name(one));
		return [...met];
	} };
}

export class Busy extends Error {}
/** Returns once no other heavy command runs. A long one is not waited for: this run would hold its slot for nothing. */
export async function calm(seconds = 90): Promise<void> {
	for (const end = Date.now() + seconds * 1000; running().length > 0;) {
		if (Date.now() > end) throw new Busy(running().join("; "));
		await Bun.sleep(2000);
	}
}
