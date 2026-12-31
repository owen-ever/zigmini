// Work da87c973, a scratch check: does the original Hub ask again without a pause when main's session cannot be opened and a report waits?
import { test } from "bun:test";

const root = process.env.ZGW_CHECK_ROOT; // the repository
const { load, turns, withRig } = await import(`${root}/test/fixtures/message-line.ts`);
const STOP_AT = 200;

test("how often main's session is opened for one waiting report", async () => {
	const modules = await load(`${root}/src`);
	await withRig(modules, async (t: any) => {
		await t.ready();
		let opens = 0;
		Object.defineProperty(t.engine, "opening", { get() {
			opens++;
			if (opens === STOP_AT) void t.hub.onOmoStatus("disconnected");
			return Promise.reject(new Error("open refused"));
		} });
		const { work, command } = t.store.createWork({ ownerConv: "main", title: "t", goal: "g", cwd: "/w", sessionPath: "/sessions/w.jsonl",
			requestKey: "start", sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "go" } });
		t.store.recordWorkUpdate(work.id, { sourceKey: "done", kind: "completed", commandSeq: command.seq, summary: "done", details: {} });
		const started = performance.now();
		void t.hub.notifyWorkUpdates("main");
		for (let round = 0; round < 400 && opens < STOP_AT; round++) await turns(5);
		console.log(`LOOP_CHECK opens=${opens} stopAt=${STOP_AT} errors=${t.errors().length} ms=${Math.round(performance.now() - started)} first=${t.errors()[0]}`);
	});
}, 20_000);
