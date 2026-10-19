import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the repeated "session rotation failed" log (work 240e4fe3 command 3): a failed sweep rotation
// waits ROTATION_RETRY_MS before it is tried again, and the same failure is logged once. They take the modules as
// parameters so the mutation run can execute them against a mutated copy of src/.

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly hub: typeof import("../../src/hub.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: "private async retryRotation(" },
];

async function withRig(m: Modules, run: (t: { sweep(): Promise<void>; advance(ms: number): void; fail(message: string): void; calls(): number; lines: string[]; succeed(on: boolean): void }) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-rotation-retry-"));
	const store = new m.store.Store(dir);
	let offset = 0;
	const base = Date.now();
	let failure = "first_failure";
	let calls = 0;
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: join(dir, "sessions"), permissionPreset: "read-only", sttLanguage: "ko", now: () => base + offset,
			rotation: { forceMaxBytes: 0 } }, () => {});
	hub.attachOmo({
		command: async (type: string) => {
			if (type === "list_sessions") return { sessions: [] };
			calls += 1;
			throw new Error(failure);
		},
		send() {},
	} as never);
	await hub.onOmoStatus("ready");
	mkdirSync(join(dir, "sessions"), { recursive: true });
	const sessionPath = join(dir, "sessions", "zgw-main.jsonl");
	writeFileSync(sessionPath, "{}\n");
	store.setThread("main", sessionPath);
	const lines: string[] = [];
	const original = console.error;
	console.error = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
	calls = 0;
	try {
		await run({
			sweep: () => hub.sweepSessions(), advance: (ms) => { offset += ms; }, fail: (message) => { failure = message; },
			calls: () => calls, lines,
			succeed(on) {
				const instance = hub as unknown as { rotateSession: unknown };
				if (on) instance.rotateSession = async () => ({});
				else delete instance.rotateSession;
			},
		});
	} finally {
		console.error = original;
		await hub.onOmoStatus("disconnected");
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a failed rotation waits the retry interval and its repeated failure is logged once", run: (m) => withRig(m, async (t) => {
		await t.sweep();
		const first = t.calls();
		ok(first > 0, "the first sweep tries the rotation");
		deepStrictEqual(t.lines, ["session rotation failed (main, size): first_failure"]);
		await t.sweep();
		t.advance(m.hub.ROTATION_RETRY_MS - 1);
		await t.sweep();
		strictEqual(t.calls(), first, "no new attempt inside the retry interval");
		t.advance(1);
		await t.sweep();
		ok(t.calls() > first, "tried again after the interval");
		strictEqual(t.lines.length, 1, "the same failure is not logged again");
		t.fail("second_failure");
		t.advance(m.hub.ROTATION_RETRY_MS);
		await t.sweep();
		deepStrictEqual(t.lines.slice(1), ["session rotation failed (main, size): second_failure"]);
		t.succeed(true);
		t.advance(m.hub.ROTATION_RETRY_MS);
		await t.sweep();
		t.succeed(false);
		await t.sweep();
		deepStrictEqual(t.lines.slice(2), ["session rotation failed (main, size): second_failure"], "a success forgets the failure, so it is logged again");
	}) },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")),
	hub: await import(join(src, "hub.ts")),
	approvals: await import(join(src, "approvals.ts")),
}) as Modules;
