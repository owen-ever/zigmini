// The entry http-answers-gateway.test.ts starts instead of src/main.ts: the real gateway, whose listeners get a short idle
// limit and whose manual file is slow to find. Both listeners serve the manual, and no engine is needed for it.

const IDLE_SECONDS = 1;
/** Two of Bun's 4 s idle checks and a margin: a request that is still under the limit is cut before this. */
const SLOW_MS = 9_000;

const serve = Bun.serve;
Bun.serve = ((options: Parameters<typeof serve>[0]) => serve({ ...options, idleTimeout: IDLE_SECONDS } as typeof options)) as typeof serve;

const file = Bun.file;
Bun.file = ((...args: Parameters<typeof file>) => {
	const found = file(...args);
	if (!String(args[0]).endsWith("/docs/manual.md")) return found;
	const exists = found.exists.bind(found);
	found.exists = async () => { await Bun.sleep(SLOW_MS); return exists(); };
	return found;
}) as typeof file;

await import("../../src/main.ts");

export {};
