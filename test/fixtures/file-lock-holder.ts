/**
 * Todo 24: a separate process that holds the kernel lock of one file through file-core's lockFile, as a publish holds its pending
 * file until the rename. Arguments: <file-core module> <absolute file>. It prints LOCKED and holds the lock until stdin closes or it
 * is killed.
 */
const [modulePath, path] = process.argv.slice(2);
if (!modulePath || !path) throw new Error("usage: file-lock-holder <file-core> <file>");
const core = await import(modulePath) as typeof import("../../src/agent/file-core.ts");
console.log(core.lockFile(path) === null ? "BUSY" : "LOCKED");
for await (const _ of Bun.stdin.stream()) { /* held until stdin closes */ }
export {};
