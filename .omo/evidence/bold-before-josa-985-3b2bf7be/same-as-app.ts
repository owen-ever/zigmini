// Bug 985, work 3b2bf7be: which words are bold in the app, in my own bubble on the web, and in an answer on the web before and after the fix.
//   bun same-as-app.ts <folder with the old web/> <folder with the new web/>
// The app's rule is the regular expression INLINE, read from Theme.kt. My own bubble is web/typed.js itself. Every line with "**" in the
// Markdown files of the repository is compared, and sentences made of the pieces below.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import { typedMarkdown } from "../../../web/typed.js";

const ROOT = join(import.meta.dir, "../../..");
const page: any = createContext({});
runInContext(readFileSync(join(ROOT, "web/vendor/marked.umd.js"), "utf8"), page);
const [oldRules, newRules] = await Promise.all(process.argv.slice(2, 4).map(async (root) => (await import(join(root, "web/marks.js"))).pairedMarks as () => object));

const kotlin = readFileSync(join(ROOT, "android/app/src/main/kotlin/dev/zigmini/app/ui/Theme.kt"), "utf8");
const source = (name: string) => new RegExp(`val ${name}\\b[^=]*= (?:Regex\\()?"((?:[^"\\\\]|\\\\.)*)"`).exec(kotlin)?.[1];
const parts = Object.fromEntries(["MARKDOWN_LINK", "WEB_ADDRESS"].map((name) => [name, source(name) ?? "(?!)"]));
const INLINE = new RegExp(source("INLINE")!.replace(/\$(\w+)/g, (_, name: string) => parts[name]!).replaceAll("\\\\", "\\").replaceAll('\\"', '"'), "gi");

const app = (line: string) => [...line.matchAll(INLINE)].map((found) => found[1]).filter((bold) => bold !== undefined);
const strong = (tokens: any[]): string[] => tokens.flatMap((token) => token.type === "strong" ? [token.text] : token.tokens ? strong(token.tokens) : []);
const inline = (Marked: any, options: object) => (line: string) => { const one = new Marked(options); return strong(one.lexer(line)); };
const gfm = { gfm: true, breaks: true };
const looks: Record<string, (line: string) => string[]> = {
	"내 말풍선(웹)": inline(typedMarkdown(page.marked).Marked, gfm),
	"답(웹) 고치기 전": inline(page.marked.Marked, { ...gfm, tokenizer: oldRules!() }), "답(웹) 고친 뒤": inline(page.marked.Marked, { ...gfm, tokenizer: newRules!() }),
};
// A rule keeps its paragraphs by their text, so one renderer for all lines is right; new ones keep the memory small.
const show = (found: readonly string[]) => found.length > 0 ? found.map((one) => `[${one}]`).join(" ") : "없음";

const TABLE = ['**"제목"**은', "**(괄호)**는", "**50%**로", "**끝.**그리고", "**`bun test`**를", "**[안내](https://example.com)**를", "**「이름」**을", "**👍**는", '이것은**"제목"**입니다', "2개**(중요)**의", '이것은**"가"**이고 저것은**"나"**입니다', "**굵게**는", "**「重要」**は",
	"**kwargs를 씁니다", "**/*.ts와 src/**/*.js를", "2 * 3 * 4", "snake_case_name은", "`**(가)**`는", "**kwargs 예:**가**는", "**굵게 **는", "***\"가\"***는", '*"가"*는'];
console.log(`| 글 | 앱의 답 | ${Object.keys(looks).join(" | ")} |\n|${" --- |".repeat(5)}`);
for (const line of TABLE) console.log(`| \`\` ${line} \`\` | ${[app(line), ...Object.values(looks).map((look) => look(line))].map(show).join(" | ")} |`.replaceAll("|", "|"));

const files = [...new Bun.Glob("**/*.md").scanSync({ cwd: ROOT, dot: true })].filter((file) => !file.includes("node_modules/"));
const lines = new Set<string>();
for (const file of files) for (const line of readFileSync(join(ROOT, file), "utf8").split("\n")) {
	const text = line.replace(/^\s*(?:[-*+]|\d+\.|>|#{1,6})\s+(?:\[[ x]\]\s+)?/, "").trim();
	if (text.includes("**") && !text.startsWith("|") && text.length < 5_000) lines.add(text);
}
const PIECES = [["이것은", "이것은 ", "값은", " (", " ", ""], ['"제목"', "(중요)", "50%", "끝.", "`bun test`", "[안내](https://example.com)", "「이름」", "굵게", "글 (괄호)", "-1", "👍"], ["은", "를 ", " ", ", ", ".", "이고", ") "]] as const;
let state = 985;
const one = (of: readonly string[]) => { state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fff_ffff; return of[(state >>> 8) % of.length]!; };
const made = new Set(Array.from({ length: 5_000 }, () => Array.from({ length: 1 + Number(one(["0", "1", "2", "3"])) }, () => `${one(PIECES[0])}**${one(PIECES[1])}**${one(PIECES[2])}`).join("").trim()));
const left: string[] = [];
for (const [name, set] of [["저장소의 줄", lines], ["만든 문장", made]] as const) {
	const same: Record<string, number> = {};
	for (const line of set) {
		const bold = JSON.stringify(app(line));
		for (const [look, draw] of Object.entries(looks)) {
			if (JSON.stringify(draw(line)) === bold) same[look] = (same[look] ?? 0) + 1;
			else if (look === "답(웹) 고친 뒤") left.push(`${name}: ${line.slice(0, 400)}\n    앱 ${show(app(line))}\n    웹 ${show(draw(line))}`);
		}
	}
	console.log(`SAME AS THE APP, ${name} ${set.size}: ${Object.entries(same).map(([look, count]) => `${look} ${count}`).join(", ")}`);
}
if (process.argv[4]) await Bun.write(process.argv[4], left.join("\n"));
console.log(`NOT SAME after the fix: ${left.length}`);
