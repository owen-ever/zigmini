import { ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import type * as Blocks from "../../web/blockcopy.js";
import type * as Diagram from "../../web/diagram.js";
import type { DiagramMarkdown } from "../../web/diagram.js";
import { type Guard, type MutationOperator, type MutationRegion, NUMBER_SHIFT, RELATIONAL_FLIP } from "../fixtures/mutation.ts";

// Mutation guard tests for the marks of an answer that never close (web/marks.js, bug 978): they take no more work than their number,
// and every text looks as the shipped Marked alone draws it.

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
	"**굵게**는 **\"따옴표\"**와 **(괄호)**입니다", "**굵게 `코드`와 [링크](https://example.com)**", "*기울임* _밑줄_ __굵은 밑줄__ ***둘 다***", "**kwargs, **/*.ts, 2 * 3 * 4, snake_case_name",
	"~문구~ ~/a~/b ~~지움~~ ~~닫지 않음", "2~15, 17~19 **2~15, 17~19**", "**a __b *c__ d**", "__a **b _c** d__", "**a*b*c", "*.* 가", "**a *b** c*", "*a **b* c**", "***a** b*", "*****a*b*** c**",
	"- **첫째:** 하나\n- 둘째 **열림\n\n> *인용* **열림\n\n| **칸** | ~~지움~~ |\n|---|---|\n| **열림 | a*b |", "**첫 줄\n둘째 줄** 끝", "👍**굵게**👍 *👍*", "**[a](b) `c**` d**", "**\\*별\\*** \\**a**",
];

const PIECES = ["*", "*", "**", "**", "***", "****", "_", "__", "___", "~", "~~", "~~", "~~~", " ", " ", " ", "\n", "a", "b", "가", "1", ".", "(", ")", "\"", "`c`", "`*`", "[l](x)", "\\*", "<b>", "👍", "a*b", "a_b", "/"];

/** [count] texts of these pieces, always the same ones. */
function texts(count: number): string[] {
	let state = 978;
	const next = (limit: number) => {
		state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fff_ffff;
		return (state >>> 8) % limit;
	};
	return Array.from({ length: count }, () => Array.from({ length: 2 + next(22) }, () => PIECES[next(PIECES.length)]).join(""));
}

export const GUARDS: readonly Guard<Modules>[] = [
	...OPEN.map(([name, text]): Guard<Modules> => ({ name: `twice-as-many-open-marks-take-twice-the-work: ${name}`, run: (m) => {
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
	{ name: "any-mix-of-marks-looks-as-marked-alone-draws-it", run: (m) => {
		const draw = answerOf(m);
		for (const text of texts(3_000)) strictEqual(draw(text), alone(text), JSON.stringify(text));
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/marks.js", anchor: "function runsOf(" },
	{ file: "web/marks.js", anchor: "function lowestSums(" },
	{ file: "web/marks.js", anchor: "export function pairedMarks(" },
	{ file: "web/diagram.js", anchor: "tokenizer: pairedMarks()", lines: 1 },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	NUMBER_SHIFT, RELATIONAL_FLIP,
	{ name: "statement-drop", pattern: /^\s*rule\.lastIndex = 0;$/g, replace: () => "" },
	{ name: "answer-swap", pattern: /\? false : undefined/g, replace: () => "? undefined : false" },
	{ name: "always-marked", pattern: /\? false : undefined/g, replace: () => "? false : false" },
	{ name: "single-tilde", pattern: /startsWith\("~~"\)/g, replace: () => 'startsWith("~")' },
	{ name: "marked-alone", pattern: /pairedMarks\(\)(?= \}\))/g, replace: () => "{}" },
];

export const load = async (_src: string, root: string): Promise<Modules> => ({
	diagram: await import(join(root, "web/diagram.js")),
	blocks: await import(join(root, "web/blockcopy.js")),
});
