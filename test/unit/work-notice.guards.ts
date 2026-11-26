import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as WorkModule from "../../src/work.ts";
import type { OmoEvent } from "../../src/omo/client.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 442 (a work session's native notice is the work's own record, never a line in its owner's
// chat). They take the work module as a parameter so the mutation run can execute them against a mutated copy of src/.
// node:assert is used so a killed mutant does not fail the test.

export type Modules = typeof WorkModule;

export const MUTATION_REGIONS: readonly MutationRegion[] = [{ file: "src/work.ts", anchor: "export function workNativeNotice(" }];

const notify = (extra: Record<string, unknown> = {}): OmoEvent =>
	({ type: "extension_ui_request", method: "notify", sessionId: "work-session", id: "n1", message: "bash_43 has been running", ...extra }) as OmoEvent;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-work-notice-is-a-record-with-its-text-and-level", run: (m) => {
		for (const level of ["info", "warning", "error"]) {
			deepStrictEqual(m.workNativeNotice(notify({ notifyType: level }), () => false), {
				sourceKey: "native-notice:n1", summary: "bash_43 has been running", details: { origin: "native_notice", level }, alert: false,
			}, level);
		}
	} },
	{ name: "only-a-scheduled-check-error-is-an-alert", run: (m) => {
		strictEqual(m.workNativeNotice(notify({ notifyType: "error" }), () => true)?.alert, true);
		strictEqual(m.workNativeNotice(notify({ notifyType: "warning" }), () => true)?.alert, false);
		strictEqual(m.workNativeNotice(notify({ notifyType: "info" }), () => true)?.alert, false);
		strictEqual(m.workNativeNotice(notify(), () => true)?.alert, false);
	} },
	{ name: "a-notice-without-level-text-or-id-keeps-defaults", run: (m) => {
		const bare = m.workNativeNotice(notify({ id: undefined, message: undefined }), () => false);
		ok(bare);
		deepStrictEqual(bare.details, { origin: "native_notice", level: "info" });
		strictEqual(bare.summary, "Native OMO notice");
		ok(bare.sourceKey.startsWith("native-notice:") && bare.sourceKey.length > "native-notice:".length, bare.sourceKey);
		notStrictEqual(bare.sourceKey, m.workNativeNotice(notify({ id: undefined }), () => false)?.sourceKey);
	} },
	{ name: "other-frames-are-not-notices", run: (m) => {
		strictEqual(m.workNativeNotice(notify({ method: "question" }), () => false), null);
		strictEqual(m.workNativeNotice(notify({ method: "select" }), () => true), null);
		strictEqual(m.workNativeNotice({ type: "agent_start", sessionId: "work-session" } as OmoEvent, () => false), null);
		strictEqual(m.workNativeNotice({ type: "extension_event", method: "notify", sessionId: "work-session" } as OmoEvent, () => false), null);
	} },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => await import(join(src, "work.ts")) as Modules;
