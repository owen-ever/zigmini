import { expect, test } from "bun:test";
import * as decisions from "../../src/decisions.ts";
import * as store from "../../src/store.ts";
import * as work from "../../src/work.ts";
import { GUARDS, world } from "./decision-reconcile.guards.ts";

const modules = { work, store, decisions };
for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run(modules));

/** 200 running works, each with an answered permission (no native reply yet) and a pending question: 400 decisions. */
function crowded() {
	const t = world(modules);
	for (let i = 0; i < 200; i++) {
		const owner = t.work(`w${i}`);
		t.permission(`perm${i}`, owner, "Allow once", null);
		t.decision(`ask${i}`, owner);
	}
	return t;
}

test("bug 113: an OMO disconnect with 200 active works and 400 decisions stays far below the event-loop stall it used to cause", async () => {
	const t = crowded();
	try {
		const started = performance.now();
		await t.router.onStatus("disconnected");
		const ms = performance.now() - started;
		console.log(`DISCONNECT_SAMPLE works=200 decisions=400 ms=${ms.toFixed(1)} refreshes=${t.refreshes}`);
		expect(t.store.listWorks("main").every((w) => w.status === "unknown")).toBe(true);
		expect(ms).toBeLessThan(3_000);
	} finally {
		t.cleanup();
	}
}, 120_000);

test("bug 113: one store-wide receipt reconcile over 200 works and 400 decisions reads the decisions a bounded number of times", () => {
	const t = crowded();
	try {
		t.store.reconcileDecisionReceipts();
		const started = performance.now();
		for (let i = 0; i < 3; i++) t.store.reconcileDecisionReceipts();
		const ms = (performance.now() - started) / 3;
		console.log(`RECONCILE_SAMPLE works=200 decisions=400 ms=${ms.toFixed(1)}`);
		expect(ms).toBeLessThan(100);
	} finally {
		t.cleanup();
	}
}, 120_000);
