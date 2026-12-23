import { writeSync } from "node:fs";

/**
 * The named process-stop boundaries of the Q-10 restart contract (test/contract/agent-collaboration-gaps-restart.contract.test.ts)
 * and of the update's way back to the old tables (bug 704, test/unit/keep-records.test.ts).
 */
export type TestCrashPoint =
	| "records.carrying"
	| "records.carried"
	| "records.side-files-removed"
	| "records.replaced"
	| "collaboration.admission.before-commit"
	| "collaboration.admission.after-commit"
	| "collaboration.input.rpc-written"
	| "collaboration.result.committed";

/**
 * Test-only crash seam. Production never sets ZGW_TEST_CRASH_AT, so this returns at once there. When a restart contract
 * test sets it to one point, the gateway writes `ZGW_TEST_CRASH_POINT <point>` synchronously to stderr and stops itself
 * (SIGSTOP) at that exact boundary; the test then SIGKILLs the stopped process. Nothing runs between the boundary and the
 * kill, so a pending transaction stays uncommitted and no later callback or socket frame is processed.
 */
export function testCrashPoint(point: TestCrashPoint): void {
	if (process.env.ZGW_TEST_CRASH_AT !== point) return;
	writeSync(2, `ZGW_TEST_CRASH_POINT ${point}\n`);
	process.kill(process.pid, "SIGSTOP");
}
