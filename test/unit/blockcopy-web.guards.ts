import { deepStrictEqual, notStrictEqual, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as Blocks from "../../web/blockcopy.js";
import type * as I18n from "../../web/i18n.js";
import { diagramParts } from "../../web/diagram.js";
import { type Guard, type MutationOperator, type MutationRegion, NUMBER_SHIFT } from "../fixtures/mutation.ts";
import { FakeDocument, FakeNode } from "./agent-tool-web.guards.ts";
import { fence, markdown } from "./diagram-web.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Mutation guard tests for the copy buttons of code blocks and quotes in chat messages (web/blockcopy.js and the functions of
// web/app.js that use it). The text goes through the shipped Marked and the message splitter of web/diagram.js; only the page
// is a stand-in, so what a button copies is compared with the text of a real message.

export interface Modules {
	/** The text of web/app.js. */
	readonly app: string;
	readonly blocks: typeof Blocks;
	readonly i18n: typeof I18n;
}

export class PageNode extends FakeNode {
	constructor(tagName: string, readonly ownerDocument: FakeDocument) { super(tagName); }
	get localName(): string { return this.tagName; }
	override removeAttribute(name: string): void {
		super.removeAttribute(name);
		if (name.startsWith("data-")) delete this.dataset[name.slice(5).replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())];
	}
}

const ENTITIES: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&amp;": "&" };

