import { existsSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { agentLabel, agentState, bootstrap, type AgentSpec, ConfigEnvError, type LaunchdContext, type LaunchdDeps, parseConfigEnv,
	plistPath, plistXml, SCRIPTS, serviceEnvironment } from "../cli/launchd.ts";
import { OmoClient, type OmoStatus } from "../omo/client.ts";
import { createSnapshot, pruneSnapshots } from "../runtime/generations.ts";
import { type RuntimeSlot, slotSuffix } from "../runtime/paths.ts";
import { readRegistry, type SlotRecord, type SlotRegistry, slotUrl, writeRegistry } from "../runtime/slots.ts";
import { probe } from "./cli.ts";
import type { BridgeGeneration, HandoffDeps, OverlapControl } from "./handoff.ts";
import { installedVersion } from "./helper.ts";

/** Improvement 77: the launchd label of a slot bridge. Slot `a` keeps the bridge label of before. */
export function slotLabel(prefix: string, slot: RuntimeSlot): string {
	return `${agentLabel(prefix, "bridge")}${slotSuffix(slot)}`;
}

export function slotBridgeSpec(ctx: LaunchdContext, record: SlotRecord, config: Readonly<Record<string, string>>): AgentSpec {
	const root = record.snapshot ?? ctx.packageRoot;
	return {
		label: slotLabel(ctx.paths.launchdPrefix, record.slot),
		args: [ctx.bunPath, join(root, SCRIPTS.bridge)],
		workingDirectory: ctx.paths.home,
		env: { ...serviceEnvironment(ctx, config), ZGW_RUNTIME_SLOT: record.slot, ZGW_OMO_PORT: String(record.port),
			...(record.engine === null ? {} : { ZGW_RUNTIME_ENGINE: record.engine }) },
		log: join(ctx.paths.logs, `bridge${slotSuffix(record.slot)}.log`),
	};
}

function readConfig(deps: LaunchdDeps, ctx: LaunchdContext): Record<string, string> {
	const text = deps.readText(join(ctx.paths.home, "config.env"));
	return text === null ? {} : parseConfigEnv(text);
}

async function postJson(url: string, token: string, body: unknown, timeoutMs = 10_000): Promise<{ status: number; body: Record<string, unknown> } | null> {
	try {
		const res = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
			body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
		return { status: res.status, body: await res.json().catch(() => ({})) as Record<string, unknown> };
	} catch {
		return null;
	}
}

/** Opens and closes a throwaway session on a new generation, so a host that cannot open sessions is never promoted. */
export async function generationHealth(record: SlotRecord, token: string, sessionDir: string, cwd: string, timeoutMs = 60_000): Promise<string | null> {
	let resolveStatus: (status: OmoStatus) => void = () => {};
	const readyOrFailed = new Promise<OmoStatus>((resolve) => { resolveStatus = resolve; });
	const client = new OmoClient(slotUrl(record), token, {
		onEvent: () => {},
		onStatus: (status) => { if (status !== "connecting") resolveStatus(status); },
	});
	const sessionPath = join(sessionDir, `zgw-handoff-health-${crypto.randomUUID()}.jsonl`);
	const timer = setTimeout(() => resolveStatus("disconnected"), timeoutMs);
	client.start();
	try {
		if (await readyOrFailed !== "ready") return `슬롯 ${record.slot}에 연결하지 못했습니다`;
		const opened = await client.command<{ sessionId?: unknown }>("open_session", { sessionPath, cwd, retain_on_disconnect: false, auto_title: false });
		if (typeof opened?.sessionId !== "string") return "임시 세션을 열지 못했습니다";
		await client.command("close_session", { sessionId: opened.sessionId });
		return null;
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

export function systemHandoffDeps(launchd: LaunchdDeps, ctx: LaunchdContext, options: SystemHandoffOptions): HandoffDeps {
	const { paths } = ctx;
	const token = readFileSync(paths.omoTokenFile, "utf8").trim();
	const domain = `gui/${ctx.uid}`;
	const web = `http://127.0.0.1:${paths.ports.web}`;
	const version = installedVersion(ctx.packageRoot) ?? "unknown";
	const generation = async (record: SlotRecord, action: "status" | "drain" | "terminate"): Promise<BridgeGeneration | null> => {
		const answer = await postJson(`http://127.0.0.1:${record.port}/internal/generation`, token, { action }, 5000);
		if (answer?.status !== 200 || (answer.body.omo !== "running" && answer.body.omo !== "exited")) return null;
		return { omo: answer.body.omo, draining: answer.body.draining === true, pid: typeof answer.body.pid === "number" ? answer.body.pid : null };
	};
	return {
		version,
		legacyPort: paths.ports.bridge,
		readRegistry: () => readRegistry(paths.slotsFile),
		writeRegistry: (registry: SlotRegistry | null) => registry === null ? rmSync(paths.slotsFile, { force: true }) : writeRegistry(paths.slotsFile, registry),
		snapshot: () => createSnapshot(ctx.packageRoot, paths.generations, version),
		engineFolder: () => existsSync(paths.omoCurrent) ? basename(realpathSync(paths.omoCurrent)) : null,
		startBridge: async (record) => {
			let config: Record<string, string>;
			try {
				config = readConfig(launchd, ctx);
			} catch (error) {
				return (error as ConfigEnvError).message;
			}
			const spec = slotBridgeSpec(ctx, record, config);
			const path = plistPath(ctx.userHome, spec.label);
			launchd.mkdir(paths.logs);
			if (agentState(launchd, ctx, spec.label).loaded) launchd.launchctl(["bootout", `${domain}/${spec.label}`]);
			launchd.writeText(path, plistXml(spec));
			const booted = await bootstrap(launchd, ctx, path);
			return booted.code === 0 ? null : booted.stderr.trim() || `launchctl 종료 코드 ${booted.code}`;
		},
		stopBridge: async (slot) => {
			const label = slotLabel(paths.launchdPrefix, slot);
			launchd.launchctl(["bootout", `${domain}/${label}`]);
			launchd.remove(plistPath(ctx.userHome, label));
		},
		generation,
		healthCheck: (record) => generationHealth(record, token, paths.sessions, ctx.userHome),
		restartGateway: async () => {
			const kicked = launchd.launchctl(["kickstart", "-k", `${domain}/${agentLabel(paths.launchdPrefix, "gateway")}`]);
			return kicked.code === 0 ? null : kicked.stderr.trim() || `launchctl 종료 코드 ${kicked.code}`;
		},
		gatewayReady: async () => {
			const answer = await probe(paths.ports.web);
			return answer?.status === 200 && answer.omo === "ready" && answer.version === version;
		},
		reload: async () => {
			const answer = await postJson(`${web}/internal/runtime`, token, { action: "reload" });
			return answer?.status === 200 ? null : String(answer?.body.error ?? (answer === null ? "게이트웨이 응답 없음" : `HTTP ${answer.status}`));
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
