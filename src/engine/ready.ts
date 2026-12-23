import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { agentDir } from "../model-accounts.ts";
import { isWindows } from "../runtime/platform.ts";
import { say, type Text } from "../server-text.ts";
import type { WindowsEngineStop } from "./windows-stop.ts";

/**
 * Improvement 700: how the bridge starts and reaches its engine host on each platform. host/omo-bridge/bridge.ts runs on
 * import, so its platform choices live here where a test can drive them.
 */

/** The engine host as the bridge sees it: its exit code once it has exited. */
export interface EngineHost {
	readonly exitCode: number | null;
}

export interface RunningEngine extends EngineHost {
	readonly pid: number;
}

export interface EngineProbe {
	/** True once a client can reach the host. */
	ready(): Promise<boolean>;
	/** Why the host was not reachable in time. */
	timeout(): string;
}

/**
 * A Mac host publishes its socket file once it listens. A Windows host listens on a named pipe derived from the socket path
 * and its secret and no file ever appears, so there the probe opens a real connection and closes it again.
 */
export function engineProbe(socketPath: string, connect: () => Promise<{ destroy(): void }>, platform: string = process.platform,
	exists: (path: string) => boolean = existsSync): EngineProbe {
	if (!isWindows(platform)) return { ready: async () => exists(socketPath), timeout: () => "omo rpc socket did not appear within 60s" };
	let last = "no attempt";
	return {
		async ready() {
			try {
				(await connect()).destroy();
				return true;
			} catch (error) {
				last = error instanceof Error ? error.message : String(error);
				return false;
			}
		},
		timeout: () => `omo rpc host did not accept a connection within 60s: ${last}`,
	};
}

/** Waits up to 600 tries 100 ms apart, and stops early when the host has exited. */
export async function waitForEngine(host: EngineHost, probe: EngineProbe, sleep: (ms: number) => Promise<unknown> = Bun.sleep): Promise<void> {
	for (let i = 0; i < 600; i++) {
		if (await probe.ready()) return;
		if (host.exitCode !== null) throw new Error(`omo rpc host exited with ${host.exitCode}`);
		await sleep(100);
	}
	throw new Error(probe.timeout());
}

/**
 * The engine's agent folder. Windows usually has no HOME, so there the bridge takes the folder the gateway reads accounts from
 * (src/model-accounts.ts): both sides must name the same folder.
 */
export function bridgeAgentDir(env: Readonly<Record<string, string | undefined>>, platform: string = process.platform): string {
	if (isWindows(platform)) return agentDir(env);
	return env.ZGW_OMO_AGENT_DIR ?? join(env.HOME ?? ".", ".omo", "agent");
}

export function engineCwd(env: Readonly<Record<string, string | undefined>>, home: string, platform: string = process.platform): string {
	return isWindows(platform) ? homedir() : env.HOME ?? home;
}

export type EngineStop = "drain" | "terminate";

export interface EngineSignals {
	readonly kill: (pid: number, signal: NodeJS.Signals) => void;
}

const SIGNALS: EngineSignals = {
	// process.kill, not Subprocess.kill: Bun 1.4.2 maps the name "SIGUSR1" to 10 on macOS, which is SIGBUS there.
	kill: (pid, signal) => process.kill(pid, signal),
};

const DRAIN_FAILED: Text = { en: "Could not ask the engine to finish its work and exit: {reason}", ko: "엔진에 하던 일을 끝내고 종료하라고 요청하지 못했습니다: {reason}" };

/**
 * Asks this bridge's engine host to drain or to end, for /internal/generation. `windows` is the host's own stopper on Windows
 * (src/engine/windows-stop.ts) and null on a Mac. Nothing is sent to a host that has already exited. Returns the refusal the
 * bridge reports, or null once the host was asked; on a refusal the bridge must not stay in its draining state.
 */
export async function askEngine(action: EngineStop, host: RunningEngine, windows: Pick<WindowsEngineStop, EngineStop> | null,
	signals: EngineSignals = SIGNALS): Promise<string | null> {
	if (host.exitCode !== null) return null;
	if (windows === null) {
		// SIGUSR1 is the native handoff drain: the host parks each session at its own safe point and exits when empty.
		signals.kill(host.pid, action === "drain" ? "SIGUSR1" : "SIGTERM");
		return null;
	}
	if (action === "terminate") {
		void windows.terminate();
		return null;
	}
	try {
		await windows.drain();
		return null;
	} catch (error) {
		return say(DRAIN_FAILED, { reason: error instanceof Error ? error.message : String(error) });
	}
}
