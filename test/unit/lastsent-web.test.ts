import { beforeEach, expect, test } from "bun:test";
import { setLanguage } from "../../web/i18n.js";
import { decisionCommand, lastSentLabel, lastSentTooltip, nextLastSent } from "../../web/lastsent.js";

beforeEach(() => setLanguage("ko"));

const user = (seq: number | undefined, text: string, images = 0) => ({ seq, data: { text, images: Array.from({ length: images }, () => ({})) } });

test("a newer message replaces the strip and an older history page does not", () => {
	const a = nextLastSent(null, user(10, "첫 메시지"));
	const b = nextLastSent(a, user(20, "둘째"));
	expect(b.text).toBe("둘째");
	expect(nextLastSent(b, user(5, "더 오래된 것"))).toBe(b);
	expect(nextLastSent(b, user(undefined, "seq 없는 실시간")).text).toBe("seq 없는 실시간");
});

test("the label is one line and the tooltip keeps the full text", () => {
	const rec = nextLastSent(null, user(1, "  첫 줄\n\n둘째   줄 "));
	expect(lastSentLabel(rec)).toBe("첫 줄 둘째 줄");
	expect(lastSentTooltip(rec)).toBe("첫 줄\n\n둘째   줄");
	expect(lastSentLabel(null)).toBe("");
});

test("image-only and image-with-text messages name the image count", () => {
	expect(lastSentLabel(nextLastSent(null, user(1, "", 2)))).toBe("[이미지 2장]");
	expect(lastSentLabel(nextLastSent(null, user(1, "이거 봐", 1)))).toBe("[이미지 1장] 이거 봐");
	expect(lastSentLabel(nextLastSent(null, user(1, "   ")))).toBe("");
});

// Bug 91: '상태 확인', an inbox answer or a delete sent ZGW_DECISION_COMMAND to main as a user message the chat showed.
test("a confirmation-inbox command to main is not a user chat message and never replaces the strip", () => {
	const command = (operation: string) => ({ type: "message.user", seq: 30, data: {
		text: `ZGW_DECISION_COMMAND {"decision_operation":"${operation}"}`, src: { channel: "web", adapter: "decision-inbox" },
		trust: "owner", decision_id: "d1", decision_operation: operation,
	} });
	for (const operation of ["recheck", "answer", "cancel"]) expect(decisionCommand(command(operation))).toBe(true);
	expect(decisionCommand({ type: "message.user", seq: 31, data: { text: "ZGW_DECISION_COMMAND 을 직접 씁다" } })).toBe(false);
	expect(decisionCommand({ type: "message.final", data: { decision_operation: "recheck" } })).toBe(false);
	expect(decisionCommand({ type: "message.user", data: null })).toBe(false);
	const rec = nextLastSent(null, user(20, "진짜 메시지"));
	expect(nextLastSent(rec, command("recheck"))).toBe(rec);
	expect(nextLastSent(null, command("recheck"))).toBeNull();
});

test("reference-only messages keep a nonempty last-message label with the selected count", () => {
	const rec = nextLastSent(null, { seq: 2, data: { text: "", references: [{ seq: 1 }, { seq: 3 }] } });
	expect(rec.references).toBe(2);
	expect(rec.text).toBe("");
	expect(lastSentLabel(rec)).toBe("[참조 2개]");
	expect(lastSentTooltip(rec)).toBe(lastSentLabel(rec));
});
