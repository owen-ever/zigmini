import { win32 } from "node:path";
import type { RuntimeSlot } from "../runtime/paths.ts";
import { ENGINE_TERMINATE_MS } from "../engine/windows-stop.ts";
import { isWindows } from "../runtime/platform.ts";
import { activeRecord, otherSlot, type SlotRecord, type SlotRegistry } from "../runtime/slots.ts";
import { say, type Text } from "../server-text.ts";
import { HANDOFF_FAILED, HANDOFF_PROMOTED } from "./strategy.ts";

/**
 * Improvement 77 `zigmini _update-handoff` (.omo/plans/gateway-zero-downtime-upgrade.md 0.3), run by the update helper
 * from the NEW package after `bun add -g`:
 *   1. a second generation (bridge+OMO) starts in the free slot from a package snapshot and is health-checked;
 *      a failure here stops it and reports `untouched`, so the helper only reinstalls the old package;
 *   2. the gateway restarts on the new code and promotes the new generation (`/internal/runtime reload`);
 *   3. the old generation drains (native SIGUSR1: each session parks at its own safe point and reopens on the new one)
 *      until it is empty or the resource-based overlap deadline passes, then it is terminated and removed.
 * stdout carries only the PROMOTED / FAILED line the helper waits for; everything else goes to the log.
 */

export interface BridgeGeneration {
	readonly omo: "running" | "exited";
	readonly draining: boolean;
	readonly pid: number | null;
}

export type OverlapStart = { readonly refuse: string } | { readonly deadline: number; readonly reason: string };

export interface OverlapControl {
	start(now: number): Promise<OverlapStart>;
	/** Called about once a minute while the old generation drains; the deadline only moves earlier. */
	check(now: number): Promise<{ readonly deadline: number; readonly reason: string | null }>;
}

export interface HandoffDeps {
	readonly version: string;
	readonly legacyPort: number;
	readonly readRegistry: () => SlotRegistry | null;
	readonly writeRegistry: (registry: SlotRegistry | null) => void;
	readonly snapshot: () => { readonly name: string; readonly dir: string };
	readonly engineFolder: () => string | null;
	/** Findings 214-217: why the new slot's engine cannot use the shared store, checked before it starts; null when it can. */
	readonly preflight: (record: SlotRecord) => string | null;
	/** The startup refusal of this attempt (this slot, engine and start time) only; a stale shared record is null. */
	readonly startRefusal: (record: SlotRecord) => string | null;
	readonly startBridge: (record: SlotRecord) => Promise<string | null>;
	readonly stopBridge: (slot: RuntimeSlot) => Promise<void>;
	readonly generation: (record: SlotRecord, action: "status" | "drain" | "terminate") => Promise<BridgeGeneration | null>;
	readonly healthCheck: (record: SlotRecord) => Promise<string | null>;
	readonly restartGateway: () => Promise<string | null>;
	readonly gatewayReady: () => Promise<boolean>;
	readonly reload: () => Promise<string | null>;
	readonly overlap: OverlapControl;
	readonly cleanup: (keepSnapshots: ReadonlySet<string>, keepEngines: ReadonlySet<string>) => Promise<void>;
	readonly notify: (message: string) => Promise<void>;
	readonly signal: (line: string) => void;
	readonly log: (line: string) => void;
	readonly now: () => number;
	readonly sleep: (ms: number) => Promise<void>;
}

export const BRIDGE_START_WAIT_MS = 90_000;
export const GATEWAY_WAIT_MS = 120_000;
export const RELOAD_WAIT_MS = 60_000;
export const TERMINATE_WAIT_MS = 60_000;
export const DRAIN_TICK_MS = 60_000;
export const POLL_MS = 1000;

/**
 * Improvement 700: how long the old engine gets to end after `terminate`. A Windows bridge ends it by force only after
 * ENGINE_TERMINATE_MS, so the update waits past that, with room for the forced end itself.
 */
export function terminateWaitMs(platform: string = process.platform): number {
	return isWindows(platform) ? ENGINE_TERMINATE_MS + 30_000 : TERMINATE_WAIT_MS;
}

export type HandoffResult = "promoted" | "untouched_failure" | "failure";

