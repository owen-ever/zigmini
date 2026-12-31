import { deepStrictEqual, match, strictEqual } from "node:assert/strict";
import { guard, load, type Modules, type Rig } from "../fixtures/cut-answer.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 997: while the engine opens no session of main, a waiting work report is tried again after a wait that
// grows, not without a pause. No real time passes: the rig ends a wait. node:assert is used so a killed mutant does not fail the test.

export { load };
export type { Modules };

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: "const waiting = this.store.unreportedWorkUpdates(convId).filter(", lines: 4 },
	{ file: "src/hub.ts", anchor: "const flight = this.injectWorkUpdates(convId, generation).then(", lines: 9 },
	{ file: "src/hub.ts", anchor: "private retryReports(convId: string" },
	{ file: "src/hub.ts", anchor: "private endReportRetry(rt: ConvRuntime)" },
	{ file: "src/hub.ts", anchor: "for (const rt of this.runtime.values()) this.endReportRetry(rt);", lines: 1 },
	{ file: "src/hub.ts", anchor: "const REPORT_RETRY_MS = ", lines: 4 },
];

const opens = (t: Rig) => t.engine.count("open_session");
const given = (t: Rig) => t.engine.count("send_custom_message");
/** A report waits and the engine has just refused main's session for the first time. */
async function refused(t: Rig): Promise<void> {
	t.engine.refuse = "open refused";
	t.report();
	await t.hub.notifyWorkUpdates("main");
}

export const GUARDS: readonly Guard<Modules>[] = [
	guard("a refused open is tried again after waits that double up to a minute, and never without one", async (t) => {
		await refused(t);
		const waits: number[] = [];
		for (let n = 1; n <= 9; n++) {
			deepStrictEqual([opens(t), t.waits().length], [n, 1]);
			waits.push(t.waits()[0]!);
			await t.fire();
		}
		deepStrictEqual(waits, [1000, 2000, 4000, 8000, 16_000, 32_000, 60_000, 60_000, 60_000]);
	}),
	guard("the chat gets the first failure and once what to do; the log gets every failure", async (t) => {
		await refused(t);
		for (let n = 1; n < 5; n++) await t.fire();
		deepStrictEqual([t.errors(), t.notices()], [1, []]);
		await t.fire();
		deepStrictEqual([t.errors(), t.notices()], [1, ["work-reports-waiting"]]);
		match(t.said()[0]!, /open refused.*zigmini doctor/);
		for (let n = 0; n < 4; n++) await t.fire();
		deepStrictEqual([t.errors(), t.notices().length], [1, 1]);
		const lines = t.logged.filter((line) => line.startsWith("work reports not given to main"));
		strictEqual(lines.length, 10);
		match(lines[1]!, /failure 2, next try in 2000 ms\): open refused$/);
	}),
	guard("the report is kept and given once the engine opens the session, and the waits start again from the beginning", async (t) => {
		await refused(t);
		for (let n = 0; n < 3; n++) await t.fire();
		t.engine.refuse = null;
		await t.fire();
		deepStrictEqual([given(t), t.waits()], [1, []]);
		t.engine.end("read it");
		await t.ended(1);
		t.engine.event("session_closed");
		await refused(t);
		deepStrictEqual([t.waits(), t.errors()], [[1000], 2]);
	}),
	guard("a new report is tried at once, and the same one waits", async (t) => {
		await refused(t);
		await t.hub.notifyWorkUpdates("main");
		strictEqual(opens(t), 1, "nothing new to give");
		t.report();
		await t.hub.notifyWorkUpdates("main");
		deepStrictEqual([opens(t), t.waits()], [2, [2000]]);
		t.engine.refuse = null;
		t.report();
		await t.hub.notifyWorkUpdates("main");
		deepStrictEqual([given(t), t.waits()], [1, []]);
		const update = JSON.parse(String(t.engine.asked.find(({ type }) => type === "send_custom_message")!.params.content)) as { updates: unknown[] };
		strictEqual(update.updates.length, 3, "none was lost");
	}),
	guard("a report that arrives while the open is being refused is tried at once, one time", async (t) => {
		t.engine.refuse = "open refused";
		const open = t.engine.hold("open_session");
		t.report();
		const first = t.hub.notifyWorkUpdates("main");
		await t.engine.until("open_session", 1);
		t.report();
		void t.hub.notifyWorkUpdates("main");
		open();
		await first;
		await t.engine.until("open_session", 2);
		await t.hub.notifyWorkUpdates("main");
		deepStrictEqual([opens(t), t.waits()], [2, [2000]]);
	}),
	guard("an engine that is gone leaves no wait behind, and one that is back is tried at once", async (t) => {
		await refused(t);
		await t.fire();
		t.away();
		deepStrictEqual(t.waits(), []);
		t.engine.refuse = null;
		await t.ready();
		await t.engine.until("send_custom_message", 1);
		deepStrictEqual([given(t), t.waits()], [1, []]);
	}),
	guard("a failure that comes after the engine is gone starts no wait", async (t) => {
		t.engine.refuse = "open refused";
		const open = t.engine.hold("open_session");
		t.report();
		const first = t.hub.notifyWorkUpdates("main");
		await t.engine.until("open_session", 1);
		t.away();
		open();
		await first;
		deepStrictEqual([t.waits(), t.errors()], [[], 0]);
	}),
	guard("a failure of the engine that is gone changes nothing after the next one took the report", async (t) => {
		t.engine.refuse = "open refused";
		const open = t.engine.hold("open_session");
		t.report();
		const first = t.hub.notifyWorkUpdates("main");
		await t.engine.until("open_session", 1);
		t.away();
		t.engine.gates.delete("open_session");
		t.engine.refuse = null;
		await t.ready();
		await t.engine.until("send_custom_message", 1);
		t.engine.refuse = "open refused";
		open();
		await first;
		deepStrictEqual([given(t), t.waits(), t.errors()], [1, [], 0]);
	}),
	guard("a new session gets the waiting report at once", async (t) => {
		await t.ask("first");
		t.engine.end("answer");
		await t.ended(1);
		t.engine.event("session_closed");
		await refused(t);
		t.engine.refuse = null;
		await t.hub.rotateSession("main", "manual");
		await t.engine.until("send_custom_message", 1);
		deepStrictEqual([given(t), t.waits()], [1, []]);
	}),
];
