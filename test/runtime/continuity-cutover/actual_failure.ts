import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assertPreserved, openExistingSession, snapshotDurable } from "./actual_client.ts";
import { connectBridge } from "./actual_bridge_client.ts";
import { cleanupOwned } from "./actual_cleanup.ts";
import {
	cleanupJobReceipt,
	createActualPaths,
	prepareReplacement,
	removeOwnedJob,
} from "./actual_environment.ts";
import { ACTUAL, verifyPins } from "./actual_pins.ts";
import {
	startExitWatcher,
	startLogWatcher,
	waitForPath,
} from "./actual_events.ts";
import { startActualFakeProvider } from "./actual_fake_provider.ts";
import { seedAndRetire } from "./actual_retirement.ts";
import { token } from "./actual_state.ts";
import { launchAndProveSurvival, stopReplacement } from "./actual_survival.ts";
import {
	completedOperatorOutput,
	continueReplacementStart,
	releaseOperator,
	removeCompletedOperator,
	removeOperatorIfPresent,
	startReplacementOperator,
} from "./actual_operator_fixture.ts";
import {
	ActualFixtureError,
	assertNativeExecutable,
	assertUnixSocketOwner,
	descendants,
	ownedWorkloadProcesses,
	signalOwned,
} from "./actual_process.ts";

export async function runEaddrinuse(): Promise<Readonly<Record<string, unknown>>> {
	verifyPins();
	const paths = createActualPaths("eaddrinuse");
	const operatorLabel = `${paths.label}.operator`;
	let provider: ReturnType<typeof startActualFakeProvider> | undefined;
	const recoveryPaths = { ...paths, root: join(paths.root, "recovery"), label: `${paths.label}-recovery` };
	let client: Awaited<ReturnType<typeof connectBridge>> | undefined;
	const blocker = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: () => new Response("owned blocker"),
	});
	const blockedPort = blocker.port;
	if (blockedPort === undefined) throw new ActualFixtureError("owned blocker has no port");
	let result: Readonly<Record<string, unknown>> = {};
	const socketCancellation = new AbortController();
	let socketEvent: Promise<readonly PromiseSettledResult<void>[]> | undefined;
	try {
		const seeded = await seedAndRetire(paths);
		provider = seeded.provider;
		const logs = [
			join(paths.root, "replacement.stdout.log"),
			join(paths.root, "replacement.stderr.log"),
		] as const;
		socketEvent = Promise.allSettled([waitForPath(
			paths.socketPath, "replacement native socket before EADDRINUSE", socketCancellation.signal,
		)]);
		const operator = await startReplacementOperator(
			paths,
			prepareReplacement(paths),
			blockedPort,
		);
		const eaddr = await startLogWatcher(
			logs,
			"EADDRINUSE|Failed to start server|port .* in use",
			"approved replacement EADDRINUSE",
		);
		const bridgeExit = await startExitWatcher(
			operator.bridge,
			paths.marker,
			paths.root,
			"eaddrinuse-replacement",
			true,
		);
		const operatorExit = await startExitWatcher(
			operator.operator,
			paths.marker,
			paths.root,
			"eaddrinuse-operator",
		);
		continueReplacementStart(operator, paths.marker);
		for (const outcome of await socketEvent) {
			if (outcome.status === "rejected") throw outcome.reason;
		}
		const preFailureTree = descendants(
			operator.bridge.pid,
			ownedWorkloadProcesses(paths.marker),
		);
		await eaddr.expectMatched();
		await bridgeExit.wait();
		const effectsAfterBridgeExit = ownedWorkloadProcesses(paths.marker)
			.filter((identity) => identity.pid !== operator.operator.pid);
		releaseOperator(operator);
		await operatorExit.wait();
		completedOperatorOutput(operator);
		removeCompletedOperator(operator);
		const output = `${readFileSync(logs[0], "utf8")}\n${readFileSync(logs[1], "utf8")}`;
		const orphanRoots = effectsAfterBridgeExit.filter((identity) => identity.ppid === 1);
		if (orphanRoots.length !== 1 || orphanRoots[0] === undefined) {
			throw new ActualFixtureError(`failed-start native ownership is not unique: ${JSON.stringify(effectsAfterBridgeExit)}`);
		}
		const orphan = orphanRoots[0];
		assertNativeExecutable(orphan, ACTUAL.nativeExecutable);
		assertUnixSocketOwner(orphan, paths.socketPath);
		const orphanExit = await startExitWatcher(orphan, paths.marker, paths.root, "failed-start-native-drain");
		signalOwned(orphan, paths.marker, "SIGUSR1");
		await orphanExit.wait();
		if (ownedWorkloadProcesses(paths.marker).length !== 0) {
			throw new ActualFixtureError("failed-start generation survived native drain");
		}
		blocker.stop(true);
		mkdirSync(join(recoveryPaths.root, "tmp"), { recursive: true, mode: 0o700 });
		const replacement = await launchAndProveSurvival(
			recoveryPaths, prepareReplacement(recoveryPaths), blockedPort,
		);
		client = await connectBridge(`ws://127.0.0.1:${blockedPort}`, token(paths));
		await openExistingSession(client, seeded.retired.before.sessionPath, paths.workDir, seeded.retired.before.durableId);
		const recovered = await snapshotDurable(client, paths.root,
			seeded.retired.before.sessionPath, seeded.retired.before.durableId);
		assertPreserved(seeded.retired.before, recovered);
		client.stop();
		client = undefined;
		await stopReplacement(recoveryPaths, replacement);
		result = {
			scenario: "actual-approved-replacement-eaddrinuse",
			operatorLabel: operator.label,
			operatorAbandonProcessGroupEffective: true,
			blockedPort,
			eaddrinuseObserved: /EADDRINUSE|Failed to start server|port .* in use/i.test(output),
			preFailureDescendants: preFailureTree,
			effectsAfterBridgeExit,
			failedBridgeExitObserved: true,
			operatorExitObserved: true,
			operatorJobRemoved: true,
			failureOutput: output,
			orphanNativeDrainedNormally: true,
			recoveryDurableId: recovered.durableId,
			recoveryGoalBytesPreserved: true,
			recoveryTodoModelAndHistoryPreserved: true,
			recoveryEndpointReady: true,
			recoveryOperatorExitAndRemovalSurvived: true,
		};
	} finally {
		socketCancellation.abort();
		await socketEvent;
		blocker.stop(true);
		client?.stop();
		provider?.stop();
		const cleanup = await cleanupOwned(paths.marker, paths.root, () => {
			removeOwnedJob(paths);
			removeOperatorIfPresent(operatorLabel, paths.marker);
			removeOperatorIfPresent(`${recoveryPaths.label}.operator`, paths.marker);
		});
		result = { ...result, cleanup, ...cleanupJobReceipt(paths) };
	}
	return result;
}
