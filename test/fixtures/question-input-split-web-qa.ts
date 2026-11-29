/**
 * Work f94a15dd: display QA of the question card's input split (a picked choice turns off the typed answer, a typed answer
 * turns off the choices). Starts the existing isolated inbox server (temp home, own ports, the engine named by ZGW_OMO_BIN)
 * and inserts synthetic native question frames on its owning RPC proxy, so the web shows real chat cards and inbox items.
 * Display only: no model is called and no answer reaches an engine.
 *
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
 *     SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 ZGW_OMO_BIN=<test engine> bun test/fixtures/question-input-split-web-qa.ts <stop-file>
 *
 * Prints `QIS_READY {"webUrl":...}` when the cards exist, stops when <stop-file> appears (or SIGINT/SIGTERM, or after 30
 * minutes) and prints `QIS_CLEANED` after the gateway, the engine and the temp home are gone.
 */
import { existsSync } from "node:fs";
import { startInboxServer } from "./inbox-server.ts";

export const QUESTION_FRAMES = [
	{
		type: "extension_ui_request", id: "qis-two", method: "question", waitForAnswer: true,
		questions: [
			{
				id: "pick", header: "배포", multiSelect: false, question: "언제 배포할까요?",
				options: [{ label: "지금", description: "바로 배포합니다." }, { label: "내일", description: "내일 아침에 배포합니다." }],
			},
			{
				id: "many", header: "대상", multiSelect: true, question: "어디에 알릴까요? (여러 개 고르기)",
				options: [{ label: "웹" }, { label: "앱" }, { label: "메일" }],
			},
		],
	},
	{
		type: "extension_ui_request", id: "qis-text-only", method: "question", waitForAnswer: true,
		questions: [{ id: "free", header: "이름", multiSelect: false, question: "새 작업 이름을 적어 주세요.", options: [] }],
	},
] as const;

if (import.meta.main) {
	const stopFile = process.argv[2];
	if (!stopFile) throw new Error("usage: bun test/fixtures/question-input-split-web-qa.ts <stop-file>");
	if (!process.env.ZGW_OMO_BIN) throw new Error("test_engine_required");
	const server = await startInboxServer({ omoBin: process.env.ZGW_OMO_BIN });
	let stopping = false;
	const stopped = Promise.withResolvers<void>();
	const shutdown = () => {
		if (stopping) return;
		stopping = true;
		clearInterval(watch);
		clearTimeout(deadline);
		void server.stop().then(() => { console.log("QIS_CLEANED"); stopped.resolve(); }, stopped.reject);
	};
	const watch = setInterval(() => { if (existsSync(stopFile)) shutdown(); }, 500);
	const deadline = setTimeout(shutdown, 30 * 60_000);
	process.once("SIGINT", shutdown);
	process.once("SIGTERM", shutdown);
	try {
		for (const frame of QUESTION_FRAMES) server.injectRpc(frame);
		const ids: string[] = QUESTION_FRAMES.map((frame) => frame.id);
		const until = Date.now() + 30_000;
		let found: string[] = [];
		while (Date.now() < until) {
			const body = await fetch(`${server.webUrl}/api/decisions?limit=200`).then((res) => res.json()) as { decisions?: { sourceRequestId?: string }[] };
			found = (body.decisions ?? []).flatMap((d) => (d.sourceRequestId && ids.includes(d.sourceRequestId) ? [d.sourceRequestId] : []));
			if (found.length === ids.length) break;
			await Bun.sleep(250);
		}
		if (found.length !== ids.length) throw new Error(`qis_cards_missing:${ids.filter((id) => !found.includes(id)).join(",")}`);
		console.log(`QIS_READY ${JSON.stringify({ webUrl: server.webUrl, cards: found })}`);
	} catch (error) {
		console.log(`QIS_ERROR ${error instanceof Error ? error.message : String(error)}`);
		shutdown();
	}
	await stopped.promise;
}
