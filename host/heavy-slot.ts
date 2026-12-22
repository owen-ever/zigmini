#!/usr/bin/env bun
/**
 * The repository entry of the heavy-slot engine (improvement 514 moved the engine to src/heavy-slot.ts, the copy the
 * npm package ships). android/build.sh, host/omo-check/check.ts, scripts and `bun run heavy` keep using this path.
 */
import { main } from "../src/heavy-slot.ts";

export * from "../src/heavy-slot.ts";

if (import.meta.main) process.exit(await main(Bun.argv.slice(2)));
