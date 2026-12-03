import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as HandoffModule from "../../src/update/handoff.ts";
import type * as HandoffSystemModule from "../../src/update/handoff-system.ts";
import type * as TextModule from "../../src/server-text.ts";
import type * as StrategyModule from "../../src/update/strategy.ts";
import type { SlotRecord, SlotRegistry } from "../../src/runtime/slots.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { koreanGuards } from "./update-text.guards.ts";

// Improvement 77 guard tests for `zigmini _update-handoff` (src/update/handoff.ts) and the helper's strategy choice
// (src/update/strategy.ts). Every system effect is a fake; the clock moves only in the fake sleep.

export interface Modules {
	readonly handoff: typeof HandoffModule;
	readonly system: typeof HandoffSystemModule;
	readonly strategy: typeof StrategyModule;
	readonly text: typeof TextModule;
}

type Link = "drop" | "drop_on_open" | "refuse_open" | "ok";

/**
 * Bug 512: a loopback engine host for generationHealth. `plan(n)` decides connection n (1-based): `drop` closes the link
 * as soon as it opens (the bridge's omo_requester_unavailable after the engine's 2 s authentication limit), `drop_on_open`
 * answers the handshake and drops the link at open_session, `refuse_open` answers open_session with an error.
 */
interface EngineHost {
	readonly record: SlotRecord;
	readonly dir: string;
	readonly links: () => number;
	readonly commands: string[];
	/** Resolves when link n is closed; rejects after `ms`. */
	readonly closed: (n: number, ms: number) => Promise<void>;
}

