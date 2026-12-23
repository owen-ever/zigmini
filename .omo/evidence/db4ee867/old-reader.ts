// Improvement 741: does a slot tool from before this change (v3.0.2-beta) still read a slot folder that the new one writes?
// Run: bun old-reader.ts <folder with the old src/> <the new src/>. Both are read only; the slot folder is a temp folder.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [oldSrc = "", newSrc = ""] = process.argv.slice(2).map((path) => resolve(path));
const before = { schedule: await import(join(oldSrc, "heavy-schedule.ts")), queue: await import(join(oldSrc, "heavy-queue.ts")), slots: await import(join(oldSrc, "heavy-slots.ts")), engine: await import(join(oldSrc, "heavy-slot.ts")) };
const now = { schedule: await import(join(newSrc, "heavy-schedule.ts")), engine: await import(join(newSrc, "heavy-slot.ts")) };
const dir = mkdtempSync(join(tmpdir(), "zgw-old-reader-"));
try {
	const at = new Date().toISOString();
	const plain = { v: 1, kind: "test", key: "k", ms: 60_000, waitMs: 0, exit: 0, at };
	for (const line of [plain, { ...plain, cmd: "c", mem: 5e9, cpu: 6.2 }, { ...plain, cmd: "c", mem: 1, cpu: 0, out: true }]) now.schedule.appendDuration(dir, line);
	const all = () => true, info = (pid: number) => ({ v: 1, kind: "test", command: "job " + pid, startedAt: at, session: null });
	// A holder and a held waiter of the new tool.
	const slot = now.engine.runHeavy ? now.engine.tryAcquire(dir, "test", 11, all, info(11)) : null;
	writeFileSync(join(dir, "test-1", "order.json"), JSON.stringify({ v: 1, key: "k", files: null, passedBy: 0, held: false, mem: null }));
	writeFileSync(join(dir, "test-1", "use.txt"), "1000\n2000\n");
	now.schedule.writeRunOrder(join(dir, now.schedule.runOrderName(12)), { v: 1, key: "k", files: null, passedBy: 0, held: true });
	writeFileSync(join(dir, ".wait-12.json"), JSON.stringify(info(12)));
	const snapshot = before.slots.readHeavySlots(dir, all, Date.now());
	const view = before.queue.heavyQueue(dir, snapshot, Date.now());
	const claimed = before.engine.tryAcquire(dir, "test", 13, all, info(13));
	console.log(JSON.stringify({
		historyLinesRead: before.schedule.readDurations(dir).length, estimateMs: before.schedule.estimate(before.schedule.readDurations(dir), "test", "k")?.ms,
		holders: snapshot.holders.map(({ pid, slots }: { pid: number; slots: string[] }) => [pid, slots]), waiting: view.waiting.map(({ wait }: { wait: { pid: number } }) => wait.pid),
		oldToolStillClaims: claimed?.names, order: before.schedule.readRunOrder(join(dir, "test-1", "order.json")),
	}, null, 1));
	claimed?.release();
	slot?.release();
} finally {
	rmSync(dir, { recursive: true, force: true });
}
