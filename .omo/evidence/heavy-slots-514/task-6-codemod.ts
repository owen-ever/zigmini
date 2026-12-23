#!/usr/bin/env bun
/**
 * Improvement 514 E, step 3: suite budgets in test/mutation follow the calibrated mutant limit.
 *
 *   bun .omo/evidence/heavy-slots-514/task-6-codemod.ts <repository root> [file to skip ...]
 *
 * Rewrites every suite budget check `performance.now() - <start> > <budget>)` (also `>=`, any start name and any budget
 * form: budgetMs, BUDGET_MS, suite.budgetMs, 120_000) in test/mutation/*.test.ts to `overBudget(<start>, <budget>))`, and
 * adds `overBudget` to the file's `import { ... } from "../fixtures/mutation.ts"`. Only lines that name a budget
 * (/budget/i) change. `>=` becomes `>`: the two differ only when the clock reads the budget to the fraction of a
 * millisecond. Running it again on a converted tree changes nothing. It prints one CODEMOD line per changed file and a
 * summary; it exits 1 when a file with a rewrite has no such import to extend.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [root, ...skip] = process.argv.slice(2);
if (!root) {
	console.error("usage: bun task-6-codemod.ts <repository root> [file to skip ...]");
	process.exit(2);
}
const CHECK = /performance\.now\(\) - ([A-Za-z_$][\w$.]*) >=? ([\w$.]+)\)/g;
const IMPORT = /import \{([^}]*)\} from "\.\.\/fixtures\/mutation\.ts";/;
const dir = join(root, "test/mutation");
let files = 0;
let checks = 0;
const missingImport: string[] = [];
for (const name of readdirSync(dir).filter((entry) => entry.endsWith(".test.ts")).sort()) {
	if (skip.some((path) => path.endsWith(`/${name}`) || path === name)) continue;
	const path = join(dir, name);
	const before = readFileSync(path, "utf8");
	let count = 0;
	const rewritten = before.split("\n").map((line) => /budget/i.test(line)
		? line.replace(CHECK, (_, start: string, budget: string) => { count++; return `overBudget(${start}, ${budget}))`; })
		: line).join("\n");
	if (count === 0) continue;
	const match = IMPORT.exec(rewritten);
	if (!match) {
		missingImport.push(name);
		continue;
	}
	const items = match[1]!;
	const names = items.split(",").map((item) => item.trim()).filter(Boolean);
	const extended = names.includes("overBudget") ? items
		: items.includes("\n") ? `${items.trimEnd().replace(/,?$/, ",")}\n\toverBudget,\n` : ` ${[...names, "overBudget"].join(", ")} `;
	writeFileSync(path, rewritten.replace(IMPORT, `import {${extended}} from "../fixtures/mutation.ts";`));
	files++;
	checks += count;
	console.log(`CODEMOD ${name} checks=${count}`);
}
console.log(`CODEMOD_SUMMARY files=${files} checks=${checks} missingImport=${missingImport.join(",") || "none"}`);
process.exit(missingImport.length > 0 ? 1 : 0);
