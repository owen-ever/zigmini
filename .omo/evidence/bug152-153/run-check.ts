import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

// Bounded detached command runner. Output and result survive the invoking terminal.
const [label, seconds, ...command] = process.argv.slice(2);
if (!label || !seconds || !command.length) throw new Error("usage: run-check label seconds command...");
const log = `/tmp/zgw-152-153-${label}.log`;
const result = `/tmp/zgw-152-153-${label}.result.json`;
writeFileSync(log, "");
const child = Bun.spawn(command, { stdout: "pipe", stderr: "pipe", stdin: "ignore", detached: true });
const pump = async (stream: ReadableStream<Uint8Array>) => {
	for await (const chunk of stream) appendFileSync(log, chunk);
};
const drained = Promise.all([pump(child.stdout), pump(child.stderr)]);
let timeout = false;
const timer = setTimeout(() => {
	timeout = true;
	process.kill(-child.pid, "SIGKILL");
}, Number(seconds) * 1000);
const code = await child.exited;
clearTimeout(timer);
await drained;
const evidence = { command, code, timeout, log, at: new Date().toISOString() };
mkdirSync(dirname(result), { recursive: true });
writeFileSync(result, `${JSON.stringify(evidence, null, 2)}\n`);
console.log(JSON.stringify(evidence));
process.exitCode = code;
