#!/usr/bin/env bun
// Bug 978: compares published Marked builds on the web page's own rendering paths. Run from anywhere:
//   bun compare.ts [--mode=all|time|looks] [--seed=978] [--random=20000] [--files=<first n .md files>] [--out=<folder>] [--between=<file,...>]
//                  [--reference=<commonmark.js>] <base marked.umd.js> <candidate marked.umd.js>...
// The first file is the base. --between: more builds, used only to name the release where a look changed.
// --reference: the UMD build of commonmark.js, the judge of plain CommonMark texts.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import { copyableMarkdown } from "../../../../web/blockcopy.js";
import { diagramParts } from "../../../../web/diagram.js";
import { typedMarkdown } from "../../../../web/typed.js";

const ROOT = join(import.meta.dir, "../../../..");
const flags = new Map<string, string>();
const files: string[] = [];
for (const arg of Bun.argv.slice(2)) {
	const flag = /^--([\w-]+)=(.*)$/s.exec(arg);
	if (flag) flags.set(flag[1]!, flag[2]!);
	else files.push(arg);
}
const MODE = flags.get("mode") ?? "all";
const SEED = Number(flags.get("seed") ?? 978);
const RANDOM = Number(flags.get("random") ?? 20_000);
const FILES = Number(flags.get("files") ?? Infinity);
const OUT = flags.get("out") ?? import.meta.dir;
if (files.length < 2) throw new Error("usage: compare.ts <base marked.umd.js> <candidate marked.umd.js>...");
mkdirSync(OUT, { recursive: true });

type Markdown = any;
interface Build { readonly version: string; readonly markdown: Markdown; readonly raw: () => string }

/** The build as the page gets it: a script in a realm of its own. */
function load(file: string): Build {
	const source = readFileSync(file, "utf8");
	const context: any = createContext({});
	runInContext(source, context);
	let tokens: any[] = [];
	class Marked extends context.marked.Marked {
		lexer(text: string) { return tokens = super.lexer(text); }
	}
	return {
		version: /marked v(\d+\.\d+\.\d+)/.exec(source)![1]!, raw: () => tokens.map((token) => token.raw).join(""),
		markdown: { ...context.marked, Marked, Renderer: context.marked.Renderer },
	};
}

// ---- The three paths of the page -------------------------------------------------------------------------------------

const joined = (parts: readonly any[]) => parts.map((part) => "html" in part ? part.html : `<figure>${part.source}</figure>`).join("\u0001");
function copyable(text: string, rules: Markdown): string {
	const { markdown, texts } = copyableMarkdown(rules);
	const html = joined(diagramParts(text, markdown)).replace(/ data-copy-block="[^"]*"/g, " data-copy-block");
	// What the copy buttons hand over counts too.
	return `${html}\u0002${[...texts.values()].join("\u0003")}`;
}
const PATHS: Record<string, (text: string, markdown: Markdown) => string> = {
	answer: (text, markdown) => joined(diagramParts(text, markdown)),
	copyable,
	typed: (text, markdown) => copyable(text, typedMarkdown(markdown)),
};
const PATH_NAMES = Object.keys(PATHS);
function draw(path: string, text: string, build: Build): string {
	try {
		return PATHS[path]!(text, build.markdown);
	} catch (error) {
		return `THROWS ${(error as Error).message.split("\n")[0]}`;
	}
}

/** The same look has the same key: quotes decoded, white space outside <pre> collapsed. */
const look = (html: string) => html.split(/(<pre[\s\S]*?<\/pre>)/).map((piece, index) => index % 2 === 1 ? piece
	: piece.replace(/[ \t\n]+/g, " ").replace(/ ?(<\/?(?:p|ul|ol|li|blockquote|h\d|hr|table|thead|tbody|tr|td|th|pre|br)\b[^>]*>) ?/g, "$1")).join("")
	.replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();

// ---- Time -----------------------------------------------------------------------------------------------------------

