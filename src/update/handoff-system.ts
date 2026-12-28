import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { agentLabel, agentState, applyAgent, badPort, bootstrap, bridgePlan, ConfigEnvError, gatewaySpec, type LaunchdContext, type LaunchdDeps,
	parseConfigEnv, plistPath, plistXml, registeredElsewhere, registeredPort, slotBridgeSpec, slotLabel } from "../cli/launchd.ts";
import { localRequest } from "../local-request.ts";
import { OmoClient, type OmoStatus } from "../omo/client.ts";
import type { MainMove } from "../omo/main-move.ts";
import { createSnapshot, pruneSnapshots } from "../runtime/generations.ts";
import { slotBridgePort } from "../runtime/paths.ts";
import { activeRecord, basePort, configuredBridgePort, namesOtherBridge, otherSlot, readRegistry, type SlotRecord, type SlotRegistry, slotUrl, writeRegistry } from "../runtime/slots.ts";
import { probe } from "./cli.ts";
import { systemEngineStore } from "./engine-store.ts";
import { type BridgeGeneration, type HandoffDeps, type OverlapControl, runHandoff } from "./handoff.ts";
import { followHomeLanguage, installedVersion } from "./helper.ts";
import { say, type Text } from "../server-text.ts";
import { initialOverlap, observe, type OverlapState } from "../runtime/overlap-policy.ts";
import { sampleResources } from "../runtime/resource-sample.ts";
import { agentDir } from "../model-accounts.ts";
import { attemptRefusal, readGuardState, readStoreSchema, storeIncompatibility, unreadableReason } from "../engine/schema-guard.ts";
import { supportedSchema } from "../engine/thread-schema.ts";
import { engineFolderName } from "../runtime/engine-link.ts";
import { isWindows } from "../runtime/platform.ts";

/** Improvement 700: a slot bridge and the gateway restart go through the Windows supervisor instead of launchctl. */
const windowsCommands = () => import("../supervisor/commands.ts");

const OVERLAP_REASONS: Readonly<Record<string, Text>> = {
	critical_pressure: { en: "The memory pressure level is critical", ko: "메모리 압박 단계가 위험입니다" },
	insufficient_available_memory: { en: "Less than 2 GiB of memory is available", ko: "쓸 수 있는 메모리가 2GiB보다 적습니다" },
	sufficient_resources: { en: "Enough resources: up to 6 hours", ko: "자원 충분: 최대 6시간" },
	limited_resources: { en: "Limited resources: up to 1 hour", ko: "자원 부족: 최대 1시간" },
	resource_limits: { en: "The limits for memory pressure, combined memory of both generations, and swap growth were exceeded 3 times in a row", ko: "메모리 압박·두 세대 메모리 합·스왑 증가 기준을 3번 연속 넘었습니다" },
};

const NOT_CONNECTED: Text = { en: "Could not connect to slot {slot}", ko: "슬롯 {slot}에 연결하지 못했습니다" };
const NO_TEMP_SESSION: Text = { en: "Could not open a temporary session", ko: "임시 세션을 열지 못했습니다" };
const STORE_AHEAD: Text = { en: "Store schema {store} > engine support {supported}", ko: "저장소 스키마 {store} > 엔진 지원 {supported}" };
const SUPPORT_UNKNOWN: Text = { en: "Could not read which store schema the engine supports ({reason})", ko: "엔진이 지원하는 저장소 스키마를 읽지 못했습니다({reason})" };
const BAD_WEB_PORT: Text = { en: "ZGW_PORT in config.env is not a port from 1 to 65535", ko: "config.env의 ZGW_PORT 값이 1~65535 사이의 정수가 아닙니다" };
const LAUNCHCTL_CODE: Text = { en: "launchctl exit code {code}", ko: "launchctl 종료 코드 {code}" };
const NO_GATEWAY_ANSWER: Text = { en: "No gateway response", ko: "게이트웨이 응답 없음" };

