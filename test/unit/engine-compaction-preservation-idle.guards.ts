import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";
import type { Modules, Scenario } from "../fixtures/engine-compaction-preservation.ts";
import { load, withHub } from "./compaction-notices.guards.ts";

export const idleObservations: object[] = [];
const controls: readonly { readonly name: string; readonly scenario: Scenario; readonly accepted: boolean; readonly failure?: string; readonly aborted?: boolean }[] = [
	{ name: "idle success", scenario: { idleApply: true }, accepted: true },
	{ name: "idle stale", scenario: { idleApply: true, revisionDuringFit: true }, accepted: false, failure: "stale" },
	{ name: "idle abort", scenario: { idleApply: true, abort: true }, accepted: false, aborted: true },
	{ name: "idle exception", scenario: { idleApply: true, applyError: true }, accepted: false },
	{ name: "manual success", scenario: {}, accepted: true },
	{ name: "blocking consumes warm speculative summary", scenario: { warm: true, blocking: true, idle: false }, accepted: true },
];

export const IDLE_GUARDS: readonly Guard<Modules>[] = controls.map((control) => ({
	name: `real producer ${control.name} preserves notice ownership`,
	run: async (engine) => {
		// Given: real engine bodies, real Hub/Store, fake RPC and provider I/O only.
		const gateway = await load(join(import.meta.dir, "../../src"));
		await withHub(gateway, async ({ hub, store, events }) => {
			// When: the actual producer emits its start and terminal; replay tests deduplication.
			const result = await engine.run(control.scenario);
			const frames = result.events.filter((event) => event.type === "compaction_start" || event.type === "compaction_end");
			for (const frame of [...frames, ...frames]) hub.onEvent({ ...frame, sessionId: "rpc-compact" });
			const relevant = (type: string) => ["notice", "error", "session.compaction"].includes(type);
			const transmitted = events.filter((event) => relevant(event.type));
			const stored = store.eventsAfter("main", 0, -1).filter((event) => relevant(event.type));
			idleObservations.push({ name: control.name, frames, accepted: result.accepted,
				failure: result.failure, aborted: result.aborted,
				requestIds: [...new Set(frames.map((frame) => frame.requestId))],
				stored: stored.map((event) => ({ type: event.type, data: event.data })),
				transmitted: transmitted.map((event) => ({ type: event.type, data: event.data })),
				counts: { events: frames.length, stored: stored.length, transmitted: transmitted.length,
					compactions: result.sourceAfter.filter((entry) => entry.type === "compaction").length,
					dispatches: result.counts.text } });
			// Then: idle applies never persist/transmit a wait notice; blocking controls still do.
			strictEqual(frames.length, 2);
			strictEqual(new Set(frames.map((frame) => frame.requestId)).size, 1);
			strictEqual(typeof frames[0]?.requestId, "string");
			strictEqual(result.accepted, control.accepted);
			if (control.failure) strictEqual(result.failure?.kind, control.failure);
			if (control.aborted) strictEqual(result.aborted, true);
			strictEqual(result.counts.text, 1);
			if (control.scenario.idleApply) {
				deepStrictEqual(transmitted, [], "idle producer must not transmit waiting notices");
				deepStrictEqual(stored, [], "idle producer must not persist waiting notices");
				deepStrictEqual(frames.map((frame) => frame.blocking), [false, false]);
			} else {
				deepStrictEqual(transmitted.map((event) => event.type), ["session.compaction", "notice", "session.compaction", "notice"]);
				strictEqual(stored.length, 4);
				strictEqual(frames.some((frame) => frame.blocking === false), false);
			}
		});
	},
}));
