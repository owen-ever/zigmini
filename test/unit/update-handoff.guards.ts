import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as HandoffModule from "../../src/update/handoff.ts";
import type * as TextModule from "../../src/server-text.ts";
import type { MainMove } from "../../src/omo/main-move.ts";
import type * as StrategyModule from "../../src/update/strategy.ts";
import type { SlotRecord, SlotRegistry } from "../../src/runtime/slots.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { koreanGuards } from "./update-text.guards.ts";

// Improvement 77 guard tests for `zigmini _update-handoff` (src/update/handoff.ts) and the helper's strategy choice
// (src/update/strategy.ts). Every system effect is a fake; the clock moves only in the fake sleep.

export interface Modules { readonly handoff: typeof HandoffModule; readonly strategy: typeof StrategyModule; readonly text: typeof TextModule }

const SLEEP_BUDGET = 2000;

interface Script {
	readonly registry?: SlotRegistry | null;
	readonly refuse?: string;
	readonly startError?: string;
	readonly neverRunning?: boolean;
	readonly unhealthy?: string;
	readonly gatewayError?: string;
	readonly gatewayNeverReady?: boolean;
	readonly reloadFailures?: number;
	readonly drainFails?: boolean;
	/** Status polls of the old generation that still answer running before it answers exited; Infinity never exits. */
	readonly runningPolls?: number;
	readonly deadlineMs?: number;
	readonly shortenAtMs?: number;
	/** Findings 214-217: the pre-start compatibility answer for the new slot. */
	readonly preflight?: string;
	/** The current attempt's startup refusal, seen from this start-wait poll on (1 = the first poll). */
	readonly refusalAtPoll?: number;
	/** The engine store copy (engine-store.ts): why it cannot be made, what putting it back reports, and a put-back that was cut off. */
	readonly copyError?: string;
	readonly putBack?: { readonly note: string | null; readonly full: boolean; readonly bridgeStopped?: true };
	readonly putBackCut?: boolean;
	/** Bug 704: what the gateway answers about main, in order; the last answer repeats. Default: an engine without the step boundary. */
	readonly main?: readonly (MainMove | null)[];
	/** The gateway refuses to go back to the old generation after main's check failed. */
	readonly noWayBack?: boolean;
}

function fake(m: Modules, script: Script = {}) {
	const calls: string[] = [];
	const registries: (SlotRegistry | null)[] = [];
	const signals: string[] = [];
	const notices: string[] = [];
	const logs: string[] = [];
	let registry: SlotRegistry | null = script.registry ?? null;
	let now = 1_000_000;
	let sleeps = 0;
	let reloadFailures = script.reloadFailures ?? 0;
	let oldPolls = 0;
	let deadline = now + (script.deadlineMs ?? 6 * 3_600_000);
	let shortened = false;
	let terminated = false;
	let afterTerminate = 0;
	let refusalPolls = 0;
	let mainPolls = 0;
	let resourceChecks = 0;
	const preflights: string[] = [];
	/** Each store call with the number of other calls made before it. */
	const stores: string[] = [];
	/** What the gateway's old registration came back after. */
	const undone: string[] = [];
	const deps: HandoffModule.HandoffDeps = {
		nextPort: (old) => old.slot === "a" ? old.port + 1 : old.port - 1,
		undoGateway: async () => { undone.push(`${calls.at(-1)}, slots ${registry?.slots.length ?? 0}`); },
		preflight: (record) => { preflights.push(`${record.slot}:${record.engine}:${record.state}`); return script.preflight ?? null; },
		startRefusal: (record) => {
			refusalPolls++;
			return script.refusalAtPoll !== undefined && refusalPolls >= script.refusalAtPoll ? `refused ${record.slot}:${record.engine}: schema 10 > 7` : null;
		},
		store: {
			interrupted: () => script.putBackCut === true,
			copy: async (old, engine) => { stores.push(`copy ${old.slot} ${engine} after ${calls.at(-1)}`); return script.copyError ?? null; },
			checked: () => { stores.push(`checked, signals ${signals.length}`); },
			promoted: () => { stores.push(`promoted after ${calls.at(-1)}, signals ${signals.length}`); },
			putBack: async (old, engine, restart) => { stores.push(`put back ${old.slot} ${engine} ${restart} after ${calls.at(-1)}, signals ${signals.length}`); return script.putBack ?? { note: null, full: false }; },
		},
		version: "0.8.1",
		legacyPort: 18990,
		readRegistry: () => registry,
		writeRegistry: (next) => { registry = next; registries.push(next); },
		snapshot: () => { calls.push("snapshot"); return { name: "0.8.1-abcdef012345", dir: "/h/generations/0.8.1-abcdef012345" }; },
		engineFolder: () => "5.1.30-zgw.2",
		startBridge: async (record) => { calls.push(`start ${record.slot}:${record.port}`); return script.startError ?? null; },
		stopBridge: async (slot) => { calls.push(`stop ${slot}`); },
		generation: async (record: SlotRecord, action) => {
			calls.push(`${action} ${record.slot}`);
			if (action === "drain" && script.drainFails) return null;
			if (record.state === "starting" || record.state === "active") return { omo: script.neverRunning ? "exited" : "running", draining: false, pid: 2 };
			if (action === "terminate") terminated = true;
			if (action === "status" && terminated) return { omo: ++afterTerminate > 2 ? "exited" : "running", draining: true, pid: 1 };
			if (action === "status") {
				oldPolls++;
				return { omo: oldPolls > (script.runningPolls ?? 0) ? "exited" : "running", draining: true, pid: 1 };
			}
			return { omo: "running", draining: true, pid: 1 };
		},
		healthCheck: async (record) => { calls.push(`health ${record.slot}`); return script.unhealthy ?? null; },
		restartGateway: async () => { calls.push("restart gateway"); return script.gatewayError ?? null; },
		gatewayReady: async () => !script.gatewayNeverReady,
		reload: async () => {
			calls.push("reload");
			if (script.noWayBack && mainPolls > 0) return "generation_not_ready:a";
			if (reloadFailures > 0) {
				reloadFailures--;
				return "generation_not_ready:b";
			}
			return null;
		},
		moveMain: async () => {
			const answers = script.main ?? [{ state: "unsupported" }];
			const answer = answers[Math.min(mainPolls++, answers.length - 1)]!;
			if (answer !== null && answer.state !== "moving" && script.main !== undefined) calls.push(`main ${answer.state}`);
			return answer;
		},
		overlap: {
			start: async () => script.refuse ? { refuse: script.refuse } : { deadline, reason: "충분" },
			check: async (at) => {
				resourceChecks++;
				if (script.shortenAtMs !== undefined && !shortened && at >= 1_000_000 + script.shortenAtMs) {
					shortened = true;
					deadline = Math.min(deadline, at + 15 * 60_000);
					return { deadline, reason: "스왑 증가" };
				}
				return { deadline, reason: null };
			},
		},
		cleanup: async (snapshots, engines) => { calls.push(`cleanup ${[...snapshots].sort().join(",")} ${[...engines].join(",")}`); },
		notify: async (message) => { notices.push(message); },
		signal: (line) => signals.push(line),
		log: (line) => logs.push(line),
		now: () => now,
		sleep: async (ms) => {
			if (++sleeps > SLEEP_BUDGET) throw new Error("sleep budget exceeded: a wait loop did not end");
			now += ms;
		},
	};
	return { deps, calls, registries, signals, notices, logs, preflights, stores, undone, registry: () => registry, now: () => now, resourceChecks: () => resourceChecks };
}