const LENGTHS = [4_000, 8_000, 16_000, 32_000];
const repeated = (piece: string) => (length: number) => piece.repeat(Math.ceil(length / piece.length)).slice(0, length).trimEnd();
const SHAPES: readonly [string, (length: number) => string][] = [
	["`**kwargs `", repeated("**kwargs ")],
	["`**/*.ts `", repeated("**/*.ts ")],
	["`*a `", repeated("*a ")],
	["`_a `", repeated("_a ")],
	["`**kwargs ` + 끝에 `**bold**`", (length) => `${repeated("**kwargs ")(length - 9)} **bold**`],
	["`~~a `", repeated("~~a ")],
	["`**a *b _c `", repeated("**a *b _c ")],
	["`*a **b** `", repeated("*a **b** ")],
];

function measure() {
	const rows: any[] = [];
	for (const file of files) {
		const timed = load(file);
		PATHS.answer!("warm **up** *the* parser ".repeat(200), timed.markdown);
		for (const [shape, make] of SHAPES) {
			for (const length of LENGTHS) {
				const text = make(length);
				let best = Infinity;
				for (let run = 0; run < 3; run++) {
					const from = performance.now();
					PATHS.answer!(text, timed.markdown);
					best = Math.min(best, performance.now() - from);
				}
				rows.push({ version: timed.version, shape, length, ms: Number(best.toFixed(2)) });
			}
			const [, b, , d] = rows.slice(-4);
			// The mean of the last two doublings of the text: about 2 times the time is linear, 4 times is quadratic.
			const linear = Math.sqrt(d.ms / b.ms) < 3;
			for (const row of rows.slice(-4)) row.linear = linear;
			console.log([timed.version, shape, ...rows.slice(-4).map((row) => `${row.ms}ms`), linear ? "LINEAR" : "NOT LINEAR"].join("\t"));
		}
	}
	writeFileSync(join(OUT, "times.json"), `${JSON.stringify(rows, null, "\t")}\n`);
}

// ---- Texts ----------------------------------------------------------------------------------------------------------

function random(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
	};
}
const next = random(SEED);
const below = (count: number) => Math.floor(next() * count);

