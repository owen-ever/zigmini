// Bug 985, work 3b2bf7be: every text whose look changed with the fix, and why.
//   REFERENCE=<commonmark.js> bun compare.ts <folder with the old web/> <folder with the new web/> <count of random texts> <seed> [<folder for the lists>]
// The random texts and the texts of the repository are made as in ../answer-markdown-976-978-53574039/978/marks-check.ts.
// A change has a reason when the same words with a space (EM SPACE) between Hangul and the marks of the new bold words get the same look
// from the old code ("marked"), or else from commonmark.js, the reference of CommonMark ("commonmark"). Marked counts marks and gives up on
// bold words with an open "*" or "_" in them, which the reference does not. "moved": bold words of the old look are not bold any more.
// "pair": everything but the new bold words, and the words in them, looks as the old code draws it, though no single text says so in one go.
// "italics": *words* or _words_ of the old look with one mark at each end that are not italic any more.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";

const ROOT = join(import.meta.dir, "../../..");
const [oldRoot, newRoot, countArg, seedArg, out] = process.argv.slice(2);
const count = Number(countArg), seed = Number(seedArg);
const page: any = createContext({});
runInContext(readFileSync(join(ROOT, "web/vendor/marked.umd.js"), "utf8"), page);
const rules = async (root: string) => (await import(join(root, "web/marks.js"))).pairedMarks as () => object;
const [oldRules, newRules] = [await rules(oldRoot!), await rules(newRoot!)];
const renderer = (make: () => object) => new page.marked.Marked({ gfm: true, breaks: true, tokenizer: make() });
const inline = (make: () => object, text: string): string => renderer(make).parseInline(text);

const judge = (() => {
	const context: any = createContext({ console });
	runInContext(readFileSync(process.env.REFERENCE!, "utf8"), context);
	const [parser, writer] = [new context.commonmark.Parser(), new context.commonmark.HtmlRenderer({ softbreak: "<br>" })];
	return (text: string): string => writer.render(parser.parse(text)).trim().replace(/^<p>|<\/p>$/g, "").replaceAll(" />", ">");
})();
const plain = (html: string) => html.replaceAll("&#39;", "'").replace(/\s+/g, " ");

const SP = "\u2003", CJK = "\\p{Script=Hangul}\\p{Script=Han}\\p{Script=Hiragana}\\p{scx=Katakana}";
const LETTER_BEHIND = new RegExp(`^[${CJK}]`, "u"), LETTER_BEFORE = new RegExp(`[${CJK}]$`, "u"), MARK_BEFORE = /[\p{P}\p{S}]$/u, MARK_BEHIND = /^[\p{P}\p{S}]/u;

/** The texts whose words Marked reads for marks: paragraphs, headings, items and cells. The fix does not touch how blocks are found. */
function* containers(tokens: any[]): Generator<string> {
	for (const token of tokens) {
		if (token.type === "table") for (const cell of [...token.header, ...token.rows.flat()]) yield cell.text;
		else if (token.type === "list") for (const item of token.items) yield* containers(item.tokens);
		else if (token.type === "blockquote") yield* containers(token.tokens);
		else if (token.tokens) yield token.text;
	}
}

interface Bold { from: number; to: number; text: string }
/** The bold words of a text by their places. A token lies where the raw texts before it end. */
function marked(kind: "strong" | "em", tokens: any[], from = 0): Bold[] {
	const found: Bold[] = [];
	for (const token of tokens) {
		if (token.type === kind) found.push({ from, to: from + token.raw.length, text: token.raw });
		if (token.tokens) found.push(...marked(kind, token.tokens, from + Math.max(0, token.raw.indexOf(token.text))));
		from += token.raw.length;
	}
	return found;
}