/** The nodes of HTML as Marked writes it: tags with quoted attributes, and text. */
export function nodesOf(html: string, doc: FakeDocument): FakeNode[] {
	const root = new PageNode("div", doc);
	let at: FakeNode = root;
	for (const [, close, open, attributes, text] of html.matchAll(/<\/(\w+)>|<(\w+)((?:\s+[\w-]+="[^"]*")*)\s*\/?>|([^<]+)/g)) {
		if (close !== undefined) at = at.parentNode!;
		else if (text !== undefined) at.append(text.replace(/&(?:lt|gt|quot|#39|amp);/g, (entity) => ENTITIES[entity]!));
		else {
			const node = new PageNode(open!, doc);
			for (const [, name, value] of attributes!.matchAll(/([\w-]+)="([^"]*)"/g)) node.setAttribute(name!, value!);
			at.append(node);
			if (open !== "br") at = node;
		}
	}
	return [...root.childNodes];
}

/** A chat message with [text], drawn with its copy buttons; `press` presses each button once and returns what it copied. */
function draw(m: Modules, text: string) {
	const doc = new FakeDocument();
	const el = new PageNode("div", doc);
	const copyable = m.blocks.copyableMarkdown(markdown);
	for (const part of diagramParts(text, copyable.markdown)) el.append(...("html" in part ? nodesOf(part.html, doc) : [new FakeNode("figure")]));
	const copied: string[] = [];
	m.blocks.addCopyButtons(el as unknown as HTMLElement, copyable.texts, (value) => { copied.push(value); });
	const buttons = el.querySelectorAll(".block-copy");
	return { el, buttons, press: () => { for (const button of buttons) button.click(); return copied.splice(0); } };
}

/** The marks in the HTML of [text], as a new drawing writes them. */
function marksOf(m: Modules, text: string): string[] {
	const { markdown: copyable } = m.blocks.copyableMarkdown(markdown);
	return diagramParts(text, copyable).flatMap((part) => "html" in part ? [...part.html.matchAll(/data-copy-block="([^"]*)"/g)].map((match) => match[1]!) : []);
}

/** The functions of app.js that draw a message and a card, over recorders for the renderer, the clipboard and the notice. */
function page(m: Modules, copies: boolean) {
	const rendered: unknown[][] = [];
	const decorated: { el: unknown; texts: unknown; copy: (text: string) => Promise<void> }[] = [];
	const clipboard: string[] = [];
	const notices: boolean[] = [];
	const made: { markdown: unknown; texts: unknown }[] = [];
	const document = new FakeDocument();
	const base = { name: "marked" };
	const fns = appFunctions<Record<"renderMessage" | "textBlock" | "cardMarkdown", (...args: unknown[]) => FakeNode>>(
		m.app, ["renderMarkdown", "renderMessage", "copyBlock", "textBlock", "cardMarkdown"], {
			document, marked: base, DOMPurify: { name: "DOMPurify" },
			renderDiagramMarkdown: (...args: unknown[]) => { rendered.push(args); },
			copyableMarkdown: (source: unknown) => { const own = { markdown: { from: source }, texts: new Map() }; made.push(own); return own; },
			addCopyButtons: (el: unknown, texts: unknown, copy: (text: string) => Promise<void>) => { decorated.push({ el, texts, copy }); },
			copyText: async (text: string) => { clipboard.push(text); return copies; },
			showCopied: (done: boolean) => { notices.push(done); },
		});
	return { base, clipboard, decorated, fns, made, notices, rendered };
}

const MESSAGE = "아래 글을 그대로 전달하세요.\n\n> 1. **첫째** 파일을 봅니다.\n> 2. 둘째\n>    - 안쪽 항목\n>\n> 다음 문단입니다.\n> 이어지는 줄 <끝>\n\n감사합니다.";

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-code-block-copies-its-lines-exactly-without-the-fence-and-the-language", run: (m) => {
		const text = "앞 글\n\n```ts title\n\tconst a = 1 < 2 && \"x\";\n\n  b  \n\n```\n\n사이\n\n~~~\n```\n~~~\n\n사이\n\n    indented\n      more  \n";
		deepStrictEqual(draw(m, text).press(), ["\tconst a = 1 < 2 && \"x\";\n\n  b  \n", "```", "indented\n  more  "]);
	} },
	{ name: "a-quote-copies-its-text-without-the-marks-and-keeps-numbers-lists-and-blank-lines", run: (m) => {
		deepStrictEqual(draw(m, MESSAGE).press(), ["1. **첫째** 파일을 봅니다.\n2. 둘째\n   - 안쪽 항목\n\n다음 문단입니다.\n이어지는 줄 <끝>"]);
	} },
	{ name: "a-quote-in-a-quote-has-no-button-and-a-code-block-in-a-quote-has-its-own", run: (m) => {
		const text = "> 바깥\n>\n> > 안쪽 말\n> > > 더 안쪽\n>\n> ```sh\n> bun test\n> ```\n> 끝\n\n사이\n\n> 둘째 인용\n";
		deepStrictEqual(draw(m, text).press(), ["바깥\n\n> 안쪽 말\n> > 더 안쪽\n\n```sh\nbun test\n```\n끝", "bun test", "둘째 인용"]);
	} },
	{ name: "blocks-inside-a-list-have-buttons-too", run: (m) => {
		deepStrictEqual(draw(m, "1. 항목\n\n   > 목록 속 인용\n\n   ```\n   목록 속\n     코드\n   ```\n").press(), ["목록 속 인용", "목록 속\n  코드"]);
	} },
	{ name: "inline-code-tables-diagrams-and-empty-blocks-have-no-button", run: (m) => {
		const text = `한 줄 \`코드\` 글\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n\`\`\`\n \n\`\`\`\n\n>\n\n${fence()}\n\n\`\`\`zigmini-diagram\n{}\n\`\`\`\n`;
		const { el, buttons } = draw(m, text);
		strictEqual(el.querySelectorAll("figure").length, 2);
		strictEqual(buttons.length, 0);
		strictEqual(el.querySelectorAll(".code-block").length, 0);
	} },
	{ name: "html-written-in-a-message-cannot-tie-a-button-to-another-text", run: (m) => {
		const text = "<blockquote data-copy-block=\"0\">보이는 글</blockquote>\n\n> 진짜 인용\n";
		const { el, press } = draw(m, text);
		deepStrictEqual(press(), ["진짜 인용"]);
		strictEqual(el.querySelectorAll("[data-copy-block]").length, 0);
		const [forged, first] = marksOf(m, text);
		strictEqual(forged, "0");
		notStrictEqual(first, marksOf(m, text)[1]);
	} },
	{ name: "the-button-comes-first-in-a-quote-and-in-the-box-of-a-code-block", run: (m) => {
		const { el, buttons } = draw(m, "> 인용\n\n```\n코드\n```\n");
		const [quote, code] = buttons;
		strictEqual(quote!.parentNode!.tagName, "blockquote");
		strictEqual(quote!.parentNode!.firstChild, quote);
		const box = code!.parentNode!;
		strictEqual(box.className, "code-block");
		strictEqual(box.parentNode, el);
		deepStrictEqual(box.childNodes.map((node) => node.tagName), ["button", "pre"]);
		strictEqual(box.childNodes[1]!.textContent, "코드\n");
		for (const button of buttons) strictEqual(button.type, "button");
	} },
	{ name: "the-buttons-are-named-for-a-screen-reader-and-follow-the-language", run: (m) => {
		const before = m.i18n.getLanguage();
		try {
			m.i18n.setLanguage("ko", null as unknown as Document);
			const { el, buttons } = draw(m, "> 인용\n\n```\n코드\n```\n");
			const names = () => buttons.map((button) => [button.textContent, button.getAttribute("aria-label")]);
			deepStrictEqual(names(), [["복사", "인용 복사"], ["복사", "코드 복사"]]);
			m.i18n.setLanguage("en", null as unknown as Document);
			m.i18n.applyI18n(el as unknown as Document);
			deepStrictEqual(names(), [["Copy", "Copy quote"], ["Copy", "Copy code"]]);
			deepStrictEqual(draw(m, "> quote").buttons.map((button) => button.textContent), ["Copy"]);
		} finally {
			m.i18n.setLanguage(before, null as unknown as Document);
		}
	} },
	{ name: "an-unfinished-block-keeps-the-place-of-its-button-from-its-first-letter", run: (m) => {
		for (const [open, rest] of [["```js\nc", "onst a = 1;\nb\n```"], ["> 인", "용 글\n> 둘째 줄"]] as const) {
			for (let end = 0; end <= rest.length; end++) strictEqual(draw(m, open + rest.slice(0, end)).buttons.length, 1, open + rest.slice(0, end));
		}
	} },
	{ name: "a-message-has-the-buttons-and-a-card-has-none", run: (m) => {
		const { base, decorated, fns, made, rendered } = page(m, true);
		const block = fns.textBlock(new FakeNode("div"), "> 글");
		strictEqual(block.dataset.raw, "> 글");
		strictEqual(rendered.length, 1);
		strictEqual(rendered[0]![0], block);
		strictEqual(rendered[0]![2], made[0]!.markdown);
		deepStrictEqual(made[0]!.markdown, { from: base });
		strictEqual(decorated.length, 1);
		strictEqual(decorated[0]!.el, block);
		strictEqual(decorated[0]!.texts, made[0]!.texts);
		fns.cardMarkdown("small", "approval-option-desc", "> 선택지 설명");
		strictEqual(rendered.length, 2);
		strictEqual(rendered[1]![2], base);
		strictEqual(decorated.length, 1);
	} },
	{ name: "a-press-copies-and-then-says-whether-it-worked", run: async (m) => {
		for (const copies of [true, false]) {
			const { clipboard, decorated, fns, notices } = page(m, copies);
			fns.textBlock(new FakeNode("div"), "> 글");
			await decorated[0]!.copy("블록의 글");
			deepStrictEqual(clipboard, ["블록의 글"]);
			deepStrictEqual(notices, [copies]);
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/blockcopy.js", anchor: "export function copyableMarkdown(" },
	{ file: "web/blockcopy.js", anchor: "export function addCopyButtons(" },
	{ file: "web/app.js", anchor: "function renderMessage(" },
	{ file: "web/app.js", anchor: "async function copyBlock(" },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	NUMBER_SHIFT,
	{ name: "statement-drop", pattern: /^\s*(?:[\w.]+ = .*|[\w.]+\(.*\)|\w+(?:\+\+|--));$/g, replace: () => "" },
	{ name: "text-swap", pattern: /"blockcopy\.(?:quote|code)"/g, replace: (match) => match.includes("quote") ? '"blockcopy.code"' : '"blockcopy.quote"' },
	{ name: "place-swap", pattern: /\.(?:prepend|append)\(/g, replace: (match) => match === ".prepend(" ? ".append(" : ".prepend(" },
];

export const load = async (_src: string, root: string): Promise<Modules> => ({
	app: readFileSync(join(root, "web/app.js"), "utf8"),
	blocks: await import(join(root, "web/blockcopy.js")),
	i18n: await import(join(root, "web/i18n.js")),
});
