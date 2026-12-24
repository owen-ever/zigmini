import { test } from "bun:test";
import * as artifactInstall from "../../src/engine/artifact-install.ts";
import * as installer from "../../src/engine/install.ts";
import { GUARDS } from "./engine-artifact-install.guards.ts";

for (const guard of GUARDS) test(`engine artifact installer guard: ${guard.name}`, () => guard.run({ ...installer, ...artifactInstall }));