const NOT_UP: Text = { en: "The engine did not start within {seconds} seconds", ko: "{seconds}초 안에 엔진이 뜨지 않았습니다" };
const STALE_GENERATION: Text = { en: "The previous update has not finished cleaning up its old generation yet", ko: "이전 업데이트의 이전 세대 정리가 아직 끝나지 않았습니다" };
const NO_RESOURCES: Text = { en: "Not enough resources, so the new generation was not started: {reason}", ko: "자원이 부족해 새 세대를 띄우지 않았습니다: {reason}" };
const PREFLIGHT_BLOCKED: Text = { en: "Did not start the new generation (slot {slot}, engine {engine}): {reason}", ko: "새 세대(슬롯 {slot}, 엔진 {engine})를 시작하지 않았습니다: {reason}" };
const START_FAILED: Text = { en: "Could not start the new generation (slot {slot}): {reason}", ko: "새 세대(슬롯 {slot})를 시작하지 못했습니다: {reason}" };
const CHECK_FAILED: Text = { en: "Check of the new generation (slot {slot}) failed: {reason}", ko: "새 세대(슬롯 {slot}) 확인 실패: {reason}" };
const GATEWAY_NOT_READY: Text = { en: "The gateway was not ready on the new version{detail}", ko: "게이트웨이가 새 버전으로 준비되지 않았습니다{detail}" };
const SWITCH_FAILED: Text = { en: "The gateway could not switch to the new generation: {reason}", ko: "게이트웨이가 새 세대로 바꾸지 못했습니다: {reason}" };
const DEADLINE_MOVED: Text = { en: "The update wrap-up deadline was moved up to {deadline}: {reason}", ko: "업데이트 마무리 마감이 {deadline}로 당겨졌습니다: {reason}" };
const WRAP_UP_FORCED: Text = { en: "Update {version} wrapped up: the old generation ended the sessions that were not finished by the deadline and exited.", ko: "업데이트 {version} 마무리: 이전 세대가 마감까지 끝나지 않은 세션을 정리하고 종료했습니다." };
const WRAP_UP_CLEAN: Text = { en: "Update {version} wrapped up: all sessions moved to the new generation and the old generation exited.", ko: "업데이트 {version} 마무리: 모든 세션이 새 세대로 옮겨졌고 이전 세대를 종료했습니다." };

function legacyRegistry(port: number, version: string, now: number): SlotRegistry {
	return { schema: 1, slots: [{ slot: "a", state: "active", port, version, snapshot: null, engine: null, since: new Date(now).toISOString() }] };
}

function aPort(record: SlotRecord): number {
	return record.slot === "a" ? record.port : record.port - 1;
}

export function snapshotName(dir: string | null, platform: string = process.platform): string | null {
	if (dir === null) return null;
	// Improvement 700: a Windows path may use either separator.
	if (isWindows(platform)) return win32.basename(dir) || null;
	return dir.split("/").filter(Boolean).at(-1) ?? null;
}

async function until(deps: HandoffDeps, ms: number, ok: () => Promise<boolean>): Promise<boolean> {
	const deadline = deps.now() + ms;
	for (;;) {
		if (await ok()) return true;
		if (deps.now() >= deadline) return false;
		await deps.sleep(POLL_MS);
	}
}

export type SlotCleanupDeps = Pick<HandoffDeps, "writeRegistry" | "stopBridge" | "generation" | "log">;

/**
 * A slot left draining or starting by an interrupted handoff (a reboot ends the helper) is removed once its OMO is gone.
 * Stops at a slot whose OMO still runs and returns it, so a handoff in progress is never cut. `zigmini doctor --fix` runs
 * the same cleanup outside an update.
 */
export async function clearStaleSlots(deps: SlotCleanupDeps, registry: SlotRegistry): Promise<{ readonly registry: SlotRegistry; readonly running: SlotRecord | null }> {
	const old = activeRecord(registry);
	let kept = registry;
	for (const stale of registry.slots.filter((record) => record.state !== "active")) {
		if ((await deps.generation(stale, "status"))?.omo === "running") return { registry: kept, running: stale };
		deps.log(`끝나지 않은 이전 전환의 슬롯 ${stale.slot}(${stale.state})을 정리합니다`);
		await deps.stopBridge(stale.slot);
		kept = { schema: 1, slots: [old] };
		deps.writeRegistry(kept);
	}
	return { registry: kept, running: null };
}

