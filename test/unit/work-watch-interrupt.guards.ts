import { ok } from "node:assert/strict";
import type * as WatchModule from "../../src/work-watch.ts";
import type { MutationRegion } from "../fixtures/mutation.ts";
import type { Guard } from "../fixtures/mutation.ts";
import { join } from "node:path";

// Bug 108 mutation guards: judge() asks a work the OMO connection cut for its status at once, and nothing else earlier.
export interface Modules {
	readonly watch: typeof WatchModule;
}

const T0 = Date.parse("2026-10-18T00:00:00.000Z");

function input(watch: typeof WatchModule, statusReason: string | null, now: number, reported = false) {
	const at = new Date(T0).toISOString();
	const live = { ...watch.newLive(T0), streaming: false, stoppedAt: T0 };
	return {
		work: { id: "w", status: "unknown", statusReason, createdAt: at, updatedAt: at, latestCommandSeq: 1 },
		commands: [{ id: "c", workId: "w", seq: 1, kind: "instruct", delivery: "accepted", createdAt: at, acceptedAt: at, payload: {} }],
		updates: reported ? [{ id: "u", workId: "w", kind: "progress", commandSeq: 1, summary: "p", details: {}, receivedAt: at }] : [],
		openDecisions: 0, live, ready: true, now,
	} as never;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "cut-work-asks-at-once", run: ({ watch }) => {
		const verdict = watch.judge(input(watch, "omo_disconnected", T0));
		ok(verdict.action === "request_status" && verdict.state === "unknown", JSON.stringify(verdict));
	} },
	{ name: "stopped-work-waits-the-window", run: ({ watch }) => {
		const verdict = watch.judge(input(watch, "runtime_not_running", T0 + 1000));
		ok(verdict.action === undefined && verdict.state === "unknown" && verdict.next === T0 + watch.DEFAULT_WATCH.reportRequestMs, JSON.stringify(verdict));
	} },
	{ name: "stopped-work-asks-after-the-window", run: ({ watch }) => {
		const verdict = watch.judge(input(watch, null, T0 + watch.DEFAULT_WATCH.reportRequestMs));
		ok(verdict.action === "request_status" && verdict.state === "unknown", JSON.stringify(verdict));
	} },
	{ name: "reported-cut-work-is-not-asked", run: ({ watch }) => {
		const verdict = watch.judge(input(watch, "omo_disconnected", T0, true));
		ok(verdict.action === undefined && verdict.state === "waiting", JSON.stringify(verdict));
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/work-watch.ts", anchor: "// Bug 108: a turn the OMO connection cut", lines: 7 },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({ watch: await import(join(src, "work-watch.ts")) });