async function withEngineHost(plan: (n: number) => Link, run: (host: EngineHost) => Promise<void>): Promise<void> {
	let links = 0;
	const commands: string[] = [];
	const ends = new Map<number, ReturnType<typeof Promise.withResolvers<void>>>();
	const end = (n: number) => ends.get(n) ?? ends.set(n, Promise.withResolvers<void>()).get(n)!;
	const server = Bun.serve<{ n: number }>({
		hostname: "127.0.0.1", port: 0,
		fetch(request, server) {
			if (server.upgrade(request, { data: { n: ++links } })) return;
			return new Response("upgrade required", { status: 400 });
		},
		websocket: {
			open(ws) {
				if (plan(ws.data.n) === "drop") ws.close(1011, "omo_requester_unavailable");
			},
			close(ws) {
				end(ws.data.n).resolve();
			},
			message(ws, message) {
				const request: { readonly id: string; readonly type: string } = JSON.parse(String(message));
				commands.push(`${ws.data.n}:${request.type}`);
				const link = plan(ws.data.n);
				const answer = (data: unknown) => ws.send(JSON.stringify({ type: "response", id: request.id, success: true, data }));
				if (request.type === "get_protocol_info") answer({ mode: "multi" });
				else if (request.type === "open_session" && link === "drop_on_open") ws.close(1011, "omo_requester_unavailable");
				else if (request.type === "open_session" && link === "refuse_open") ws.send(JSON.stringify({ type: "response", id: request.id, success: false, error: "session_refused" }));
				else if (request.type === "open_session") answer({ sessionId: `s${ws.data.n}` });
				else answer({});
			},
		},
	});
	const dir = mkdtempSync(join(tmpdir(), "zgw-handoff-health-"));
	try {
		const record: SlotRecord = { slot: "a", state: "starting", port: server.port!, version: "0.8.1", snapshot: null, engine: null, since: "" };
		const closed = async (n: number, ms: number) => {
			let timer: ReturnType<typeof setTimeout> | undefined;
			const limit = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error(`link ${n} still open after ${ms} ms`)), ms); });
			try {
				await Promise.race([end(n).promise, limit]);
			} finally {
				clearTimeout(timer);
			}
		};
		await run({ record, dir, links: () => links, commands, closed });
	} finally {
		server.stop(true);
		rmSync(dir, { recursive: true, force: true });
	}
}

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
	const preflights: string[] = [];
	const deps: HandoffModule.HandoffDeps = {
		preflight: (record) => { preflights.push(`${record.slot}:${record.engine}:${record.state}`); return script.preflight ?? null; },
		startRefusal: (record) => {
			refusalPolls++;
			return script.refusalAtPoll !== undefined && refusalPolls >= script.refusalAtPoll ? `refused ${record.slot}:${record.engine}: schema 10 > 7` : null;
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
			if (reloadFailures > 0) {
				reloadFailures--;
				return "generation_not_ready:b";
			}
			return null;
		},
		overlap: {
			start: async () => script.refuse ? { refuse: script.refuse } : { deadline, reason: "충분" },
			check: async (at) => {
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
	return { deps, calls, registries, signals, notices, logs, preflights, registry: () => registry, now: () => now };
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
	{ name: "a-promotion-the-gateway-refuses-reverts-the-registry", run: async (m) => {
		const f = fake(m, { reloadFailures: 1_000 });
		strictEqual(await m.handoff.runHandoff(f.deps), "failure");
		strictEqual(f.registry(), null);
		strictEqual(f.calls.includes("drain a"), false);
		deepStrictEqual(f.registries.at(-2)?.slots.map((r) => [r.slot, r.state]), [["a", "active"], ["b", "starting"]]);
		ok(f.now() - 1_000_000 >= m.handoff.RELOAD_WAIT_MS);
		const late = fake(m, { reloadFailures: 3 });
		strictEqual(await m.handoff.runHandoff(late.deps), "promoted");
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
	{ name: "the-helper-picks-the-handoff-only-when-the-installed-package-lists-it", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-handoff-guard-"));
		try {
			const pkg = (strategies: unknown) => writeFileSync(join(dir, "package.json"), JSON.stringify({ zigmini: { updateStrategies: strategies } }));
			pkg(["generationHandoff"]);
			deepStrictEqual(m.strategy.packageStrategies(dir), ["generationHandoff"]);
			const handoff = { name: "generationHandoff", run: async () => null };
			const logs: string[] = [];
			const restarts: string[] = [];
			const ctx = { restart: async (target: StrategyModule.RestartTarget) => { restarts.push(target); return null; }, log: (line: string) => logs.push(line) };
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
		const ctx = { restart: async () => null, log: () => {}, request };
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
		const untouched = proc([`${m.strategy.HANDOFF_FAILED}{"untouched":true,"message":"bad b"}`]);
		deepStrictEqual(await m.strategy.externalHandoff(() => untouched.proc).run(ctx), { untouched: true, message: "bad b" });
		const full = proc([`${m.strategy.HANDOFF_FAILED}{"untouched":false,"message":"gw"}`]);
		strictEqual(await m.strategy.externalHandoff(() => full.proc).run(ctx), "gw");
		const garbled = proc([`${m.strategy.HANDOFF_FAILED}{`]);
		strictEqual(typeof await m.strategy.externalHandoff(() => garbled.proc).run(ctx), "string");
		const garbledThenPromoted = proc([`${m.strategy.HANDOFF_FAILED}{`, m.strategy.HANDOFF_PROMOTED]);
		strictEqual(typeof await m.strategy.externalHandoff(() => garbledThenPromoted.proc).run(ctx), "string");
		const silent = proc(["only logs"], 7);
		ok(String(await m.strategy.externalHandoff(() => silent.proc).run(ctx)).includes("7"));
		const noRequest = await m.strategy.externalHandoff(() => silent.proc).run({ restart: async () => null, log: () => {} });
		strictEqual(typeof noRequest, "string");
		await m.strategy.externalHandoff(() => silent.proc).settle?.();
	} },
	{ name: "bug-512-the-generation-check-waits-for-the-reconnect-after-the-first-link-drops", run: async (m) => {
		await withEngineHost((n) => n === 1 ? "drop" : "ok", async (host) => {
			const result = await m.system.generationHealth(host.record, "t", host.dir, host.dir, 20_000);
			strictEqual(result, null);
			strictEqual(host.links(), 2, "one reconnect");
			deepStrictEqual(host.commands, ["2:get_protocol_info", "2:set_client_info", "2:open_session", "2:close_session"]);
			deepStrictEqual(readdirSync(host.dir), [], "the throwaway session file is removed");
		});
	} },
	{ name: "bug-512-a-link-lost-at-open-session-opens-again-but-a-refused-open-fails-at-once", run: async (m) => {
		await withEngineHost((n) => n === 1 ? "drop_on_open" : "ok", async (host) => {
			strictEqual(await m.system.generationHealth(host.record, "t", host.dir, host.dir, 20_000), null);
			deepStrictEqual(host.commands.filter((command) => command.endsWith("open_session")), ["1:open_session", "2:open_session"]);
		});
		await withEngineHost(() => "refuse_open", async (host) => {
			const result = await m.system.generationHealth(host.record, "t", host.dir, host.dir, 20_000);
			ok(result !== null && result.includes("session_refused"), String(result));
			deepStrictEqual([host.links(), host.commands.filter((command) => command.endsWith("open_session")).length], [1, 1]);
			await host.closed(1, 5000);
		});
	} },
	{ name: "bug-512-a-generation-that-never-gets-ready-fails-at-the-limit-and-stops-reconnecting", run: async (m) => {
		strictEqual(m.system.GENERATION_CHECK_MS, 60_000);
		await withEngineHost(() => "drop", async (host) => {
			const started = performance.now();
			const result = await m.system.generationHealth(host.record, "t", host.dir, host.dir, 1500);
			const ms = performance.now() - started;
			strictEqual(result, "슬롯 a에 연결하지 못했습니다");
			ok(ms >= 1400, `ended after ${Math.round(ms)} ms, before the limit`);
			deepStrictEqual(host.commands, [], "no link got far enough to open a session");
		});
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
	{ file: "src/update/handoff-system.ts", anchor: "export async function generationHealth(" },
	{ file: "src/update/handoff.ts", anchor: "async function until(" },
	{ file: "src/update/handoff.ts", anchor: "function aPort(" },
	{ file: "src/update/strategy.ts", anchor: "export function packageStrategies(" },
	{ file: "src/update/strategy.ts", anchor: "export function externalHandoff(" },
	{ file: "src/update/strategy.ts", anchor: "export function chooseStrategy(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	handoff: await import(join(src, "update", "handoff.ts")) as Modules["handoff"],
	system: await import(join(src, "update", "handoff-system.ts")) as Modules["system"],
	strategy: await import(join(src, "update", "strategy.ts")) as Modules["strategy"],
	text: await import(join(src, "server-text.ts")) as Modules["text"],
});
