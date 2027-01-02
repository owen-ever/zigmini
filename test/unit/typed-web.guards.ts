import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as Blocks from "../../web/blockcopy.js";
import type { DiagramMarkdown } from "../../web/diagram.js";
import { diagramParts, renderDiagramMarkdown } from "../../web/diagram.js";
import type * as Typed from "../../web/typed.js";
import { withBoundedLists } from "../fixtures/bounded-lists.ts";
import { type Guard, type MutationOperator, type MutationRegion, NUMBER_SHIFT } from "../fixtures/mutation.ts";
import { FakeDocument, FakeNode } from "./agent-tool-web.guards.ts";
import { nodesOf, PageNode } from "./blockcopy-web.guards.ts";
import { fence, markdown } from "./diagram-web.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Mutation guard tests for my own message (web/typed.js, and the places of web/app.js and web/workchat.js that draw it). The text
// goes through the shipped Marked, the splitter of web/diagram.js and the copy buttons; only the page is a stand-in.

export interface Modules {
	/** The texts of web/app.js and web/workchat.js. */
	readonly app: string;
	readonly workchat: string;
	readonly blocks: typeof Blocks;
	readonly typed: typeof Typed;
}

/** The table the app reads too (TypedMessageGuardTest). */
const { cases: CASES } = JSON.parse(readFileSync(new URL("../../android/core/src/test/resources/typed-message.json", import.meta.url), "utf8")) as {
	readonly cases: readonly { readonly name: string; readonly typed: string; readonly shown: string }[];
};

const rulesOf = (m: Modules) => m.typed.typedMarkdown(markdown) as unknown as DiagramMarkdown;
const unmarked = (html: string) => html.replace(/ data-copy-block="[^"]*"/g, "");

/** The HTML of [text] by these rules, a figure for each diagram. */
function htmlOf(m: Modules, text: string, rules: DiagramMarkdown): string {
	const { markdown: copyable } = m.blocks.copyableMarkdown(rules);
	return unmarked(diagramParts(text, copyable).map((part) => "html" in part ? part.html : "<figure></figure>").join(""));
}

const html = (m: Modules, text: string) => htmlOf(m, text, rulesOf(m));

/** The words of a line of text: what a browser shows for it, where the line break at the end of a block opens no line. */
function words(node: FakeNode): string {
	if (node.tagName === "#text") return node.textContent;
	return node.tagName === "br" ? "\n" : node.childNodes.map(words).join("");
}

/** The lines of a block on the screen, as typed-message.json writes them. */
function linesOf(node: FakeNode): string[] {
	switch (node.tagName) {
		case "#text":
			strictEqual(node.textContent.trim(), "", "words outside a block");
			return [];
		case "figure": return ["[figure]"];
		case "tr": return [node.children.map(words).join(" | ")];
		case "li": return node.childNodes.flatMap(linesOf).map((line, index) => index === 0 ? `• ${line}` : line);
		case "div": case "blockquote": case "ul": case "ol": case "table": case "thead": case "tbody": return node.childNodes.flatMap(linesOf);
		default: return words(node).replace(/\n$/, "").split("\n");
	}
}

/** The words of my message with [text], one line per line. */
export function shown(m: Modules, text: string): string {
	const root = new PageNode("div", new FakeDocument());
	root.append(...nodesOf(html(m, text), new FakeDocument()));
	return linesOf(root).join("\n");
}

