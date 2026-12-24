import { describe, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { join } from "node:path";
import { BEHAVIOR_GUARDS, CHANGE_GUARDS, KEPT_GUARDS, load } from "./resume-while-starting.guards.ts";

const ROOT = join(import.meta.dir, "../..");
describe("engine source patch resume-while-starting", () => {
	const modules = load(join(ROOT, "src"), ROOT);
	for (const guard of BEHAVIOR_GUARDS) test(guard.name, async () => guard.run(await modules), 30_000);
});

describe("the engine without resume-while-starting", () => {
	const stock = load(join(ROOT, "src"), ROOT, { without: true });
	for (const guard of CHANGE_GUARDS) test(`fails: ${guard.name}`, async () => {
		const modules = await stock;
		await rejects(async () => guard.run(modules), { name: "AssertionError" });
	}, 30_000);
	for (const guard of KEPT_GUARDS) test(`also holds: ${guard.name}`, async () => guard.run(await stock), 30_000);
});
