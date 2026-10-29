import type { RuntimeSlot } from "../runtime/paths.ts";
import { activeRecord, otherSlot, type SlotRecord, type SlotRegistry } from "../runtime/slots.ts";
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

export type HandoffResult = "promoted" | "untouched_failure" | "failure";

const NOT_UP = `${BRIDGE_START_WAIT_MS / 1000}초 안에 엔진이 뜨지 않았습니다`;

function legacyRegistry(port: number, version: string, now: number): SlotRegistry {
	return { schema: 1, slots: [{ slot: "a", state: "active", port, version, snapshot: null, engine: null, since: new Date(now).toISOString() }] };
}

function aPort(record: SlotRecord): number {
	return record.slot === "a" ? record.port : record.port - 1;
}

function snapshotName(dir: string | null): string | null {
	return dir === null ? null : dir.split("/").filter(Boolean).at(-1) ?? null;
}

async function until(deps: HandoffDeps, ms: number, ok: () => Promise<boolean>): Promise<boolean> {
	const deadline = deps.now() + ms;
	for (;;) {
		if (await ok()) return true;
		if (deps.now() >= deadline) return false;
		await deps.sleep(POLL_MS);
	}
}

export async function runHandoff(deps: HandoffDeps): Promise<HandoffResult> {
	const fail = (untouched: boolean, message: string): HandoffResult => {
		deps.log(`실패: ${message}`);
		deps.signal(`${HANDOFF_FAILED}${JSON.stringify({ untouched, message })}`);
		return untouched ? "untouched_failure" : "failure";
	};
	let stored = deps.readRegistry();
	const listed = stored ?? legacyRegistry(deps.legacyPort, "unknown", deps.now());
	const old = activeRecord(listed);
	// A slot left draining or starting by an interrupted handoff (a reboot ends the helper) is removed once its OMO is gone.
	for (const stale of listed.slots.filter((record) => record.state !== "active")) {
		if ((await deps.generation(stale, "status"))?.omo === "running") return fail(true, "이전 업데이트의 이전 세대 정리가 아직 끝나지 않았습니다");
		deps.log(`끝나지 않은 이전 전환의 슬롯 ${stale.slot}(${stale.state})을 정리합니다`);
		await deps.stopBridge(stale.slot);
		stored = { schema: 1, slots: [old] };
		deps.writeRegistry(stored);
	}
	const start = await deps.overlap.start(deps.now());
	if ("refuse" in start) return fail(true, `자원이 부족해 새 세대를 띄우지 않았습니다: ${start.refuse}`);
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
	if (blocked !== null) return fail(true, `새 세대(슬롯 ${slot}, 엔진 ${fresh.engine ?? "current"})를 시작하지 않았습니다: ${blocked}`);
	deps.writeRegistry({ schema: 1, slots: [old, fresh] });
	const started = await deps.startBridge(fresh);
	if (started !== null) {
		await undo();
		return fail(true, `새 세대(슬롯 ${slot})를 시작하지 못했습니다: ${started}`);
	}
	let refused: string | null = null;
	const up = await until(deps, BRIDGE_START_WAIT_MS, async () => (refused = deps.startRefusal(fresh)) !== null ||
		(await deps.generation(fresh, "status"))?.omo === "running");
	const unhealthy = refused ?? (up ? await deps.healthCheck(fresh) : NOT_UP);
	if (unhealthy !== null) {
		await undo();
		return fail(true, `새 세대(슬롯 ${slot}) 확인 실패: ${unhealthy}`);
	}
	deps.log(`새 세대 슬롯 ${slot} 준비됨 (${snap.name}, 엔진 ${fresh.engine ?? "current"})`);

	const restarted = await deps.restartGateway();
	if (restarted !== null || !await until(deps, GATEWAY_WAIT_MS, deps.gatewayReady)) {
		await undo();
		return fail(false, `게이트웨이가 새 버전으로 준비되지 않았습니다${restarted === null ? "" : `: ${restarted}`}`);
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
		return fail(false, `게이트웨이가 새 세대로 바꾸지 못했습니다: ${reloadError}`);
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
		if (overlap.reason !== null) await deps.notify(`업데이트 마무리 마감이 ${new Date(overlap.deadline).toISOString()}로 당겨졌습니다: ${overlap.reason}`);
		if (now >= overlap.deadline) {
			terminated = true;
			deps.log(`최대 겹침 마감이 지나 슬롯 ${old.slot}을 끝냅니다`);
			await deps.generation(draining, "terminate");
			await until(deps, TERMINATE_WAIT_MS, async () => (await deps.generation(draining, "status"))?.omo !== "running");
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
		? `업데이트 ${deps.version} 마무리: 이전 세대가 마감까지 끝나지 않은 세션을 정리하고 종료했습니다.`
		: `업데이트 ${deps.version} 마무리: 모든 세션이 새 세대로 옮겨졌고 이전 세대를 종료했습니다.`);
	deps.log("끝");
	return "promoted";
}