interface Change { source: string; text: string; before: string; after: string; edges: string[]; reason: "marked" | "commonmark" | "pair" | null; moved: string[]; italics: string[] }
/** The look when each of [pairs] is one thing for the rest of the text and a text of its own inside. */
function apart(text: string, pairs: readonly Bold[], from: number, to: number): string {
	const within = pairs.filter((one) => one.from >= from && one.to <= to), outer = within.filter((one) => !within.some((other) => other !== one && other.from <= one.from && other.to >= one.to));
	let source = "", at = from;
	for (const [index, one] of outer.entries()) { source += `${text.slice(at, one.from)}⦃${index}⦄`; at = one.to; }
	return inline(oldRules, source + text.slice(at, to)).replace(/⦃(\d+)⦄/g, (_, index: string) => `<strong>${apart(text, within, outer[Number(index)]!.from + 2, outer[Number(index)]!.to - 2)}</strong>`);
}
function changeOf(source: string, text: string): Change | undefined {
	const [before, after] = [inline(oldRules, text), inline(newRules, text)];
	if (before === after) return undefined;
	const [old, now] = [oldRules, newRules].map((make) => new page.marked.Lexer({ gfm: true, breaks: true, tokenizer: tokenizerOf(make) }).inlineTokens(text) as any[]);
	const [was, is] = [old!, now!].map((tokens) => marked("strong", tokens).filter((one) => one.text.startsWith("**")));
	const slanted = marked("em", now!);
	const italics = marked("em", old!).filter(({ from, to, text: raw }) => ![text[from - 1], raw[1], raw.at(-2), text[to]].includes(raw[0]) && !slanted.some((one) => one.from === from && one.to === to)).map((one) => one.text);
	const spaces = new Set<number>(), edges: string[] = [], fresh: Bold[] = [];
	for (const one of is!) {
		const { from, to } = one, known = spaces.size;
		const [front, first, last, behind] = [text.slice(0, from), text.slice(from + 2), text.slice(0, to - 2), text.slice(to)];
		if (LETTER_BEFORE.test(front) && MARK_BEHIND.test(first) && !/^[*~]/.test(first)) { spaces.add(from); edges.push(`가**${[...first][0]}`); }
		if (LETTER_BEHIND.test(behind) && MARK_BEFORE.test(last) && !/[*~]$/.test(last)) { spaces.add(to); edges.push(`${[...last].at(-1)}**가`); }
		if (spaces.size > known) fresh.push(one);
	}
	let spaced = "", at = 0;
	for (const place of [...spaces].sort((a, b) => a - b)) { spaced += text.slice(at, place) + SP; at = place; }
	spaced += text.slice(at);
	const reason = inline(oldRules, spaced).replaceAll(SP, "") === after ? "marked" : plain(judge(spaced).replaceAll(SP, "")) === plain(after) ? "commonmark" : apart(text, fresh, 0, text.length) === after ? "pair" : null;
	return { source, text, before, after, edges, reason, italics, moved: was!.filter((one) => !is!.some((other) => other.from <= one.from && other.to >= one.to)).map((one) => one.text) };
}
/** What Marked.use makes of a tokenizer of rules: `false` asks the original one. */
function tokenizerOf(make: () => object) {
	const tokenizer = new page.marked.Tokenizer({ gfm: true, breaks: true });
	for (const [name, rule] of Object.entries(make()) as [string, (...args: any[]) => unknown][]) {
		const original = tokenizer[name];
		tokenizer[name] = (...args: any[]) => { const token = rule.apply(tokenizer, args); return token === false ? original.apply(tokenizer, args) : token; };
	}
	return tokenizer;
}

const changes: Change[] = [];
const totals: Record<string, { texts: number; changed: number }> = {};
let unlocated = 0;
function check(source: string, name: string, text: string) {
	const total = totals[source] ??= { texts: 0, changed: 0 };
	total.texts++;
	const tokens = renderer(oldRules).lexer(text);
	const [before, after] = [oldRules, newRules].map((make) => { const one = renderer(make); return one.parser(one.lexer(text)); });
	if (before === after) return;
	total.changed++;
	const found = [...containers(tokens)].map((part) => changeOf(name, part)).filter((change) => change !== undefined);
	if (found.length === 0) { unlocated++; console.log(`UNLOCATED ${name} ${JSON.stringify(text.slice(0, 300))}`); }
	changes.push(...found);
}

