import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { startExitWatcher } from "./actual_events.ts";
import {
	ActualFixtureError,
	isProcessLookup,
	ownedProcesses,
	processIdentity,
	signalOwned,
} from "./actual_process.ts";

function preserveLogs(runtime: string): void {
	const output = process.env.ZGW_CUTOVER_TEST_OUTPUT;
	if (!output) return;
	const outputRoot = output;
	function visit(directory: string): void {
		for (const entry of readdirSync(directory, { withFileTypes: true })) {
			const path = join(directory, entry.name);
			if (entry.isDirectory()) visit(path);
			else if (entry.isFile() && (entry.name.endsWith(".log") || entry.name.endsWith(".events.jsonl"))) {
				const target = join(outputRoot, "logs", basename(runtime), relative(runtime, path));
				mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
				copyFileSync(path, target);
			}
		}
	}
	visit(runtime);
}

async function terminateRound(
	marker: string,
	runtime: string,
	signal: NodeJS.Signals,
	actions: string[],
): Promise<void> {
	const identities = ownedProcesses(marker).filter((identity) => !identity.state.includes("Z"));
	const watchers = await Promise.all(
		identities.map((identity, index) =>
			startExitWatcher(
				identity,
				marker,
				runtime,
				`cleanup-${signal}-${index}`,
				true,
				15,
			)),
	);
	for (const identity of identities) {
		try {
			if (identity.state.includes("T")) {
				signalOwned(identity, marker, "SIGCONT");
				actions.push(`SIGCONT:${identity.pid}`);
			}
			const current = processIdentity(identity.pid, marker);
			signalOwned(current, marker, signal);
			actions.push(`${signal}:${identity.pid}`);
		} catch (error) {
			if (!isProcessLookup(error)) throw error;
			actions.push(`already-exited:${identity.pid}`);
		}
	}
	await Promise.all(watchers.map((watcher) => watcher.wait()));
}

export async function cleanupOwned(
	marker: string,
	runtime: string,
	removeJobs: () => void,
	preserveRuntime = false,
): Promise<{
	readonly actions: readonly string[];
	readonly processesAbsent: boolean;
	readonly runtimeAbsent: boolean;
}> {
	const actions: string[] = [];
	const failures: string[] = [];
	try {
		removeJobs();
	} catch (error) {
		failures.push(`job removal: ${error instanceof Error ? error.message : String(error)}`);
	}
	try {
		await terminateRound(marker, runtime, "SIGTERM", actions);
	} catch (error) {
		failures.push(`SIGTERM round: ${error instanceof Error ? error.message : String(error)}`);
	}
	if (ownedProcesses(marker).length > 0) {
		try {
			await terminateRound(marker, runtime, "SIGKILL", actions);
		} catch (error) {
			failures.push(`SIGKILL round: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
	const remaining = ownedProcesses(marker);
	if (remaining.length > 0 || failures.length > 0) {
		throw new ActualFixtureError(
			`owned cleanup incomplete; runtime preserved at ${runtime}: ${JSON.stringify({
				failures,
				remaining,
				actions,
			})}`,
		);
	}
	if (!preserveRuntime) {
		preserveLogs(runtime);
		rmSync(runtime, { recursive: true, force: true });
	}
	if (!preserveRuntime && existsSync(runtime)) {
		throw new ActualFixtureError(`owned runtime removal failed: ${runtime}`);
	}
	return {
		actions,
		processesAbsent: true,
		runtimeAbsent: !existsSync(runtime),
	};
}
