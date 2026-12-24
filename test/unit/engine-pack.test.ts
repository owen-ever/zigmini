import { test } from "bun:test";
import * as pack from "../../scripts/engine-pack.ts";
import { enginePin } from "../../scripts/package-shape.ts";
import { GUARDS } from "./engine-pack.guards.ts";

for (const guard of GUARDS) test(`engine package guard: ${guard.name}`, () => guard.run({ ...pack, enginePin }), 30_000);
