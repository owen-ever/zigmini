/**
 * Bug 624 (work 573cc52e): display QA of the work status board's clear rule. Starts the existing isolated inbox server
 * (temp home, own ports, the test engine, the fake model) with three ended works in the board's slots: one failed, one
 * completed and one cancelled, each ended by its own report through the gateway's store (the path of zgw_work_report).
 * No paid model is called.
 *
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun test/fixtures/failed-card-web-qa.ts <stop-file>
 *
 * Prints `FCQ_READY {"webUrl":...,"works":{...}}` once the three cards are in /api/work-status, stops when <stop-file>
 * appears (or SIGINT/SIGTERM, or after 30 minutes) and prints `FCQ_CLEANED` after the gateway, the engine and the temp home
 * are gone.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Store } from "../../src/store.ts";
import type { WorkStatusData } from "../../src/work-status.ts";
import { startInboxServer } from "./inbox-server.ts";

if (import.meta.main) {
	const stopFile = process.argv[2];
	if (!stopFile) throw new Error("usage: bun test/fixtures/failed-card-web-qa.ts <stop-file>");
	const works: Record<string, string> = {};
	const server = await startInboxServer({
		prepare: (harness, dataDir) => {
			const store = new Store(dataDir);
			try {
				const ended = (key: string, title: string, kind: "failed" | "completed" | "cancelled") => {
					const { work, command } = store.createWork({ ownerConv: "main", title, goal: "failed card QA", cwd: harness.workDir,
						sessionPath: join(harness.sessionDir, `fcq-${key}.jsonl`), requestKey: `fcq-${key}`, sourceSessionPath: join(dataDir, "seed-main.jsonl"),
						payload: { instructions: "QA fixture" } });
					store.setWorkCommandDelivery(command.id, "accepted");
					store.recordWorkUpdate(work.id, { sourceKey: `fcq-${key}-end`, kind, commandSeq: command.seq, summary: kind, details: {} });
					works[key] = work.id;
				};
				ended("failed", "Release build", "failed");
				ended("completed", "Docs translation", "completed");
				ended("cancelled", "STT latency check", "cancelled");
				store.setSetting("workStatus.slots", JSON.stringify({ slots: [works.failed, works.completed, works.cancelled, null, null, null], queue: [] }));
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
		void server.stop().then(() => { console.log("FCQ_CLEANED"); stopped.resolve(); }, stopped.reject);
	};
	const watch = setInterval(() => { if (existsSync(stopFile)) shutdown(); }, 500);
	const deadline = setTimeout(shutdown, 30 * 60_000);
	process.once("SIGINT", shutdown);
	process.once("SIGTERM", shutdown);
	try {
		const body = await fetch(`${server.webUrl}/api/work-status`).then((res) => res.json()) as WorkStatusData;
		const states = body.slots.slice(0, 3).map((slot) => slot?.state);
		if (states.join() !== "failed,completed,cancelled") throw new Error(`board_not_seeded:${states.join()}`);
		console.log(`FCQ_READY ${JSON.stringify({ webUrl: server.webUrl, works })}`);
	} catch (error) {
		console.error(`FCQ_FAILED ${error instanceof Error ? error.message : String(error)}`);
		shutdown();
	}
	await stopped.promise;
}
