import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as pack from "../../scripts/engine-pack.ts";
import { enginePin } from "../../scripts/package-shape.ts";
import { GUARDS } from "./engine-pack.guards.ts";

// Without this the packages of a new engine would be judged by those of the one before: every install would look damaged (bug 998).
test("the pinned engine's manifest says what each of its packages from npm holds (bun scripts/engine-pack.ts --packages)", () => {
	const root = join(import.meta.dir, "../..");
	expect(pack.contentProblems(readFileSync(join(root, "host/omo-check/source/bun.lock"), "utf8"), enginePin(root)!.source.packages)).toEqual([]);
});

for (const guard of GUARDS) test(`engine package guard: ${guard.name}`, () => guard.run({ ...pack, enginePin }), 30_000);
