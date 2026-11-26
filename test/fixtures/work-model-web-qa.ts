/**
 * Improvement 349 (work 5e0ea718): display and HTTP QA of the work model record. Starts the existing isolated inbox server
 * (temp home, own ports, the engine named by ZGW_OMO_BIN) with four works in the board's slots: a finished work that went
 * through a fallback and back, a finished work with one model, an old work without a record, and a running work whose
 * session the gateway opens at start, so its first row comes from the real test engine. No model is called.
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
import { startInboxServer } from "./inbox-server.ts";

if (import.meta.main) {
	const stopFile = process.argv[2];
	if (!stopFile) throw new Error("usage: bun test/fixtures/work-model-web-qa.ts <stop-file>");
	if (!process.env.ZGW_OMO_BIN) throw new Error("test_engine_required");
	const works: Record<string, string> = {};
	const server = await startInboxServer({
		omoBin: process.env.ZGW_OMO_BIN,
		prepare: (harness, dataDir) => {
			const store = new Store(dataDir);
			try {
				const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
				const make = (key: string, title: string, done: boolean) => {
					const { work, command } = store.createWork({ ownerConv: "main", title, goal: "work model QA", cwd: harness.workDir,
						sessionPath: join(harness.sessionDir, `wmq-${key}.jsonl`), requestKey: `wmq-${key}`, sourceSessionPath: join(dataDir, "seed-main.jsonl"),
						payload: { instructions: "QA fixture" } });
					store.setWorkCommandDelivery(command.id, "accepted");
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
	const stopped = Promise.withResolvers<void>();
	const shutdown = () => {
		if (stopping) return;
		stopping = true;
		clearInterval(watch);
		clearTimeout(deadline);
		void server.stop().then(() => { console.log("WMQ_CLEANED"); stopped.resolve(); }, stopped.reject);
	};
	const watch = setInterval(() => { if (existsSync(stopFile)) shutdown(); }, 500);
	const deadline = setTimeout(shutdown, 30 * 60_000);
	process.once("SIGINT", shutdown);
	process.once("SIGTERM", shutdown);
	try {
		const until = Date.now() + 60_000;
		let rows: unknown[] = [];
		while (Date.now() < until && rows.length === 0) {
			const body = await fetch(`${server.webUrl}/api/work-status/models?id=${works.live}`).then((res) => res.json()) as { models?: unknown[] };
			rows = body.models ?? [];
			if (rows.length === 0) await Bun.sleep(500);
		}
		if (rows.length === 0) throw new Error("live_work_model_not_recorded");
		console.log(`WMQ_READY ${JSON.stringify({ webUrl: server.webUrl, works })}`);
	} catch (error) {
		console.error(`WMQ_FAILED ${error instanceof Error ? error.message : String(error)}`);
		shutdown();
	}
	await stopped.promise;
}
