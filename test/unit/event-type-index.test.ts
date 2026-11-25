import { test } from "bun:test";
import * as decisions from "../../src/decisions.ts";
import * as store from "../../src/store.ts";
import * as work from "../../src/work.ts";
import { GUARDS } from "./event-type-index.guards.ts";

const modules = { work, store, decisions };
for (const guard of GUARDS) test(`bug 445 guard (unmutated): ${guard.name}`, () => guard.run(modules));