const HAND = [
	"**굵게**는 이렇게 씁니다.", "이것은 **중요**합니다. **'중요'**는 이것입니다.", "**\"따옴표\"**가 있는 글", "**(괄호)**는 어떻게 되나요?", "**굵게(괄호)**는 어떻게 되나요?",
	"**`코드`**를 봅니다.", "**`src/main.ts`의 값**을 고쳤습니다.", "**파일: `a.ts`**입니다.", "**확인됨:** 값이 다릅니다.", "**확인됨(코드)**: 값", "**「이름」**을 눌러 주세요.", "**1.5배**로 늘었습니다.",
	"*기울임*은 이렇게", "***둘 다***는", "**굵은 *기울임* 글**입니다", "**굵은 *기울임***입니다", "*기울임 **굵게***입니다", "_밑줄_은", "__굵게__는", "snake_case_name 과 __init__ 그리고 _private",
	"2 * 3 * 4 = 24", "2*3*4", "a ** b ** c", "f(**kwargs)와 g(*args)", "`**kwargs`와 **kwargs", "src/**/*.ts 와 test/**/*.ts", "src/**/*.ts", "**/*.ts", "**닫지 않은 굵게", "*닫지 않은 기울임", "** 공백 **", "**굵게 **", "** 굵게**",
	"- **항목:** 설명\n- **다른 항목** - 설명", "- 하나\n  - 둘\n    ```ts\n    const a = 1;\n    ```\n  - 셋\n- 넷", "1. 하나\n\n   ```sh\n   ls\n   ```\n\n2. 둘", "1. 하나\n   - 둘\n   - 셋\n2. 넷", "- 하나\n\n  문단\n- 둘",
	"- 하나\n둘째 줄\n- 셋", "- [ ] 할 일\n- [x] 한 일", "* 하나\n* 둘", "+ 하나\n+ 둘", "- 하나\n    - 넷 칸 들여쓰기\n- 둘", "- 하나\n\t- 탭\n- 둘", "글 바로 뒤\n- 목록", "글 바로 뒤\n1. 목록", "글 바로 뒤\n2. 목록",
	"| 이름 | 값 |\n| --- | --- |\n| **굵게** | `a|b` |\n| a \\| b | 2 |", "| 이름 | 값 |\n|---|---:|\n| `a \\| b` | **1**은 |\n뒤 글", "표:\n| 이름 | 값 |\n| --- | --- |\n| 1 | 2 |", "| 하나 |\n| --- |\n| 둘 |", "| a | b |\n| - | - |\n| 1 |",
	"> 인용\n> - 하나\n> - 둘\n\n글", "> 인용\n이어지는 줄", "> - 하나\n이어지는 줄", "> ```\n> code\n> ```\n뒤 글", "> # 제목\n이어지는 줄", "> 인용\n>\n> 둘째 문단\n> > 안쪽 인용\n> 바깥", "> 하나\n\n> 둘",
	"[이름](https://example.com/a_(b))은", "[이름](https://example.com/a(b)c \"제목\")", "[이름](<https://example.com/a b>)", "[이름](https://example.com/a(b)", "[**굵은** 이름](https://example.com)입니다", "[`코드`](https://example.com)를", "[이름](docs/a.md#제목-이름)",
	"https://example.com/경로는", "https://example.com 입니다", "https://example.com입니다.", "(https://example.com/a)", "https://example.com/a_b_c?d=1&e=2.", "주소는 https://example.com/a**입니다", "**https://example.com/a**", "www.example.com을 보세요", "<https://example.com>을", "a@example.com으로", "http://127.0.0.1:8080/a",
	"![그림](https://example.com/a.png)입니다", "![그림 **굵게**](a.png \"제목\")", "~~취소~~는", "~하나~ 물결", "3~4개, 5~6개", "~~취소 ~안~ 취소~~", "**~~굵은 취소~~**는", "~~**굵은 취소**~~는", "10~20 **굵게** ~~취소~~",
	"<div>글</div>", "값은 <이름>입니다", "Map<string, number>를", "a < b && c > d", "<b>굵게</b>는", "<!-- 주석 -->\n글", "<details>\n<summary>접기</summary>\n\n**글**\n\n</details>", "&lt;div&gt; &amp; &copy; &#39;", "&amp;lt;", "<br>",
	"글[^1]\n\n[^1]: 각주", "[1]: https://example.com\n\n[1] 참고", "[이름][ref]\n\n[ref]: https://example.com \"제목\"", "[ ] 빈 칸", "[글]", "배열[0][1]", "a[i](b)",
	"첫 줄\r\n둘째 줄\r\n\r\n- 하나\r\n- 둘\r\n\r\n```sh\r\nls\r\n```", "**굵게**\r\n글", "# 제목\n글", "#제목 아님", "# 제목 #", "제목\n===", "제목\n---\n글", "글\n\n---\n\n글", "***", "* * *", "```ts\nconst a = `b`;\n```", "```\n닫지 않은 코드", "~~~\ncode\n~~~", "    들여쓴 코드\n", "``a`b``", "`a", "`` ` ``",
	"줄 끝 공백  \n다음 줄", "줄 끝 역슬래시\\\n다음 줄", "\\*별표\\*", "\\**글**", "C:\\dir\\**", "**굵게\\**", "**a\\*b**는", "`a\\`**굵게**", "2개**(중요)**의", "값**은 `x`**이다", "가**나**다", "가*나*다", "a**b**c", "a*b*c", "a_b_c", "a__b__c", "**가****나**", "**가** **나**", "**가**, **나**, **다**", "*가**나**다*", "**가*나*다**", "**가*나**", "*가**나*", "**가 *나 다**", "*가 **나 다*", "***가** 나*", "***가* 나**", "****가****", "**가***", "***가**", "_가 **나**_", "**_가_**는", "*__가__*는", "_*가*_", "**가:**나", "**가.**나", "**가**.나", "\"**가**\"나", "(**가**)나", "**가**(나)", "**가**`나`", "`가`**나**", "**[가](https://example.com)**는", "**가 [나](https://example.com/a_b)**는", "**<가>**는", "*<a>*는", "**가\n나**다", "**가\n\n나**", "**가** — **나**", "→ **가** → 나", "✅ **완료**입니다", "**✅ 완료**입니다", "**100%**입니다", "**$HOME**은", "**~/a**는", "**-1**은", "**#978**은", "**버그 978.** 글", "**v18.0.14**→**v18.1.3**",
];

