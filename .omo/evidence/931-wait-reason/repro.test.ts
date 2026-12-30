import { test } from "bun:test";
import { join } from "node:path";
import { rig, waitOrder } from "../../../test/unit/work-hold.guards.ts";

// Bug 931: the real order of works 23ece008 and 3f00c800, on the version of the checkout this file is in.
// bun test ./.omo/evidence/931-wait-reason/repro.test.ts
// For the version before, copy this file and test/unit/work-hold.guards.ts into a checkout of 2d6badf9b and run the same command there.
const src = join(import.meta.dir, "../../../src");
const modules = async () => ({ work: await import(join(src, "work.ts")), store: await import(join(src, "store.ts")), watch: await import(join(src, "work-watch.ts")) });

for (const before of [true, false]) test(`main tells the work to wait ${before ? "before" : "after"} its progress report`, async () => {
	const t = rig(await modules());
	try {
		await t.connect();
		const seen = await waitOrder(t, before);
		for (const [label, card] of Object.entries(seen)) console.log(`CARD ${before ? "before" : "after "} ${label.padEnd(6)} ${JSON.stringify(card)}`);
		const [open] = t.parts.store.openWorks("main");
		console.log(`STORE ${before ? "before" : "after "} status=${(open ?? t.parts.store.finishedWorks("main", 1)[0]).status} audit=${JSON.stringify(t.audit.map((line) => [line.verdict, line.ok, line.error ?? null]))}`);
	} finally { t.cleanup(); }
});

test("no hold and no notice: a progress report, then nothing", async () => {
	const t = rig(await modules());
	try {
		await t.connect();
		const work = await t.stoppedWork();
		for (const minutes of [11, 61, 181, 1441]) { await t.at(minutes); console.log(`STOP ${minutes} min ${JSON.stringify(t.card(work))} told=${t.told(work).length}`); }
	} finally { t.cleanup(); }
});
