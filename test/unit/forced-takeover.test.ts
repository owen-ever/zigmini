import { expect, test } from "bun:test";
import { join } from "node:path";
import * as continuity from "../../host/omo-bridge/continuity-control.ts";
import * as approvals from "../../src/approvals.ts";
import * as decisions from "../../src/decisions.ts";
import * as hub from "../../src/hub.ts";
import * as store from "../../src/store.ts";
import { GUARDS } from "./forced-takeover.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`work 6f7ef2d9 forced takeover guard: ${guard.name}`, () => guard.run({ continuity, store, hub, approvals, decisions }), 20_000);

/** loadConfig() in a fresh process with no ZGW_SESSION_* variables: the defaults main.ts passes to the Hub. */
test("work 6f7ef2d9: the configured age rotation defaults to 3 hours and 10 quiet minutes", async () => {
	const proc = Bun.spawn([process.execPath, "-e", 'const c = (await import("./src/config.ts")).loadConfig(); console.log(JSON.stringify([c.sessionMaxAgeMs, c.sessionIdleMs]))'], {
		cwd: join(import.meta.dir, "..", ".."), env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: "/nonexistent-zigmini-home" }, stdout: "pipe", stderr: "pipe",
	});
	const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	expect(err).toBe("");
	expect(code).toBe(0);
	expect(JSON.parse(out)).toEqual([3 * 60 * 60 * 1000, 10 * 60 * 1000]);
});