const PIECES = [
	"가", "나는", "글", "word", "a", "b1", "1", "2", " ", " ", " ", " ", "\n", "\n", "\n\n", "\r\n", "*", "*", "**", "**", "**", "***", "_", "__", "~", "~~", "`", "``", "\\", "(", ")", "[", "]", "[가](https://example.com)", "[b](a_(b))", "](https://example.com/x)", "![그림](a.png)",
	"https://example.com/a", "www.example.com", "a@example.com", "<", ">", "<b>", "</b>", "<div>", "</div>", "<br>", "<!-- c -->", "&amp;", "&lt;", "&", "'", "\"", ".", ",", ":", "!", "?", "|", " | ", "\n| a | b |\n| --- | --- |\n| 1 | **2** |\n", "\n- ", "\n- ", "\n  - ", "\n    - ", "\n1. ", "\n2. ", "\n* ", "\n> ", "\n> ", "\n> - ", "\n# ", "\n---\n", "\n===\n", "\n```ts\n", "\n```\n", "\n    ", "\n  ", "\t", "  \n",
	"**굵게**는", "**굵게:** ", "**`코드`**", "`a|b`", "`코드`", "*기울임*", "***둘***", "__init__", "snake_case", "**kwargs", "**/*.ts", "2 * 3", "~~취소~~", "[^1]", "[ref]", "\n[ref]: https://example.com\n", "- [ ] ", "—", "→", "✅", "「", "」",
];

interface Text { readonly source: string; readonly text: string }

/** Seeded cuts of a text: a streaming answer is an unfinished text. */
function cuts(text: string, count: number): string[] {
	const ends = new Set<number>();
	for (let index = 0; index < count && text.length > 1; index++) ends.add(1 + below(text.length - 1));
	return [...ends].map((end) => text.slice(0, end));
}

