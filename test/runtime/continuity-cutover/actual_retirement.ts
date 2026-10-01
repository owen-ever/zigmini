import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
	seedDurableSession,
	snapshotDurable,
	type DurableSnapshot,
} from "./actual_client.ts";
import { connectBridge } from "./actual_bridge_client.ts";
import { prepareAgent } from "./actual_agent.ts";
import { cleanupOwned } from "./actual_cleanup.ts";
import {
	cleanupJobReceipt,
	createActualPaths,
	ownedJobOutput,
	removeOwnedJob,
	reservePort,
	submitLegacy,
	type ActualPaths,
	type LegacyJob,
} from "./actual_environment.ts";
import { ACTUAL, verifyPins } from "./actual_pins.ts";
import { startExitWatcher } from "./actual_events.ts";
import { startActualFakeProvider } from "./actual_fake_provider.ts";
import { token } from "./actual_state.ts";
import {
	ActualFixtureError,
	assertNativeExecutable,
	controllerIdentity,
	descendants,
	ownedWorkloadProcesses,
	processIdentity,
	signalOwned,
	type ProcessIdentity,
} from "./actual_process.ts";
import { watchProcessExits } from "../../../.omo/evidence/session-continuity/maintenance-rollout/process-exit.ts";
import { record } from "../../../src/maintenance.ts";

export type RetiredLegacy = {
	readonly before: DurableSnapshot;
	readonly port: number;
	readonly oldBridgePid: number;
	readonly oldNativePid: number;
	readonly nativeDescendantPids: readonly number[];
	readonly bridgeRestartLogObserved: boolean;
};

