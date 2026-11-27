/**
 * Improvement 349 (work 5e0ea718), work 3b1ff69b: display QA of the work card models. Starts the existing isolated inbox
 * server (temp home, own ports, the engine named by ZGW_OMO_BIN, the fake model of test/fixtures/work-child-model.ts) with
 * four works in the board's slots: a finished work whose session ended on another thinking level than it was assigned, a
 * finished work with one model, an old work without a record, and a work the gateway starts, whose first turn starts one
 * background sub-task on the second fake model. That sub-task holds, so its model stays on the card. No paid model is called.
 *
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
 *     SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 ZGW_OMO_BIN=<test engine> bun test/fixtures/work-model-web-qa.ts <stop-file>
 *
 * Prints `WMQ_READY {"webUrl":...,"works":{...}}` once the running work has its engine row, stops when <stop-file> appears
 * (or SIGINT/SIGTERM, or after 30 minutes) and prints `WMQ_CLEANED` after the gateway, the engine and the temp home are gone.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Store } from "../../src/store.ts";
import type { DecisionUpdatedData } from "../../src/protocol.ts";
import type { WorkStatusData } from "../../src/work-status.ts";
import { FAKE_PROVIDER, SECOND_FAKE_MODEL } from "../contract/harness.ts";
import { startInboxServer } from "./inbox-server.ts";

if (import.meta.main) {
	const stopFile = process.argv[2];
	if (!stopFile) throw new Error("usage: bun test/fixtures/work-model-web-qa.ts <stop-file>");
	if (!process.env.ZGW_OMO_BIN) throw new Error("test_engine_required");
	const works: Record<string, string> = {};
	const server = await startInboxServer({
		omoBin: process.env.ZGW_OMO_BIN,
		modelFixture: join(import.meta.dir, "work-child-model.ts"),
		omoConfig: { categories: { quick: { model: `${FAKE_PROVIDER}/${SECOND_FAKE_MODEL}` } } },
		prepare: (harness, dataDir) => {
			const store = new Store(dataDir);
			try {
				const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
				const make = (key: string, title: string, done: boolean) => {
					const { work, command } = store.createWork({ ownerConv: "main", title, goal: "work model QA", cwd: harness.workDir,
						sessionPath: join(harness.sessionDir, `wmq-${key}.jsonl`), requestKey: `wmq-${key}`, sourceSessionPath: join(dataDir, "seed-main.jsonl"),
						thinkingLevel: "high", payload: { instructions: done ? "QA fixture" : "WCM_SETUP start the child task." } });
					if (done) store.setWorkCommandDelivery(command.id, "accepted");
					if (done) store.recordWorkUpdate(work.id, { sourceKey: `wmq-${key}-done`, kind: "completed", commandSeq: command.seq, summary: "done", details: {} });
					works[key] = work.id;
					return work.id;
				};
				const fallback = make("fallback", "대체 모델을 거친 작업", true);
				store.recordWorkModel(fallback, { provider: "anthropic", modelId: "claude-opus-5-5", thinkingLevel: "high", reason: "start", at: at(50) });
				store.recordWorkModel(fallback, { provider: "openai", modelId: "gpt-6.2-astra", thinkingLevel: "high", reason: "fallback", at: at(35) });
				store.recordWorkModel(fallback, { provider: "anthropic", modelId: "claude-opus-5-5", thinkingLevel: "high", reason: "fallback_revert", at: at(20) });
				store.recordWorkModel(fallback, { provider: "anthropic", modelId: "claude-opus-5-5", thinkingLevel: "medium", reason: "changed", at: at(10) });
				const single = make("single", "Astra로 맡긴 작업", true);
				store.recordWorkModel(single, { provider: "openai", modelId: "gpt-6.2-astra", thinkingLevel: "xhigh", reason: "start", at: at(30) });
				make("old", "기록 전에 시작한 작업", true);
				make("live", "지금 진행 중인 작업", false);
				store.setSetting("workStatus.slots", JSON.stringify({ slots: [works.live, works.fallback, works.single, works.old, null, null], queue: [] }));
			} finally {
				store.close();
			}
		},
	});
	let stopping = false;
	// The read-only preset asks before the live work's task call; a paired device allows it once, as the operator would.
	const device = await server.pair();
	const socket = await device.connect();
	const allowed = new Set<string>();
	void (async () => {
		let from = 0;
		while (!stopping) {
			const event = await socket.wait((e) => {
				const decision = e.type === "decision.updated" ? (e.data as DecisionUpdatedData).decision : undefined;
				return decision !== undefined && decision.permission && decision.status === "pending" && !allowed.has(decision.id);
			}, from, 120_000).catch(() => null);
			if (event === null) return;
			const decision = (event.data as DecisionUpdatedData).decision;
			allowed.add(decision.id);
			from = socket.events.indexOf(event) + 1;
			await device.request(`/api/decisions/${decision.id}/answer`, { method: "POST", headers: { "content-type": "application/json" },
				body: JSON.stringify({ expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "Allow once" } }) });
		}
	})();
	const stopped = Promise.withResolvers<void>();
	const shutdown = () => {
		if (stopping) return;
		stopping = true;
		clearInterval(watch);
		clearTimeout(deadline);
		socket.close();
		void server.stop().then(() => { console.log("WMQ_CLEANED"); stopped.resolve(); }, stopped.reject);
	};
	const watch = setInterval(() => { if (existsSync(stopFile)) shutdown(); }, 500);
	const deadline = setTimeout(shutdown, 30 * 60_000);
	process.once("SIGINT", shutdown);
	process.once("SIGTERM", shutdown);
	try {
		const until = Date.now() + 60_000;
		let ready = false;
		while (Date.now() < until && !ready) {
			const body = await fetch(`${server.webUrl}/api/work-status`).then((res) => res.json()) as WorkStatusData;
			const live = body.slots.find((slot) => slot?.id === works.live);
			ready = live?.model !== undefined && (live.childModels?.length ?? 0) > 0;
			if (!ready) await Bun.sleep(500);
		}
		if (!ready) throw new Error("live_work_sub_task_model_not_shown");
		console.log(`WMQ_READY ${JSON.stringify({ webUrl: server.webUrl, works })}`);
	} catch (error) {
		console.error(`WMQ_FAILED ${error instanceof Error ? error.message : String(error)}`);
		shutdown();
	}
	await stopped.promise;
}
