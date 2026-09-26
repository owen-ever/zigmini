import { expect, test } from "bun:test";
// @ts-expect-error plain browser module without type declarations
import { encodeWav, isCancelWord, isTripleHey, matchWake } from "../../web/wake.js";

test("isTripleHey accepts three or more heys and nothing else", () => {
	for (const t of ["헤이 헤이 헤이", "헤이헤이헤이.", "헤이, 헤이, 헤이!", "Hey hey hey", "헤이 해이 헤이 헤이"]) expect(isTripleHey(t)).toBe(true);
	for (const t of ["헤이 헤이", "헤이 지그", "헤이 헤이 헤이 지그", "오늘 헤이 헤이 헤이"]) expect(isTripleHey(t)).toBe(false);
});

test("isCancelWord only matches a bare cancel word", () => {
	expect(isCancelWord("취소.")).toBe(true);
	expect(isCancelWord("그만!")).toBe(true);
	expect(isCancelWord("취소하고 다시 해줘")).toBe(false);
});

test("matchWake accepts whisper spellings of the wake word and returns the rest as the command", () => {
	expect(matchWake("헤이 지그, 오늘 일정 알려줘.")).toEqual({ command: "오늘 일정 알려줘." });
	expect(matchWake("헤이지그")).toEqual({ command: "" });
	expect(matchWake("Hey, Zig. 날씨 어때?")).toEqual({ command: "날씨 어때?" });
	expect(matchWake("음, 에이 지그 불 꺼줘")).toEqual({ command: "불 꺼줘" });
	expect(matchWake("해의 지급, 오늘 일정 알려줘.")).toEqual({ command: "오늘 일정 알려줘." });
});

test("matchWake ignores speech without the wake word or with it late in the sentence", () => {
	expect(matchWake("오늘 날씨 어때?")).toBeNull();
	expect(matchWake("시청해 주셔서 감사합니다.")).toBeNull();
	expect(matchWake("아까 회의에서 누가 헤이 지그라고 했잖아")).toBeNull();
});

test("encodeWav writes a 16-bit mono PCM header and clamps samples", async () => {
	const blob = encodeWav(new Float32Array([0, 1, -1, 2]), 16000);
	const view = new DataView(await blob.arrayBuffer());
	expect(blob.type).toBe("audio/wav");
	expect(view.byteLength).toBe(44 + 8);
	expect(view.getUint32(24, true)).toBe(16000);
	expect(view.getUint16(34, true)).toBe(16);
	expect(view.getUint32(40, true)).toBe(8);
	expect([0, 1, 2, 3].map((i) => view.getInt16(44 + i * 2, true))).toEqual([0, 32767, -32768, 32767]);
});
