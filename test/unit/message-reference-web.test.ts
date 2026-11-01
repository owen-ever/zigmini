import { expect, test } from "bun:test";
import { setLanguage } from "../../web/i18n.js";
import { parseOptionCommand } from "../../web/commands.js";
import {
	addReference, clearReferences, createReferences, inputData, MAX_IMAGES, MAX_REFERENCES, NOTICES, plannedImages, planSend, referenceLabel,
	referenceSeqs, referenceSource, referenceTitle, removeReference, sentReferences,
} from "../../web/reference.js";
import type { ReferenceSource } from "../../web/reference.js";

setLanguage("ko");

const user = (seq: number, text: string, images: string[] = []) => ({ type: "message.user", seq, conv: "main", data: { text, images } });
const final = (seq: number, text: string) => ({ type: "message.final", seq, conv: "main", data: { itemId: `i${seq}`, text } });
const source = (seq: number, text = `메시지 ${seq}`, images: string[] = []): ReferenceSource => ({ seq, role: "user", text, images });
const parse = (text: string): unknown => parseOptionCommand(text);

test("only stored user messages and finished replies with content are sources, identified by their seq", () => {
	expect(referenceSource(user(7, "질문입니다"))).toEqual({ seq: 7, role: "user", text: "질문입니다", images: [] });
	expect(referenceSource(user(8, "", ["a.jpg", "b.jpg"]))).toEqual({ seq: 8, role: "user", text: "", images: ["a.jpg", "b.jpg"] });
	expect(referenceSource(user(9, "   "))).toBeNull();
	expect(referenceSource(final(10, "답변입니다"))).toEqual({ seq: 10, role: "assistant", text: "답변입니다", images: [] });
	expect(referenceSource(final(11, ""))).toBeNull();
	expect(referenceSource(final(12, "\n\t"))).toBeNull();
	expect(referenceSource({ type: "message.user", conv: "main", data: { text: "seq 없음" } })).toBeNull();
	expect(referenceSource({ type: "message.user", seq: 1.5, conv: "main", data: { text: "소수 seq" } })).toBeNull();
	for (const type of ["message.delta", "thinking.final", "progress.update", "action.request", "action.resolved", "turn.started", "turn.completed"]) {
		expect(referenceSource({ type, seq: 13, conv: "main", data: { text: "내용", delta: "내용", itemId: "x" } })).toBeNull();
	}
	expect(referenceSource(null)).toBeNull();
	expect(referenceSource("message.user")).toBeNull();
});

test("a tag shows the image count and one collapsed line; its title keeps the whole text", () => {
	const ref = { text: "  첫 줄\n\n둘째   줄  ", images: [] };
	expect(referenceLabel(ref)).toBe("첫 줄 둘째 줄");
	expect(referenceTitle(ref)).toBe("첫 줄\n\n둘째   줄");
	const three = ["a.jpg", "b.jpg", "c.jpg"];
	expect(referenceLabel({ text: "", images: three })).toBe("[이미지 3장]");
	expect(referenceTitle({ text: "", images: three })).toBe("[이미지 3장]");
	expect(referenceLabel({ text: "사진 봐줘", images: ["a.jpg"] })).toBe("[이미지 1장] 사진 봐줘");
	expect(referenceTitle({ text: "사진 봐줘", images: ["a.jpg"] })).toBe("[이미지 1장]\n사진 봐줘");
});

test("the same message is tagged once, a fifth is refused, and each refusal leaves a notice the next change clears", () => {
	const refs = createReferences();
	for (let seq = 1; seq <= MAX_REFERENCES; seq++) expect(addReference(refs, "main", source(seq))).toBe("added");
	expect(referenceSeqs(refs)).toEqual([1, 2, 3, 4]);
	expect(refs.notice).toBe("");
	expect(addReference(refs, "main", source(2))).toBe("duplicate");
	expect(refs.notice).toBe(NOTICES.duplicate);
	expect(addReference(refs, "main", source(5))).toBe("full");
	expect(refs.notice).toBe(NOTICES.full);
	expect(referenceSeqs(refs)).toEqual([1, 2, 3, 4]);
	expect(removeReference(refs, 3)).toBe(true);
	expect(refs.notice).toBe("");
	expect(removeReference(refs, 3)).toBe(false);
	expect(addReference(refs, "main", source(5))).toBe("added");
	expect(referenceSeqs(refs)).toEqual([1, 2, 4, 5]);
	expect(refs.items[3]).toEqual(source(5));
});

test("tags belong to one conversation: opening another clears them and never carries them over", () => {
	const refs = createReferences();
	addReference(refs, "main", source(1));
	addReference(refs, "main", source(2));
	expect(refs.conv).toBe("main");
	clearReferences(refs);
	expect(refs).toEqual({ conv: null, items: [], locked: false, notice: "" });
	addReference(refs, "main", source(1));
	expect(addReference(refs, "work-2", source(1))).toBe("added");
	expect(refs.conv).toBe("work-2");
	expect(referenceSeqs(refs)).toEqual([1]);
});