/** What the table of cases leaves open: typed, then shown. */
const MORE: readonly (readonly [string, string])[] = [
	["\n\n앞뒤 빈 줄\n\n", "\n\n앞뒤 빈 줄\n"],
	["가\n   \n\t\n나", "가\n   \n\t\n나"],
	["끝에 빈칸 \n  ", "끝에 빈칸 \n  "],
	["줄 끝 빈칸  \n둘째", "줄 끝 빈칸  \n둘째"],
	["  ### 셋\n####### 일곱\n#\t탭", "셋\n####### 일곱\n탭"],
	["   # 셋 칸\n    # 네 칸", "셋 칸\n    # 네 칸"],
	["글\n## 제목", "글\n제목"],
	["- [ ] 할 일\n- [x] 끝", "• [ ] 할 일\n• [x] 끝"],
	["- - -\n- --\n- -5", "- - -\n- --\n• -5"],
	["- 가\n\n- 나", "• 가\n\n• 나"],
	["- 가\n\n  안쪽\n바깥", "• 가\n\n안쪽\n바깥"],
	["- 가\n  이어서\n\t탭으로\n 한 칸", "• 가\n이어서\n탭으로\n 한 칸"],
	["   - 셋\n    - 넷", "• 셋\n    - 넷"],
	["- 가\n   - 나\n      - 다\n- 라", "• 가\n• 나\n• 다\n• 라"],
	["-   넓게\n-\t탭", "•   넓게\n-\t탭"],
	["- # 제목\n- > 인용\n- ```\n  코드\n  ```", "• 제목\n• 인용\n• 코드"],
	["~~취소선~~ 아님, 네~~그래요~~", "~~취소선~~ 아님, 네~~그래요~~"],
	["![중요](메모) ![x](javascript:alert(1)) ![나](a/b.png)", "![중요](메모) ![x](javascript:alert(1)) ![나](a/b.png)"],
	["![가](/b.png \"제목\")", "![가](/b.png \"제목\")"],
	["`![가](/b.png)`\n```\n![나](https://x.y/b.png)\n```", "![가](/b.png)\n![나](https://x.y/b.png)"],
	["** 빈칸** **빈칸 ** ****", "** 빈칸** **빈칸 ** ****"],
	["**가*나** **두\n줄**", "**가*나** **두\n줄**"],
	["**가** 와 **나 다**", "가 와 나 다"],
	["\\**가** \\`나` \\[다](https://x.y)", "\\**가** \\`나` \\[다](https://x.y)"],
	["` 가 ` `` 나`다 `` ` `", " 가   나`다  ` `"],
	["``가` `나`` ``다`", "가` `나 ``다`"],
	["```\n```\n글\n```", "\n글\n```"],
	["````md\n```\n안\n```\n````", "```\n안\n```"],
	["```c++ \n가\n\n```  \n끝", "가\n\n끝"],
	["   ```\n   가\n   ```\n    ```\n나\n```", "   가\n    ```\n나\n```"],
	["```\n가\n```나\n```", "가\n```나"],
	["```\n가\n    ```\n나\n```", "가\n    ```\n나"],
	["글\n```\n코드\n```", "글\n코드"],
	["```a b\n**가**\n```\n**나**", "```a b\n**가**\n```\n나"],
	["```a b\n**가**\n    ```\n**나**", "```a b\n**가**\n    ```\n**나**"],
	["````a b\n```\n**가**\n````\n**나**", "````a b\n```\n**가**\n````\n나"],
	["   ```\n**가**", "   ```\n**가**"],
	["    ```\n**가**", "    ```\n가"],
	["``\n**가**", "``\n가"],
	["**가**2 x **나**", "**가**2 x 나"],
	["(**가**) [**나**] {**다**}", "(가) [나] {다}"],
	["> 가\n>나\n>\n> > 다", "가\n나\n\n다"],
	["글\n> 인용\n>_<", "글\n인용\n_<"],
	["> \n글", "> \n글"],
	[" > 빈칸 뒤", " > 빈칸 뒤"],
	["글\n가 | 나\n:- | -:\n1\n끝", "글\n가 | 나\n1\n끝"],
	["| 가 |\n| - |\n| |\n|", "가\n\n"],
	["|가|나|\n|-|-|\n|1|", "가 | 나\n1 | "],
	["| 가 \\| 나 | `C:\\` |\n|-|-|", "가 \\| 나 | C:\\"],
	["가 | 나\n- | - | -", "가 | 나\n• | - | -"],
	["가 | 나\n:-: | x", "가 | 나\n:-: | x"],
	["가\n:-", "가\n:-"],
	["|\n|", "|\n|"],
	["[](https://x.y) [ ](https://x.y)", "[](https://x.y) [ ](https://x.y)"],
	["[가](https://x.y \"제목\")", "[가](https://x.y \"제목\")"],
	["[가](HTTP://x.y) [나](/api/x) [다](mailto:a@example.com)", "가 [나](/api/x) [다](mailto:a@example.com)"],
	["<a@example.com> 와 <ftp://x.y> 와 ftp://x.y 와 www.x.y", "<a@example.com> 와 <ftp://x.y> 와 ftp://x.y 와 www.x.y"],
];

