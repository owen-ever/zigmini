import { expect, test } from "bun:test";
import fc from "fast-check";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as schedule from "../../src/heavy-schedule.ts";
import { GUARDS, HISTORY, MIN, NOW, waiter } from "./heavy-schedule.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`improvement 514 order: ${guard.name}`, () => guard.run({ schedule }));

const LENGTHS = [60, 30, 15, 5, 4, 3, 1, null] as const;
const arrivals = fc.array(fc.record({
	ago: fc.integer({ min: 0, max: 90 * 60 }), minutes: fc.constantFrom(...LENGTHS), passedBy: fc.integer({ min: 0, max: 5 }),
	createdAt: fc.option(fc.integer({ min: 1, max: 5 })), priority: fc.option(fc.integer({ min: 0, max: 2 }), { freq: 6 }),
}), { maxLength: 12 });

test("property: a capped waiter is ranked behind only earlier requests and the operator's choices, and nobody is passed over the limit", () => {
	const seed = process.env.ZGW_TEST_SEED ? Number(process.env.ZGW_TEST_SEED) : Math.floor(Math.random() * 2 ** 31);
	console.log(`PROPERTY_SEED heavy-schedule-order seed=${seed}`);
	fc.assert(fc.property(arrivals, (rows) => {
		const waiters = rows.map((row, i) => waiter(i + 1, 0, row.minutes, { startedAt: NOW - row.ago * 1_000, passedBy: row.passedBy }));
		const order: schedule.WorkOrder = new Map(rows.map((row, i) => [i + 1, { startedAt: waiters[i]!.startedAt, createdAt: row.createdAt, priority: row.priority }]));
		const ranked = schedule.rank(waiters, HISTORY, NOW, order).map((entry) => entry.pid);
		expect([...ranked].sort((a, b) => a - b)).toEqual(waiters.map((w) => w.pid));
		expect(schedule.rank([...waiters].reverse(), HISTORY, NOW, order).map((entry) => entry.pid)).toEqual(ranked);
		const plain = schedule.rank(waiters.map((w) => ({ ...w, key: null })), HISTORY, NOW, order).map((entry) => entry.pid);
		for (const w of waiters) {
			if (order.get(w.pid)!.priority !== null) continue;
			const before = new Set(plain.slice(0, plain.indexOf(w.pid)));
			const overtakers = ranked.slice(0, ranked.indexOf(w.pid)).filter((pid) => !before.has(pid));
			expect(overtakers.length).toBeLessThanOrEqual(Math.max(0, schedule.MAX_OVERTAKES - w.passedBy));
			if (NOW - w.startedAt >= schedule.MAX_OVERTAKE_WAIT_MS) expect(overtakers).toEqual([]);
		}
	}), { seed, numRuns: 300 });
});

test("eight processes that end at once leave eight whole history lines", async () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-heavy-history-"));
	try {
		const module = join(import.meta.dir, "../../src/heavy-schedule.ts");
		const code = `const s = await import(${JSON.stringify(module)}); s.appendDuration(${JSON.stringify(dir)}, { v: 1, kind: "test", key: "k", ms: ${MIN}, waitMs: Number(process.argv.at(-1)), exit: 0, at: "2026-12-22T09:00:00.000Z" });`;
		const exits = await Promise.all(Array.from({ length: 8 }, (_, n) => Bun.spawn([process.execPath, "-e", code, String(n)], { stdout: "ignore", stderr: "inherit" }).exited));
		expect(exits).toEqual(Array(8).fill(0));
		expect(schedule.readDurations(dir).map((entry) => entry.waitMs).sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
