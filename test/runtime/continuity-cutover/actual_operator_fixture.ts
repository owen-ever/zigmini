import {
	readFileSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { ActualPaths } from "./actual_environment.ts";
import { isolatedEnv } from "./actual_environment.ts";
import { registerJob } from "./fixture_registry.ts";
import { ACTUAL } from "./actual_pins.ts";
import { waitForPath } from "./actual_events.ts";
import {
	ActualFixtureError,
	command,
	processIdentity,
	signalOwned,
	type ProcessIdentity,
} from "./actual_process.ts";

export type ReplacementOperator = {
	readonly label: string;
	readonly operator: ProcessIdentity;
	readonly bridge: ProcessIdentity;
	readonly bridgeStdout: string;
	readonly bridgeStderr: string;
	readonly release: string;
	readonly initialJobOutput: string;
};

function uid(): number {
	const value = process.getuid?.();
	if (value === undefined) throw new ActualFixtureError("fixture requires a POSIX user domain");
	return value;
}

function jobOutput(label: string): string | null {
	const result = command(
		["launchctl", "print", `gui/${uid()}/${label}`],
		{ check: false },
	);
	return result.code === 0 ? result.stdout : null;
}

export async function startReplacementOperator(
	paths: ActualPaths,
	bundle: string,
	port: number,
): Promise<ReplacementOperator> {
	const label = `${paths.label}.operator`;
	const receipt = join(paths.root, "operator-receipt.json");
	const release = join(paths.root, "operator-release");
	const bridgeStdout = join(paths.root, "replacement.stdout.log");
	const bridgeStderr = join(paths.root, "replacement.stderr.log");
	writeFileSync(bridgeStdout, "");
	writeFileSync(bridgeStderr, "");
	const plistJson = join(paths.root, "operator.plist.json");
	const plist = join(paths.root, `${label}.plist`);
	writeFileSync(plistJson, JSON.stringify({
		Label: label,
		ProgramArguments: [
			ACTUAL.bun,
			join(import.meta.dir, "actual_operator.ts"),
			bundle,
			paths.root,
			receipt,
			release,
			bridgeStdout,
			bridgeStderr,
		],
		EnvironmentVariables: isolatedEnv(paths, port),
		RunAtLoad: true,
		AbandonProcessGroup: true,
		StandardOutPath: join(paths.root, "operator.stdout.log"),
		StandardErrorPath: join(paths.root, "operator.stderr.log"),
	}));
	command(["plutil", "-convert", "xml1", "-o", plist, plistJson]);
	const cancellation = new AbortController();
	const receiptEvent = waitForPath(receipt, "replacement operator spawn receipt", cancellation.signal);
	const observedReceipt = Promise.allSettled([receiptEvent]);
	try {
		registerJob(paths.marker, label);
		command(["launchctl", "bootstrap", `gui/${uid()}`, plist]);
		await receiptEvent;
	} finally {
		cancellation.abort();
		await observedReceipt;
	}
	const initialJobOutput = jobOutput(label);
	if (
		initialJobOutput === null ||
		!initialJobOutput.includes(paths.root) ||
		!initialJobOutput.toLowerCase().includes("abandon process group")
	) {
		throw new ActualFixtureError(
			`effective operator lacks AbandonProcessGroup:\n${initialJobOutput ?? "absent"}`,
		);
	}
	const parsed: unknown = JSON.parse(readFileSync(receipt, "utf8"));
	if (
		typeof parsed !== "object" ||
		parsed === null ||
		!("operatorPid" in parsed) ||
		!("bridgePid" in parsed) ||
		typeof parsed.operatorPid !== "number" ||
		typeof parsed.bridgePid !== "number"
	) {
		throw new ActualFixtureError("invalid operator receipt");
	}
	return {
		label,
		operator: processIdentity(parsed.operatorPid, paths.marker),
		bridge: processIdentity(parsed.bridgePid, paths.marker),
		bridgeStdout,
		bridgeStderr,
		release,
		initialJobOutput,
	};
}

export function releaseOperator(operator: ReplacementOperator): void {
	writeFileSync(operator.release, "release\n", { flag: "wx", mode: 0o600 });
}

export function continueReplacementStart(
	operator: ReplacementOperator,
	marker: string,
): void {
	const stopped = processIdentity(operator.bridge.pid, marker);
	if (!stopped.state.includes("T")) {
		throw new ActualFixtureError("replacement start latch is not stopped");
	}
	signalOwned(stopped, marker, "SIGCONT");
}

export function completedOperatorOutput(operator: ReplacementOperator): string {
	const output = jobOutput(operator.label);
	if (
		output === null ||
		!output.includes("state = not running") ||
		!output.includes("last exit code = 0")
	) {
		throw new ActualFixtureError(`operator did not complete normally:\n${output ?? "absent"}`);
	}
	return output;
}

export function removeCompletedOperator(operator: ReplacementOperator): void {
	const output = completedOperatorOutput(operator);
	if (!output.includes(operator.label)) {
		throw new ActualFixtureError("refusing to remove non-owned operator");
	}
	command(["launchctl", "bootout", `gui/${uid()}/${operator.label}`]);
	if (jobOutput(operator.label) !== null) {
		throw new ActualFixtureError("completed operator job remained after bootout");
	}
}

export function removeOperatorIfPresent(label: string, marker: string): void {
	const output = jobOutput(label);
	if (output === null) return;
	if (!output.includes(label) || !output.includes(marker)) {
		throw new ActualFixtureError("refusing to remove non-owned operator job");
	}
	command(["launchctl", "bootout", `gui/${uid()}/${label}`]);
}