const ADDRESS = "https://example.com/a";

/** Texts that would do something if any of them came out as HTML. */
const ATTACKS: readonly string[] = [
	"<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "<svg onload=alert(1)>", "<svg/onload=alert(1)>", "<style>*{display:none}</style>",
	"<iframe src=\"javascript:alert(1)\"></iframe>", "<a href=\"javascript:alert(1)\">x</a>", "[x](javascript:alert(1))", "[x](JaVaScRiPt:alert(1))",
	"[x](data:text/html,<script>alert(1)</script>)", "[x](<javascript:alert(1)>)", "<javascript:alert(1)>", "<data:text/html,x>", "![x](javascript:alert(1))", "![x](data:image/svg+xml,<svg/onload=alert(1)>)", "ftp://example.com/a", "[x](vbscript:x)", "[x](&#106;avascript:alert(1))",
	`[x](${ADDRESS}"onmouseover="alert(1))`, `[x](<${ADDRESS}" onmouseover="alert(1)>)`, `${ADDRESS}"onmouseover="alert(1)`, `${ADDRESS}?a='><img src=x onerror=alert(1)>`,
	"```\"><img/src=x\ny\n```", "```js\n</code></pre><script>alert(1)</script>\n```", "`</code><script>alert(1)</script>`", "&lt;script&gt;alert(1)&lt;/script&gt;",
	"<!-- <img src=x onerror=alert(1)> -->", "<blockquote data-copy-block=\"0\">x</blockquote>", "[r]\n\n[r]: javascript:alert(1)", "**<img src=x onerror=alert(1)>**",
];
const INLINE = ATTACKS.filter((attack) => !attack.includes("\n"));
/** Each attack alone and in every place that holds words. */
const CORPUS: readonly string[] = [...ATTACKS, ...INLINE.flatMap((attack) => [
	`| ${attack} | b |\n|-|-|\n| ${attack} | 1 |`, `- ${attack}`, `# ${attack}`, `> ${attack}`, `**${attack}**`, `[${attack}](${ADDRESS})`, `글\n${attack}\n\n${attack}`,
])];
const TAGS = new Set(["a", "blockquote", "br", "code", "h1", "h2", "h3", "h4", "h5", "h6", "li", "p", "pre", "strong", "table", "tbody", "td", "th", "thead", "tr", "ul"]);
const ATTRIBUTES = new Set(["align", "class", "href"]);

/** A body of a chat row that takes HTML, as the page's own does. */
class Bubble extends PageNode {
	insertAdjacentHTML(_: string, text: string): void { this.append(...nodesOf(text, this.ownerDocument)); }
}