const PIECES = ["*", "*", "**", "**", "***", "****", "*****", "_", "_", "__", "__", "___", "~", "~~", "~~", "~~~", "~~~~", " ", " ", " ", " ", "\n", "\n\n", "a", "b", "가", "1", ".", ",", "(", ")", "\"", "“", "`c`", "`*`", "`", "[l](x)", "[*l*](x)", "![a](b)",
	"\\*", "\\", "<b>", "<", ">", "&amp;", "👍", "a*b", "a_b", "/", "- ", "> ", "# ", "| ", "https://example.com/a_b", "$", "\u00a0", "́"];
let state = seed >>> 0;
const next = (limit: number) => { state = (Math.imul(state ^ (state >>> 15), 2_246_822_519) + 0x9e37_79b9) >>> 0; return ((state ^ (state >>> 13)) >>> 0) % limit; };
const HANGUL_PIECES = ["가", "가", "나는", "은", "**", "**", "**", "**", "**", "*", "***", "_", " ", " ", " ", "\n", "\"", "\"", "(", ")", ".", ",", "%", ":", "/", "`c`", "[l](x)", "“", "”", "~~", "a", "👍", ...(process.env.CJK_PIECES ? ["の", "的", "ー", "「", "」", "。"] : [])];
for (const [source, pieces] of [["random", PIECES], ["random-hangul", HANGUL_PIECES]] as const) {
	for (let i = 0; i < count; i++) check(source, source, Array.from({ length: 2 + next(i % 10 === 0 ? 120 : 24) }, () => pieces[next(pieces.length)]).join(""));
}
const files = [...new Bun.Glob("**/*.md").scanSync({ cwd: ROOT, dot: true })].filter((file) => !file.includes("node_modules/")).sort();
for (const file of process.env.NO_FILES ? [] : files) {
	const text = readFileSync(join(ROOT, file), "utf8");
	for (const part of text.length > 400_000 ? text.split(/\n(?=## )/) : [text]) check("files", file, part);
	// What a reader sees while the text is still written.
	for (const cut of [0.13, 0.37, 0.61, 0.89]) { const at = Math.floor(text.length * cut); check("files", `${file} cut`, text.slice(Math.max(0, at - 6000), at)); }
}

const report: string[] = [`seed=${seed} random=${count} files=${files.length}`];
for (const [source, { texts, changed }] of Object.entries(totals)) report.push(`TEXTS ${source}: ${texts}, changed ${changed}`);
for (const source of ["random", "random-hangul", "files"]) {
	const all = changes.filter((change) => (change.source.startsWith("random") ? change.source : "files") === source);
	const unique = [...new Map(all.map((change) => [change.text, change])).values()];
	const edges: Record<string, number> = {};
	for (const change of unique) for (const edge of new Set(change.edges)) edges[edge] = (edges[edge] ?? 0) + 1;
	report.push(`PARTS ${source}: ${unique.length} different paragraphs, headings, items or cells changed; reason marked ${unique.filter((change) => change.reason === "marked").length}, commonmark ${unique.filter((change) => change.reason === "commonmark").length}, pair ${unique.filter((change) => change.reason === "pair").length}, none ${unique.filter((change) => change.reason === null).length}; with bold words that moved ${unique.filter((change) => change.moved.length > 0).length}; with italics lost ${unique.filter((change) => change.italics.length > 0).length}`);
	report.push(`EDGES ${source}: ${Object.entries(edges).sort((a, b) => b[1] - a[1]).map(([edge, number]) => `${JSON.stringify(edge)} ${number}`).join(", ")}`);
	if (out) { mkdirSync(out, { recursive: true }); writeFileSync(join(out, `changed-${source}.json`), JSON.stringify(unique, null, 1)); }
}
report.push(`UNLOCATED ${unlocated}`);
console.log(report.join("\n"));
