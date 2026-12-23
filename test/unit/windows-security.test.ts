import { test } from "bun:test";
import * as baseline from "../../src/security/baseline.ts";
import * as guard from "../../src/security/git-guard.ts";
import * as terms from "../../src/security/terms.ts";
import { GUARDS } from "./windows-security.guards.ts";

for (const check of GUARDS) test(`windows security: ${check.name}`, () => check.run({ baseline, guard, terms }), 20_000);
