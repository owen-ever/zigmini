import { test } from "bun:test";
import { join } from "node:path";
import * as artifact from "../../src/engine/artifact-install.ts";
import * as git from "../../src/engine/own-git.ts";
import { GUARDS } from "./own-git.guards.ts";

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run({ git, artifact, src: join(import.meta.dir, "../../src") }), 30_000);
