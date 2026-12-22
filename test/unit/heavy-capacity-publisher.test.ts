import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as publisher from "../../src/heavy-capacity-publisher.ts";
import { SAMPLE_MS } from "../../src/heavy-capacity.ts";
import { DURATIONS_FILE, HISTORY_KEEP } from "../../src/heavy-schedule.ts";
import * as slots from "../../src/heavy-slots.ts";
import { GUARDS, inHome, NOW, rig, switchOn } from "./heavy-capacity-publisher.guards.ts";

// The guards also run against materialized source mutants (test/mutation/heavy-capacity-publisher.test.ts).
for (const guard of GUARDS) test(`improvement 514 publisher: ${guard.name}`, () => guard.run({ publisher, slots }));

test("a capacity file that cannot be written is logged once and the gateway keeps running", () => inHome(async (home) => {
	const r = rig(publisher, home);
	mkdirSync(join(r.dir, ".capacity.tmp"), { recursive: true });
	await r.publisher.tick();
	r.clock += SAMPLE_MS;
	await r.publisher.tick();
	expect([r.calls, r.logs.length, existsSync(join(r.dir, ".capacity.json"))]).toEqual([2, 1, false]);
}));

test("each tick compacts a long duration history", () => inHome(async (home) => {
	const r = rig(publisher, home);
	switchOn(r.dir);
	const line = JSON.stringify({ v: 1, kind: "test", key: "0123456789abcdef", ms: 1000, waitMs: 0, exit: 0, at: new Date(NOW).toISOString(), pad: "x".repeat(600) });
	writeFileSync(join(r.dir, DURATIONS_FILE), `${line}\n`.repeat(HISTORY_KEEP + 100));
	await r.publisher.tick();
	expect(readFileSync(join(r.dir, DURATIONS_FILE), "utf8").trimEnd().split("\n").length).toBe(HISTORY_KEEP);
}));

test("before start a switch change does nothing", () => inHome(async (home) => {
	const r = rig(publisher, home);
	switchOn(r.dir);
	await r.publisher.refresh();
	r.publisher.publishOrder();
	expect([r.calls, existsSync(join(r.dir, ".capacity.json")), existsSync(join(r.dir, ".work-order.json"))]).toEqual([0, false, false]);
}));
