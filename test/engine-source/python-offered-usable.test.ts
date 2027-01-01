import { describe, test } from "bun:test";
import { deepStrictEqual, rejects } from "node:assert/strict";
import { join } from "node:path";
import { BEHAVIOR_GUARDS, CHANGE_GUARDS, KEPT_GUARDS, load, offer } from "./python-offered-usable.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = load(join(ROOT, "src"), ROOT);
const stock = load(join(ROOT, "src"), ROOT, { without: true });
describe("engine source patch python-offered-usable", () => {
	for (const guard of BEHAVIOR_GUARDS) test(guard.name, async () => guard.run(await modules), 60_000);
	test("usable Python keeps the stock languages, runtimes and detected record", async () => {
		deepStrictEqual(await offer(await modules), await offer(await stock));
	}, 60_000);
});

describe("the engine without python-offered-usable", () => {
	for (const guard of CHANGE_GUARDS) test(`fails: ${guard.name}`, async () => {
		const original = await stock;
		await rejects(async () => guard.run(original), { name: "AssertionError" });
	}, 60_000);
	for (const guard of KEPT_GUARDS) test(`also holds: ${guard.name}`, async () => guard.run(await stock), 60_000);
});
