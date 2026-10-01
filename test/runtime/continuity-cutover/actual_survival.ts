import type { ActualPaths, LegacyJob } from "./actual_environment.ts";
import {
	completedOperatorOutput,
	continueReplacementStart,
	releaseOperator,
	removeCompletedOperator,
	startReplacementOperator,
} from "./actual_operator_fixture.ts";
import {
	ActualFixtureError,
	assertTcpListener,
	assertUnixSocketOwner,
	controllerIdentity,
	descendants,
	ownedWorkloadProcesses,
	processIdentity,
	sameIncarnation,
	signalOwned,
	type ProcessIdentity,
} from "./actual_process.ts";
import { startExitWatcher, startLogWatcher } from "./actual_events.ts";
import { directNative } from "./actual_retirement.ts";
import { watchProcessExits } from "../../../.omo/evidence/session-continuity/maintenance-rollout/process-exit.ts";

export type SurvivingReplacement = {
	readonly bridge: ProcessIdentity;
	readonly native: ProcessIdentity;
	readonly operatorLabel: string;
	readonly bridgeStdout: string;
	readonly bridgeStderr: string;
	readonly bridgeParentAfterExit: number;
};

export async function launchAndProveSurvival(
	paths: ActualPaths,
	bundle: string,
	port: number,
): Promise<SurvivingReplacement> {
	const operator = await startReplacementOperator(paths, bundle, port);
	const operatorExit = await startExitWatcher(
		operator.operator,
		paths.marker,
		paths.root,
		"replacement-operator",
	);
	const readyLog = await startLogWatcher(
		[operator.bridgeStdout, operator.bridgeStderr],
		"omo bridge: ws://127\\.0\\.0\\.1:",
		"approved replacement bridge ready",
	);
	continueReplacementStart(operator, paths.marker);
	await readyLog.expectMatched();
	const preExitBridge = processIdentity(operator.bridge.pid, paths.marker);
	const tree = descendants(preExitBridge.pid, ownedWorkloadProcesses(paths.marker));
	const preExitNative = directNative(
		{ paths, bridge: preExitBridge, port } satisfies LegacyJob,
		tree,
	);
	const observer = watchProcessExits({
		native: preExitNative.pid,
		nativeIdentity: controllerIdentity(preExitNative.pid),
		bridge: preExitBridge.pid,
		bridgeIdentity: controllerIdentity(preExitBridge.pid),
	});
	const [bridgeSentinel, nativeSentinel] = await Promise.all([
		startExitWatcher(
			preExitBridge,
			paths.marker,
			paths.root,
			"survival-bridge",
			true,
			120,
		),
		startExitWatcher(
			preExitNative,
			paths.marker,
			paths.root,
			"survival-native",
			true,
			120,
		),
	]);
	try {
		await observer.expect("ready");
		releaseOperator(operator);
		await operatorExit.wait();
		completedOperatorOutput(operator);
		const postExitBridge = processIdentity(preExitBridge.pid, paths.marker);
		const postExitNative = processIdentity(preExitNative.pid, paths.marker);
		if (
			!sameIncarnation(preExitBridge, postExitBridge) ||
			!sameIncarnation(preExitNative, postExitNative) ||
			postExitBridge.ppid !== 1 ||
			postExitNative.ppid !== postExitBridge.pid
		) {
			throw new ActualFixtureError("replacement identity changed after operator exit");
		}
		// A zero signal only probes the same process; normal reparenting is not PID reuse.
		signalOwned(preExitBridge, paths.marker, 0);
		assertTcpListener(postExitBridge, port);
		assertUnixSocketOwner(postExitNative, paths.socketPath);
		await Promise.all([
			bridgeSentinel.assertWatching(),
			nativeSentinel.assertWatching(),
		]);
		removeCompletedOperator(operator);
		const postRemovalBridge = processIdentity(preExitBridge.pid, paths.marker);
		const postRemovalNative = processIdentity(preExitNative.pid, paths.marker);
		if (
			!sameIncarnation(postExitBridge, postRemovalBridge) ||
			!sameIncarnation(postExitNative, postRemovalNative)
		) {
			throw new ActualFixtureError("replacement identity changed after operator removal");
		}
		assertTcpListener(postRemovalBridge, port);
		assertUnixSocketOwner(postRemovalNative, paths.socketPath);
		await Promise.all([
			bridgeSentinel.assertWatching(),
			nativeSentinel.assertWatching(),
		]);
		return {
			bridge: postRemovalBridge,
			native: postRemovalNative,
			operatorLabel: operator.label,
			bridgeStdout: operator.bridgeStdout,
			bridgeStderr: operator.bridgeStderr,
			bridgeParentAfterExit: postExitBridge.ppid,
		};
	} finally {
		await observer.stop();
		await Promise.all([bridgeSentinel.stop(), nativeSentinel.stop()]);
	}
}

export async function stopReplacement(
	paths: ActualPaths,
	replacement: SurvivingReplacement,
): Promise<void> {
	const observer = watchProcessExits({
		native: replacement.native.pid,
		nativeIdentity: controllerIdentity(replacement.native.pid),
		bridge: replacement.bridge.pid,
		bridgeIdentity: controllerIdentity(replacement.bridge.pid),
	});
	try {
		await observer.expect("ready");
		signalOwned(replacement.bridge, paths.marker, "SIGSTOP");
		const nativeExit = observer.expect("native-exited");
		signalOwned(replacement.native, paths.marker, "SIGUSR1");
		await nativeExit;
		const bridgeExit = observer.expect("bridge-exited");
		signalOwned(replacement.bridge, paths.marker, "SIGTERM");
		signalOwned(replacement.bridge, paths.marker, "SIGCONT");
		await bridgeExit;
	} finally {
		await observer.stop();
	}
	if (ownedWorkloadProcesses(paths.marker).length !== 0) {
		throw new ActualFixtureError("replacement descendants survived bridge shutdown");
	}
}
