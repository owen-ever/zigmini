// Bug 985, work 3b2bf7be: the time to draw one paragraph with the code of bug 978 (e970349da) and with the fix of bug 985.
//   bun times.ts <folder with the old web/> <folder with the new web/>
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";

const page: any = createContext({});
runInContext(readFileSync(join(import.meta.dir, "../../../web/vendor/marked.umd.js"), "utf8"), page);
const [before, after] = await Promise.all(process.argv.slice(2, 4).map(async (root) => {
	const { diagramParts } = await import(join(root, "web/diagram.js"));
	return (text: string) => diagramParts(text, page.marked);
}));
const LENGTHS = [4_000, 8_000, 16_000, 32_000];
const filled = (piece: string) => (length: number) => piece.repeat(Math.ceil(length / piece.length)).slice(0, length).trimEnd();
const SHAPES: readonly [string, (length: number) => string][] = [
	["`**kwargs`", filled("**kwargs ")], ["`**/*.ts`", filled("**/*.ts ")], ["`*a`", filled("*a ")], ["`_a`", filled("_a ")], ["`~~a`", filled("~~a ")],
	["`**kwargs`, 끝에 `**bold**` 하나", (length) => `${filled("**kwargs ")(length - 9)} **bold**`], ["`*a **b**`", filled("*a **b** ")], ["`**a` 뒤에 `x*y`", (length) => filled("**a ")(length / 2) + filled(" x*y")(length / 2)],
	['`**"가"**는`', filled('**"가"**는 ')], ['`값은**"가"**`', filled('값은**"가"** ')], ["`**kwargs 예:**가**는`", filled("**kwargs 예:**가**는 ")], ["보통의 한국어 답", filled("**굵게**는 이렇게 쓰고, 이것은 **중요**합니다. *기울임*과 `코드`도 있습니다.\n")],
];
/** The best of 15 for each code, in turns, so that neither gets the quieter moment. */
function best(text: string): [number, number] {
	const least: [number, number] = [Infinity, Infinity];
	for (let run = 0; run < 30; run++) {
		const which = run % 2 as 0 | 1, draw = which === 0 ? before! : after!;
		Bun.gc(true);
		const from = performance.now();
		draw(text);
		least[which] = Math.min(least[which], performance.now() - from);
	}
	return least;
}
for (const draw of [before!, after!]) for (const [, text] of SHAPES) draw(text(4_000));
console.log("| 글 | | 4,000자 | 8,000자 | 16,000자 | 32,000자 |\n| --- | --- | ---: | ---: | ---: | ---: |");
for (const [name, text] of SHAPES) {
	const found = LENGTHS.map((length) => best(text(length)));
	for (const which of [0, 1] as const) console.log(`| ${which === 0 ? name : ""} | ${which === 0 ? "전" : "뒤"} | ${found.map((one) => one[which].toFixed(1)).join(" | ")} |`);
}
