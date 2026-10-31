import { test } from "bun:test";
import * as scan from "../../src/cli/scan.ts";
import { BASELINE_GUARDS } from "./security-scan-cli-baseline.guards.ts";

for (const guard of BASELINE_GUARDS) test(guard.name, () => guard.run({ scan }));
