import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../..");
const FILES = [...new Bun.Glob("test/unit/engine-compaction-original*.test.ts").scanSync(ROOT)].sort();

/**
 * The unit tests run in one process. A long timer that a test leaves behind there fires during some other test and fails it:
 * the engine's handoff-hint timer did so to test/unit/work.test.ts, 300 s after the compaction tests. Here these files run
 * in a process of their own that logs the engine's long timers.
 */
test("the tests with an engine session in their own process leave no long timer of the engine behind", async () => {
	const temp = mkdtempSync(join(tmpdir(), "zgw-engine-timers-"));
	try {
		const log = join(temp, "timers.log");
		writeFileSync(log, "");
		const child = Bun.spawn([process.execPath, "test", "--preload", join(ROOT, "test/fixtures/engine/timer-log.ts"), ...FILES], {
			cwd: ROOT, env: { ...process.env, ZGW_TIMER_LOG: log }, stdin: "ignore", stdout: "ignore", stderr: "pipe",
		});
		const output = await new Response(child.stderr).text();
		expect(await child.exited, output.slice(-2000)).toBe(0);
		const lines = readFileSync(log, "utf8").split("\n").filter(Boolean);
		const started = lines.filter((line) => line.startsWith("start "));
		// Without a timer the log would prove nothing.
		expect(started.length).toBeGreaterThan(0);
		expect(lines.length - started.length, `started: ${[...new Set(started)].join(", ")}`).toBe(started.length);
	} finally {
		rmSync(temp, { recursive: true, force: true });
	}
}, 120_000);
