import { test } from "bun:test";
import * as approvals from "../../src/approvals.ts";
import * as hub from "../../src/hub.ts";
import * as store from "../../src/store.ts";
import * as guard from "../../src/security/git-guard.ts";
import { GUARDS } from "./git-guard-allow.guards.ts";

const modules = { hub, store, approvals, guard };
for (const g of GUARDS) test(`git guard allow guard (unmutated): ${g.name}`, () => g.run(modules));