export async function runHandoff(deps: HandoffDeps): Promise<HandoffResult> {
	const fail = (untouched: boolean, message: string): HandoffResult => {
		deps.log(`실패: ${message}`);
		deps.signal(`${HANDOFF_FAILED}${JSON.stringify({ untouched, message })}`);
		return untouched ? "untouched_failure" : "failure";
	};
	let stored = deps.readRegistry();
	const old = activeRecord(stored ?? legacyRegistry(deps.legacyPort, "unknown", deps.now()));
	if (stored !== null) {
		const cleared = await clearStaleSlots(deps, stored);
		if (cleared.running !== null) return fail(true, say(STALE_GENERATION));
		stored = cleared.registry;
	}
	const start = await deps.overlap.start(deps.now());
	if ("refuse" in start) return fail(true, say(NO_RESOURCES, { reason: start.refuse }));
	deps.log(`최대 겹침 마감 ${new Date(start.deadline).toISOString()} (${start.reason})`);

	const slot = otherSlot(old.slot);
	const snap = deps.snapshot();
	const fresh: SlotRecord = { slot, state: "starting", port: slot === "a" ? aPort(old) : aPort(old) + 1, version: deps.version,
		snapshot: snap.dir, engine: deps.engineFolder(), since: new Date(deps.now()).toISOString() };
	const undo = async () => {
		await deps.stopBridge(slot);
		deps.writeRegistry(stored);
	};
	const blocked = deps.preflight(fresh);
	if (blocked !== null) return fail(true, say(PREFLIGHT_BLOCKED, { slot, engine: fresh.engine ?? "current", reason: blocked }));
	deps.writeRegistry({ schema: 1, slots: [old, fresh] });
	const started = await deps.startBridge(fresh);
	if (started !== null) {
		await undo();
		return fail(true, say(START_FAILED, { slot, reason: started }));
	}
	let refused: string | null = null;
	const up = await until(deps, BRIDGE_START_WAIT_MS, async () => (refused = deps.startRefusal(fresh)) !== null ||
		(await deps.generation(fresh, "status"))?.omo === "running");
	const unhealthy = refused ?? (up ? await deps.healthCheck(fresh) : say(NOT_UP, { seconds: BRIDGE_START_WAIT_MS / 1000 }));
	if (unhealthy !== null) {
		await undo();
		return fail(true, say(CHECK_FAILED, { slot, reason: unhealthy }));
	}
	deps.log(`새 세대 슬롯 ${slot} 준비됨 (${snap.name}, 엔진 ${fresh.engine ?? "current"})`);

	const restarted = await deps.restartGateway();
	if (restarted !== null || !await until(deps, GATEWAY_WAIT_MS, deps.gatewayReady)) {
		await undo();
		return fail(false, say(GATEWAY_NOT_READY, { detail: restarted === null ? "" : `: ${restarted}` }));
	}
	const draining: SlotRecord = { ...old, state: "draining" };
	const active: SlotRecord = { ...fresh, state: "active" };
	deps.writeRegistry({ schema: 1, slots: [draining, active] });
	let reloadError: string | null = "reload_not_tried";
	await until(deps, RELOAD_WAIT_MS, async () => (reloadError = await deps.reload()) === null);
	if (reloadError !== null) {
		deps.writeRegistry({ schema: 1, slots: [old, fresh] });
		await deps.reload();
		await undo();
		return fail(false, say(SWITCH_FAILED, { reason: reloadError }));
	}
	deps.log(`승격: 슬롯 ${slot}이 활성, 슬롯 ${old.slot}은 배수`);
	deps.signal(HANDOFF_PROMOTED);

	const drained = await deps.generation(draining, "drain");
	if (drained === null) deps.log(`슬롯 ${old.slot}에 drain을 보내지 못했습니다; 마감까지 기다린 뒤 끕니다`);
	let terminated = false;
	for (;;) {
		if ((await deps.generation(draining, "status"))?.omo === "exited") break;
		const now = deps.now();
		const overlap = await deps.overlap.check(now);
		if (overlap.reason !== null) await deps.notify(say(DEADLINE_MOVED, { deadline: new Date(overlap.deadline).toISOString(), reason: overlap.reason }));
		if (now >= overlap.deadline) {
			terminated = true;
			deps.log(`최대 겹침 마감이 지나 슬롯 ${old.slot}을 끝냅니다`);
			await deps.generation(draining, "terminate");
			await until(deps, terminateWaitMs(), async () => (await deps.generation(draining, "status"))?.omo !== "running");
			break;
		}
		await deps.sleep(DRAIN_TICK_MS);
	}
	await deps.stopBridge(old.slot);
	deps.writeRegistry({ schema: 1, slots: [active] });
	await until(deps, RELOAD_WAIT_MS, async () => await deps.reload() === null);
	const keep = new Set([snap.name, snapshotName(old.snapshot)].filter((name): name is string => name !== null));
	await deps.cleanup(keep, new Set([fresh.engine].filter((name): name is string => name !== null)));
	await deps.notify(terminated
		? say(WRAP_UP_FORCED, { version: deps.version })
		: say(WRAP_UP_CLEAN, { version: deps.version }));
	deps.log("끝");
	return "promoted";
}
