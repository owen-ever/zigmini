import { dirname } from "node:path";
import { cleanEnv, type Env, exitStatus, KILL_GRACE_MS, main, parseArgs, STOP_SIGNALS, stopGroup } from "../heavy-slot.ts";
import { heavySlotsDir } from "../heavy-slots.ts";
import { heavySlotsEnabled } from "../heavy-switch.ts";
import { resolveLanguage } from "./messages.ts";

/**
 * `zigmini heavy <kind> [--clean-env] [--limit <minutes>] -- <command...>` and `zigmini heavy cancel ...` (improvement 514
 * todo 12). The arguments go to the slot engine's own command entry (`run` is put in front of the kind), so there is one
 * argument parser. With the 헤비슬롯 switch off the command runs at once with no slot and no slot folder; the status of a
 * stop signal stays 128 + its number, as in a slot run.
 */
export async function heavyCommand(args: readonly string[], env: Env = process.env, engine: (args: readonly string[]) => Promise<number> = main): Promise<number> {
	const engineArgs = args[0] === "cancel" ? args : ["run", ...args];
	const dir = heavySlotsDir(env);
	if (args[0] === "cancel" || heavySlotsEnabled(dir)) return engine(engineArgs);
	const parsed = parseArgs(engineArgs, resolveLanguage(dirname(dir), env));
	if ("error" in parsed) {
		console.error(parsed.error);
		return 2;
	}
	if ("cancel" in parsed) return engine(engineArgs);
	return runUnslotted(parsed.kind, parsed.command, parsed.clean ? cleanEnv(env) : env);
}

async function runUnslotted(kind: string, command: readonly string[], env: Env): Promise<number> {
	const child = Bun.spawn([...command], { env: { ...env, ZGW_HEAVY_SLOT: kind }, stdin: "inherit", stdout: "inherit", stderr: "inherit", detached: true });
	let stopped: (typeof STOP_SIGNALS)[number] | null = null;
	let stopping: Promise<void> = Promise.resolve();
	const handlers = STOP_SIGNALS.map((signal) => [signal, () => {
		if (stopped !== null) return;
		stopped = signal;
		stopping = stopGroup(child.pid, KILL_GRACE_MS);
	}] as const);
	for (const [signal, handler] of handlers) process.on(signal, handler);
	try {
		await child.exited;
		await stopping;
	} finally {
		for (const [signal, handler] of handlers) process.off(signal, handler);
	}
	return stopped === null ? exitStatus(child.exitCode, child.signalCode) : exitStatus(null, stopped);
}
