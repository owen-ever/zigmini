import { win32 } from "node:path";
import type { RuntimeSlot } from "../runtime/paths.ts";
import { ENGINE_TERMINATE_MS } from "../engine/windows-stop.ts";
import { isWindows } from "../runtime/platform.ts";
import type { MainMove } from "../omo/main-move.ts";
import { activeRecord, otherSlot, type SlotRecord, type SlotRegistry } from "../runtime/slots.ts";
import { say, type Text } from "../server-text.ts";
import type { EngineStore } from "./engine-store.ts";
import { HANDOFF_FAILED, HANDOFF_PROMOTED, HANDOFF_WAITING } from "./strategy.ts";

/**
 * Improvement 77 `zigmini _update-handoff` (.omo/plans/gateway-zero-downtime-upgrade.md 0.3), run by the update helper
 * from the NEW package after `bun add -g`:
 *   1. a second generation (bridge+OMO) starts in the free slot from a package snapshot and is health-checked;
 *      a failure here stops it and reports `untouched`, so the helper only reinstalls the old package. The engine's shared store is
 *      copied before that start and put back on a failure that raised it (engine-store.ts), all in this process: the helper of an
 *      update is still the old version's;
 *   2. the gateway restarts on the new code and promotes the new generation (`/internal/runtime reload`);
 *   3. main moves first and is checked on the new generation (bug 704); when the check fails the old generation stays active with
 *      its running work, and the helper puts the old package back without stopping that engine (`engineKept`), unless the new
 *      engine raised the shared store: then the copy comes back, and the old engine starts again on it;
 *   4. the old generation drains (native SIGUSR1: each session parks at its next step boundary and goes on on the new one)
 *      until it is empty or the overlap deadline passes, then it is terminated and removed.
 * stdout carries only the PROMOTED / FAILED line the helper waits for, and WAITING while main's check goes on; everything else goes to
 * the log.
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
	/** Bug 842: the port for the bridge that takes over from `old`. */
	readonly nextPort: (old: SlotRecord) => number;
	/** Bug 841: starts the gateway again with config.env read again, so that it answers on the port the rest of the update asks. */
	readonly restartGateway: () => Promise<string | null>;
	/** Gives the gateway back the registration of before restartGateway; nothing when that changed none. */
	readonly undoGateway: () => Promise<void>;
	readonly gatewayReady: () => Promise<boolean>;
	readonly reload: () => Promise<string | null>;
	readonly store: EngineStore;
	/** Bug 704: moves main to the active generation and checks it there; asked again while it answers `moving`. Null: no answer. */
	readonly moveMain: () => Promise<MainMove | null>;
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
/** Bug 704: an engine that moves its sessions at a step boundary waits 10 minutes for a step and 2 for cells, then cuts them itself. */
export const STEP_DRAIN_WAIT_MS = 15 * 60_000;
export const STEP_DRAIN_TICK_MS = 5000;
/** Main leaves within the same limit; the rest is for the first answer of its turn on the new engine. */
export const MAIN_MOVE_WAIT_MS = 25 * 60_000;
/** How often the helper hears that main's check goes on. */
export const WAITING_TICK_MS = 5 * 60_000;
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
const PREFLIGHT_BLOCKED: Text = { en: "Did not start the new generation (slot {slot}, engine {engine}): {reason}", ko: "새 세대를 시작하지 않았습니다(슬롯 {slot}, 엔진 {engine}): {reason}" };
const PUT_BACK_CUT: Text = { en: "The previous update was cut off while it returned to the old version, so that was finished first. Update again", ko: "이전 업데이트가 옛 버전으로 되돌리던 중에 끊겨, 되돌리기를 먼저 마쳤습니다. 다시 업데이트하세요" };
const START_FAILED: Text = { en: "Could not start the new generation (slot {slot}): {reason}", ko: "새 세대(슬롯 {slot})를 시작하지 못했습니다: {reason}" };
const CHECK_FAILED: Text = { en: "Check of the new generation (slot {slot}) failed: {reason}", ko: "새 세대(슬롯 {slot}) 확인 실패: {reason}" };
const GATEWAY_NOT_READY: Text = { en: "The gateway was not ready on the new version{detail}", ko: "게이트웨이가 새 버전으로 준비되지 않았습니다{detail}" };
const SWITCH_FAILED: Text = { en: "The gateway could not switch to the new generation: {reason}", ko: "게이트웨이가 새 세대로 바꾸지 못했습니다: {reason}" };
const MAIN_CHECK_FAILED: Text = { en: "The main conversation did not work on the new version, so running work stayed on the old one: {reason}", ko: "main 대화가 새 버전에서 정상으로 돌지 않아, 도는 작업을 옛 버전에 그대로 두었습니다: {reason}" };
const GATEWAY_AWAY: Text = { en: "The gateway was not ready again within {seconds} seconds", ko: "게이트웨이가 {seconds}초 안에 다시 준비되지 않았습니다" };
const DEADLINE_MOVED: Text = { en: "The update wrap-up deadline was moved up to {deadline}: {reason}", ko: "업데이트 마무리 마감이 {deadline}로 당겨졌습니다: {reason}" };
const WRAP_UP_FORCED: Text = { en: "Update {version} wrapped up: the old generation ended the sessions that were not finished by the deadline and exited.", ko: "업데이트 {version} 마무리: 이전 세대가 마감까지 끝나지 않은 세션을 정리하고 종료했습니다." };
const WRAP_UP_CLEAN: Text = { en: "Update {version} wrapped up: all sessions moved to the new generation and the old generation exited.", ko: "업데이트 {version} 마무리: 모든 세션이 새 세대로 옮겨졌고 이전 세대를 종료했습니다." };

