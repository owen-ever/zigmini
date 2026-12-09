import { dirname, join, resolve } from "node:path";

// Improvement 592: a gateway process with the registered-agent lock open, for tests of the unlocked behaviour. The argument
// is the main.ts to run (a mutation copy of src/ passes its own); the lock module of that same tree is opened first.
const main = resolve(process.argv[2] ?? join(import.meta.dir, "../../src/main.ts"));
const lock: typeof import("../../src/agent/lock.ts") = await import(join(dirname(main), "agent/lock.ts"));
lock.openAgentFeatureForTests();
await import(main);