/** Plan 5.9 with live macOS samples: the old generation's bridge tree is "active", the new one "new". */
export function resourceOverlap(pids: () => Promise<{ readonly old: number | null; readonly fresh: number | null }>, log: (line: string) => void): OverlapControl {
	let state: OverlapState | null = null;
	const sample = async () => {
		const { old, fresh } = await pids();
		const value = await sampleResources(old ?? 0, fresh);
		log(`자원: 압박 ${value.pressureLevel}, 여유 ${value.availableBytes}, 스왑 ${value.swapUsedBytes}, 이전 세대 ${value.activeTreeRss}, 새 세대 ${value.newTreeRss}`);
		return value;
	};
	return {
		async start(now) {
			const initial = initialOverlap(await sample(), now);
			if (!initial.allowed) return { refuse: say(OVERLAP_REASONS[initial.reason]!) };
			state = initial.state;
			return { deadline: state.deadline, reason: say(OVERLAP_REASONS[initial.reason]!) };
		},
		async check(now) {
			if (state === null) throw new Error("overlap_not_started");
			const next = observe(state, await sample(), now);
			state = next.state;
			return { deadline: state.deadline, reason: next.reason === null ? null : say(OVERLAP_REASONS[next.reason]!) };
		},
	};
}

function readConfig(deps: LaunchdDeps, ctx: LaunchdContext): Record<string, string> {
	const text = deps.readText(join(ctx.paths.home, "config.env"));
	return text === null ? {} : parseConfigEnv(text);
}

