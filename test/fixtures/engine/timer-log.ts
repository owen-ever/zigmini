import { appendFileSync } from "node:fs";

// Preload for `bun test`: writes each long timer (a minute or more) that code of the engine package sets, and its end, to
// ZGW_TIMER_LOG. test/unit/engine-session-end.test.ts reads the log.
const log = process.env.ZGW_TIMER_LOG;
if (log === undefined) throw new Error("ZGW_TIMER_LOG is not set");
const set = globalThis.setTimeout;
const clear = globalThis.clearTimeout;
const open = new Set<unknown>();
globalThis.setTimeout = ((run: (...args: unknown[]) => void, ms?: number, ...rest: unknown[]) => {
	const id = set((...args: unknown[]) => { if (open.delete(id)) appendFileSync(log, "end\n"); run(...args); }, ms, ...rest);
	const engine = (ms ?? 0) >= 60_000 ? /senpi\/dist\/([^\s:)]+)/.exec(new Error().stack ?? "") : null;
	if (engine) { open.add(id); appendFileSync(log, `start ${engine[1]}\n`); }
	return id;
}) as typeof setTimeout;
globalThis.clearTimeout = ((id?: unknown) => { if (open.delete(id)) appendFileSync(log, "end\n"); clear(id as never); }) as typeof clearTimeout;
