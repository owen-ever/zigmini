import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { DISMISSED_REASONS } from "../../src/decisions.ts";
import { HUB_TEXT } from "../../src/hub.ts";
import { ROTATION_HELD_MESSAGE } from "../../src/protocol.ts";
import { isTextOf, setServerLanguage, textIn } from "../../src/server-text.ts";
import { load as loadRig, withHub } from "./compaction-notices.guards.ts";
import { GUARDS, load } from "./hub-text.guards.ts";

const SRC = join(import.meta.dir, "../../src");

for (const guard of GUARDS) test(`hub text guard: ${guard.name}`, async () => guard.run(await load(SRC)));

afterEach(() => setServerLanguage(() => "en"));

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

test("every hub text has an English copy without Hangul and a Korean copy with the same placeholders", () => {
	for (const [key, text] of Object.entries(HUB_TEXT)) {
		expect(text.en.trim(), key).not.toBe("");
		expect(text.ko.trim(), key).not.toBe("");
		expect(/[가-힣]/.test(text.en), key).toBe(false);
		expect(placeholders(text.en), key).toEqual(placeholders(text.ko));
	}
});

test("the held-rotation message keeps its Korean copy and is recognized in both languages", () => {
	expect(ROTATION_HELD_MESSAGE.ko).toBe("진행 중이거나 확인되지 않은 작업이 있어 같은 세션을 유지합니다.");
	expect(isTextOf(textIn("en", ROTATION_HELD_MESSAGE), ROTATION_HELD_MESSAGE)).toBe(true);
	expect(isTextOf(textIn("ko", ROTATION_HELD_MESSAGE), ROTATION_HELD_MESSAGE)).toBe(true);
	expect(isTextOf("Error: turn_running", ROTATION_HELD_MESSAGE)).toBe(false);
});

test("inbox deletion reasons have both copies and keep the Korean text", () => {
	expect(textIn("ko", DISMISSED_REASONS.user_cancelled!)).toBe("확인함에서 삭제해 질문을 취소했습니다");
	expect(textIn("ko", DISMISSED_REASONS.user_dismissed!)).toBe("확인함에서 삭제했습니다");
	expect(textIn("en", DISMISSED_REASONS.user_cancelled!)).toBe("Deleted from the inbox, so the question was cancelled");
	expect(textIn("en", DISMISSED_REASONS.user_dismissed!)).toBe("Deleted from the inbox");
});

test("a permission dialog title and its cancel reason follow the UI language", async () => {
	await withHub(await loadRig(SRC), async ({ hub, events }) => {
		const ask = (id: string) => hub.onEvent({ type: "extension_ui_request", sessionId: "rpc-compact", id, method: "select",
			title: "Permission required: write a.txt", options: ["Allow once", "Deny"] });
		setServerLanguage(() => "ko");
		ask("ui-ko");
		hub.onEvent({ type: "agent_settled", sessionId: "rpc-compact" });
		setServerLanguage(() => "en");
		ask("ui-en");
		hub.onEvent({ type: "agent_settled", sessionId: "rpc-compact" });
		const titles = events.filter((event) => event.type === "action.request").map((event) => (event.data as { title?: string }).title);
		expect(titles).toEqual(["권한 요청: write a.txt", "Permission request: write a.txt"]);
		const reasons = events.filter((event) => event.type === "action.resolved")
			.map((event) => (event.data as { answer?: { reason?: string } }).answer?.reason);
		expect(reasons).toEqual(["작업이 끝났습니다.", "The task finished."]);
	});
});
