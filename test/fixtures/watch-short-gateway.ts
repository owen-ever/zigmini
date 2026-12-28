import { dirname, join, resolve } from "node:path";

// Bugs 668 to 676 (work 29415ff1): a gateway process whose stall rules run on test times. stallMs, outsideSlotMs and slotGraceMs have no
// environment variable (docs/work-watcher-design.md section 7), so a real gateway, bridge and engine would need minutes to hours to reach
// them. The argument is the main.ts to run (a mutation copy of src/ passes its own); the watcher module of that same tree is set first,
// as agent-open-gateway.ts does for the agent lock.
const main = resolve(process.argv[2] ?? join(import.meta.dir, "../../src/main.ts"));
const watch: typeof import("../../src/work-watch.ts") = await import(join(dirname(main), "work-watch.ts"));
const TIMES = { stallMs: "ZGW_TEST_WATCH_STALL_MS", outsideSlotMs: "ZGW_TEST_WATCH_OUTSIDE_SLOT_MS", slotGraceMs: "ZGW_TEST_WATCH_SLOT_GRACE_MS" } as const;
const config = watch.DEFAULT_WATCH as { -readonly [K in keyof typeof watch.DEFAULT_WATCH]: (typeof watch.DEFAULT_WATCH)[K] };
for (const [key, name] of Object.entries(TIMES) as [keyof typeof TIMES, string][]) {
	const value = Number(process.env[name]);
	if (process.env[name] !== undefined && Number.isFinite(value) && value > 0) config[key] = value;
}
// Work 0f5a41be: a prompt cache that lives only this long, so its keep-alive comes due within a test.
const lifetimeMs = Number(process.env.ZGW_TEST_CACHE_LIFETIME_MS);
if (lifetimeMs > 0) {
	const warm: typeof import("../../src/cache-warm.ts") = await import(join(dirname(main), "cache-warm.ts"));
	Object.assign(warm.DEFAULT_CACHE_WARM, { lifetimeMs });
}
await import(main);
