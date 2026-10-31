import { test } from "bun:test";
import * as scan from "../../src/cli/scan.ts";
import * as probe from "../../src/security/revision-probe.ts";
import { PROBE_GUARDS } from "./security-scan-cli-probe.guards.ts";

for (const guard of PROBE_GUARDS) test(`revision probe guard: ${guard.name}`, () => guard.run({ probe, scan }));
