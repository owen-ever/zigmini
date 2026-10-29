import { test } from "bun:test";
import * as rpc from "../../src/engine/rpc-socket.ts";
import { GUARDS } from "./engine-rpc-socket.guards.ts";

for (const guard of GUARDS) test(`engine RPC socket: ${guard.name}`, () => guard.run(rpc));
