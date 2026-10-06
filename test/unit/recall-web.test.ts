import { expect, test } from "bun:test";
import { createRecall, recallKey, resetRecall } from "../../web/recall.js";

const key = (k: string, mods: Partial<Record<"isComposing" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey", boolean>> = {}) => ({
	key: k, isComposing: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods,
});
const at = (value: string, caret = value.length, end = caret) => ({ value, selectionStart: caret, selectionEnd: end });
const sent = ["첫째", "둘째", "셋째"];

test("ArrowUp walks back through sent messages, ArrowDown returns and restores the draft", () => {
	const rec = createRecall();
	expect(recallKey(key("ArrowUp"), at("작성 중"), rec, sent)).toBe("셋째");
	expect(recallKey(key("ArrowUp"), at("셋째"), rec, sent)).toBe("둘째");
	expect(recallKey(key("ArrowUp"), at("둘째"), rec, sent)).toBe("첫째");
	expect(recallKey(key("ArrowUp"), at("첫째"), rec, sent)).toBeNull();
	expect(recallKey(key("ArrowDown"), at("첫째"), rec, sent)).toBe("둘째");
	expect(recallKey(key("ArrowDown"), at("둘째"), rec, sent)).toBe("셋째");
	expect(recallKey(key("ArrowDown"), at("셋째"), rec, sent)).toBe("작성 중");
	expect(recallKey(key("ArrowDown"), at("작성 중"), rec, sent)).toBeNull();
});

test("IME composition, modifiers, a selection and an empty history are left alone", () => {
	for (const mod of ["isComposing", "ctrlKey", "metaKey", "altKey", "shiftKey"] as const) {
		expect(recallKey(key("ArrowUp", { [mod]: true }), at(""), createRecall(), sent)).toBeNull();
	}
	expect(recallKey(key("ArrowUp"), at("abc", 0, 2), createRecall(), sent)).toBeNull();
	expect(recallKey(key("ArrowUp"), at(""), createRecall(), [])).toBeNull();
	expect(recallKey(key("ArrowDown"), at(""), createRecall(), sent)).toBeNull();
	expect(recallKey(key("Enter"), at(""), createRecall(), sent)).toBeNull();
});

test("multi-line text keeps normal caret movement between lines", () => {
	const rec = createRecall();
	expect(recallKey(key("ArrowUp"), at("한 줄\n두 줄"), rec, sent)).toBeNull();
	expect(recallKey(key("ArrowUp"), at("한 줄\n두 줄", 2), rec, sent)).toBe("셋째");
	const multi = ["위\n아래"];
	const walk = createRecall();
	expect(recallKey(key("ArrowUp"), at(""), walk, multi)).toBe("위\n아래");
	expect(recallKey(key("ArrowDown"), at("위\n아래", 1), walk, multi)).toBeNull();
	expect(recallKey(key("ArrowDown"), at("위\n아래"), walk, multi)).toBe("");
});

test("resetting after an edit starts the walk again from the newest message", () => {
	const rec = createRecall();
	recallKey(key("ArrowUp"), at(""), rec, sent);
	recallKey(key("ArrowUp"), at("셋째"), rec, sent);
	resetRecall(rec);
	expect(recallKey(key("ArrowUp"), at("둘째 고침"), rec, sent)).toBe("셋째");
	expect(recallKey(key("ArrowDown"), at("셋째"), rec, sent)).toBe("둘째 고침");
});
