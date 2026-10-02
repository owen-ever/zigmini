import { execFile } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { Hold, requireFact } from "../../.omo/evidence/session-continuity/maintenance-rollout/cutover.ts";
import { watchProcessExits, type ProcessPair } from "../../.omo/evidence/session-continuity/maintenance-rollout/process-exit.ts";
import { startLogWatcher } from "../../test/runtime/continuity-cutover/actual_events.ts";
import type { Lifecycle } from "./account-cutover.ts";

const exec = promisify(execFile);
export async function command(argv: readonly string[]): Promise<string> {
	const [file, ...args] = argv;
	requireFact(file, "empty_command");
	return (await exec(file, args, { timeout: 15_000, maxBuffer: 1024 * 1024 })).stdout.trim();
}
export const identity = (pid: number) => command(["ps", "-ww", "-p", String(pid), "-o", "pid=,ppid=,lstart=,command="]);
export async function discover(port: number, socket: string, node: string): Promise<ProcessPair> {
	const bridge = Number(await command(["lsof", "-t", "-nP", `-iTCP:${port}`, "-sTCP:LISTEN"]));
	requireFact(Number.isSafeInteger(bridge) && bridge > 1, "bridge_listener_ambiguous");
	const rows = (await command(["ps", "-axo", "pid=,ppid="])).split("\n").map((line) => line.trim().split(/\s+/).map(Number));
	const children = rows.filter((row) => row[1] === bridge);
	requireFact(children.length === 1 && children[0]?.[0], "native_child_ambiguous");
	const native = children[0][0];
	requireFact((await command(["lsof", "-nP", "-a", "-p", String(native), "-d", "txt"])).includes(node), "native_executable_mismatch");
	requireFact((await command(["lsof", "-nP", "-a", "-p", String(native), "-U"])).includes(socket), "native_socket_mismatch");
	return { bridge, native, bridgeIdentity: await identity(bridge), nativeIdentity: await identity(native) };
}
export interface Launch {
	readonly pair: ProcessPair;
	readonly bun: string;
	readonly bridgeSource: string;
	readonly cwd: string;
	readonly env: Readonly<Record<string, string>>;
	readonly output: string;
}
/** Existing kernel normal-exit barrier; the original bridge remains the supervisor until drained. */
export function nativeLifecycle(launch: Launch): Lifecycle {
	let observer: ReturnType<typeof watchProcessExits> | undefined;
	let stopped = false;
	let drainSent = false;
	const samePair = async () => {
		requireFact(await identity(launch.pair.bridge) === launch.pair.bridgeIdentity &&
			await identity(launch.pair.native) === launch.pair.nativeIdentity, "process_incarnation_changed");
	};
	return {
		async prepare() {
			await samePair();
			// This one-shot supports an unowned/reparented bridge, not a KeepAlive respawner.
			const jobs = await command(["launchctl", "list"]);
			requireFact(!jobs.split("\n").some((line) => Number(line.trim().split(/\s+/)[0]) === launch.pair.bridge),
				"bridge_supervisor_requires_review");
			observer = watchProcessExits(launch.pair);
			await observer.expect("ready");
		},
		async replace() {
			requireFact(observer, "exit_observer_missing");
			await samePair();
			process.kill(launch.pair.bridge, "SIGSTOP");
			stopped = true;
			requireFact((await command(["ps", "-p", String(launch.pair.bridge), "-o", "state="])).includes("T"), "bridge_not_stopped");
			const exited = observer.expect("native-exited");
			drainSent = true;
			process.kill(launch.pair.native, "SIGUSR1");
			await exited;
			requireFact(await identity(launch.pair.bridge) === launch.pair.bridgeIdentity, "bridge_incarnation_changed");
			const bridgeExit = observer.expect("bridge-exited");
			process.kill(launch.pair.bridge, "SIGTERM");
			process.kill(launch.pair.bridge, "SIGCONT");
			stopped = false;
			await bridgeExit;
			// Subscribe before startup; logs are regular files so the surviving bridge
			// cannot inherit a pipe that fills after the temporary operator exits.
			const stdout = join(launch.output, "bridge.stdout.log");
			const stderr = join(launch.output, "bridge.stderr.log");
			writeFileSync(stdout, "", { flag: "wx", mode: 0o600 });
			writeFileSync(stderr, "", { flag: "wx", mode: 0o600 });
			const watcher = await startLogWatcher([stdout, stderr], "omo bridge: ws://", "account replacement ready");
			try {
				const child = Bun.spawn([launch.bun, launch.bridgeSource], {
					cwd: launch.cwd, env: launch.env, stdin: "ignore",
					stdout: Bun.file(stdout), stderr: Bun.file(stderr),
				});
				child.unref();
				await Promise.race([watcher.expectMatched(), child.exited.then((code) => {
					throw new Hold("replacement_exited", code);
				})]);
			} finally { await watcher.stop(); }
		},
		async stop() {
			await observer?.stop();
			if (stopped && !drainSent) process.kill(launch.pair.bridge, "SIGCONT");
			// Once drain was attempted, uncertainty leaves the generation untouched.
		},
	};
}

/** An external one-shot with effective AbandonProcessGroup, not just a plist on disk. */
export async function assertOperator(label: string, executable: string, config: string, review: string): Promise<void> {
	requireFact(process.ppid === 1 && /^com\.zigmini\.account-cutover-[a-z0-9-]+$/.test(label), "independent_operator_required");
	const loaded = await command(["launchctl", "print", `gui/${process.getuid?.()}/${label}`]);
	requireFact(loaded.includes(`pid = ${process.pid}`) && loaded.includes("abandon process group") &&
		!loaded.includes("keepalive") && loaded.includes(executable) && loaded.includes(config) && loaded.includes(review),
		"independent_operator_definition_mismatch");
	requireFact(existsSync(executable) && dirname(config) !== "", "operator_inputs_missing");
}
