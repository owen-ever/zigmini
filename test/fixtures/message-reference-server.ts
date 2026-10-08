import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Store } from "../../src/store.ts";
import { startInboxServer } from "./inbox-server.ts";

/** Real gateway, test-owned DB and native OMO with the repository's fake provider. */
export async function startMessageReferenceServer() {
	const sources: Record<string, number> = {};
	const server = await startInboxServer({
		prepare(_harness, dataDir) {
			const media = join(dataDir, "..", "media");
			mkdirSync(media, { recursive: true });
			writeFileSync(join(media, "reference.png"), Buffer.from(
				"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3ioAAAAASUVORK5CYII=", "base64"));
			const store = new Store(dataDir);
			try {
				store.createConversation("reference-other", "다른 대화");
				sources.user = store.appendEvent("main", "message.user", {
					text: "다음 주 배포는 로그인 화면부터 확인해 주세요.", trust: "owner",
				}).seq;
				sources.answer = store.appendEvent("main", "message.final", {
					itemId: "reference-answer",
					text: "로그인 화면을 확인한 뒤 오류 안내와 연결 복구를 검사하겠습니다.\n\n| 대상 | 확인 항목 |\n| --- | --- |\n| 웹 | 좁은 화면과 긴 메시지 |\n| 앱 | 스와이프와 글 선택 |",
				}).seq;
				sources.long = store.appendEvent("main", "message.final", {
					itemId: "reference-long", text: "이전에 합의한 긴 대화 내용을 다시 확인할 수 있어야 합니다. ".repeat(12),
				}).seq;
				sources.image = store.appendEvent("main", "message.user", { text: "", images: ["reference.png"], trust: "owner" }).seq;
				sources.fifth = store.appendEvent("main", "message.final", { itemId: "reference-fifth", text: "다섯 번째 참조 후보입니다." }).seq;
				sources.other = store.appendEvent("reference-other", "message.final", { itemId: "other-answer", text: "다른 대화의 본문" }).seq;
			} finally { store.close(); }
		},
	});
	return { server, sources };
}
