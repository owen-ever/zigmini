import { test } from "bun:test";
import * as cleanup from "../../src/housekeeping/collectors/attachment-cleanup.ts";
import * as engine from "../../src/housekeeping/engine.ts";
import * as registry from "../../src/housekeeping/registry.ts";
import * as store from "../../src/store.ts";
import { GUARDS } from "./event-key-lookups.guards.ts";

const modules = { store, engine, registry, cleanup };
for (const guard of GUARDS) test(`bug 702 guard (unmutated): ${guard.name}`, () => guard.run(modules));
