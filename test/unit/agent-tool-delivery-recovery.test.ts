import { test } from "bun:test";
import * as host from "../../host/omo-bridge/agent-tool-permissions.ts";
import * as store from "../../src/store.ts";
import * as tools from "../../src/agent/tool-permissions.ts";
import { GUARDS } from "./agent-tool-delivery-recovery.guards.ts";

const modules = { ...host, src: { store, tools } };
for (const guard of GUARDS) test(`agent tool delivery recovery guard: ${guard.name}`, () => guard.run(modules));
