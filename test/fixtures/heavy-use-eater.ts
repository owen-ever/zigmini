/**
 * Improvement 741: a command that uses a known amount of memory: `bun heavy-use-eater.ts <MiB> <ms> <log> <name>`. It writes
 * `+<name>` to the log once it holds the memory and `-<name>` before it lets go.
 */
import { appendFileSync } from "node:fs";

const [mib = "", ms = "", log = "", name = ""] = process.argv.slice(2);
const held = Buffer.alloc(Number(mib) * 1024 ** 2, 1);
appendFileSync(log, `+${name}\n`);
await Bun.sleep(Number(ms));
appendFileSync(log, `-${name}\n`);
if (held.at(-1) !== 1) throw new Error("the memory was not held");
