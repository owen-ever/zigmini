import { test } from "bun:test";
import * as frames from "../../src/omo/frame-socket.ts";
import { GUARDS } from "./frame-socket.guards.ts";

for (const guard of GUARDS) test(`bug 221: ${guard.name}`, () => guard.run(frames), 30_000);
