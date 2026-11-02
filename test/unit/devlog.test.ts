import { expect, test } from "bun:test";
import { setLanguage } from "../../web/i18n.js";
// @ts-expect-error plain browser module without type declarations
import { chatTurnEndLine, describeEvent } from "../../web/devlog.js";

setLanguage("ko");

test("a normal main turn end shows only in the event log; an abnormal end stays in the chat", () => {
	expect(describeEvent("in", { type: "turn.completed", data: { status: "completed" } })).toMatchObject({ cat: "turn", type: "turn.completed" });
	expect(describeEvent("in", { type: "turn.completed", data: { status: "completed" } }).text).toContain("completed");
	expect(chatTurnEndLine({ status: "completed" })).toBeNull();
	expect(chatTurnEndLine({ status: "interrupted" })).toContain("interrupted");
});

test("events get a category and a one-line summary", () => {
	expect(describeEvent("in", { type: "message.final", data: { text: "안녕\n하세요" } })).toEqual({ cat: "chat", type: "message.final", text: "안녕 하세요", mergeKey: null });
	expect(describeEvent("in", { type: "progress.update", data: { kind: "bash", status: "completed", summary: "ls" } }).text).toBe("bash completed · ls");
	expect(describeEvent("in", { type: "notice", data: { message: "x", level: "error" } }).cat).toBe("error");
	expect(describeEvent("out", { type: "input.text", data: { text: "보내기" } })).toMatchObject({ cat: "out", text: "보내기" });
	expect(describeEvent("in", { type: "wake.heard", data: { text: "헤이 지그", armed: true } }).text).toBe('"헤이 지그" · 말씀하세요 상태');
});

test("streaming deltas share a merge key per item; long text is clipped", () => {
	expect(describeEvent("in", { type: "message.delta", data: { itemId: "m1", delta: "a" } }).mergeKey).toBe("message.delta:m1");
	expect(describeEvent("in", { type: "message.final", data: { text: "가".repeat(200) } }).text).toHaveLength(91);
});
