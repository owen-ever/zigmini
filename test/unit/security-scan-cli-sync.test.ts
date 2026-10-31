import { test } from "bun:test";
import * as scan from "../../src/cli/scan.ts";
import { SYNC_GUARDS } from "./security-scan-cli-sync.guards.ts";

for (const guard of SYNC_GUARDS) test(`scan sync guard: ${guard.name}`, () => guard.run({ scan }));