const A_ACTIVE: SlotRecord = { slot: "a", state: "active", port: 18990, version: "0.8.0", snapshot: "/h/generations/0.8.0-111111111111", engine: "5.1.30-zgw", since: "x" };
const B_ACTIVE: SlotRecord = { slot: "b", state: "active", port: 18991, version: "0.8.0", snapshot: "/h/generations/0.8.0-222222222222", engine: "5.1.30-zgw", since: "x" };

const KO_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-legacy-install-hands-off-to-slot-b-and-drains-slot-a-to-the-end", run: async (m) => {
		const f = fake(m, { runningPolls: 2 });
		strictEqual(await m.handoff.runHandoff(f.deps), "promoted");
		deepStrictEqual(f.preflights, ["b:5.1.30-zgw.2:starting"]);
		deepStrictEqual(f.calls, ["snapshot", "start b:18991", "status b", "health b", "restart gateway", "reload", "drain a",
			"status a", "status a", "status a", "stop a", "reload", "cleanup 0.8.1-abcdef012345 5.1.30-zgw.2"]);
		deepStrictEqual(f.signals, [m.strategy.HANDOFF_PROMOTED]);
		strictEqual(f.logs.some((line) => line.includes("drain")), false);
		const [starting, promoted, final] = f.registries;
		strictEqual(starting?.slots[0]?.version, "unknown");
		deepStrictEqual(starting?.slots.map((r) => [r.slot, r.state, r.port, r.snapshot]), [["a", "active", 18990, null], ["b", "starting", 18991, "/h/generations/0.8.1-abcdef012345"]]);
		deepStrictEqual(promoted?.slots.map((r) => [r.slot, r.state]), [["a", "draining"], ["b", "active"]]);
		deepStrictEqual(final?.slots.map((r) => [r.slot, r.state, r.version, r.engine]), [["b", "active", "0.8.1", "5.1.30-zgw.2"]]);
		strictEqual(f.registries.length, 3);
		ok(f.registries.every((registry) => registry?.schema === 1));
		deepStrictEqual(f.notices, ["업데이트 0.8.1 마무리: 모든 세션이 새 세대로 옮겨졌고 이전 세대를 종료했습니다."]);
	} },
	{ name: "the-next-handoff-goes-back-to-slot-a-and-keeps-the-previous-snapshot", run: async (m) => {
		const f = fake(m, { registry: { schema: 1, slots: [B_ACTIVE] } });
		strictEqual(await m.handoff.runHandoff(f.deps), "promoted");
		ok(f.calls.includes("start a:18990"));
		ok(f.calls.includes("stop b"));
		deepStrictEqual(f.calls.at(-1), "cleanup 0.8.0-222222222222,0.8.1-abcdef012345 5.1.30-zgw.2");
		deepStrictEqual(f.registry()?.slots.map((r) => [r.slot, r.state, r.port]), [["a", "active", 18990]]);
		const g = fake(m, { registry: { schema: 1, slots: [A_ACTIVE] } });
		strictEqual(await m.handoff.runHandoff(g.deps), "promoted");
		ok(g.calls.includes("start b:18991"));
	} },
	{ name: "an-unfinished-drain-or-too-few-resources-refuses-before-anything-starts", run: async (m) => {
		const busy = fake(m, { registry: { schema: 1, slots: [{ ...A_ACTIVE, state: "draining" }, B_ACTIVE] }, runningPolls: Infinity });
		strictEqual(await m.handoff.runHandoff(busy.deps), "untouched_failure");
		deepStrictEqual(busy.calls, ["status a"]);
		deepStrictEqual(busy.registries, []);
		ok(busy.signals[0]!.startsWith(m.strategy.HANDOFF_FAILED));
		deepStrictEqual(JSON.parse(busy.signals[0]!.slice(m.strategy.HANDOFF_FAILED.length)).untouched, true);
		const poor = fake(m, { refuse: "메모리 압박 위험" });
		strictEqual(await m.handoff.runHandoff(poor.deps), "untouched_failure");
		deepStrictEqual(poor.calls, []);
		ok(JSON.parse(poor.signals[0]!.slice(m.strategy.HANDOFF_FAILED.length)).message.includes("메모리 압박 위험"));
	} },
	{ name: "a-draining-slot-whose-omo-is-gone-is-cleaned-before-the-next-handoff", run: async (m) => {
		const f = fake(m, { registry: { schema: 1, slots: [{ ...A_ACTIVE, state: "draining" }, B_ACTIVE] } });
		strictEqual(await m.handoff.runHandoff(f.deps), "promoted");
		deepStrictEqual(f.calls.slice(0, 3), ["status a", "stop a", "snapshot"]);
		deepStrictEqual(f.registries[0], { schema: 1, slots: [B_ACTIVE] });
		ok(f.calls.includes("start a:18990"));
		deepStrictEqual(f.registry()?.slots.map((r) => [r.slot, r.state]), [["a", "active"]]);
		const unhealthy = fake(m, { registry: { schema: 1, slots: [{ ...A_ACTIVE, state: "draining" }, B_ACTIVE] }, unhealthy: "x" });
		strictEqual(await m.handoff.runHandoff(unhealthy.deps), "untouched_failure");
		deepStrictEqual(unhealthy.registry(), { schema: 1, slots: [B_ACTIVE] });
	} },
	{ name: "a-new-generation-that-does-not-start-or-is-unhealthy-is-removed-and-nothing-running-was-touched", run: async (m) => {
		for (const script of [{ startError: "bootstrap 5" }, { unhealthy: "open_session failed" }, { neverRunning: true }] satisfies Script[]) {
			const f = fake(m, script);
			strictEqual(await m.handoff.runHandoff(f.deps), "untouched_failure");
			strictEqual(f.calls.includes("restart gateway"), false);
			ok(f.calls.includes("stop b"));
			strictEqual(f.registry(), null);
			deepStrictEqual(f.signals.length, 1);
			strictEqual(JSON.parse(f.signals[0]!.slice(m.strategy.HANDOFF_FAILED.length)).untouched, true);
		}
		const kept = fake(m, { registry: { schema: 1, slots: [A_ACTIVE] }, unhealthy: "x" });
		await m.handoff.runHandoff(kept.deps);
		deepStrictEqual(kept.registry(), { schema: 1, slots: [A_ACTIVE] });
	} },
	{ name: "a-preflight-incompatibility-refuses-before-the-registry-or-a-bridge-changes", run: async (m) => {
		const f = fake(m, { registry: { schema: 1, slots: [A_ACTIVE] }, preflight: "store 10 > engine 7" });
		strictEqual(await m.handoff.runHandoff(f.deps), "untouched_failure");
		deepStrictEqual([f.calls, f.preflights], [["snapshot"], ["b:5.1.30-zgw.2:starting"]]);
		deepStrictEqual(f.registries, []);
		const failure = JSON.parse(f.signals[0]!.slice(m.strategy.HANDOFF_FAILED.length));
		deepStrictEqual([failure.untouched, failure.message.includes("store 10 > engine 7")], [true, true]);
	} },
	{ name: "a-current-attempt-startup-refusal-fails-at-once-with-its-exact-cause", run: async (m) => {
		const f = fake(m, { neverRunning: true, refusalAtPoll: 2 });
		strictEqual(await m.handoff.runHandoff(f.deps), "untouched_failure");
		strictEqual(f.now() - 1_000_000, m.handoff.POLL_MS, "failed on the second poll, not at the start deadline");
		strictEqual(f.calls.includes("health b"), false);
		ok(f.calls.includes("stop b"));
		strictEqual(f.registry(), null);
		const failure = JSON.parse(f.signals[0]!.slice(m.strategy.HANDOFF_FAILED.length));
		deepStrictEqual([failure.untouched, failure.message.includes("refused b:5.1.30-zgw.2: schema 10 > 7")], [true, true]);
		const late = fake(m, { neverRunning: true });
		strictEqual(await late.deps.startRefusal({ ...A_ACTIVE, slot: "b" }), null);
		strictEqual(await m.handoff.runHandoff(late.deps), "untouched_failure");
		ok(late.now() - 1_000_000 >= m.handoff.BRIDGE_START_WAIT_MS, "without a refusal the start wait runs to its deadline");
		const lateFailure = JSON.parse(late.signals[0]!.slice(m.strategy.HANDOFF_FAILED.length));
		ok(/(^|\D)90(초| seconds)/.test(lateFailure.message), lateFailure.message);
	} },
	{ name: "a-gateway-that-does-not-come-back-is-a-full-failure-after-the-new-generation-is-removed", run: async (m) => {
		for (const script of [{ gatewayError: "kickstart 3" }, { gatewayNeverReady: true }] satisfies Script[]) {
			const f = fake(m, script);
			strictEqual(await m.handoff.runHandoff(f.deps), "failure");
			ok(f.calls.includes("stop b"));
			strictEqual(f.calls.includes("reload"), false);
			strictEqual(f.registry(), null);
			const failure = JSON.parse(f.signals[0]!.slice(m.strategy.HANDOFF_FAILED.length));
			strictEqual(failure.untouched, false);
			strictEqual(failure.message.includes("kickstart 3"), "gatewayError" in script);
		}
	} },
	{ name: "bug-841-a-failed-update-gives-the-gateway-its-registration-back-after-the-registry-and-a-good-one-keeps-the-new", run: async (m) => {
		for (const script of [{ gatewayNeverReady: true }, { reloadFailures: 1_000 }, { main: [{ state: "failed", reason: "x" }] }] satisfies Script[]) {
			const f = fake(m, { registry: { schema: 1, slots: [A_ACTIVE] }, ...script });
			strictEqual(await m.handoff.runHandoff(f.deps), "failure");
			deepStrictEqual(f.undone, ["stop b, slots 1"]);
		}
		const good = fake(m);
		strictEqual(await m.handoff.runHandoff(good.deps), "promoted");
		deepStrictEqual(good.undone, []);
	} },
	{ name: "bug-842-the-new-bridge-is-saved-and-started-with-the-port-that-was-asked-for", run: async (m) => {
		const f = fake(m, { registry: { schema: 1, slots: [B_ACTIVE] } });
		const asked: SlotRecord[] = [];
		strictEqual(await m.handoff.runHandoff({ ...f.deps, nextPort: (old) => { asked.push(old); return 18703; } }), "promoted");
		ok(f.calls.includes("start a:18703"));
		deepStrictEqual([asked, f.registry()?.slots.map((record) => [record.slot, record.port])], [[B_ACTIVE], [["a", 18703]]]);
	} },
	{ name: "a-promotion-the-gateway-refuses-reverts-the-registry", run: async (m) => {
		const f = fake(m, { reloadFailures: 1_000 });
		strictEqual(await m.handoff.runHandoff(f.deps), "failure");
		// Bug 704: the new gateway served, but no conversation is known to be back on the old engine, so the helper must not keep it as it is.
		const refused = JSON.parse(f.signals.at(-1)!.slice(m.strategy.HANDOFF_FAILED.length));
		deepStrictEqual([refused.untouched, refused.served, refused.engineKept], [false, true, false]);
		strictEqual(f.registry(), null);
		strictEqual(f.calls.includes("drain a"), false);
		deepStrictEqual(f.registries.at(-2)?.slots.map((r) => [r.slot, r.state]), [["a", "active"], ["b", "starting"]]);
		// Work 63902443 (bug 607 sweep): the reverted registry keeps the registry schema, as every other write does.
		strictEqual(f.registries.at(-2)?.schema, 1);
		ok(f.now() - 1_000_000 >= m.handoff.RELOAD_WAIT_MS);
		const late = fake(m, { reloadFailures: 3 });
		strictEqual(await m.handoff.runHandoff(late.deps), "promoted");
	} },
	{ name: "the-engine-store-is-copied-before-the-new-engine-starts-and-released-at-the-promotion", run: async (m) => {
		const f = fake(m);
		strictEqual(await m.handoff.runHandoff(f.deps), "promoted");
		deepStrictEqual(f.stores, ["copy a 5.1.30-zgw.2 after snapshot", "checked, signals 0", "promoted after reload, signals 0"]);
		const refused = fake(m, { copyError: "no space" });
		strictEqual(await m.handoff.runHandoff(refused.deps), "untouched_failure");
		deepStrictEqual([refused.calls, refused.registries], [["snapshot"], []]);
		deepStrictEqual(JSON.parse(refused.signals[0]!.slice(m.strategy.HANDOFF_FAILED.length)), { untouched: true, message: "no space" });
	} },
	{ name: "every-failure-after-the-copy-puts-the-store-back-once-the-new-engine-is-stopped-and-before-the-helper-hears-of-it", run: async (m) => {
		const failure = (f: ReturnType<typeof fake>) => JSON.parse(f.signals[0]!.slice(m.strategy.HANDOFF_FAILED.length)) as { untouched: boolean; message: string; bridgeStopped?: boolean };
		for (const script of [{ startError: "bootstrap 5" }, { unhealthy: "open_session failed" }] satisfies Script[]) {
			const f = fake(m, { ...script, putBack: { note: "store is back", full: false, bridgeStopped: true } });
			strictEqual(await m.handoff.runHandoff(f.deps), "untouched_failure");
			// What the new engine wrote is remembered as soon as it opened a session, before anything goes back.
			deepStrictEqual(f.stores.slice(1), [...("unhealthy" in script ? ["checked, signals 0"] : []), "put back a 5.1.30-zgw.2 true after stop b, signals 0"]);
			deepStrictEqual([failure(f).untouched, failure(f).message.endsWith(". store is back"), failure(f).bridgeStopped], [true, true, true]);
			const kept = fake(m, script);
			strictEqual(await m.handoff.runHandoff(kept.deps), "untouched_failure");
			strictEqual("bridgeStopped" in failure(kept), false, "the store was not raised, so the bridge went on");
		}
		// Without a package copy and engine of its own only the helper can start the old bridge again, after it reinstalled the old package.
		const legacy = fake(m, { unhealthy: "x", putBack: { note: "store is back", full: true } });
		strictEqual(await m.handoff.runHandoff(legacy.deps), "failure");
		strictEqual(failure(legacy).untouched, false);
		for (const script of [{ gatewayError: "kickstart 3" }, { reloadFailures: 1_000 }] satisfies Script[]) {
			const f = fake(m, script);
			strictEqual(await m.handoff.runHandoff(f.deps), "failure");
			deepStrictEqual(f.stores.slice(1), ["checked, signals 0", "put back a 5.1.30-zgw.2 false after stop b, signals 0"]);
			strictEqual(failure(f).message.endsWith("null"), false);
		}
	} },
	{ name: "a-put-back-that-was-cut-off-is-finished-before-anything-else", run: async (m) => {
		const f = fake(m, { registry: { schema: 1, slots: [A_ACTIVE] }, putBackCut: true });
		strictEqual(await m.handoff.runHandoff(f.deps), "untouched_failure");
		deepStrictEqual([f.calls, f.stores, f.preflights], [["snapshot", "stop b"], ["put back a 5.1.30-zgw.2 true after stop b, signals 0"], []]);
		deepStrictEqual(f.registry(), { schema: 1, slots: [A_ACTIVE] });
	} },
	{ name: "the-overlap-deadline-terminates-the-old-generation-and-says-so", run: async (m) => {
		const f = fake(m, { runningPolls: Infinity, deadlineMs: 3_600_000, drainFails: true });
		strictEqual(await m.handoff.runHandoff(f.deps), "promoted");
		ok(f.calls.includes("terminate a"));
		strictEqual(f.logs.filter((line) => line.includes("drain")).length, 1);
		const ticks = f.calls.slice(0, f.calls.indexOf("terminate a")).filter((call) => call === "status a").length;
		ok(ticks >= 60 && ticks <= 62, `ticks ${ticks}`);
		deepStrictEqual(f.notices, ["업데이트 0.8.1 마무리: 이전 세대가 마감까지 끝나지 않은 세션을 정리하고 종료했습니다."]);
		ok(f.calls.indexOf("terminate a") < f.calls.indexOf("stop a"));
		deepStrictEqual(f.calls.slice(f.calls.indexOf("terminate a") + 1, f.calls.indexOf("stop a")), ["status a", "status a", "status a"]);
	} },
	{ name: "a-shortened-deadline-is-announced-once-and-ends-the-drain-earlier", run: async (m) => {
		const f = fake(m, { runningPolls: Infinity, shortenAtMs: 10 * 60_000 });
		strictEqual(await m.handoff.runHandoff(f.deps), "promoted");
		strictEqual(f.notices.length, 2);
		ok(f.notices[0]!.includes("스왑 증가"));
		ok(f.now() - 1_000_000 < 60 * 60_000);
		ok(f.calls.includes("terminate a"));
	} },
	{ name: "bug-704-main-moves-and-is-checked-before-the-old-generation-drains-and-that-one-ends-after-15-minutes", run: async (m) => {
		const f = fake(m, { main: [null, { state: "moving" }, { state: "moving" }, { state: "moved" }], runningPolls: Infinity });
		const signalled: number[] = [];
		const signal = f.deps.signal;
		strictEqual(await m.handoff.runHandoff({ ...f.deps, signal: (line) => { signalled.push(f.calls.length); signal(line); } }), "promoted");
		deepStrictEqual(f.calls.slice(f.calls.indexOf("reload"), f.calls.indexOf("reload") + 4), ["reload", "main moved", "drain a", "status a"]);
		deepStrictEqual([signalled, f.signals], [[f.calls.indexOf("main moved") + 1], [m.strategy.HANDOFF_PROMOTED]]);
		strictEqual(f.stores.at(-1), "promoted after main moved, signals 0", "until main is checked, the store can still go back");
		const polls = f.calls.slice(0, f.calls.indexOf("terminate a")).filter((call) => call === "status a").length;
		ok(polls >= 180 && polls <= 182, `status polls ${polls}`);
		ok(f.resourceChecks() >= 15 && f.resourceChecks() <= 16, `resource checks ${f.resourceChecks()}`);
		const short = fake(m, { main: [{ state: "moved" }], runningPolls: Infinity, deadlineMs: 5 * 60_000 });
		strictEqual(await m.handoff.runHandoff(short.deps), "promoted");
		ok(short.now() - 1_000_000 < 7 * 60_000, "an earlier resource deadline still wins");
	} },
	{ name: "bug-704-when-main-fails-on-the-new-generation-the-old-one-is-active-again-with-its-work", run: async (m) => {
		for (const main of [[{ state: "moving" }, { state: "failed", reason: "main_model_changed" }, { state: "moving" }, { state: "moved" }], [{ state: "moving" }]] satisfies MainMove[][]) {
			const f = fake(m, { registry: { schema: 1, slots: [A_ACTIVE] }, main });
			const waited: number[] = [];
			strictEqual(await m.handoff.runHandoff({ ...f.deps, signal: (line) => { if (line === m.strategy.HANDOFF_WAITING) waited.push(f.now()); else f.deps.signal(line); } }), "failure");
			// The state file counts as dead after 20 minutes without news, and the cleanup then removes the package the way back needs.
			strictEqual(waited.length, main.length > 1 ? 0 : 5);
			for (const [at, now] of waited.entries()) ok(at === 0 || now - waited[at - 1]! <= 6 * 60_000);
			strictEqual(f.calls.some((call) => call === "drain a" || call === "terminate a" || call === "stop a"), false);
			deepStrictEqual(f.calls.slice(-(main.length > 1 ? 4 : 2)), main.length > 1 ? ["main failed", "reload", "main moved", "stop b"] : ["reload", "stop b"]);
			deepStrictEqual(f.registries.at(-2)?.slots.map((r) => [r.slot, r.state]), [["a", "active"], ["b", "starting"]]);
			strictEqual(f.registries.at(-2)?.schema, 1);
			deepStrictEqual(f.registry(), { schema: 1, slots: [A_ACTIVE] });
			const failure = JSON.parse(f.signals[0]!.slice(m.strategy.HANDOFF_FAILED.length));
			deepStrictEqual([f.signals.length, failure.untouched, failure.engineKept, failure.message.includes(main.length > 1 ? "main_model_changed" : "timeout")], [1, false, true, true]);
			if (main.length === 1) ok(f.now() - 1_000_000 >= m.handoff.MAIN_MOVE_WAIT_MS);
		}
		const lost = fake(m, { registry: { schema: 1, slots: [A_ACTIVE] }, main: [{ state: "failed", reason: "x" }], noWayBack: true });
		strictEqual(await m.handoff.runHandoff(lost.deps), "failure");
		const failure = JSON.parse(lost.signals[0]!.slice(m.strategy.HANDOFF_FAILED.length));
		deepStrictEqual([failure.untouched, failure.served, failure.engineKept, lost.calls.filter((call) => call.startsWith("main ")).length], [false, true, false, 1]);
	} },
	{ name: "bug-1017-a-gateway-that-starts-again-while-main-moves-is-asked-until-it-knows-and-a-failed-move-still-goes-back-at-once", run: async (m) => {
		const connecting: MainMove = { state: "moving", connecting: true };
		const many = (answer: MainMove | null) => Array.from({ length: 100 }, () => answer);
		// Each time it knows something, a later restart gets the whole time again.
		const f = fake(m, { main: [{ state: "moving" }, null, ...many(connecting), { state: "moving" }, ...many(null), connecting, { state: "moving" }, { state: "moved" }] });
		strictEqual(await m.handoff.runHandoff(f.deps), "promoted");
		ok(f.calls.includes("main moved"));
		const broken = fake(m, { registry: { schema: 1, slots: [A_ACTIVE] }, main: [connecting, { state: "failed", reason: "omo_not_ready" }] });
		strictEqual(await m.handoff.runHandoff(broken.deps), "failure");
		deepStrictEqual([broken.now() - 1_000_000, broken.calls.filter((call) => call === "main failed").length], [m.handoff.POLL_MS, 2]);
	} },
	{ name: "bug-1017-a-gateway-that-does-not-come-back-while-main-moves-ends-the-update-after-the-time-of-a-restart-and-says-why", run: async (m) => {
		for (const last of [null, { state: "moving", connecting: true }] satisfies (MainMove | null)[]) {
			const f = fake(m, { registry: { schema: 1, slots: [A_ACTIVE] }, main: [{ state: "moving" }, { state: "moving" }, last] });
			let asked = 0;
			let wentBack = 0;
			const reload = f.deps.reload;
			strictEqual(await m.handoff.runHandoff({ ...f.deps, reload: async () => { if (++asked === 2) wentBack = f.now() - 1_000_000; return await reload(); } }), "failure");
			strictEqual(wentBack, 2 * m.handoff.POLL_MS + m.handoff.GATEWAY_WAIT_MS);
			deepStrictEqual(f.registry(), { schema: 1, slots: [A_ACTIVE] });
			const failure = JSON.parse(f.signals[0]!.slice(m.strategy.HANDOFF_FAILED.length));
			deepStrictEqual([failure.untouched, failure.served, failure.engineKept], [false, true, true]);
			ok(failure.message.endsWith("게이트웨이가 120초 안에 다시 준비되지 않았습니다"), failure.message);
		}
	} },
	{ name: "when-main-fails-after-the-new-engine-raised-the-shared-store-the-copy-comes-back-and-the-old-engine-does-not-count-as-kept", run: async (m) => {
		const failed = async (putBack?: Script["putBack"]) => {
			const f = fake(m, { registry: { schema: 1, slots: [A_ACTIVE] }, main: [{ state: "failed", reason: "x" }], putBack });
			strictEqual(await m.handoff.runHandoff(f.deps), "failure");
			deepStrictEqual(f.stores.slice(1), ["checked, signals 0", "put back a 5.1.30-zgw.2 false after stop b, signals 0"]);
			const { served, engineKept, message } = JSON.parse(f.signals[0]!.slice(m.strategy.HANDOFF_FAILED.length)) as Record<string, unknown>;
			return [served, engineKept, String(message).endsWith(". store is back")];
		};
		deepStrictEqual(await failed({ note: "store is back", full: false, bridgeStopped: true }), [true, false, true]);
		deepStrictEqual(await failed(), [true, true, false], "the store was not raised, so the old engine goes on with its work");
	} },
	{ name: "the-helper-picks-the-handoff-only-when-the-installed-package-lists-it", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-handoff-guard-"));
		try {
			const pkg = (strategies: unknown) => writeFileSync(join(dir, "package.json"), JSON.stringify({ zigmini: { updateStrategies: strategies } }));
			pkg(["generationHandoff"]);
			deepStrictEqual(m.strategy.packageStrategies(dir), ["generationHandoff"]);
			const handoff = { name: "generationHandoff", run: async () => null };
			const logs: string[] = [];
			const restarts: string[] = [];
			const ctx = { restart: async (target: StrategyModule.RestartTarget) => { restarts.push(target); return null; }, log: (line: string) => logs.push(line), alive: () => {} };
			const chosen = m.strategy.chooseStrategy(dir, () => handoff);
			strictEqual(await chosen.run(ctx), null);
			strictEqual(chosen.name, "generationHandoff");
			deepStrictEqual(restarts, []);
			pkg("generationHandoff");
			deepStrictEqual(m.strategy.packageStrategies(dir), []);
			const fallback = m.strategy.chooseStrategy(dir, () => handoff);
			strictEqual(await fallback.run(ctx), null);
			strictEqual(fallback.name, "restartAll");
			deepStrictEqual(restarts, ["bridge", "gateway"]);
			writeFileSync(join(dir, "package.json"), "{");
			deepStrictEqual(m.strategy.packageStrategies(dir), []);
			deepStrictEqual(logs, ["전략: generationHandoff", "전략: restartAll", "재시작함: bridge", "재시작함: gateway"]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "the-external-handoff-maps-its-output-lines-to-the-strategy-result", run: async (m) => {
		const request = { id: "u9" } as Parameters<StrategyModule.UpdateStrategy["run"]>[0]["request"];
		let news = 0;
		const ctx = { restart: async () => null, log: () => {}, alive: () => { news++; }, request };
		const proc = (lines: string[], code = 0) => {
			let finished = false;
			return { proc: { lines: (async function* () { yield* lines; })(), exited: Promise.resolve(code).then((c) => { finished = true; return c; }) }, finished: () => finished };
		};
		const seen: string[] = [];
		const ok1 = proc(["log", m.strategy.HANDOFF_PROMOTED, "after"]);
		const strat = m.strategy.externalHandoff((id) => { seen.push(id); return ok1.proc; });
		strictEqual(await strat.run(ctx), null);
		deepStrictEqual(seen, ["u9"]);
		await strat.settle?.();
		ok(ok1.finished());
		strictEqual(news, 0);
		strictEqual(await m.strategy.externalHandoff(() => proc([m.strategy.HANDOFF_WAITING, "log", m.strategy.HANDOFF_WAITING, m.strategy.HANDOFF_PROMOTED]).proc).run(ctx), null);
		strictEqual(news, 2, "each word of the waiting handoff reaches the helper");
		const untouched = proc([`${m.strategy.HANDOFF_FAILED}{"untouched":true,"message":"bad b"}`]);
		deepStrictEqual(await m.strategy.externalHandoff(() => untouched.proc).run(ctx), { untouched: true, message: "bad b" });
		const stopped = proc([`${m.strategy.HANDOFF_FAILED}{"untouched":true,"message":"bad b","bridgeStopped":true}`]);
		deepStrictEqual(await m.strategy.externalHandoff(() => stopped.proc).run(ctx), { untouched: true, message: "bad b", bridgeStopped: true });
		const full = proc([`${m.strategy.HANDOFF_FAILED}{"untouched":false,"message":"gw"}`]);
		strictEqual(await m.strategy.externalHandoff(() => full.proc).run(ctx), "gw");
		const kept = proc([`${m.strategy.HANDOFF_FAILED}{"untouched":false,"served":true,"engineKept":true,"message":"main"}`]);
		deepStrictEqual(await m.strategy.externalHandoff(() => kept.proc).run(ctx), { served: true, engineKept: true, message: "main" });
		const served = proc([`${m.strategy.HANDOFF_FAILED}{"untouched":false,"served":true,"engineKept":false,"message":"switch"}`]);
		deepStrictEqual(await m.strategy.externalHandoff(() => served.proc).run(ctx), { served: true, engineKept: false, message: "switch" });
		const garbled = proc([`${m.strategy.HANDOFF_FAILED}{`]);
		strictEqual(typeof await m.strategy.externalHandoff(() => garbled.proc).run(ctx), "string");
		const garbledThenPromoted = proc([`${m.strategy.HANDOFF_FAILED}{`, m.strategy.HANDOFF_PROMOTED]);
		strictEqual(typeof await m.strategy.externalHandoff(() => garbledThenPromoted.proc).run(ctx), "string");
		const silent = proc(["only logs"], 7);
		ok(String(await m.strategy.externalHandoff(() => silent.proc).run(ctx)).includes("7"));
		const noRequest = await m.strategy.externalHandoff(() => silent.proc).run({ restart: async () => null, log: () => {}, alive: () => {} });
		strictEqual(typeof noRequest, "string");
		await m.strategy.externalHandoff(() => silent.proc).settle?.();
	} },
	{ name: "bug-513-clear-stale-slots-removes-gone-ones-and-stops-at-a-running-one", run: async (m) => {
		const slot = (name: "a" | "b", state: SlotRecord["state"]): SlotRecord => ({ slot: name, state, port: name === "a" ? 18990 : 18991, version: "0.8.0", snapshot: null, engine: null, since: "" });
		const run = async (omo: "running" | "exited" | null) => {
			const calls: string[] = [];
			const written: (SlotRegistry | null)[] = [];
			const deps = {
				writeRegistry: (registry: SlotRegistry | null) => { written.push(registry); },
				stopBridge: async (name: "a" | "b") => { calls.push(`stop ${name}`); },
				generation: async (record: SlotRecord) => { calls.push(`status ${record.slot}`); return omo === null ? null : { omo, draining: false, pid: null }; },
				log: () => {},
			};
			const result = await m.handoff.clearStaleSlots(deps, { schema: 1, slots: [slot("b", "active"), slot("a", "starting")] });
			return { result, calls, written };
		};
		const gone = await run(null);
		deepStrictEqual(gone.calls, ["status a", "stop a"]);
		deepStrictEqual(gone.written, [{ schema: 1, slots: [slot("b", "active")] }]);
		deepStrictEqual(gone.result, { registry: { schema: 1, slots: [slot("b", "active")] }, running: null });
		deepStrictEqual((await run("exited")).calls, ["status a", "stop a"]);
		const running = await run("running");
		deepStrictEqual([running.calls, running.written, running.result.running?.slot], [["status a"], [], "a"]);
	} },
];

export const GUARDS = koreanGuards(KO_GUARDS);

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/update/handoff.ts", anchor: "export async function runHandoff(" },
	{ file: "src/update/handoff.ts", anchor: "export async function clearStaleSlots(" },
	{ file: "src/update/handoff.ts", anchor: "async function until(" },
	{ file: "src/update/handoff.ts", anchor: "async function movedMain(" },
	{ file: "src/update/strategy.ts", anchor: "export function packageStrategies(" },
	{ file: "src/update/strategy.ts", anchor: "export function externalHandoff(" },
	{ file: "src/update/strategy.ts", anchor: "export function chooseStrategy(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	handoff: await import(join(src, "update", "handoff.ts")) as Modules["handoff"],
	strategy: await import(join(src, "update", "strategy.ts")) as Modules["strategy"],
	text: await import(join(src, "server-text.ts")) as Modules["text"],
});