function legacyRegistry(port: number, version: string, now: number): SlotRegistry {
	return { schema: 1, slots: [{ slot: "a", state: "active", port, version, snapshot: null, engine: null, since: new Date(now).toISOString() }] };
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

/**
 * Asks until main has moved or failed. Every answer but `failed` waits until the works are open again.
 * Bug 1017: a gateway that started again meanwhile does not answer, or has no link to the engines yet. That says nothing about main, so it
 * gets the same time as the restart of the update itself to come back.
 */
async function movedMain(deps: HandoffDeps, ms: number): Promise<Exclude<MainMove, { state: "moving" }>> {
	let end: Exclude<MainMove, { state: "moving" }> | null = null;
	let told = deps.now();
	let away: number | null = null;
	await until(deps, ms, async () => {
		if (deps.now() - told >= WAITING_TICK_MS) {
			told = deps.now();
			deps.signal(HANDOFF_WAITING);
		}
		const main = await deps.moveMain();
		if (main !== null && main.state !== "moving") end = main;
		else if (main !== null && !main.connecting) away = null;
		else if (deps.now() - (away ??= deps.now()) >= GATEWAY_WAIT_MS) end = { state: "failed", reason: say(GATEWAY_AWAY, { seconds: GATEWAY_WAIT_MS / 1000 }) };
		return end !== null;
	});
	return end ?? { state: "failed", reason: "timeout" };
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
	const fail = (untouched: boolean, message: string, more: { readonly bridgeStopped?: true; readonly served?: true; readonly engineKept?: boolean } = {}): HandoffResult => {
		deps.log(`실패: ${message}`);
		deps.signal(`${HANDOFF_FAILED}${JSON.stringify({ untouched, message, ...more })}`);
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
	const fresh: SlotRecord = { slot, state: "starting", port: deps.nextPort(old), version: deps.version,
		snapshot: snap.dir, engine: deps.engineFolder(), since: new Date(deps.now()).toISOString() };
	const undo = async () => {
		await deps.stopBridge(slot);
		deps.writeRegistry(stored);
		// Last: on Windows this starts the gateway, which reads the registry then.
		await deps.undoGateway();
	};
	/**
	 * `engineKept`: the new gateway already served conversations (bug 704), and whether the old engine still runs with its work. It does
	 * not when its shared store had to be put back: that engine was stopped for it.
	 */
	const failBack = async (untouched: boolean, message: string, engineKept?: boolean): Promise<HandoffResult> => {
		await undo();
		const { note, full, bridgeStopped } = await deps.store.putBack(old, fresh.engine, untouched);
		return fail(untouched && !full, note === null ? message : `${message}. ${note}`,
			engineKept === undefined ? { bridgeStopped } : { served: true, engineKept: engineKept && bridgeStopped !== true });
	};
	if (deps.store.interrupted()) return await failBack(true, say(PUT_BACK_CUT));
	const blocked = deps.preflight(fresh);
	if (blocked !== null) return fail(true, say(PREFLIGHT_BLOCKED, { slot, engine: fresh.engine ?? "current", reason: blocked }));
	const uncopied = await deps.store.copy(old, fresh.engine);
	if (uncopied !== null) return fail(true, uncopied);
	deps.writeRegistry({ schema: 1, slots: [old, fresh] });
	const started = await deps.startBridge(fresh);
	if (started !== null) return await failBack(true, say(START_FAILED, { slot, reason: started }));
	let refused: string | null = null;
	const up = await until(deps, BRIDGE_START_WAIT_MS, async () => (refused = deps.startRefusal(fresh)) !== null ||
		(await deps.generation(fresh, "status"))?.omo === "running");
	const unhealthy = refused ?? (up ? await deps.healthCheck(fresh) : say(NOT_UP, { seconds: BRIDGE_START_WAIT_MS / 1000 }));
	if (up) deps.store.checked();
	if (unhealthy !== null) return await failBack(true, say(CHECK_FAILED, { slot, reason: unhealthy }));
	deps.log(`새 세대 슬롯 ${slot} 준비됨 (${snap.name}, 엔진 ${fresh.engine ?? "current"})`);

	const restarted = await deps.restartGateway();
	if (restarted !== null || !await until(deps, GATEWAY_WAIT_MS, deps.gatewayReady)) {
		return await failBack(false, say(GATEWAY_NOT_READY, { detail: restarted === null ? "" : `: ${restarted}` }));
	}
	const draining: SlotRecord = { ...old, state: "draining" };
	const active: SlotRecord = { ...fresh, state: "active" };
	deps.writeRegistry({ schema: 1, slots: [draining, active] });
	let reloadError: string | null = "reload_not_tried";
	await until(deps, RELOAD_WAIT_MS, async () => (reloadError = await deps.reload()) === null);
	if (reloadError !== null) {
		deps.writeRegistry({ schema: 1, slots: [old, fresh] });
		await deps.reload();
		return await failBack(false, say(SWITCH_FAILED, { reason: reloadError }), false);
	}
	const main = await movedMain(deps, MAIN_MOVE_WAIT_MS);
	if (main.state === "failed") {
		deps.log(`main 확인 실패, 슬롯 ${old.slot}으로 되돌립니다: ${main.reason}`);
		deps.writeRegistry({ schema: 1, slots: [old, fresh] });
		const back = await until(deps, RELOAD_WAIT_MS, async () => await deps.reload() === null);
		if (back) await movedMain(deps, RELOAD_WAIT_MS);
		return await failBack(false, say(MAIN_CHECK_FAILED, { reason: main.reason }), back);
	}
	deps.log(`승격: 슬롯 ${slot}이 활성, 슬롯 ${old.slot}은 배수 (main ${main.state})`);
	deps.store.promoted();
	deps.signal(HANDOFF_PROMOTED);

	const drained = await deps.generation(draining, "drain");
	if (drained === null) deps.log(`슬롯 ${old.slot}에 drain을 보내지 못했습니다; 마감까지 기다린 뒤 끕니다`);
	let terminated = false;
	// Bug 704: an older engine ends its turns first and keeps the resource-based deadline; its status is asked once a minute as before.
	const stepDeadline = main.state === "moved" ? deps.now() + STEP_DRAIN_WAIT_MS : Infinity;
	let sampled: { deadline: number; at: number } | null = null;
	for (;;) {
		if ((await deps.generation(draining, "status"))?.omo === "exited") break;
		const now = deps.now();
		if (sampled === null || now - sampled.at >= DRAIN_TICK_MS) {
			const overlap = await deps.overlap.check(now);
			if (overlap.reason !== null) await deps.notify(say(DEADLINE_MOVED, { deadline: new Date(overlap.deadline).toISOString(), reason: overlap.reason }));
			sampled = { deadline: Math.min(overlap.deadline, stepDeadline), at: now };
		}
		if (now >= sampled.deadline) {
			terminated = true;
			deps.log(`최대 겹침 마감이 지나 슬롯 ${old.slot}을 끝냅니다`);
			await deps.generation(draining, "terminate");
			await until(deps, terminateWaitMs(), async () => (await deps.generation(draining, "status"))?.omo !== "running");
			break;
		}
		await deps.sleep(main.state === "moved" ? STEP_DRAIN_TICK_MS : DRAIN_TICK_MS);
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
