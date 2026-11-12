import { test } from "bun:test";
import * as docker from "../../src/housekeeping/collectors/docker-image.ts";
import { GUARDS } from "./docker-timeout.guards.ts";

for (const guard of GUARDS) test(`bug 324 docker time limit watcher: ${guard.name}`, () => guard.run(docker), 20_000);
