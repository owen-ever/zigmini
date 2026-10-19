import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type * as WorkModule from "../../src/work.ts";
import type { WorkCommand } from "../../src/store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { join } from "node:path";

// Mutation guard tests for bug 75 (a terminal report on an older command_seq does not close the work, and the
// report result says so). They take the work module as a parameter so the mutation run can execute them against
// a mutated copy of src/. node:assert is used so a killed mutant does not fail the test.

export type Modules = typeof WorkModule;

export const MUTATION_REGIONS: readonly MutationRegion[] = [{ file: "src/work.ts", anchor: "export function staleTerminalReport(" }];

const instruct = (seq: number) => ({ seq, payload: { instructions: `command ${seq}` } }) as unknown as WorkCommand;
const statusRequest = (seq: number) => ({ seq, payload: { instructions: "status?", watcher: "status_request" } }) as unknown as WorkCommand;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "stale-terminal-reports-say-not-closed-with-latest-seq", run: (m) => {
		for (const kind of ["completed", "failed", "cancelled"] as const) {
			const result = m.staleTerminalReport(kind, 2, [instruct(1), instruct(2), instruct(3)]);
			deepStrictEqual(result?.work_not_closed, { reason: "stale_command_seq", report_command_seq: 2, latest_command_seq: 3 }, kind);
			ok(result.notice.includes("NOT closed") && result.notice.includes("command_seq 3"), result.notice);
		}
	} },
	{ name: "current-seq-terminal-report-has-no-notice", run: (m) => {
		strictEqual(m.staleTerminalReport("completed", 3, [instruct(1), instruct(2), instruct(3)]), null);
		strictEqual(m.staleTerminalReport("cancelled", 1, [instruct(1)]), null);
	} },
	{ name: "only-a-newer-watcher-status-request-is-not-stale", run: (m) => {
		strictEqual(m.staleTerminalReport("completed", 1, [instruct(1), statusRequest(2)]), null);
		deepStrictEqual(m.staleTerminalReport("completed", 1, [instruct(1), statusRequest(2), instruct(3)])?.work_not_closed,
			{ reason: "stale_command_seq", report_command_seq: 1, latest_command_seq: 3 });
	} },
	{ name: "non-terminal-kinds-and-null-seq-have-no-notice", run: (m) => {
		for (const kind of ["progress", "waiting", "question", "observation"] as const) {
			strictEqual(m.staleTerminalReport(kind, 1, [instruct(1), instruct(2)]), null, kind);
		}
		strictEqual(m.staleTerminalReport("completed", null, [instruct(1), instruct(2)]), null);
	} },
	{ name: "latest-seq-is-the-highest-not-the-last-listed", run: (m) => {
		deepStrictEqual(m.staleTerminalReport("cancelled", 2, [instruct(5), instruct(2), statusRequest(7), instruct(3)])?.work_not_closed,
			{ reason: "stale_command_seq", report_command_seq: 2, latest_command_seq: 7 });
	} },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => await import(join(src, "work.ts")) as Modules;