async function postJson(url: string, token: string, body: unknown, timeoutMs = 10_000): Promise<{ status: number; body: Record<string, unknown> } | null> {
	try {
		const res = await localRequest(url, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
			body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
		return { status: res.status, body: await res.json().catch(() => ({})) as Record<string, unknown> };
	} catch {
		return null;
	}
}

/** The client's own errors for a link that dropped; its reconnect brings the next ready. */
const LINK_LOST = new Set(["omo_disconnected", "omo_not_connected"]);
export const GENERATION_CHECK_MS = 60_000;

/**
 * Opens and closes a throwaway session on a new generation, so a host that cannot open sessions is never promoted.
 * Bug 512: the bridge links to the new engine with the engine's 2 s authentication limit, and an engine that stalls
 * longer right after it opened its socket (a busy or slow Mac) drops that first link. The check therefore waits for the
 * client's reconnect until it is ready within `timeoutMs`, and opens the session again after a dropped link.
 */
export async function generationHealth(record: SlotRecord, token: string, sessionDir: string, cwd: string, timeoutMs = GENERATION_CHECK_MS): Promise<string | null> {
	let wake: () => void = () => {};
	let nextReady = new Promise<boolean>((resolve) => { wake = () => resolve(true); });
	let expire: () => void = () => {};
	const expired = new Promise<boolean>((resolve) => { expire = () => resolve(false); });
	const client = new OmoClient(slotUrl(record), token, {
		onEvent: () => {},
		onStatus: (status: OmoStatus) => { if (status === "ready") wake(); },
	});
	const sessionPath = join(sessionDir, `zgw-handoff-health-${crypto.randomUUID()}.jsonl`);
	const timer = setTimeout(expire, timeoutMs);
	client.start();
	try {
		for (;;) {
			if (!await Promise.race([nextReady, expired])) return say(NOT_CONNECTED, { slot: record.slot });
			nextReady = new Promise<boolean>((resolve) => { wake = () => resolve(true); });
			try {
				const opened = await client.command<{ sessionId?: unknown }>("open_session", { sessionPath, cwd, retain_on_disconnect: false, auto_title: false });
				if (typeof opened?.sessionId !== "string") return say(NO_TEMP_SESSION);
				await client.command("close_session", { sessionId: opened.sessionId });
				return null;
			} catch (error) {
				if (!(error instanceof Error) || !LINK_LOST.has(error.message)) throw error;
			}
		}
	} catch (error) {
		return error instanceof Error ? error.message : String(error);
	} finally {
		clearTimeout(timer);
		client.stop();
		rmSync(sessionPath, { force: true });
	}
}

export interface SystemHandoffOptions {
	readonly overlap: OverlapControl;
	readonly cleanupDaemons: (keepEngines: ReadonlySet<string>) => Promise<void>;
	readonly out: (line: string) => void;
	readonly log: (line: string) => void;
}

export type SlotControl = Pick<HandoffDeps, "readRegistry" | "writeRegistry" | "generation" | "stopBridge">;

/** The runtime slot registry, a generation's status and a slot bridge's stop, shared by the handoff and `zigmini doctor`. */
export function slotControl(launchd: LaunchdDeps, ctx: LaunchdContext, token: string, platform: string = process.platform): SlotControl {
	const { paths } = ctx;
	return {
		readRegistry: () => readRegistry(paths.slotsFile),
		writeRegistry: (registry: SlotRegistry | null) => registry === null ? rmSync(paths.slotsFile, { force: true }) : writeRegistry(paths.slotsFile, registry),
		generation: async (record: SlotRecord, action: "status" | "drain" | "terminate"): Promise<BridgeGeneration | null> => {
			const answer = await postJson(`http://127.0.0.1:${record.port}/internal/generation`, token, { action }, 5000);
			if (answer?.status !== 200 || (answer.body.omo !== "running" && answer.body.omo !== "exited")) return null;
			return { omo: answer.body.omo, draining: answer.body.draining === true, pid: typeof answer.body.pid === "number" ? answer.body.pid : null };
		},
		stopBridge: async (slot) => {
			if (isWindows(platform)) {
				const error = await (await windowsCommands()).removeSlot(launchd, ctx, slot);
				if (error !== null) throw new Error(error);
				return;
			}
			const label = slotLabel(paths.launchdPrefix, slot);
			if (registeredElsewhere(launchd, ctx, [label]) === null) launchd.launchctl(["bootout", `gui/${ctx.uid}/${label}`]);
			launchd.remove(plistPath(ctx.userHome, label));
		},
	};
}

/** The bridge of a Mac that never updated has no slot record: it is where it was registered, also after an edit of config.env. */
function legacyPort(launchd: LaunchdDeps, ctx: LaunchdContext): number {
	return registeredPort(launchd, ctx, "bridge") ?? ctx.paths.ports.bridge;
}

export function systemHandoffDeps(launchd: LaunchdDeps, ctx: LaunchdContext, options: SystemHandoffOptions, platform: string = process.platform): HandoffDeps {
	const { paths } = ctx;
	const token = readFileSync(paths.omoTokenFile, "utf8").trim();
	const domain = `gui/${ctx.uid}`;
	const web = `http://127.0.0.1:${paths.ports.web}`;
	const version = installedVersion(ctx.packageRoot) ?? "unknown";
	const slots = slotControl(launchd, ctx, token, platform);
	let undo: () => Promise<string | null> = async () => null;
	return {
		...slots,
		version,
		legacyPort: legacyPort(launchd, ctx),
		snapshot: () => createSnapshot(ctx.packageRoot, paths.generations, version),
		engineFolder: () => engineFolderName(paths.omoCurrent),
		// Same agent folder rule as the bridge's own guard (process env overlaid with config.env) and its pinned engine folder.
		// Bug 724: an engine that does not state which schema it supports is refused here, before the registry or a bridge changes.
		preflight: (record) => {
			// The gateway could not start on it; no other port keeps an update from ending.
			if (badPort(paths) === "ZGW_PORT") return say(BAD_WEB_PORT);
			let supported: number;
			try {
				supported = supportedSchema(record.engine === null ? paths.omoCurrent : join(paths.omo, record.engine));
			} catch (error) {
				return say(SUPPORT_UNKNOWN, { reason: unreadableReason(error) });
			}
			let config: Record<string, string>;
			try {
				config = readConfig(launchd, ctx);
			} catch {
				// A broken config.env is reported by startBridge, which reads it next and fails the attempt untouched.
				return null;
			}
			const found = storeIncompatibility(readStoreSchema(agentDir({ ...ctx.env, ...config })), supported);
			return found === null ? null : say(STORE_AHEAD, { store: found.store, supported: found.supported });
		},
		startRefusal: (record) => attemptRefusal(readGuardState(paths.run), { slot: record.slot, engine: record.engine, since: record.since }),
		startBridge: async (record) => {
			let config: Record<string, string>;
			try {
				config = readConfig(launchd, ctx);
			} catch (error) {
				return (error as ConfigEnvError).message;
			}
			if (isWindows(platform)) return await (await windowsCommands()).startSlot(launchd, ctx, record, config);
			const spec = slotBridgeSpec(ctx, record, config);
			const path = plistPath(ctx.userHome, spec.label);
			const elsewhere = registeredElsewhere(launchd, ctx, [spec.label]);
			if (elsewhere !== null) return elsewhere;
			launchd.mkdir(paths.logs);
			if (agentState(launchd, ctx, spec.label).loaded) launchd.launchctl(["bootout", `${domain}/${spec.label}`]);
			launchd.writeText(path, plistXml(spec));
			const booted = await bootstrap(launchd, ctx, path);
			return booted.code === 0 ? null : booted.stderr.trim() || say(LAUNCHCTL_CODE, { code: booted.code });
		},
		healthCheck: (record) => generationHealth(record, token, paths.sessions, ctx.userHome),
		nextPort: (old) => {
			const slot = otherSlot(old.slot);
			const kept = slotBridgePort(basePort(old), slot);
			let config: Record<string, string>;
			try {
				config = readConfig(launchd, ctx);
			} catch {
				// As in preflight: startBridge names the broken line.
				return kept;
			}
			const wanted = configuredBridgePort(config);
			const port = wanted === null || namesOtherBridge(config, wanted) ? kept : slotBridgePort(wanted, slot);
			// The old bridge listens until its last session has moved.
			return port === old.port ? kept : port;
		},
		restartGateway: async () => {
			let config: Record<string, string>;
			try {
				config = readConfig(launchd, ctx);
			} catch (error) {
				return (error as ConfigEnvError).message;
			}
			if (isWindows(platform)) {
				const applied = await (await windowsCommands()).applyGateway(launchd, ctx, config);
				undo = applied.undo;
				return applied.error;
			}
			const label = agentLabel(paths.launchdPrefix, "gateway");
			const elsewhere = registeredElsewhere(launchd, ctx, [label]);
			if (elsewhere !== null) return elsewhere;
			const path = plistPath(ctx.userHome, label);
			const before = launchd.readText(path);
			const spec = gatewaySpec(ctx, config, bridgePlan(launchd, ctx, config, false).port);
			const { code, stderr } = await applyAgent(launchd, ctx, spec, true);
			if (before !== null && before !== plistXml(spec)) undo = async () => {
				launchd.writeText(path, before);
				return null;
			};
			return code === 0 ? null : stderr.trim() || say(LAUNCHCTL_CODE, { code });
		},
		undoGateway: async () => {
			const error = await undo();
			if (error !== null) options.log(`게이트웨이의 이전 등록을 되돌리지 못했습니다: ${error}`);
		},
		gatewayReady: async () => {
			const answer = await probe(paths.ports.web);
			return answer?.status === 200 && answer.omo === "ready" && answer.version === version;
		},
		reload: async () => {
			const answer = await postJson(`${web}/internal/runtime`, token, { action: "reload" });
			return answer?.status === 200 ? null : String(answer?.body.error ?? (answer === null ? say(NO_GATEWAY_ANSWER) : `HTTP ${answer.status}`));
		},
		store: systemEngineStore(launchd, ctx, () => readConfig(launchd, ctx), options.log, platform),
		moveMain: async () => {
			const answer = await postJson(`${web}/internal/runtime`, token, { action: "move-main" });
			return answer?.status === 200 && typeof answer.body.main === "object" ? answer.body.main as MainMove : null;
		},
		overlap: options.overlap,
		cleanup: async (keepSnapshots, keepEngines) => {
			const removed = pruneSnapshots(paths.generations, keepSnapshots);
			if (removed.length > 0) options.log(`세대 사본 정리: ${removed.join(", ")}`);
			await options.cleanupDaemons(keepEngines);
		},
		notify: async (message) => {
			const answer = await postJson(`${web}/internal/runtime`, token, { action: "notice", message });
			if (answer?.status !== 200) options.log(`알림을 보내지 못했습니다: ${message}`);
		},
		signal: options.out,
		log: options.log,
		now: () => Date.now(),
		sleep: (ms) => Bun.sleep(ms),
	};
}

/** An error nobody expected before the promotion: the helper starts the old engine next, so a raised store goes back here too. */
async function putBackAfterError(deps: HandoffDeps, legacy: SlotRecord): Promise<string> {
	try {
		const registry = deps.readRegistry();
		const starting = registry?.slots.find((record) => record.state === "starting");
		if (starting) await deps.stopBridge(starting.slot);
		await deps.undoGateway();
		const { note } = await deps.store.putBack(registry ? activeRecord(registry) : legacy, deps.engineFolder(), false);
		return note === null ? "" : `. ${note}`;
	} catch (error) {
		deps.log(`공유 저장소 사본을 확인하지 못했습니다: ${error instanceof Error ? error.message : String(error)}`);
		return "";
	}
}

/** `zigmini _update-handoff <request id>`: stdout gets only the PROMOTED / FAILED line; the log goes to stderr (updater.log). */
export async function handoffCommand(launchd: LaunchdDeps, ctx: LaunchdContext, argv: readonly string[]): Promise<number> {
	followHomeLanguage(ctx.paths.home);
	const log = (line: string) => process.stderr.write(`${new Date().toISOString()} handoff ${argv[0] ?? ""} ${line}\n`);
	const out = (line: string) => process.stdout.write(`${line}\n`);
	const legacy: SlotRecord = { slot: "a", state: "active", port: legacyPort(launchd, ctx), version: "unknown", snapshot: null, engine: null, since: "" };
	let deps: HandoffDeps | null = null;
	const pids = async () => {
		const registry = readRegistry(ctx.paths.slotsFile);
		const draining = registry?.slots.find((record) => record.state === "draining");
		const fresh = registry?.slots.find((record) => record.state === "starting") ?? (draining && registry ? activeRecord(registry) : undefined);
		const old = draining ?? (registry ? activeRecord(registry) : legacy);
		const pidOf = async (record: SlotRecord | undefined) => record === undefined ? null : (await deps!.generation(record, "status"))?.pid ?? null;
		return { old: await pidOf(old), fresh: await pidOf(fresh) };
	};
	deps = systemHandoffDeps(launchd, ctx, {
		overlap: resourceOverlap(pids, log),
		cleanupDaemons: async () => {
			const gc = Bun.spawn([ctx.bunPath, join(ctx.packageRoot, "host/omo-bridge/rpc-host-gc.ts"), "stop"], { env: { ...process.env, ...readConfig(launchd, ctx) }, stdout: "pipe", stderr: "pipe", windowsHide: true });
			const [code, stdout, stderr] = await Promise.all([gc.exited, new Response(gc.stdout).text(), new Response(gc.stderr).text()]);
			log(`rpc-host-gc stop -> ${code}: ${(stdout + stderr).trim().split("\n").join(" | ")}`);
		},
		out,
		log,
	});
	try {
		return await runHandoff(deps) === "promoted" ? 0 : 1;
	} catch (error) {
		const message = `${error instanceof Error ? error.message : String(error)}${await putBackAfterError(deps, legacy)}`;
		log(`예외: ${message}`);
		out(`ZGW_HANDOFF FAILED ${JSON.stringify({ untouched: false, message })}`);
		return 1;
	}
}
