import { dirname, join, resolve } from "node:path";

// Work 5417268e: a gateway process in which talking to a work in its own conversation and the todo list of a work are open, for tests of the
// open behaviour. The argument is the main.ts to run; the lock module of that same tree is opened first.
const main = resolve(process.argv[2] ?? join(import.meta.dir, "../../src/main.ts"));
const lock: typeof import("../../src/work-chat-lock.ts") = await import(join(dirname(main), "work-chat-lock.ts"));
lock.openWorkChatForTests();
lock.openWorkTodoForTests();
await import(main);
