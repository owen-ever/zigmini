import { expect, test } from "bun:test";
import { autoCopyText, copySelectionText, setupAutoCopy } from "../../web/autocopy.js";
import { t } from "../../web/i18n.js";

type FakeNode = Element & { parentElement: FakeNode | null };

function element(tag: string, parent: FakeNode | null, editable = false): FakeNode {
	const node = {
		nodeType: 1,
		tagName: tag,
		parentElement: parent,
		closest(selector: string): FakeNode | null {
			expect(selector).toContain("textarea");
			for (let at: FakeNode | null = node as unknown as FakeNode; at; at = at.parentElement) {
				const e = at as unknown as { tagName: string; editable: boolean };
				if (["INPUT", "TEXTAREA", "SELECT"].includes(e.tagName) || e.editable) return at;
			}
			return null;
		},
		editable,
	};
	return node as unknown as FakeNode;
}

function textNode(parent: FakeNode): FakeNode {
	return { nodeType: 3, parentElement: parent } as unknown as FakeNode;
}

function within(container: FakeNode) {
	return {
		contains(node: Node | null): boolean {
			for (let at = node as FakeNode | null; at; at = at.parentElement) if (at === container) return true;
			return false;
		},
	};
}

function selection(text: string, ...nodes: Node[]) {
	return {
		isCollapsed: text.length === 0,
		rangeCount: nodes.length,
		toString: () => text,
		getRangeAt: (i: number) => ({ commonAncestorContainer: nodes[i]! }),
	};
}

const body = element("BODY", null);
const messages = element("SECTION", body);
const msgText = element("DIV", element("DIV", messages));
const cardTextarea = element("TEXTAREA", messages);
const input = element("TEXTAREA", body);
const sidebar = element("ASIDE", body);
const editable = element("DIV", messages, true);

test("a selection inside the chat messages is copied as selected", () => {
	expect(autoCopyText(selection("게이트웨이 배포", textNode(msgText)), within(messages), body)).toBe("게이트웨이 배포");
	expect(autoCopyText(selection("두 메시지\n걸침", messages), within(messages), body)).toBe("두 메시지\n걸침");
});

test("empty, collapsed and blank selections are ignored", () => {
	expect(autoCopyText(null, within(messages), body)).toBeNull();
	expect(autoCopyText(selection("", textNode(msgText)), within(messages), body)).toBeNull();
	expect(autoCopyText({ ...selection("x", textNode(msgText)), rangeCount: 0 }, within(messages), body)).toBeNull();
	expect(autoCopyText(selection(" \n\t", textNode(msgText)), within(messages), body)).toBeNull();
});

test("selections outside the messages area, or only partly inside it, are ignored", () => {
	expect(autoCopyText(selection("사이드바", textNode(sidebar)), within(messages), body)).toBeNull();
	expect(autoCopyText(selection("메시지와 사이드바", body), within(messages), body)).toBeNull();
	expect(autoCopyText(selection("둘째 범위 밖", textNode(msgText), textNode(sidebar)), within(messages), body)).toBeNull();
});

test("selections in the composer, a card textarea or editable content are never copied", () => {
	// Chrome reports a textarea selection on the textarea's parent, so the focused element decides.
	expect(autoCopyText(selection("입력 중인 글", body), within(messages), input)).toBeNull();
	expect(autoCopyText(selection("카드 답변", messages), within(messages), cardTextarea)).toBeNull();
	expect(autoCopyText(selection("카드 답변", textNode(cardTextarea)), within(messages), body)).toBeNull();
	expect(autoCopyText(selection("편집 가능", textNode(editable)), within(messages), body)).toBeNull();
});

test("the notice that the setup returns says in the page's toast whether a copy worked", () => {
	const classes = new Set<string>();
	const toast = {
		className: "", textContent: "", hidden: false, setAttribute() {},
		classList: { toggle: (name: string, on: boolean) => { if (on) classes.add(name); else classes.delete(name); } },
	};
	const page = globalThis as { document?: unknown };
	const before = page.document;
	page.document = { createElement: () => toast, body: { append() {} }, addEventListener() {} };
	try {
		const show = setupAutoCopy(messages as unknown as HTMLElement);
		expect(toast.hidden).toBe(true);
		show(false);
		expect([toast.textContent, toast.hidden, classes.has("error")]).toEqual([t("autocopy.failed"), false, true]);
		show(true);
		expect([toast.textContent, toast.hidden, classes.has("error")]).toEqual([t("autocopy.copied"), false, false]);
	} finally {
		page.document = before;
	}
});

test("copying uses the Clipboard API, falls back to the selection copy, and reports a failure", async () => {
	const written: string[] = [];
	let legacy = 0;
	const execCopy = (result: boolean) => () => { legacy++; return result; };

	expect(await copySelectionText("a", { clipboard: { writeText: async (t) => { written.push(t); } }, execCopy: execCopy(true) })).toBe(true);
	expect(written).toEqual(["a"]);
	expect(legacy).toBe(0);

	expect(await copySelectionText("b", { clipboard: undefined, execCopy: execCopy(true) })).toBe(true);
	expect(await copySelectionText("c", { clipboard: { writeText: () => Promise.reject(new Error("NotAllowedError")) }, execCopy: execCopy(true) })).toBe(true);
	expect(legacy).toBe(2);

	expect(await copySelectionText("d", { clipboard: { writeText: () => Promise.reject(new Error("denied")) }, execCopy: execCopy(false) })).toBe(false);
	expect(await copySelectionText("e", { clipboard: undefined, execCopy: () => { throw new Error("unsupported"); } })).toBe(false);
});
