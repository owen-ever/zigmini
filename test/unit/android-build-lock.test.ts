import { expect, test } from "bun:test";
import { GUARDS, REPO_SCRIPT, leakCheck } from "./android-build-lock.guards.ts";

for (const guard of GUARDS) test(`build lock: ${guard.name}`, () => guard.run(REPO_SCRIPT), 30_000);

// Mutation guard for the harness cleanup (test/mutation/android-build-lock-cleanup.test.ts).
test("bug 65: a guard that fails before releasing its FIFO leaves no process or sandbox behind", async () => {
	const report = await leakCheck(GUARDS[0]!, REPO_SCRIPT);
	expect(report.error).toContain("ENOENT");
	expect(report.sandbox).toContain("zgw-build-lock-");
	expect({ leftovers: report.leftovers, sandboxLeft: report.sandboxLeft }).toEqual({ leftovers: [], sandboxLeft: false });
}, 30_000);
