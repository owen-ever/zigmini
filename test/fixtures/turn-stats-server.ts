import { Store } from "../../src/store.ts";
import { startInboxServer } from "./inbox-server.ts";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

/** Seeded display QA only; the separate contract proves measured native transport. */
export async function startTurnStatsServer() {
	const server = await startInboxServer({
		modelFixture: new URL("./turn-stats-model.ts", import.meta.url).pathname,
		prepare(_harness, dataDir) {
			const store = new Store(dataDir);
			try {
				store.appendEvent("main", "message.user", { text: "완료 답변의 통계를 확인해 주세요.", trust: "owner" });
				store.appendEvent("main", "message.final", { itemId: "qa-no-stats", text: "측정값이 없는 답변에는 통계 줄을 표시하지 않습니다." });
				for (const [id, text, stats] of [
					["qa-partial", "생성 구간이 짧으면 TPS를 생략합니다.", { modelDurationMs: 124, cacheHitPercent: 0 }],
					["qa-complete", "확인을 마쳤습니다. 이 통계는 답변 본문과 별도로 표시합니다.", { tokensPerSecond: 42.36, modelDurationMs: 2345, cacheHitPercent: 75.25 }],
				] as const) {
					store.appendEvent("main", "message.final", {
						itemId: id, text, engineTurn: { id, sessionId: "synthetic-native", messageTimestamp: 1234, messageIndex: 1 },
					});
					store.appendTurnStats("main", "synthetic-native", { version: 1, turnId: id, finalMessageTimestamp: 1234, finalMessageIndex: 1, stats });
				}
				store.appendEvent("main", "turn.completed", { status: "completed" });
			} finally {
				store.close();
			}
		},
	});
	writeFileSync(join(server.harness.home, "access.json"), JSON.stringify({ url: server.appUrl }));
	return server;
}

if (import.meta.main) {
	const server = await startTurnStatsServer();
	console.log(`TURN_STATS_QA_READY ${JSON.stringify({ webUrl: server.webUrl, appUrl: server.appUrl, gatewayPid: server.gatewayPid })}`);
	const stopped = Promise.withResolvers<void>();
	let stopping = false;
	const shutdown = () => {
		if (stopping) return;
		stopping = true;
		void server.stop().then(stopped.resolve, stopped.reject);
	};
	process.once("SIGINT", shutdown);
	process.once("SIGTERM", shutdown);
	const deadline = setTimeout(shutdown, 30 * 60_000);
	try {
		await stopped.promise;
	} finally {
		clearTimeout(deadline);
	}
}
