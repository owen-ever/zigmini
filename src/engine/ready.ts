import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { agentDir } from "../model-accounts.ts";
import { isWindows, unsupportedFeature } from "../runtime/platform.ts";
import { taskkillCommand } from "../runtime/windows-process.ts";
import type { Text } from "../server-text.ts";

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
	readonly run: (command: readonly string[]) => void;
}

const SIGNALS: EngineSignals = {
	// process.kill, not Subprocess.kill: Bun 1.4.2 maps the name "SIGUSR1" to 10 on macOS, which is SIGBUS there.
	kill: (pid, signal) => process.kill(pid, signal),
	run: (command) => {
		const child = Bun.spawn([...command], { stdout: "ignore", stderr: "inherit" });
		void child.exited.then((code) => {
			if (code !== 0) console.error(`${new Date().toISOString()} omo bridge: ${command.join(" ")} exited with ${code}`);
		});
	},
};

/**
 * Asks this slot's engine host (`socketPath` is the slot's logical socket) to drain or to end, for /internal/generation.
 * Nothing is sent to a host that has already exited. Returns the refusal the bridge reports, or null once the host was
 * asked; on a refusal the bridge must not enter its draining state.
 */
export function askEngine(action: EngineStop, host: RunningEngine, socketPath: string, signals: EngineSignals = SIGNALS,
	platform: string = process.platform): Text | null {
	const running = host.exitCode === null;
	if (!isWindows(platform)) {
		// SIGUSR1 is the native handoff drain: the host parks each session at its own safe point and exits when empty.
		if (running) signals.kill(host.pid, action === "drain" ? "SIGUSR1" : "SIGTERM");
		return null;
	}
	if (action === "drain") {
		// WINDOWS DRAIN (improvement 700), not connected yet: a win32 host takes no SIGUSR1 and drains on its relay file
		// instead (senpi dist/modes/rpc/multi-session-host.js:543-547, host-stop-intent.js:224-230). That file comes from
		// SENPI_RPC_HOST_DAEMON_DIR and SENPI_RPC_HOST_INSTANCE_ID, which the bridge then gives this host at spawn
		// (host/omo-bridge/bridge.ts engineEnv). Writing it for `host` at `socketPath` goes here; until then the drain is
		// refused and the engine keeps running.
		return unsupportedFeature("update", platform);
	}
	// A Windows signal ends one process only and there are no process groups: taskkill /T also ends the workers the host started.
	if (running) signals.run(taskkillCommand(host.pid));
	return null;
}