/** The page's own functions around my text and the answers, up to the HTML that reaches a row. */
function page(m: Modules) {
	const drawn: string[] = [];
	const doc = new FakeDocument();
	const document = { createElement: (tag: string) => new Bubble(tag, doc) };
	const make = (tag: string, className = "", text = "") => Object.assign(document.createElement(tag), { className, textContent: text });
	const bodyOf = () => {
		const row = make("div", "msg"), body = make("div", "msg-body");
		body.append(make("div", "msg-head"));
		row.append(body);
		return Object.assign(body, { parentElement: row });
	};
	const nothing = () => {};
	const none = () => null;
	const { app, workchat } = m;
	const context: Record<string, unknown> = {
		document, make, marked: markdown, DOMPurify: { sanitize: (text: string) => { drawn.push(unmarked(text)); return text; } }, renderDiagramMarkdown,
		copyableMarkdown: m.blocks.copyableMarkdown, addCopyButtons: m.blocks.addCopyButtons, typedMarkdown: m.typed.typedMarkdown, copyBlock: nothing,
		messageRow: bodyOf, botRow: bodyOf, nickname: "Me", OUTBOX_TAGS: {}, outboxAction: () => make("button"), decisionCommand: () => false, knownMode: none,
		sentReferences: () => [], visibleOwnerText: (data: { text: string }) => data.text, validDocument: () => true, referenceSource: none, setLastSent: nothing,
		nextLastSent: none, lastSent: {}, rememberSent: nothing, markRead: nothing, state: { liveItems: new Map() }, arrangeRows: nothing, scrollToBottom: nothing, turnStats: { accept: nothing }, bookmark: { offer: nothing },
		sink: null, renderSeq: null, renderAt: null,
	};
	type Draw = Record<"text" | "ownText", (body: FakeNode, text: string) => FakeNode>;
	const names = ["renderMarkdown", "renderMessage", "textBlock", "ownText", "outboxRow", "renderEvent"] as const;
	const fns = appFunctions<Record<(typeof names)[number], (...args: unknown[]) => unknown>>(app, names, context);
	// What the page hands to the conversation of a work, and the two functions there that draw a text.
	const handed = /^\tdraw: (\{\n[\s\S]*?^\t\}),$/m.exec(app)![1]!;
	const draw = { ...new Function(...names, `return ${handed};`)(...names.map((name) => fns[name])) as Draw, row: bodyOf };
	const rows = ["userRow", "messageRow"].map((name) => new RegExp(`^\\tfunction ${name}\\([\\s\\S]*?^\\t\\}$`, "m").exec(workchat)![0]);
	const talk = {
		draw, page: { names: () => ({ user: "Me" }) }, t: (key: string) => key, part: make, worded: (el: FakeNode) => el, button: () => make("button"),
		uploads: new Map(), thumb: nothing, post: nothing, chat: {}, leaveRow: nothing,
	};
	const work = new Function(...Object.keys(talk), `${rows.join("\n")}\nreturn { userRow, messageRow };`)(...Object.values(talk)) as {
		userRow(row: Record<string, unknown>): unknown; messageRow(body: FakeNode, text: string): unknown;
	};
	/** The HTML that a drawing brought onto the page. */
	const of = (run: () => unknown): string => { drawn.length = 0; run(); return drawn.join(""); };
	const event = (type: string, text: string) => of(() => fns.renderEvent({ type, conv: "main", seq: 1, ts: "2026-01-01T00:00:00Z", data: { text, itemId: "i" } }));
	return {
		bubble: (text: string) => fns.ownText(make("div"), text) as FakeNode,
		mine: (text: string): Record<string, string> => ({
			stored: event("message.user", text),
			waiting: of(() => fns.outboxRow({ id: "1", data: { text }, at: 0, state: "sending" })),
			failed: of(() => fns.outboxRow({ id: "1", data: { text }, at: 0, state: "failed" })),
			"stored in a work": of(() => work.userRow({ text, at: "", delivery: "delivered" })),
			"waiting in a work": of(() => work.userRow({ text, at: "", local: true, images: [], delivery: "sending" })),
			"failed in a work": of(() => work.userRow({ text, at: "", local: true, images: [], delivery: "failed", failure: "offline" })),
		}),
		answers: (text: string): Record<string, string> => ({
			notice: event("message.precomment", text),
			answer: event("message.final", text),
			"answer in a work": of(() => work.messageRow(bodyOf(), text)),
		}),
	};
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-list-ends-after-its-last-item", run: (m) => withBoundedLists(1_000, () => strictEqual(shown(m, "- a\n- b"), "• a\n• b")) },
	{ name: "every-case-of-the-shared-table-shows-its-words", run: (m) => {
		ok(CASES.length >= 63);
		for (const { name, typed, shown: expected } of CASES) strictEqual(shown(m, typed), expected, name);
	} },
	{ name: "what-the-table-leaves-open-keeps-its-characters-too", run: (m) => {
		for (const [typed, expected] of MORE) strictEqual(shown(m, typed), expected, JSON.stringify(typed));
	} },
	{ name: "the-marks-that-apply-draw-their-elements", run: (m) => {
		for (let depth = 1; depth <= 6; depth++) strictEqual(html(m, `${"#".repeat(depth)} 가`), `<h${depth}>가</h${depth}>\n`);
		strictEqual(html(m, "**`가`** [**나**](https://x.y)"), '<p><strong><code>가</code></strong> <a href="https://x.y"><strong>나</strong></a></p>\n');
		strictEqual(html(m, "- 가\n  - 나\n- 다"), "<ul>\n<li><p>가</p>\n<ul>\n<li><p>나</p>\n</li>\n</ul>\n</li>\n<li><p>다</p>\n</li>\n</ul>\n");
		strictEqual(html(m, "> 가\n> > 나"), "<blockquote>\n<p>가</p>\n<blockquote>\n<p>나</p>\n</blockquote>\n</blockquote>\n");
		strictEqual(html(m, "```c++\n가\n```"), '<pre><code class="language-c++">가\n</code></pre>\n');
		strictEqual(html(m, "a|b|c|d\n:-|-:|:-:|-\n1|**2**"), '<table>\n<thead>\n<tr>\n<th align="left">a</th>\n<th align="right">b</th>\n<th align="center">c</th>\n<th>d</th>\n</tr>\n</thead>\n'
			+ '<tbody><tr>\n<td align="left">1</td>\n<td align="right"><strong>2</strong></td>\n<td align="center"></td>\n<td></td>\n</tr>\n</tbody></table>\n');
		strictEqual(html(m, `<${ADDRESS}> a@example.com www.x.y`), `<p>&lt;<a href="${ADDRESS}">${ADDRESS}</a>&gt; <a href="mailto:a@example.com">a@example.com</a> <a href="http://www.x.y">www.x.y</a></p>\n`);
		strictEqual(html(m, `앞 ![그림](${ADDRESS}.png) 뒤`), `<p>앞 <img src="${ADDRESS}.png" alt="그림"> 뒤</p>\n`);
		for (const picture of [`![**굵은** 그림](${ADDRESS}.png)`, "![그림](http://x.y/b.png)", "![그림](/api/b.png)"]) strictEqual(html(m, picture), htmlOf(m, picture, markdown));
	} },
	{ name: "no-text-brings-an-element-an-attribute-or-an-address-of-its-own", run: (m) => {
		for (const text of CORPUS) {
			const out = html(m, text);
			const rest = out.replace(/<(\/?)(\w+)((?: [\w-]+="[^"<>]*")*)>/g, (_, close: string, tag: string, attributes: string) => {
				ok(TAGS.has(tag), `${tag} from ${text}`);
				for (const [, name, value] of attributes.matchAll(/([\w-]+)="([^"]*)"/g)) {
					ok(!close && ATTRIBUTES.has(name!), `${name} from ${text}`);
					if (name === "href") ok(/^(?:https?:\/\/|mailto:)/i.test(value!), `${value} from ${text}`);
				}
				return "";
			});
			ok(!/[<>"']/.test(rest), `${rest} from ${text}`);
		}
	} },
	{ name: "the-buttons-copy-what-was-typed", run: (m) => {
		const doc = new FakeDocument(), el = new PageNode("div", doc), copied: string[] = [];
		const { markdown: copyable, texts } = m.blocks.copyableMarkdown(rulesOf(m));
		const text = "```ts\n  a **b**\n\n```\n글\n> 1. **가** <b>\n>  - 나 \\*\n>\n> `다`\n\n- 목록\n  ```\n  안\n    쪽\n  ```\n";
		for (const part of diagramParts(text, copyable)) if ("html" in part) el.append(...nodesOf(part.html, doc));
		m.blocks.addCopyButtons(el as unknown as HTMLElement, texts, (value) => { copied.push(value); });
		for (const button of el.querySelectorAll(".block-copy")) button.click();
		deepStrictEqual(copied, ["  a **b**\n", "1. **가** <b>\n - 나 \\*\n\n`다`", "안\n  쪽"]);
	} },
	{ name: "a-complete-diagram-stays-a-diagram-between-the-words-around-it", run: (m) => {
		for (const text of [`앞\n${fence()}\n\n뒤`, `앞\r\n${fence()}\r\n\r\n뒤`]) {
			const parts = diagramParts(text, m.blocks.copyableMarkdown(rulesOf(m)).markdown);
			deepStrictEqual(parts.map((part) => "diagram" in part ? "diagram" : "html" in part ? unmarked(part.html) : "invalid"), ["<p>앞</p>\n", "diagram", "<p><br></p>\n<p>뒤</p>\n"]);
		}
	} },
	{ name: "the-tokens-together-are-the-whole-text", run: (m) => {
		const { Marked } = rulesOf(m);
		for (const text of [...CASES.map(({ typed }) => typed), ...MORE.map(([typed]) => typed)]) {
			const tokens = new Marked({ gfm: true, breaks: true, tokenizer: { del: () => undefined } }).lexer(text);
			strictEqual(tokens.map((token) => token.raw).join(""), text.replaceAll("\r\n", "\n"), JSON.stringify(text));
		}
	} },
	{ name: "an-answer-is-drawn-by-the-rules-it-had", run: (m) => {
		const texts = CASES.map(({ typed }) => typed);
		const before = texts.map((text) => htmlOf(m, text, markdown));
		for (const text of texts) html(m, text);
		deepStrictEqual(texts.map((text) => htmlOf(m, text, markdown)), before);
		strictEqual(htmlOf(m, "* 가\n\n*나* __다__ ~~라~~\n\n---\n\n1. 마", markdown),
			"<ul>\n<li>가</li>\n</ul>\n<p><em>나</em> <strong>다</strong> <del>라</del></p>\n<hr>\n<ol>\n<li>마</li>\n</ol>\n");
	} },
	{ name: "my-text-is-the-same-while-it-waits-when-it-failed-and-when-it-is-stored-and-an-answer-has-its-own-rules", run: (m) => {
		const { answers, bubble, mine } = page(m);
		strictEqual(bubble("글").className, "msg-text");
		for (const text of ["2*3*4 __init__ <b>\n\n\n1. 가\n1. 나", "# 제목\n- **가** `나`\n> 인용\n```\n코드\n```"]) {
			const own = html(m, text), answer = htmlOf(m, text, markdown);
			notStrictEqual(own, answer);
			for (const [name, drawn] of Object.entries(mine(text))) strictEqual(drawn, own, name);
			for (const [name, drawn] of Object.entries(answers(text))) strictEqual(drawn, answer, name);
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/typed.js", anchor: "const FENCE = ", lines: 15 },
	{ file: "web/typed.js", anchor: "const encode = ", lines: 1 },
	{ file: "web/typed.js", anchor: "function lineEnd(" },
	{ file: "web/typed.js", anchor: "function quoteAt(" },
	{ file: "web/typed.js", anchor: "function cellsOf(" },
	{ file: "web/typed.js", anchor: "function tableAt(" },
	{ file: "web/typed.js", anchor: "function literalAt(" },
	{ file: "web/typed.js", anchor: "const beginsBlock = ", lines: 2 },
	{ file: "web/typed.js", anchor: "const tokenizer = {" },
	{ file: "web/typed.js", anchor: "const space = {" },
	{ file: "web/typed.js", anchor: "export function typedMarkdown(" },
	{ file: "web/app.js", anchor: "function ownText(" },
	{ file: "web/app.js", anchor: "\townText(body, data.text);", lines: 1 },
	{ file: "web/app.js", anchor: "ownText(body, visibleOwnerText(e.data));", lines: 1 },
	{ file: "web/workchat.js", anchor: "draw.ownText(body, row.text);", lines: 1 },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	NUMBER_SHIFT,
	// A rule that answers false gives its place back to the rule of Marked.
	{ name: "marked-rule", pattern: /: (?:none(?=,)|undefined\b)/g, replace: (match) => match === ": none" ? ": () => false" : ": false" },
	{ name: "statement-drop", pattern: /^\s*(?:[\w.]+ = .*|[\w.]+\(.*\));$/g, replace: () => "" },
	{ name: "answer-rules", pattern: /typedMarkdown\(marked\)|\bownText(?=\(body)/g, replace: (match) => match === "ownText" ? "textBlock" : "marked" },
];

export const load = async (_src: string, root: string): Promise<Modules> => ({
	app: readFileSync(join(root, "web/app.js"), "utf8"),
	workchat: readFileSync(join(root, "web/workchat.js"), "utf8"),
	blocks: await import(join(root, "web/blockcopy.js")),
	typed: await import(join(root, "web/typed.js")),
});
