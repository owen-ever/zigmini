import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as Tidy from "../../web/tidy.js";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, type FakeEl } from "../fixtures/tour-dom.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Improvement 1115 (work bfc50599): what came out of a tool, with its lines and indents in order (web/tidy.js), and the line of web/app.js
// that puts it into the chats. Shared by the unit test and the mutation sentinels (test/mutation/tidy-web.test.ts).

export interface Modules {
	/** The text of web/app.js. */
	readonly app: string;
	readonly tidy: typeof Tidy;
}

export const load = async (_src: string, root: string): Promise<Modules> => ({ app: readFileSync(join(root, "web/app.js"), "utf8"), tidy: await import(join(root, "web/tidy.js")) });

/** The table that the app reads too (TidyOutputTest). */
const TABLE = JSON.parse(readFileSync(new URL("../../android/core/src/test/resources/tidy-output.json", import.meta.url), "utf8")) as {
	readonly cases: readonly { readonly name: string; readonly output: string; readonly tidy: string }[];
	readonly same: readonly string[];
};

/** A page whose elements keep what is set on their style. */
class Page extends FakeDocument {
	override createElement(tag: string): FakeEl {
		const el = super.createElement(tag), { style } = el;
		Object.defineProperty(style, "setProperty", { value: (name: string, value: string) => { style[name] = value; } });
		return el;
	}
}

/** The lines of a box: what stands in each, and how far in its later rows begin. */
const linesOf = (box: FakeEl) => box.children.map((line) => [line.children[0]?.tag ?? line.textContent, line.style["--lead"]]);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "D01 JSON is laid out without a change to its signs, also between words and where the output was cut", run({ tidy }) {
		ok(TABLE.cases.length > 0);
		for (const { name, output, tidy: shown } of TABLE.cases) strictEqual(tidy.tidyOutput(output), shown, name);
	} },
	{ name: "D02 what is no JSON stays to the letter", run({ tidy }) {
		ok(TABLE.same.length > 0);
		for (const output of TABLE.same) strictEqual(tidy.tidyOutput(output), output);
	} },
	{ name: "D03 each line has a box of its own with its words as text, and its later rows begin further in than the line does", run({ tidy }) {
		const box = new Page().createElement("div");
		box.append(new Page().createElement("p"));
		strictEqual(tidy.drawOutput(box as never, 'log\n\n\tone\n\t\ttwo\n    four\n \tboth\n<b>x</b>\n') as unknown, box);
		deepStrictEqual(linesOf(box), [["log", undefined], ["br", undefined], ["\tone", "calc(1 * var(--step))"], ["\t\ttwo", "calc(2 * var(--step))"], ["    four", "1em"], [" \tboth", "calc(1 * var(--step))"], ["<b>x</b>", undefined]]);
		tidy.drawOutput(box as never, '{"a":1}');
		deepStrictEqual(linesOf(box), [["{", undefined], ['\t"a": 1', "calc(1 * var(--step))"], ["}", undefined]]);
		for (const [output, lines] of [["one\n\n", 2], ["\n", 1], ["", 1]] as const) strictEqual(tidy.drawOutput(box as never, output) && box.children.length, lines, JSON.stringify(output));
	} },
	{ name: "D04 a chat shows the same start of an output as before, tidy, and no box without one", run({ app, tidy }) {
		const doc = new Page(), rows: FakeEl[] = [];
		const { renderProgress } = appFunctions<{ renderProgress(event: unknown): void }>(app, ["make", "renderProgress"], {
			document: doc, sinkSkip: null, progressEls: new Map(), out: (row: FakeEl) => void rows.push(row), t: (key: string) => key, drawOutput: tidy.drawOutput,
			PROGRESS_KINDS: ["bash"], PROGRESS_ICONS: {}, PROGRESS_STATES: ["completed"],
		});
		const shown = (output: unknown) => {
			renderProgress({ data: { itemId: rows.length, kind: "bash", status: "completed", summary: "ls", output } });
			return rows.at(-1)!.querySelectorAll(".progress-output").map((box) => box.children.map((line) => line.textContent));
		};
		deepStrictEqual([shown('{"a":1}'), shown("x".repeat(801)), shown(""), shown(undefined)], [[["{", '\t"a": 1', "}"]], [["x".repeat(800)]], [], []]);
		// Cut as before first, and laid out then: the end of the JSON is gone.
		deepStrictEqual(shown(`{"a":"${"x".repeat(900)}"}`), [["{", `\t"a": "${"x".repeat(794)}`]]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	// By their lines and not by their braces: the texts and patterns in them have braces that are never closed.
	{ file: "web/tidy.js", anchor: "const LEVEL = ", lines: 1 },
	{ file: "web/tidy.js", anchor: "function readJson(", lines: 67 },
	{ file: "web/tidy.js", anchor: "function layText(", lines: 3 },
	{ file: "web/tidy.js", anchor: "function layValue(", lines: 15 },
	{ file: "web/tidy.js", anchor: "function jsonIn(", lines: 19 },
	{ file: "web/tidy.js", anchor: "export function tidyOutput(", lines: 9 },
	{ file: "web/tidy.js", anchor: "export function drawOutput(", lines: 14 },
	{ file: "web/app.js", anchor: "if (d.output) el.append(drawOutput(", lines: 1 },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	{ name: "row-length", pattern: /ROW_SIGNS = 80/g, replace: () => "ROW_SIGNS = 81" },
	{ name: "level-width", pattern: /LEVEL_SIGNS = 2/g, replace: () => "LEVEL_SIGNS = 1" },
	{ name: "raw-output", pattern: /tidyOutput\(output\)\.split/g, replace: () => "output.split" },
	{ name: "cut-length", pattern: /slice\(0, 800\)/g, replace: () => "slice(0, 801)" },
];