test("while an image upload holds the tags nothing is added or removed, and the notice says why", () => {
	const refs = createReferences();
	addReference(refs, "main", source(1));
	refs.locked = true;
	expect(addReference(refs, "main", source(2))).toBe("locked");
	expect(refs.notice).toBe(NOTICES.locked);
	expect(removeReference(refs, 1)).toBe(false);
	expect(referenceSeqs(refs)).toEqual([1]);
	clearReferences(refs);
	expect(referenceSeqs(refs)).toEqual([]);
	refs.locked = false;
	expect(addReference(refs, "main", source(2))).toBe("added");
	expect(removeReference(refs, 2)).toBe(true);
});

test("without tags a send is unchanged: nothing for an empty draft, a local web command, or the typed text alone", () => {
	const refs = createReferences();
	expect(planSend("", refs, parse)).toEqual({ kind: "none" });
	expect(planSend("  \n ", refs, parse)).toEqual({ kind: "none" });
	expect(planSend("/tts on", refs, parse)).toEqual({ kind: "command", command: { kind: "set", option: "tts", value: true } });
	expect(planSend("/옵션", refs, parse)).toEqual({ kind: "command", command: { kind: "status" } });
	const plan = planSend("  안녕 지그  ", refs, parse);
	expect(plan).toEqual({ kind: "send", data: { text: "안녕 지그" } });
	expect(plan.kind === "send" && "references" in plan.data).toBe(false);
});

test("with tags the seqs ride along, a web command goes out as text, and a send with only tags is allowed", () => {
	const refs = createReferences();
	addReference(refs, "main", source(40));
	addReference(refs, "main", { seq: 42, role: "assistant", text: "답변", images: [] });
	expect(planSend("이 둘을 비교해줘", refs, parse)).toEqual({ kind: "send", data: { text: "이 둘을 비교해줘", references: [40, 42] } });
	expect(planSend("/tts on", refs, parse)).toEqual({ kind: "send", data: { text: "/tts on", references: [40, 42] } });
	expect(planSend("", refs, parse)).toEqual({ kind: "send", data: { text: "", references: [40, 42] } });
	const seqs = referenceSeqs(refs);
	seqs.push(99);
	expect(referenceSeqs(refs)).toEqual([40, 42]);
});

test("new attachments upload first, and a send whose referenced images plus attachments exceed the gateway's four is refused", () => {
	const refs = createReferences();
	expect(planSend("사진", refs, parse, 2)).toEqual({ kind: "upload", text: "사진", references: [] });
	expect(planSend("", refs, parse, MAX_IMAGES)).toEqual({ kind: "upload", text: "", references: [] });
	addReference(refs, "main", source(1, "사진 두 장", ["a.jpg", "b.jpg"]));
	addReference(refs, "main", source(2, "같은 사진 또", ["b.jpg", "c.jpg"]));
	expect(plannedImages(refs, 0)).toBe(3);
	expect(plannedImages(refs, 1)).toBe(4);
	expect(planSend("비교", refs, parse, 1)).toEqual({ kind: "upload", text: "비교", references: [1, 2] });
	expect(planSend("비교", refs, parse, 2)).toEqual({ kind: "blocked", notice: NOTICES.images });
	expect(planSend("비교", refs, parse)).toEqual({ kind: "send", data: { text: "비교", references: [1, 2] } });
	addReference(refs, "main", source(3, "두 장 더", ["d.jpg", "e.jpg"]));
	expect(planSend("비교", refs, parse)).toEqual({ kind: "blocked", notice: NOTICES.images });
	expect(planSend("", refs, parse)).toEqual({ kind: "blocked", notice: NOTICES.images });
	expect(referenceSeqs(refs)).toEqual([1, 2, 3]);
	expect(refs.notice).toBe("");
});

test("input.text data carries images and references only when there are any, after the typed text", () => {
	expect(inputData("글")).toEqual({ text: "글" });
	expect(inputData("글", { images: [], references: [] })).toEqual({ text: "글" });
	expect(inputData("글", { images: ["a.jpg"], references: [3] })).toEqual({ text: "글", images: ["a.jpg"], references: [3] });
	expect(inputData("", { images: ["a.jpg"] })).toEqual({ text: "", images: ["a.jpg"] });
	expect(inputData("", { references: [3, 4] })).toEqual({ text: "", references: [3, 4] });
});

test("a sent message keeps the gateway's snapshots as quotes and drops anything else", () => {
	const data = {
		text: "비교해줘",
		references: [
			{ seq: 40, role: "user", text: "첫 질문", images: ["a.jpg"] },
			{ seq: 42, role: "assistant", text: "답변" },
			{ seq: "43", role: "user", text: "문자열 seq" },
			{ seq: 44, role: "system", text: "다른 역할" },
			{ seq: 45, role: "user" },
			null,
			"텍스트",
		],
	};
	expect(sentReferences(data)).toEqual([
		{ seq: 40, role: "user", text: "첫 질문", images: ["a.jpg"] },
		{ seq: 42, role: "assistant", text: "답변", images: [] },
	]);
	expect(sentReferences({ references: [{ seq: 1, role: "user", text: "섮인 이미지", images: ["a.jpg", 7, null] }] })[0]?.images).toEqual(["a.jpg"]);
	expect(sentReferences({ text: "참조 없음" })).toEqual([]);
	expect(sentReferences({ text: "모양 틀림", references: "40" })).toEqual([]);
	expect(sentReferences(undefined)).toEqual([]);
});
