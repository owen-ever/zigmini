import { Store } from "../../src/store.ts";
import { startInboxServer } from "./inbox-server.ts";

// Real gateway and shipped web client; seeded display data only, no real model request.
export const startScrollNavServer = () => startInboxServer({
	modelFixture: new URL("./turn-stats-model.ts", import.meta.url).pathname,
	prepare(_harness, dataDir) {
		const store = new Store(dataDir);
		try {
			for (let i = 0; i < 24; i++) {
				store.appendEvent("main", "message.user", { text: `스크롤 확인 ${i + 1}`, trust: "owner" });
				store.appendEvent("main", "message.final", {
					itemId: `scroll-fixture-${i}`,
					text: "긴 대화의 일반 답변입니다. 오른쪽 끝에 있는 글자까지 이동 버튼에 가리지 않고 읽을 수 있어야 합니다.",
				});
			}
			store.appendEvent("main", "notice", {
				message: "대화 내용을 요약하고 있습니다. 완료될 때까지 기다려 주세요.",
			});
			store.appendEvent("main", "error", {
				message: "대화 요약에 실패했습니다. 이전 내용은 유지했습니다. 요약 요청 시간이 초과됐습니다. 원인을 해결한 뒤 다시 진행해 주세요.",
			});
		} finally {
			store.close();
		}
	},
});

if (import.meta.main) {
	const server = await startScrollNavServer();
	console.log(`SCROLL_QA_READY ${JSON.stringify({ webUrl: server.webUrl })}`);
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
		console.log("SCROLL_QA_CLEANED");
	} finally {
		clearTimeout(deadline);
	}
}
