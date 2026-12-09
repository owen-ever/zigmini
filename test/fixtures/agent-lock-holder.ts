/**
 * Todo 24: a separate process that holds an agent knowledge lock through the product's KnowledgeLock, as a bridge process does.
 * Arguments: <agent-control module> <knowledge folder> <session ID>. It prints CLAIMED or REFUSED and then holds the lock until it is
 * killed or its stdin closes, so a test can end it as a crash (SIGKILL) or keep it alive.
 */
const [modulePath, root, sessionId] = process.argv.slice(2);
if (!modulePath || !root || !sessionId) throw new Error("usage: agent-lock-holder <agent-control> <knowledge> <session>");
const control = await import(modulePath) as typeof import("../../host/omo-bridge/agent-control.ts");
const lock = new control.KnowledgeLock(root, sessionId);
console.log(lock.claim() ? "CLAIMED" : "REFUSED");
for await (const _ of Bun.stdin.stream()) { /* held until stdin closes */ }
export {};
