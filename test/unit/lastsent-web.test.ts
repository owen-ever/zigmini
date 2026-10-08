import { expect, test } from "bun:test";
import { lastSentLabel, lastSentTooltip, nextLastSent } from "../../web/lastsent.js";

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

test("reference-only messages keep a nonempty last-message label with the selected count", () => {
	const rec = nextLastSent(null, { seq: 2, data: { text: "", references: [{ seq: 1 }, { seq: 3 }] } });
	expect(rec.references).toBe(2);
	expect(rec.text).toBe("");
	expect(lastSentLabel(rec)).toBe("[참조 2개]");
	expect(lastSentTooltip(rec)).toBe(lastSentLabel(rec));
});