/** The string literals of the web tests that hold a Markdown mark. */
function testTexts(): string[] {
	const names = execFileSync("git", ["-C", ROOT, "ls-files", "test/unit/*web*.ts"], { encoding: "utf8" }).trim().split("\n");
	const found = new Set<string>();
	for (const name of names) {
		const source = readFileSync(join(ROOT, name), "utf8");
		if (!/marked|markdown/i.test(source)) continue;
		for (const [literal] of source.matchAll(/"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g)) {
			const text = literal.slice(1, -1).replace(/\$\{[^}]*\}/g, "x").replace(/\\(u[\da-f]{4}|[\s\S])/gi, (_, code: string) =>
				code.length === 5 ? String.fromCharCode(Number.parseInt(code.slice(1), 16)) : ({ n: "\n", r: "\r", t: "\t" } as Record<string, string>)[code] ?? code);
			if (text.length > 2 && /[*_~`#>|[\]<-]/.test(text)) found.add(text);
		}
	}
	return [...found];
}

function* texts(): Generator<Text> {
	const seen = new Set<string>();
	const fresh = (source: string, text: string): Text[] => {
		const key = `${source.startsWith("random") ? "r" : "c"}${Bun.hash(text)}`;
		if (text === "" || seen.has(key)) return [];
		seen.add(key);
		return [{ source, text }];
	};
	for (const text of HAND) {
		yield* fresh("hand", text);
		for (let end = 1; end < text.length; end++) yield* fresh("hand-cut", text.slice(0, end));
	}
	const { cases } = JSON.parse(readFileSync(join(ROOT, "android/core/src/test/resources/typed-message.json"), "utf8")) as { cases: { typed: string }[] };
	for (const text of [...cases.map((item) => item.typed), ...testTexts()]) {
		yield* fresh("tests", text);
		for (const cut of cuts(text, 4)) yield* fresh("tests-cut", cut);
	}
	const names = execFileSync("git", ["-C", ROOT, "ls-files", "-z", "*.md"], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\0").filter(Boolean);
	for (const name of names.slice(0, FILES)) {
		const whole = readFileSync(join(ROOT, name), "utf8");
		for (const block of whole.split(/\n(?:[ \t]*\n)+/)) {
			const made = fresh("repo-block", block);
			yield* made;
			if (made.length > 0) for (const cut of cuts(block, 3)) yield* fresh("repo-block-cut", cut);
		}
		yield* fresh("repo-whole", whole);
		for (const cut of cuts(whole, 3)) yield* fresh("repo-whole-cut", cut);
	}
	for (let index = 0; index < RANDOM; index++) {
		let text = "";
		for (let size = 2 + below(14); size > 0; size--) text += PIECES[below(PIECES.length)];
		yield* fresh("random", text);
		for (const cut of cuts(text, 3)) yield* fresh("random-cut", cut);
	}
}

// ---- Looks ----------------------------------------------------------------------------------------------------------

/** The shortest text (by leaving pieces out) for which [differs] still holds. */
function shrink(text: string, differs: (text: string) => boolean): string {
	let units = text.length > 400 ? text.split(/(?<=\n)/) : [...text];
	for (;;) {
		for (let size = Math.ceil(units.length / 2); size >= 1; size = size === 1 ? 0 : Math.ceil(size / 2)) {
			for (let at = 0; at < units.length; ) {
				const rest = [...units.slice(0, at), ...units.slice(at + size)];
				if (rest.length > 0 && differs(rest.join(""))) units = rest;
				else at += size;
			}
		}
		const short = units.join("");
		const letters = [...short];
		if (units.length === letters.length || letters.length > 3_000) return short;
		units = letters;
	}
}

/** Shrunken texts of one kind share a key: letters, digits and Hangul lose their identity. */
const kind = (text: string) => text.replace(/[\uac00-\ud7a3]+/g, "가").replace(/[A-Za-z]+/g, "a").replace(/\d+/g, "1");

function looks() {
	const builds = files.map((file) => load(file));
	const [base, ...candidates] = builds as [Build, ...Build[]];
	const steps = [...builds, ...(flags.get("between")?.split(",") ?? []).map((file) => load(file))]
		.sort((a, b) => Bun.semver.order(a.version, b.version));
	const reference = flags.get("reference");
	let judge: ((text: string) => string) | null = null;
	if (reference) {
		const context: any = createContext({ console });
		runInContext(readFileSync(reference, "utf8"), context);
		const parser = new context.commonmark.Parser();
		const writer = new context.commonmark.HtmlRenderer({ softbreak: "<br>" });
		judge = (text) => look((writer.render(parser.parse(text)) as string).replace(/ \/>/g, ">"));
	}
	const counts = new Map<string, number>();
	const add = (key: string, by = 1) => counts.set(key, (counts.get(key) ?? 0) + by);
	const records: any[] = [];
	const rawLoss: any[] = [];
	for (const { source, text } of texts()) {
		add(`texts|${source}`);
		// diagramParts finds each token by its raw text, so the raws have to add up to the text.
		const normalized = text.replace(/\r\n?/g, "\n");
		const answers = builds.map((build) => {
			const html = draw("answer", text, build);
			const raw = build.raw();
			if (raw !== normalized) {
				add(`raw|${build.version}|${source}`);
				if (text.length < 200 && rawLoss.filter((item) => item.version === build.version).length < 40) rawLoss.push({ version: build.version, source, text, raw });
			}
			return html;
		});
		for (const path of PATH_NAMES) {
			const old = path === "answer" ? answers[0]! : draw(path, text, base);
			for (const [index, build] of candidates.entries()) {
				const html = path === "answer" ? answers[index + 1]! : draw(path, text, build);
				if (html === old) continue;
				add(`html|${build.version}|${path}|${source}`);
				if (look(html) === look(old)) continue;
				add(`look|${build.version}|${path}|${source}`);
				records.push({ version: build.version, path, source, text });
			}
		}
	}

	// The release that changed the look, the shortest text that shows it, and the judge's opinion of that text.
	const kinds = new Map<string, any>();
	const known = new Map<string, any[]>();
	const spent = new Map<string, number>();
	for (const { version, path, source, text } of records) {
		// The copyable path repeats the answer path; its own differences show in the counts.
		if (path === "copyable") continue;
		const id = `${path}|${Bun.hash(text)}`;
		if (!known.has(id)) {
			const all = steps.map((step) => look(draw(path, text, step)));
			const found: any[] = [];
			for (let index = 1; index < steps.length; index++) {
				if (all[index] === all[index - 1]) continue;
				const [from, to] = [steps[index - 1]!, steps[index]!];
				// Every text is compared and counted; only the shortening of long ones, which costs hundreds of renders, has a limit.
				const [size, limit] = text.length <= 200 ? ["short", 2_000] : text.length <= 3_000 ? ["middle", 150] : ["long", 5];
				const budget = `${path}|${to.version}|${source}|${size}`;
				if ((spent.get(budget) ?? 0) >= limit || text.length > 60_000) { found.push({ step: to.version, short: null }); continue; }
				spent.set(budget, (spent.get(budget) ?? 0) + 1);
				const differs = (part: string) => look(draw(path, part, from)) !== look(draw(path, part, to));
				const short = shrink(text, differs);
				const [before, after] = [draw(path, short, from), draw(path, short, to)];
				const right = judge && path === "answer" ? judge(short) : null;
				found.push({ step: to.version, short, before, after,
					verdict: right === null ? "-" : look(after) === right ? "new" : look(before) === right ? "old" : "neither", right });
			}
			known.set(id, found);
		}
		for (const change of known.get(id)!) {
			if (Bun.semver.order(change.step, version) > 0) continue;
			add(`step|${version}|${path}|${change.step}|${source}`);
			const key = `${path}|${change.step}|${change.short === null ? "(not shortened)" : kind(change.short)}`;
			const entry = kinds.get(key) ?? { path, ...change, seen: {} };
			(entry.seen[version] ??= {})[source] = (entry.seen[version][source] ?? 0) + 1;
			entry.from ??= text.length <= 300 ? text : undefined;
			kinds.set(key, entry);
		}
	}
	const sorted = [...counts].sort(([a], [b]) => a < b ? -1 : 1);
	console.log(`seed ${SEED}, random texts ${RANDOM}`);
	for (const [key, count] of sorted) console.log(`${key}\t${count}`);
	const total = (entry: any) => Object.values(entry.seen as Record<string, Record<string, number>>).reduce((sum, one) => sum + Object.values(one).reduce((a, b) => a + b, 0), 0);
	const list = [...kinds.values()].sort((a, b) => total(b) - total(a));
	console.log(`kinds\t${list.length}`);
	writeFileSync(join(OUT, "looks-counts.json"), `${JSON.stringify(Object.fromEntries(sorted), null, "\t")}\n`);
	writeFileSync(join(OUT, "looks-kinds.json"), `${JSON.stringify(list, null, "\t")}\n`);
	writeFileSync(join(OUT, "looks-raw.json"), `${JSON.stringify(rawLoss, null, "\t")}\n`);
	writeFileSync(join(OUT, "looks-repo.json"), `${JSON.stringify(records.filter((record) => record.source === "repo-block" || record.source === "hand" || record.source === "tests")
		.map((record) => ({ ...record, steps: known.get(`${record.path === "copyable" ? "answer" : record.path}|${Bun.hash(record.text)}`)?.map((change) => [change.step, change.short]) })), null, "\t")}\n`);
}

for (const [mode, run] of [["time", measure], ["looks", looks]] as const) {
	if (MODE !== "all" && MODE !== mode) continue;
	const from = performance.now();
	run();
	console.log(`${mode} took ${((performance.now() - from) / 1000).toFixed(0)} s`);
}
