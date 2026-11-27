import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as split from "../../scripts/test-split.ts";
import { GUARDS, ROOT } from "./test-split.guards.ts";

for (const guard of GUARDS) test(`test split: ${guard.name}`, () => guard.run(split));

test("bug 270: the repository timing list names existing test files with their bugs, and both suites keep every file", () => {
	const list = split.parseTimingList(readFileSync(join(ROOT, split.LIST_FILE), "utf8"));
	expect(list.length).toBeGreaterThan(0);
	for (const suite of ["unit", "contract"] as const) {
		const files = split.suiteFiles(ROOT, suite);
		const work = split.plan(files, list, suite);
		expect([...work.shared, ...work.alone].sort()).toEqual([...files].sort());
		expect(work.alone.length).toBeGreaterThan(0);
	}
	const scripts = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts as Record<string, string>;
	expect(scripts["test:all"]).toBe("bun scripts/tree-check.ts sh -c 'tsc --noEmit && bun scripts/test-split.ts unit && bun scripts/test-split.ts contract'");
	expect(scripts["test:contract"]).toBe("bun scripts/test-split.ts contract");
});
