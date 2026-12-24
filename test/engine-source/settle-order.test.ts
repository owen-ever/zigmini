import { describe, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { join } from "node:path";
import { BEHAVIOR_GUARDS, load } from "./settle-order.guards.ts";

const ROOT = join(import.meta.dir, "../..");
describe("engine source patch settle-order", () => {
	const modules = load(join(ROOT, "src"), ROOT);
	for (const guard of BEHAVIOR_GUARDS) test(guard.name, async () => guard.run(await modules), 30_000);
});

describe("the engine without settle-order", () => {
	const stock = load(join(ROOT, "src"), ROOT, { without: true });
	for (const guard of BEHAVIOR_GUARDS) test(`fails: ${guard.name}`, async () => {
		const modules = await stock;
		await rejects(async () => guard.run(modules), { name: "AssertionError" });
	}, 30_000);
});
