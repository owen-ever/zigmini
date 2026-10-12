import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as gc from "../../host/omo-bridge/rpc-host-gc.ts";
import { GUARDS, PROCESS_GUARDS, ROOT, SCRIPT_FILE } from "./rpc-host-gc.guards.ts";

// The process guards need macOS: detached fakes are reparented to PID 1 (launchd) and lsof reports unix socket peers as
// `->0x...`. restart.sh and doctor.sh run only on the macOS host; CI (Linux) runs the parsing and decision guards.
const modules = { gc, script: join(ROOT, SCRIPT_FILE) };
for (const guard of GUARDS) {
	const run = PROCESS_GUARDS.has(guard.name) ? test.if(process.platform === "darwin") : test;
	run(`bug 62 guard: ${guard.name}`, () => guard.run(modules), 60_000);
}

test("restart.sh stops old daemons only after OMO is ready again, and a cleanup failure does not fail the restart", () => {
	const lines = readFileSync(join(ROOT, "host/omo-bridge/restart.sh"), "utf8").split("\n");
	const ready = lines.findIndex((line) => line.startsWith("printf '%s' \"$health\" | grep -q '\"omo\":\"ready\"' ||"));
	const stop = lines.findIndex((line) => line.includes("rpc-host-gc.ts\" stop"));
	expect(ready).toBeGreaterThan(-1);
	expect(stop).toBeGreaterThan(ready);
	expect(lines[stop]).toContain(" || echo ");
	expect(Bun.spawnSync(["bash", "-n", join(ROOT, "host/omo-bridge/restart.sh")]).exitCode).toBe(0);
});

test("doctor.sh lists old daemons and never stops them", () => {
	const doctor = readFileSync(join(ROOT, "doctor.sh"), "utf8");
	expect(doctor).toContain("rpc-host-gc.ts\" list");
	expect(doctor).not.toContain("rpc-host-gc.ts\" stop");
	expect(Bun.spawnSync(["bash", "-n", join(ROOT, "doctor.sh")]).exitCode).toBe(0);
});
