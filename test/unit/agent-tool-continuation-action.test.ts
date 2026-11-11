import { test } from "bun:test";
import * as delivery from "../../src/agent/tool-delivery.ts";
import * as store from "../../src/store.ts";
import * as tools from "../../src/agent/tool-permissions.ts";
import * as hub from "../../src/hub.ts";
import * as targets from "../../src/agent/aside-targets.ts";
import * as aside from "../../host/omo-bridge/agent-aside.ts";
import * as managed from "../../src/agent/managed-call.ts";
import * as asideTool from "../../host/omo-bridge/agent-aside-tool.ts";
import * as asideRoutes from "../../src/agent/aside-target-routes.ts";
import { GUARDS } from "./agent-tool-continuation-action.guards.ts";

const modules = { ...delivery, src: { store, tools, hub, targets, aside, managed, asideTool, asideRoutes } };
for (const guard of GUARDS) test(`agent tool continuation/action guard: ${guard.name}`, () => guard.run(modules));