function digest(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

async function startReadyLegacy(paths: ActualPaths, providerUrl: string): Promise<LegacyJob> {
	prepareAgent(paths, providerUrl);
	const port = reservePort();
	const job = await submitLegacy(paths, port, "omo bridge: ws://127\\.0\\.0\\.1:");
	await job.outcome.expectMatched();
	return job;
}

export function directNative(
	job: LegacyJob,
	tree: readonly ProcessIdentity[],
): ProcessIdentity {
	const direct = tree.filter((identity) => identity.ppid === job.bridge.pid);
	if (direct.length !== 1) {
		throw new ActualFixtureError(`expected one direct native, found ${direct.length}`);
	}
	const native = direct[0];
	if (native === undefined) throw new ActualFixtureError("direct native identity missing");
	assertNativeExecutable(native, ACTUAL.nativeExecutable);
	return native;
}

async function retireLegacy(
	job: LegacyJob,
	before: DurableSnapshot,
): Promise<RetiredLegacy> {
	const nativeTree = descendants(
		job.bridge.pid,
		ownedWorkloadProcesses(job.paths.marker),
	);
	const native = directNative(job, nativeTree);
	const observer = watchProcessExits({
		native: native.pid,
		nativeIdentity: controllerIdentity(native.pid),
		bridge: job.bridge.pid,
		bridgeIdentity: controllerIdentity(job.bridge.pid),
	});
	const descendantWatchers = await Promise.all(
		nativeTree
			.filter((identity) => identity.pid !== native.pid)
			.map((identity, index) =>
				startExitWatcher(identity, job.paths.marker, job.paths.root, `native-${index}`)),
	);
	try {
		await observer.expect("ready");
		signalOwned(job.bridge, job.paths.marker, "SIGSTOP");
		const stopped = processIdentity(job.bridge.pid, job.paths.marker);
		if (!stopped.state.includes("T")) {
			throw new ActualFixtureError(`bridge did not stop: ${stopped.state}`);
		}
		const nativeExit = observer.expect("native-exited");
		signalOwned(native, job.paths.marker, "SIGUSR1");
		await Promise.all([
			nativeExit,
			...descendantWatchers.map((watcher) => watcher.wait()),
		]);
		const beforeContinue = ownedWorkloadProcesses(job.paths.marker);
		if (
			beforeContinue.length !== 1 ||
			beforeContinue[0]?.pid !== job.bridge.pid ||
			!beforeContinue[0].state.includes("T")
		) {
			throw new ActualFixtureError(
				`native generation survived drain: ${JSON.stringify(beforeContinue)}`,
			);
		}
		removeOwnedJob(job.paths);
		signalOwned(processIdentity(job.bridge.pid, job.paths.marker), job.paths.marker, "SIGTERM");
		const bridgeExit = observer.expect("bridge-exited");
		signalOwned(processIdentity(job.bridge.pid, job.paths.marker), job.paths.marker, "SIGCONT");
		await bridgeExit;
	} finally {
		await observer.stop();
	}
	if (ownedJobOutput(job.paths) !== null) {
		throw new ActualFixtureError("Submitted job remained after bridge NOTE_EXIT");
	}
	if (ownedWorkloadProcesses(job.paths.marker).length !== 0) {
		throw new ActualFixtureError("legacy bridge or native respawned after retirement");
	}
	const logs = `${readFileSync(job.paths.stdoutLog, "utf8")}\n${readFileSync(job.paths.stderrLog, "utf8")}`;
	return {
		before,
		port: job.port,
		oldBridgePid: job.bridge.pid,
		oldNativePid: native.pid,
		nativeDescendantPids: nativeTree.map((identity) => identity.pid),
		bridgeRestartLogObserved: /restarting in/.test(logs),
	};
}

export async function seedAndRetire(paths: ActualPaths): Promise<{
	readonly provider: ReturnType<typeof startActualFakeProvider>;
	readonly retired: RetiredLegacy;
}> {
	const provider = startActualFakeProvider(paths.root);
	let client: Awaited<ReturnType<typeof connectBridge>> | undefined;
	try {
		const job = await startReadyLegacy(paths, provider.url);
		client = await connectBridge(`ws://127.0.0.1:${job.port}`, token(paths));
		const durableId = randomUUID();
		const sessionPath = join(paths.sessionDir, "actual-main.jsonl");
		await seedDurableSession(client, sessionPath, paths.workDir, durableId);
		const before = await snapshotDurable(client, paths.root, sessionPath, durableId);
		if (before.thinkingLevel !== "high" || !before.autoCompactionEnabled) {
			throw new ActualFixtureError("fixture high thinking and automatic compaction were not established");
		}
		const todo: unknown = JSON.parse(before.todo);
		if (!record(todo) || !Array.isArray(todo.phases) || !todo.phases.some((phase: unknown) =>
			record(phase) && Array.isArray(phase.tasks) && phase.tasks.some((task: unknown) =>
				record(task) && ["pending", "in_progress"].includes(String(task.status))))) {
			throw new ActualFixtureError("fixture must preserve unfinished todo work, not a completed ledger");
		}
		client.stop();
		client = undefined;
		return { provider, retired: await retireLegacy(job, before) };
	} catch (error) {
		client?.stop();
		provider.stop();
		throw new ActualFixtureError(
			`events=${client?.events.slice(-25).map((event) => event.type).join(",") ?? ""}; provider=${JSON.stringify(provider.requests)}; failure=${(error instanceof Error ? error.message : String(error)).slice(0, 2_000)}; logs=${[paths.stdoutLog, paths.stderrLog].filter(existsSync).map((path) => readFileSync(path, "utf8").slice(-4_000)).join("\n")}`,
		);
	}
}

export async function runRetirement(): Promise<Readonly<Record<string, unknown>>> {
	verifyPins();
	const paths = createActualPaths("retirement");
	let provider: ReturnType<typeof startActualFakeProvider> | undefined;
	let result: Readonly<Record<string, unknown>> = {};
	try {
		const seeded = await seedAndRetire(paths);
		provider = seeded.provider;
		result = {
			scenario: "actual-retirement",
			sourceHashes: ACTUAL.hashes,
			nativeRuntime: `${ACTUAL.nativeRuntime} ${ACTUAL.nativeVersion}`,
			nativeExecutable: ACTUAL.nativeExecutable,
			oldBridgePid: seeded.retired.oldBridgePid,
			oldNativePid: seeded.retired.oldNativePid,
			nativeDescendantPids: seeded.retired.nativeDescendantPids,
			nativeNoteExitBeforeContinue: true,
			ordering: "native NOTE_EXIT -> launchctl remove -> exact SIGTERM -> exact SIGCONT",
			legacyRespawned: false,
			sigkillRequired: false,
			bridgeRestartLogObserved: seeded.retired.bridgeRestartLogObserved,
			durableId: seeded.retired.before.durableId,
			sessionSha256: digest(seeded.retired.before.sessionBytes),
			goalSha256: digest(seeded.retired.before.goalBytes),
			todo: seeded.retired.before.todo,
			model: seeded.retired.before.model,
			thinkingLevel: seeded.retired.before.thinkingLevel,
			autoCompactionEnabled: seeded.retired.before.autoCompactionEnabled,
		};
	} finally {
		provider?.stop();
		const cleanup = await cleanupOwned(paths.marker, paths.root, () => removeOwnedJob(paths));
		result = { ...result, cleanup, ...cleanupJobReceipt(paths) };
	}
	return result;
}
