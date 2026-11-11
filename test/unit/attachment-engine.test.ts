import { test } from "bun:test";
import { join } from "node:path";
import { engineRoot } from "../fixtures/attachments/engine/candidate-ready.ts";
import { GUARDS } from "./attachment-engine.guards.ts";

const module = await import(join(engineRoot, "node_modules/@earendil-works/pi-ai/dist/types.js"));
for (const guard of GUARDS) test(`document mutation watcher: ${guard.name}`, () => guard.run(module));
