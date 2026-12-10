import { test } from "bun:test";
import * as approvals from "../../src/approvals.ts";
import * as collaboration from "../../src/agent/collaboration.ts";
import * as files from "../../src/agent/files.ts";
import * as lock from "../../src/agent/lock.ts";
import * as hub from "../../src/hub.ts";
import * as store from "../../src/store.ts";
import { GUARDS } from "./agent-lock.guards.ts";

for (const guard of GUARDS) test(`agent lock guard: ${guard.name}`, () => guard.run({ lock, collaboration, files, store, hub, approvals }));
