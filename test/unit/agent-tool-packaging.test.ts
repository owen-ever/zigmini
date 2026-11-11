import { expect, test } from "bun:test";
import { join } from "node:path";
import * as installer from "../../src/engine/install.ts";
import * as shape from "../../scripts/package-shape.ts";
import { GUARDS } from "./agent-tool-packaging.guards.ts";

const ROOT = join(import.meta.dir, "..", "..");

for (const guard of GUARDS) test(`agent tool packaging guard: ${guard.name}`, () => guard.run({ ...installer, ...shape }), 30_000);

test("npm pack --dry-run of this repository carries the pinned engine patch set and the agent tool runtime", () => {
	const required = shape.readEnginePackageFiles(ROOT);
	expect(shape.findEnginePackViolations(shape.packDryRun(ROOT), required)).toEqual([]);
}, 60_000);
