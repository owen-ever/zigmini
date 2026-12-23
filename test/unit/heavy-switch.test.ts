import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as sw from "../../src/heavy-switch.ts";
import { GUARDS } from "./heavy-switch.guards.ts";

// Improvement 514 todo 5: every case is a mutation-watch guard, also run against materialized source mutants
// (test/mutation/heavy-switch.test.ts).
for (const guard of GUARDS) {
	test(guard.name, () => guard.run({ sw }));
}

test("eight commands that make the switched-off folder at once all succeed and leave one folder", async () => {
	const home = mkdtempSync(join(tmpdir(), "zgw-heavy-switch-race-"));
	try {
		const code = `const s = await import(${JSON.stringify(join(import.meta.dir, "../../src/heavy-switch.ts"))}); s.createSwitchedOff(${JSON.stringify(join(home, "heavy-slots"))});`;
		const exits = await Promise.all(Array.from({ length: 8 }, () => Bun.spawn([process.execPath, "-e", code], { stdout: "ignore", stderr: "inherit" }).exited));
		expect([exits, readdirSync(home), sw.heavySlotsEnabled(join(home, "heavy-slots"))]).toEqual([Array(8).fill(0), ["heavy-slots"], false]);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});
