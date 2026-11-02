import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import * as rules from "../../src/agent-rules.ts";
import * as cli from "../../src/cli/rules.ts";
import { GUARDS } from "./agent-rules-ids.guards.ts";

for (const guard of GUARDS) test(`rule ids guard: ${guard.name}`, () => guard.run({ rules, cli }));

test("every common rule item has a unique fixed id and the numbers run 1..n", () => {
	const items = rules.splitRuleItems(readFileSync(rules.PACKAGE_RULES_FILE, "utf8")).items;
	expect(items.map((item) => item.number)).toEqual(items.map((_, i) => String(i + 1)));
	expect(items.every((item) => item.id !== null)).toBe(true);
	expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
});
