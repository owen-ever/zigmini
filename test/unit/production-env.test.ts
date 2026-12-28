import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as productionEnv from "../fixtures/production-env.ts";
import { GUARDS } from "./production-env.guards.ts";

for (const guard of GUARDS) test(`bug 606: ${guard.name}`, () => guard.run(productionEnv));

const ROOT = join(import.meta.dir, "../..");
/** Read by a test, but not something a caller gives a run. */
const NOT_INPUTS = {
	DOCUMENT_FIXTURE_EXECUTED: "the test proves that nothing sets it",
	ZGW_DRAIN_REQUEST: "the text of a mutant",
};

test("bug 606: every variable that only a caller can set is a listed input", () => {
	const reads = new Map<string, number>(), names = new Map<string, number>();
	const count = (counts: Map<string, number>, name: string) => counts.set(name, (counts.get(name) ?? 0) + 1);
	for (const file of new Bun.Glob("test/**/*.ts").scanSync(ROOT)) {
		if (file.includes("fixtures/engine/") || file.endsWith("fixtures/production-env.ts") || file.endsWith("unit/production-env.test.ts")) continue;
		const text = readFileSync(join(ROOT, file), "utf8");
		for (const match of text.matchAll(/\bprocess\.env\.([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\b(?!\s*=[^=])/g)) count(reads, match[1]!);
		for (const match of text.matchAll(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g)) count(names, match[0]);
	}
	const known = new Set([...productionEnv.TEST_INPUTS, ...Object.keys(NOT_INPUTS)]);
	// A name with no use besides its reads is set by no test. Without an entry in TEST_INPUTS its value would be dropped without a word.
	expect([...reads].filter(([name, seen]) => names.get(name) === seen && !known.has(name)).map(([name]) => name)).toEqual([]);
});
