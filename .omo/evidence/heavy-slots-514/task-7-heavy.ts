#!/usr/bin/env bun
/**
 * Improvement 514 todo 7, heavy check of kind android: `./android/build.sh test` through this branch's slot engine in a
 * temp runtime home, so the unfinished engine never claims in the real slot folder. The orchestrator runs it inside an
 * android slot of the known-good launcher, from the worktree root:
 *
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun ~/Developer/zigmini-gateway-wt/heavy-known-good-a094f6da/host/heavy-slot.ts run android --clean-env \
 *     -- bun .omo/evidence/heavy-slots-514/task-7-heavy.ts
 *
 * build.sh gets the minimal environment of bug 97 without ZGW_HEAVY_SLOT, CI and ZGW_HEAVY_SLOTS, so it claims an
 * android slot of host/heavy-slot.ts (the new engine) in the temp home. Passes when build.sh exits 0, the run left
 * exactly one end record (kind android, exit code 0) and no slot. `--dry-run` runs `true` instead of Gradle through the
 * same engine and the same checks. Prints one JSON line, removes the temp home, exits 1 on any failed step; a stop signal
 * is passed on to the run, whose engine stops its command group and records the end.
 */
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readHeavySlots } from "../../../src/heavy-slots.ts";

const ROOT = join(import.meta.dir, "../../..");
const dry = process.argv.includes("--dry-run");
const home = mkdtempSync(join(tmpdir(), "zgw-task7-android-"));
const slots = join(home, "heavy-slots");
const env: Record<string, string> = { ZIGMINI_HOME: home, ZGW_HOME: home, LANG: "en_US.UTF-8" };
for (const key of ["HOME", "PATH", "USER", "LOGNAME", "SHELL", "TMPDIR"]) if (process.env[key] !== undefined) env[key] = process.env[key]!;
const command = dry ? ["bun", "host/heavy-slot.ts", "run", "android", "--", "true"] : ["bash", "android/build.sh", "test"];

let result: Record<string, unknown> = { check: "task-7-android", mode: dry ? "dry-run" : "build", command: command.join(" ") };
try {
	const child = Bun.spawn(command, { cwd: ROOT, env, stdin: "ignore", stdout: "inherit", stderr: "inherit" });
	const forward = (signal: NodeJS.Signals) => () => child.kill(signal);
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, forward(signal));
	const exit = await child.exited;
	const ended = readHeavySlots(slots, () => false).ended.map(({ kind, exitCode, signal, timedOut }) => ({ kind, exitCode, signal, timedOut }));
	const left = readdirSync(slots).filter((name) => !name.startsWith("."));
	const ok = exit === 0 && left.length === 0 && ended.length === 1 && ended[0]!.kind === "android" && ended[0]!.exitCode === 0;
	result = { ...result, ok, exit, ended, left };
} catch (error) {
	result = { ...result, ok: false, error: String(error) };
} finally {
	rmSync(home, { recursive: true, force: true });
}
console.log(JSON.stringify(result));
process.exit(result.ok === true ? 0 : 1);
