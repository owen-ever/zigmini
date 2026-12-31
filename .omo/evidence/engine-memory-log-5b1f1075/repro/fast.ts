// Preloaded into the isolated gateway only: the record runs every second while the switch file exists.
import { existsSync } from "node:fs";
const real = globalThis.setInterval;
globalThis.setInterval = ((run: () => void, ms: number, ...rest: unknown[]) => run.name === "noteEngineMemory"
	? real(() => { if (existsSync(process.env.SCRATCH_SWITCH!)) run(); }, 1000) : real(run, ms, ...rest)) as typeof setInterval;
