// Bug 978, work 53574039: the page's Marked with web/marks.js against the same Marked alone.
//   bun run heavy test --clean-env -- bun .omo/evidence/answer-markdown-976-978-53574039/978/marks-check.ts [texts] [seed]
// First the times of one paragraph of open marks (best of three), then the HTML of random texts and of every Markdown file of the repository.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { diagramParts, type DiagramMarkdown } from "../../../../web/diagram.js";

const ROOT = join(import.meta.dir, "../../../..");
const page: { marked?: DiagramMarkdown } = {};
runInNewContext(readFileSync(join(ROOT, "web/vendor/marked.umd.js"), "utf8"), page);
const marked = page.marked!;
const now = (text: string) => diagramParts(text, marked).map((part) => "html" in part ? part.html : "[diagram]").join("");
/** diagramParts as it was before: the same splitter with the old rules. */
const old = (text: string) => {
	const Old = class extends (marked.Marked as new (options: object) => object) {
		constructor(options: object) { super({ ...options, tokenizer: { del: (src: string) => src.startsWith("~~") ? false : undefined } }); }
	};
	return diagramParts(text, { ...marked, Marked: Old } as unknown as DiagramMarkdown).map((part) => "html" in part ? part.html : "[diagram]").join("");
};

const SHAPES: readonly (readonly [string, (length: number) => string])[] = [
	["**kwargs", (n) => "**kwargs ".repeat(n).slice(0, n)], ["**/*.ts", (n) => "**/*.ts ".repeat(n).slice(0, n)], ["*a", (n) => "*a ".repeat(n).slice(0, n)],
	["_a", (n) => "_a ".repeat(n).slice(0, n)], ["~~a", (n) => "~~a ".repeat(n).slice(0, n)], ["**kwargs and one **bold** at the end", (n) => `${"**kwargs ".repeat(n).slice(0, n - 9)} **bold**`],
	["*a **b**", (n) => "*a **b** ".repeat(n).slice(0, n)], ["**a, then x*y", (n) => ("**a ".repeat(n / 16) + "x*y ".repeat(n)).slice(0, n)],
];
const best = (draw: (text: string) => string, text: string) => {
	let least = Infinity;
	for (let i = 0; i < 3; i++) { const began = performance.now(); draw(text); least = Math.min(least, performance.now() - began); }
	return least;
};
const LENGTHS = [4000, 8000, 16000, 32000];
console.log(`TIMES ms, best of three: ${LENGTHS.join(" / ")} characters`);
for (const [name, text] of SHAPES) {
	const [before, after] = [old, now].map((draw) => LENGTHS.map((n) => best(draw, text(n)).toFixed(1)).join(" / "));
	console.log(`TIME ${name}: before ${before}; after ${after}`);
}

const PIECES = ["*", "*", "**", "**", "***", "****", "*****", "_", "_", "__", "__", "___", "~", "~~", "~~", "~~~", "~~~~", " ", " ", " ", " ", "\n", "\n\n", "a", "b", "가", "1", ".", ",", "(", ")", "\"", "“", "`c`", "`*`", "`", "[l](x)", "[*l*](x)", "![a](b)",
	"\\*", "\\", "<b>", "<", ">", "&amp;", "👍", "a*b", "a_b", "/", "- ", "> ", "# ", "| ", "https://example.com/a_b", "$", "\u00a0", "́"];
const count = Number(process.argv[2] ?? 200_000), seed = Number(process.argv[3] ?? Math.floor(Math.random() * 2 ** 31));
let state = seed >>> 0;
const next = (limit: number) => { state = (Math.imul(state ^ (state >>> 15), 2_246_822_519) + 0x9e37_79b9) >>> 0; return ((state ^ (state >>> 13)) >>> 0) % limit; };
let pairs = 0, different = 0;
const check = (text: string, from: string) => {
	const html = now(text);
	if (/<(?:em|strong|del)>/.test(html)) pairs++;
	if (html !== old(text) && different++ < 5) console.log(`DIFFERENT ${from} ${JSON.stringify(text)}\n  before ${old(text)}\n  after  ${html}`);
};
for (let i = 0; i < count; i++) check(Array.from({ length: 2 + next(i % 10 === 0 ? 120 : 24) }, () => PIECES[next(PIECES.length)]).join(""), "random");
console.log(`RANDOM seed=${seed} texts=${count} with-pairs=${pairs} different=${different}`);
const files = [...new Bun.Glob("**/*.md").scanSync({ cwd: ROOT, dot: true })].filter((file) => !file.includes("node_modules/")).sort();
let blocks = 0;
for (const file of files) {
	const text = readFileSync(join(ROOT, file), "utf8");
	if (text.length > 400_000) { for (const part of text.split(/\n(?=## )/)) { check(part, file); blocks++; } } else { check(text, file); blocks++; }
	// What a reader sees while the text is still written.
	for (const cut of [0.13, 0.37, 0.61, 0.89]) { const at = Math.floor(text.length * cut); check(text.slice(Math.max(0, at - 6000), at), `${file} cut`); blocks++; }
}
console.log(`FILES files=${files.length} texts=${blocks} different-in-all=${different}`);
process.exit(different === 0 ? 0 : 1);
