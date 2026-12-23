import { test } from "bun:test";
import { DecisionService, GIT_GUARD_EXPIRED, PERMISSION_WITHDRAWN } from "../../src/decisions.ts";
import { takeGuardAllow, withGuardAllow } from "../../src/security/git-guard.ts";
import { Store } from "../../src/store.ts";
import { GUARDS, type Modules } from "./git-guard-recheck.guards.ts";

const real: Modules = { Store, DecisionService, GIT_GUARD_EXPIRED, PERMISSION_WITHDRAWN, withGuardAllow, takeGuardAllow };

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`git guard recheck guard: ${guard.name}`, () => guard.run(real));
