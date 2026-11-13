/**
 * Work 782dd8c5: display QA of question cards drawn as Markdown. Starts the existing isolated inbox server (temp home, own
 * ports, the engine named by ZGW_OMO_BIN) and inserts synthetic native question/dialog frames on its owning RPC proxy, so the
 * web shows real chat cards and inbox items. Display only: no model is called and no answer reaches an engine.
 *
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
 *     SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 ZGW_OMO_BIN=<test engine> bun test/fixtures/question-card-markdown-web-qa.ts <stop-file>
 *
 * Prints `QCM_READY {"webUrl":...}` when the cards exist, stops when <stop-file> appears (or SIGINT/SIGTERM, or after 30
 * minutes) and prints `QCM_CLEANED` after the gateway, the engine and the temp home are gone.
 */
import { existsSync } from "node:fs";
import { startInboxServer } from "./inbox-server.ts";

const XSS = "<img src=x onerror=\"window.__qcmXss=1\"> <script>window.__qcmXss2=1</script>";

export const QUESTION_FRAMES = [
	{
		type: "extension_ui_request", id: "qcm-markdown", method: "question", waitForAnswer: true,
		questions: [
			{
				id: "scope", header: "범위", multiSelect: true,
				question: "어디까지 바꿀까요?\n\n- **문서**: `docs/manual.md`\n- **코드**: 웹과 앱\n\n| 화면 | 렌더러 | 상태 |\n| --- | --- | --- |\n| 웹 질문 카드 | `renderMarkdown()` | 바꿈 |\n| 앱 질문 카드 | `AnswerMarkdown()` | 바꿈 |\n| 시스템 알림 | 없음 | 그대로 |",
				options: [
					{ label: "전체", description: "**모든** 화면을 바꿉니다. `web/app.js`도 고칩니다." },
					{ label: "웹만", description: "- 확인함\n- 채팅 카드" },
				],
			},
			{
				id: "wide", header: "넓은 표", multiSelect: false,
				question: "넓은 표도 카드 안에서 옆으로 스크롤되나요?\n\n| 첫째 열 | 둘째 열 | 셋째 열 | 넷째 열 | 다섯째 열 | 여섯째 열 | 일곱째 열 | 여덟째 열 |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| 아주아주긴값하나 | 아주아주긴값둘 | 아주아주긴값셋 | 아주아주긴값넷 | 아주아주긴값다섯 | 아주아주긴값여섯 | 아주아주긴값일곱 | 아주아주긴값여덟 |",
				options: [
					{ label: "예", description: "| 열 A | 열 B | 열 C | 열 D | 열 E |\n| --- | --- | --- | --- | --- |\n| 긴값긴값긴값 | 긴값긴값긴값 | 긴값긴값긴값 | 긴값긴값긴값 | 긴값긴값긴값 |" },
					{ label: "아니요" },
				],
			},
		],
	},
	{
		type: "extension_ui_request", id: "qcm-security", method: "question", waitForAnswer: true,
		questions: [{ id: "xss", header: "보안", multiSelect: false, question: `HTML이 실행되면 안 됩니다: ${XSS}`, options: [{ label: "확인", description: `설명 안의 HTML ${XSS}` }] }],
	},
	{
		type: "extension_ui_request", id: "qcm-plain", method: "question", waitForAnswer: true,
		questions: [{ id: "plain", header: "일반", multiSelect: false, question: "일반 글만 든 질문입니다. 지금처럼 보여야 합니다.", options: [{ label: "좋아요", description: "그냥 설명입니다" }, { label: "싫어요" }] }],
	},
	{
		type: "extension_ui_request", id: "qcm-detail", method: "select",
		title: "배포 방법 확인\n**주의**: 아래 표를 확인하세요.\n\n| 단계 | 명령 |\n| --- | --- |\n| 시험 | `bun run test:all` |\n| 머지 | `git merge` |",
		options: ["진행", "보류"],
	},
] as const;

if (import.meta.main) {
	const stopFile = process.argv[2];
	if (!stopFile) throw new Error("usage: bun test/fixtures/question-card-markdown-web-qa.ts <stop-file>");
	if (!process.env.ZGW_OMO_BIN) throw new Error("test_engine_required");
	const server = await startInboxServer({ omoBin: process.env.ZGW_OMO_BIN });
	let stopping = false;
	const stopped = Promise.withResolvers<void>();
	const shutdown = () => {
		if (stopping) return;
		stopping = true;
		clearInterval(watch);
		clearTimeout(deadline);
		void server.stop().then(() => { console.log("QCM_CLEANED"); stopped.resolve(); }, stopped.reject);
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
		if (found.length !== ids.length) throw new Error(`qcm_cards_missing:${ids.filter((id) => !found.includes(id)).join(",")}`);
		console.log(`QCM_READY ${JSON.stringify({ webUrl: server.webUrl, cards: found })}`);
	} catch (error) {
		console.log(`QCM_ERROR ${error instanceof Error ? error.message : String(error)}`);
		shutdown();
	}
	await stopped.promise;
}
