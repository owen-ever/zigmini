import { test } from "bun:test";
const root = process.env.ZGW_CHECK_ROOT; // the repository
const { load, turns, withRig } = await import(root + "/test/fixtures/message-line.ts");
const STOP_AT = 200;
for (const refused of [false, true]) test("the loop of sendMainWaits, session refused: " + refused, async () => {
	const modules = await load(root + "/src");
	await withRig(modules, async (t: any) => {
		await t.ready();
		let opens = 0, rounds = 0;
		if (refused) Object.defineProperty(t.engine, "opening", { get() { if (++opens === STOP_AT) void t.hub.onOmoStatus("disconnected"); return Promise.reject(new Error("open refused")); } });
		const get = t.hub.runtime.get.bind(t.hub.runtime);
		const { work, command } = t.store.createWork({ ownerConv: "main", title: "t", goal: "g", cwd: "/w", sessionPath: "/sessions/w.jsonl",
			requestKey: "start", sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "go" } });
		t.store.recordWorkUpdate(work.id, { sourceKey: "done", kind: "completed", commandSeq: command.seq, summary: "done", details: {} });
		t.hub.setMainWaits("main", 1);
		await turns();
		void t.hub.notifyWorkUpdates("main");
		t.hub.setMainWaits("main", 0);
		const waits = t.hub.mainWaits.get("main");
		let reads = 0;
		const works = waits.works;
		Object.defineProperty(waits, "works", { get() { reads++; return works; }, set() {} });
		const sending = waits.sending;
		for (let round = 0; round < 400 && opens < STOP_AT && (refused || round < 20); round++) await turns(5);
		console.log("LOOP2_CHECK refused=" + refused + " opens=" + opens + " sendingAtStart=" + sending + " rounds=" + reads + " stillSending=" + waits.sending);
	});
}, 20_000);
