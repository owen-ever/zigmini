import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
	assertPreserved,
	continueOnce,
	openExistingSession,
	snapshotDurable,
} from "./actual_client.ts";
import { connectBridge } from "./actual_bridge_client.ts";
import { cleanupOwned } from "./actual_cleanup.ts";
import {
	cleanupJobReceipt,
	createActualPaths,
	prepareReplacement,
	removeOwnedJob,
} from "./actual_environment.ts";
import { verifyPins } from "./actual_pins.ts";
import { removeOperatorIfPresent } from "./actual_operator_fixture.ts";
import { ActualFixtureError } from "./actual_process.ts";
import { seedAndRetire } from "./actual_retirement.ts";
import { continuationCounts, token } from "./actual_state.ts";
import { launchAndProveSurvival, stopReplacement } from "./actual_survival.ts";
import { startActualFakeProvider } from "./actual_fake_provider.ts";

export async function runReplacement(): Promise<Readonly<Record<string, unknown>>> {
	verifyPins();
	const paths = createActualPaths("replacement");
	let provider: ReturnType<typeof startActualFakeProvider> | undefined;
	const operatorLabel = `${paths.label}.operator`;
	let result: Readonly<Record<string, unknown>> = {};
	try {
		const seeded = await seedAndRetire(paths);
		provider = seeded.provider;
		const replacement = await launchAndProveSurvival(
			paths,
			prepareReplacement(paths),
			seeded.retired.port,
		);
		const first = await connectBridge(
			`ws://127.0.0.1:${seeded.retired.port}`,
			token(paths),
		);
		const routingId = await openExistingSession(
			first,
			seeded.retired.before.sessionPath,
			paths.workDir,
			seeded.retired.before.durableId,
		);
		const reopened = await snapshotDurable(
			first,
			paths.root,
			seeded.retired.before.sessionPath,
			seeded.retired.before.durableId,
		);
		assertPreserved(seeded.retired.before, reopened);
		const marker = randomUUID();
		const requestsBefore = provider.requests.length;
		await continueOnce(first, routingId, marker);
		const afterContinuation = await snapshotDurable(
			first,
			paths.root,
			reopened.sessionPath,
			reopened.durableId,
		);
		const counts = continuationCounts(afterContinuation.entries, marker);
		const requestCount = provider.requests
			.slice(requestsBefore)
			.filter((request) => request.continuation === marker).length;
		first.stop();
		const second = await connectBridge(
			`ws://127.0.0.1:${seeded.retired.port}`,
			token(paths),
		);
		await openExistingSession(
			second,
			reopened.sessionPath,
			paths.workDir,
			reopened.durableId,
		);
		const afterReconnect = await snapshotDurable(
			second,
			paths.root,
			reopened.sessionPath,
			reopened.durableId,
		);
		second.stop();
		const reconnectedCounts = continuationCounts(afterReconnect.entries, marker);
		const requestsAfterReconnect = provider.requests
			.slice(requestsBefore)
			.filter((request) => request.continuation === marker).length;
		if (
			![counts, reconnectedCounts].every((value) =>
				value.userInputs === 1 && value.replies === 1 &&
				value.effectResults === 1 && value.successfulEffects === 1) ||
			requestCount !== 2 ||
			requestsAfterReconnect !== requestCount
		) {
			throw new ActualFixtureError(`replacement continuation accounting failed: ${JSON.stringify({
				counts, reconnectedCounts, requestCount, requestsAfterReconnect,
				matches: afterReconnect.entries.filter((entry) => JSON.stringify(entry).includes(marker))
					.map((entry) => JSON.stringify(entry).slice(0, 700)),
			})}`);
		}
		await stopReplacement(paths, replacement);
		result = {
			scenario: "actual-replacement",
			ordering: "native NOTE_EXIT -> launchctl remove -> exact SIGTERM -> exact SIGCONT",
			durableId: reopened.durableId,
			historyPrefixPreserved: true,
			goalBytesPreservedBeforeContinuation: true,
			todoPreserved: true,
			unfinishedTodoPreserved: true,
			modelPreserved: true,
			thinkingLevelPreserved: reopened.thinkingLevel,
			thinkingSelectionPreserved: true,
			autoCompactionEnabled: reopened.autoCompactionEnabled,
			continuationMarker: marker,
			continuationCounts: counts,
			continuationProviderRequests: requestCount,
			countsAfterReconnect: reconnectedCounts,
			providerRequestsAfterReconnect: requestsAfterReconnect,
			replayObserved: false,
			operatorLabel: replacement.operatorLabel,
			operatorAbandonProcessGroupEffective: true,
			operatorExitObserved: true,
			operatorJobRemoved: true,
			replacementBridgePid: replacement.bridge.pid,
			replacementNativePid: replacement.native.pid,
			replacementBridgeParentAfterOperatorExit: replacement.bridgeParentAfterExit,
			sameReplacementSurvivedOperatorExit: true,
			sameReplacementSurvivedOperatorRemoval: true,
			replacementExitCode: 0,
			replacementRequiredSigkill: false,
			replacementOutputTail: `${readFileSync(replacement.bridgeStdout, "utf8")}\n${readFileSync(replacement.bridgeStderr, "utf8")}`.slice(-4_000),
		};
	} finally {
		provider?.stop();
		const cleanup = await cleanupOwned(paths.marker, paths.root, () => {
			removeOwnedJob(paths);
			removeOperatorIfPresent(operatorLabel, paths.marker);
		});
		result = { ...result, cleanup, ...cleanupJobReceipt(paths) };
	}
	return result;
}
