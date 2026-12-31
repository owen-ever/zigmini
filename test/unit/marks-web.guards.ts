import { ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import type * as Blocks from "../../web/blockcopy.js";
import type * as Diagram from "../../web/diagram.js";
import type { DiagramMarkdown } from "../../web/diagram.js";
import { type Guard, type MutationOperator, type MutationRegion, NUMBER_SHIFT, RELATIONAL_FLIP } from "../fixtures/mutation.ts";

// Mutation guard tests for the marks of an answer (web/marks.js). Marks that never close take no more work than their number (bug 978).
// Bold words that touch Korean, Japanese or Chinese are bold whatever they begin or end with (bug 985). Every other text looks as the
// shipped Marked alone draws it.

export interface Modules {
	readonly diagram: typeof Diagram;
	readonly blocks: typeof Blocks;
}

/** The shipped Marked in a realm that counts how often it runs a regular expression: the work of its search, however busy the computer is. */
const page = createContext({}) as { marked?: DiagramMarkdown; runs: number };
runInContext("runs = 0; { const { exec } = RegExp.prototype; RegExp.prototype.exec = function (text) { runs++; return exec.call(this, text); }; }", page);
runInContext(readFileSync(new URL("../../web/vendor/marked.umd.js", import.meta.url), "utf8"), page);
if (!page.marked) throw new Error("vendored_markdown_missing");
const marked = page.marked;

type Draw = (text: string) => string;
const answerOf = (m: Modules): Draw => (text) => m.diagram.diagramParts(text, marked).map((part) => "html" in part ? part.html : "").join("");
/** An answer in the chat, whose blocks have copy buttons. */
const messageOf = (m: Modules): Draw => (text) => m.diagram.diagramParts(text, m.blocks.copyableMarkdown(marked).markdown as DiagramMarkdown)
	.map((part) => "html" in part ? part.html.replace(/ data-copy-block="[^"]*"/g, "") : "").join("");
/** Marked as the page used it before: it searches for every mark. */
const alone: Draw = (text) => {
	const renderer = new marked.Marked({ gfm: true, breaks: true, tokenizer: { del: (src) => src.startsWith("~~") ? false : undefined } });
	return renderer.parser(renderer.lexer(text));
};

function runsOf(draw: Draw, text: string): number {
	page.runs = 0;
	draw(text);
	return page.runs;
}

/** Texts of one paragraph with [n] marks that never close. */
const OPEN: readonly (readonly [string, (n: number) => string])[] = [
	["arguments", (n) => "**kwargs ".repeat(n)],
	["globs", (n) => "**/*.ts ".repeat(n)],
	["single stars", (n) => "*a ".repeat(n)],
	["underscores", (n) => "_a ".repeat(n)],
	["tildes", (n) => "~~a ".repeat(n)],
	["a pair at the end", (n) => `${"**kwargs ".repeat(n)}**bold**`],
	["a pair behind each", (n) => "*a **b** ".repeat(n)],
	["every mark", (n) => "**a *b _c ~~d ".repeat(n)],
	["stars inside words behind them", (n) => "**a ".repeat(n) + "x*y ".repeat(3 * n)],
	["stars between points behind them", (n) => "**a ".repeat(n) + ".*. ".repeat(3 * n)],
];

const LOOKS: readonly string[] = [
	"**굵게**는 **\"따옴표\"** 와 **(괄호)** 입니다", "**굵게 `코드`와 [링크](https://example.com)**", "*기울임* _밑줄_ __굵은 밑줄__ ***둘 다***", "**kwargs, **/*.ts, 2 * 3 * 4, snake_case_name",
	"~문구~ ~/a~/b ~~지움~~ ~~닫지 않음", "2~15, 17~19 **2~15, 17~19**", "**a __b *c__ d**", "__a **b _c** d__", "**a*b*c", "*.* 가", "**a *b** c*", "*a **b* c**", "***a** b*", "*****a*b*** c**",
	"- **첫째:** 하나\n- 둘째 **열림\n\n> *인용* **열림\n\n| **칸** | ~~지움~~ |\n|---|---|\n| **열림 | a*b |", "**첫 줄\n둘째 줄** 끝", "👍**굵게**👍 *👍*", "**[a](b) `c**` d**", "**\\*별\\*** \\**a**",
];

const PIECES = ["*", "*", "**", "**", "***", "****", "_", "__", "___", "~", "~~", "~~", "~~~", " ", " ", " ", "\n", "a", "b", "가", "1", ".", "(", ")", "\"", "`c`", "`*`", "[l](x)", "\\*", "<b>", "👍", "a*b", "a_b", "/"];

/** Numbers below a limit, always the same ones. */
function numbers(): (limit: number) => number {
	let state = 978;
	return (limit) => {
		state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fff_ffff;
		return (state >>> 8) % limit;
	};
}

/** [count] texts of these pieces, always the same ones. */
function texts(count: number): string[] {
	const next = numbers();
	return Array.from({ length: count }, () => Array.from({ length: 2 + next(22) }, () => PIECES[next(PIECES.length)]).join(""));
}

/** Bold words that touch Korean, Japanese or Chinese: what an answer says, and what the page draws. */
const AT_CJK: readonly (readonly [string, string])[] = [
	['**"제목"**은', "<strong>&quot;제목&quot;</strong>은"], ["**(괄호)**는", "<strong>(괄호)</strong>는"], ["**50%**로", "<strong>50%</strong>로"], ["**끝.**그리고", "<strong>끝.</strong>그리고"],
	["**`bun test`**를", "<strong><code>bun test</code></strong>를"], ["**[안내](https://example.com)**를", '<strong><a href="https://example.com">안내</a></strong>를'], ["**👍**는", "<strong>👍</strong>는"],
	["**가 _나_**는", "<strong>가 <em>나</em></strong>는"], ["*기울임 **(가)**는 끝*", "<em>기울임 <strong>(가)</strong>는 끝</em>"], ["__가 **(나)**는__", "<strong>가 <strong>(나)</strong>는</strong>"], ["~~**(가)**는~~", "<del><strong>(가)</strong>는</del>"],
	["이것은**(제목)** 입니다", "이것은<strong>(제목)</strong> 입니다"], ["이것은**(제목)**입니다", "이것은<strong>(제목)</strong>입니다"], ["이것은**-5%**입니다", "이것은<strong>-5%</strong>입니다"],
	["이것은**(가)**이고 저것은**(나)**입니다", "이것은<strong>(가)</strong>이고 저것은<strong>(나)</strong>입니다"], ["**(가)**와**(나)**를 **다**와", "<strong>(가)</strong>와<strong>(나)</strong>를 <strong>다</strong>와"],
	["**(가)**는 값은**나**이고", "<strong>(가)</strong>는 값은<strong>나</strong>이고"], ["**kwargs 또 **(가)**는", "**kwargs 또 <strong>(가)</strong>는"], ["**kwargs 예:**가**는 또 **(나)**는", "**kwargs 예:<strong>가</strong>는 또 <strong>(나)</strong>는"],
	["***가*** **(나)**는", "<em><strong>가</strong></em> <strong>(나)</strong>는"], ["***가 **(나)**는", "***가 <strong>(나)</strong>는"],
	["**(가)**는 (나)**는", "<strong>(가)</strong>는 (나)**는"],
	["**「重要」**は これは**（中）**ガ", "<strong>「重要」</strong>は これは<strong>（中）</strong>ガ"], ["**注意：**请看**“标题”**吧", "<strong>注意：</strong>请看<strong>“标题”</strong>吧"],
];

const BEFORE: readonly string[] = ["이것은", "이것은 ", "값은", " (", " ", "\n", "\n- "];
const BOLD: readonly string[] = ['"제목"', "(중요)", "50%", "끝.", "`bun test`", "`**`", "[안내](https://example.com)", "「이름」", "굵게", "글 (괄호)", "_가_", "👍", "-1"];
const BEHIND: readonly string[] = ["은", "를 ", " ", ", ", ".", "이고", ") ", "\n"];
/** Whether the place [at] of [text] is between "**" and its end: these sentences have only "**" that open and close by turns, and one kind of code. */
const inBold = (text: string, at: number): boolean => text.slice(0, at).replaceAll("`**`", "").split("**").length % 2 === 0;

/** Marks that never close, marks that already have their other half, other marks, and letters that are written with spaces: these stay as they were. */
const AS_BEFORE: readonly string[] = [
	"**kwargs를 **/*.ts로 2 * 3 * 4 snake_case_name은", "**kwargs 예:**가**는", "**kwargs는 (**가**)로", "**kwargs는 (**가", "**kwargs는 “**가", "가**, 나 (다)**는", "가**) 나 (다)**는", "가**” 나 (다)**는", "**가**, 나 (다)**는", "(가)**는 나", "**가 **는", "**가 ** (나", '*"가"*는 ***"나"***는', '__"가"__는 ~~"나"~~는', "~~50%~~로",
	"`**(가)**는` \\**(가)**는", "****(가)**는", "**(가) ***나*** (다)**는", "**(v2)**and 가는**(v2", "**가\n\n(나)**는", "*가 **(나* 다", "**\u2014 가**, 나**, (다)**는",
	// "***" and longer runs pair with "**" as before.
	"***가 (나)**는", '***가 (나는**"** 끝', '****가는**"** 끝', '**"가**은*** 끝', '**(가) *나***는 (다)**는 끝', '이것은**"가" *나*** 끝',
];

export const GUARDS: readonly Guard<Modules>[] = [
	...[...OPEN, ["bold words that touch a letter", (n: number) => '**"가"**는 '.repeat(n)] as const].map(([name, text]): Guard<Modules> => ({ name: `twice-as-many-open-marks-take-twice-the-work: ${name}`, run: (m) => {
		ok(runsOf(alone, text(160)) > 3 * runsOf(alone, text(80)), "Marked alone takes four times the work, so the count sees it");
		for (const draw of [answerOf(m), messageOf(m)]) {
			const [one, two] = [runsOf(draw, text(200)), runsOf(draw, text(400))];
			ok(two < 2.2 * one, `${one} runs became ${two}`);
		}
	} })),
	{ name: "an-answer-looks-as-marked-alone-draws-it", run: (m) => {
		const draw = answerOf(m), message = messageOf(m);
		for (const text of [...LOOKS, ...OPEN.map(([, open]) => open(3))]) for (const drawn of [draw(text), message(text)]) strictEqual(drawn, alone(text), JSON.stringify(text));
	} },
	{ name: "any-mix-of-marks-in-latin-letters-looks-as-marked-alone-draws-it", run: (m) => {
		const draw = answerOf(m);
		for (const text of texts(3_000)) strictEqual(draw(text.replaceAll("가", "é")), alone(text.replaceAll("가", "é")), JSON.stringify(text));
	} },
	{ name: "any-mix-of-marks-with-hangul-keeps-every-word", run: (m) => {
		const draw = answerOf(m), words = (html: string) => html.replace(/<\/?(?:strong|em|del)>|[*_~]/g, "");
		for (const text of texts(3_000)) strictEqual(words(draw(text)), words(alone(text)), JSON.stringify(text));
	} },
	{ name: "bold-words-that-touch-cjk-letters-are-bold", run: (m) => {
		for (const draw of [answerOf(m), messageOf(m)]) for (const [text, html] of AT_CJK) strictEqual(draw(text), `<p>${html}</p>\n`, JSON.stringify(text));
	} },
	{ name: "other-marks-beside-cjk-letters-look-as-marked-alone-draws-them", run: (m) => {
		const draw = answerOf(m);
		for (const text of AS_BEFORE) strictEqual(draw(text), alone(text), JSON.stringify(text));
	} },
	// Marked alone draws these sentences right when a space stands between Hangul and the marks.
	{ name: "bold-words-look-the-same-with-and-without-a-space-in-front-of-hangul", run: (m) => {
		const draw = answerOf(m), next = numbers(), one = (words: readonly string[]) => words[next(words.length)]!;
		for (let count = 0; count < 1_000; count++) {
			const text = Array.from({ length: 1 + next(5) }, () => `${one(BEFORE)}**${one(BOLD)}**${one(BEHIND)}`).join("");
			const spaced = text.replace(/(?<=[가-힣])(?=\*\*)|(?<=\*\*)(?=[가-힣])/g, (_, at: number) => inBold(text, at) ? "" : "\u2003");
			strictEqual(draw(text), alone(spaced).replaceAll("\u2003", ""), JSON.stringify(text));
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/marks.js", anchor: "function runsOf(" },
	{ file: "web/marks.js", anchor: "function lowestSums(" },
	{ file: "web/marks.js", anchor: "const CJK = ", lines: 3 },
	{ file: "web/marks.js", anchor: "function pairsAtCjk(" },
	{ file: "web/marks.js", anchor: "function hidden(" },
	{ file: "web/marks.js", anchor: "export function pairedMarks(" },
	{ file: "web/diagram.js", anchor: "tokenizer: pairedMarks()", lines: 1 },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	NUMBER_SHIFT, RELATIONAL_FLIP,
	{ name: "statement-drop", pattern: /^\s*rule\.lastIndex = 0;$/g, replace: () => "" },
	{ name: "answer-swap", pattern: /\? false : undefined/g, replace: () => "? undefined : false" },
	{ name: "always-marked", pattern: /\? false : undefined/g, replace: () => "? false : false" },
	{ name: "single-tilde", pattern: /startsWith\("~~"\)/g, replace: () => 'startsWith("~")' },
	{ name: "class-drop", pattern: /\\\\p\{(?:scx=\w+|P[sief]|Terminal_Punctuation)\}/g, replace: () => "" },
	{ name: "marked-alone", pattern: /pairedMarks\(\)(?= \}\))/g, replace: () => "{}" },
];

export const load = async (_src: string, root: string): Promise<Modules> => ({
	diagram: await import(join(root, "web/diagram.js")),
	blocks: await import(join(root, "web/blockcopy.js")),
});
