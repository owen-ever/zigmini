import { test } from "bun:test";
import * as delivery from "../../src/agent/tool-delivery.ts";
import * as store from "../../src/store.ts";
import * as tools from "../../src/agent/tool-permissions.ts";
import * as hub from "../../src/hub.ts";
import * as catalog from "../../src/agent/tool-catalog.ts";
import { GUARDS } from "./agent-tool-continuation-action.guards.ts";

const modules = { ...delivery, src: { store, tools, hub, catalog } };
for (const guard of GUARDS) test(`agent tool continuation/action guard: ${guard.name}`, () => guard.run(modules));
