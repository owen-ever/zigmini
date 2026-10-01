import { randomUUID } from "node:crypto";
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { startLogWatcher, type LogWatcher } from "./actual_events.ts";
import { ACTUAL, FIXTURE_PATH } from "./actual_pins.ts";
import { registerFixture, registerJob } from "./fixture_registry.ts";
import {
	ActualFixtureError,
	command,
	processIdentity,
	type ProcessIdentity,
} from "./actual_process.ts";

export type ActualPaths = {
	readonly root: string;
	readonly marker: string;
	readonly label: string;
	readonly home: string;
	readonly zgwHome: string;
	readonly agentDir: string;
	readonly sessionDir: string;
	readonly workDir: string;
	readonly memoryDir: string;
	readonly socketPath: string;
	readonly tokenFile: string;
	readonly stdoutLog: string;
	readonly stderrLog: string;
};

export type LegacyJob = {
	readonly paths: ActualPaths;
	readonly bridge: ProcessIdentity;
	readonly port: number;
};

export type LaunchedLegacy = LegacyJob & {
	readonly outcome: LogWatcher;
};

export function createActualPaths(scenario: string): ActualPaths {
	const token = randomUUID().replaceAll("-", "");
	// Darwin Unix-domain socket names are limited to 104 bytes.
	const root = mkdtempSync(join(realpathSync("/tmp"), `zgw-actual-launchd-${scenario}-`));
	registerFixture(root, root);
	const home = join(root, "home");
	const zgwHome = join(root, "zgw");
	const agentDir = join(root, "agent");
	const sessionDir = join(root, "sessions");
	const workDir = join(root, "work");
	const memoryDir = join(root, "memory");
	for (const path of [
		home,
		zgwHome,
		agentDir,
		sessionDir,
		workDir,
		memoryDir,
		join(root, "tmp"),
		join(root, "run"),
	]) mkdirSync(path, { recursive: true, mode: 0o700 });
	return {
		root,
		marker: root,
		label: `com.zigmini.continuity-fixture-actual-${scenario}-${token.slice(0, 8)}`,
		home,
		zgwHome,
		agentDir,
		sessionDir,
		workDir,
		memoryDir,
		socketPath: join(root, "run", "omo-rpc.sock"),
		tokenFile: join(root, "token"),
		stdoutLog: join(root, "bridge.stdout.log"),
		stderrLog: join(root, "bridge.stderr.log"),
	};
}

export function reservePort(): number {
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: () => new Response("reserved"),
	});
	const port = server.port;
	server.stop(true);
	if (port === undefined) throw new ActualFixtureError("Bun did not reserve a port");
	return port;
}

export function isolatedEnv(paths: ActualPaths, port: number): Readonly<Record<string, string>> {
	return {
		HOME: paths.home,
		ZGW_HOME: paths.zgwHome,
		ZGW_OMO_AGENT_DIR: paths.agentDir,
		ZGW_OMO_SESSION_DIR: paths.sessionDir,
		ZGW_OMO_SOCKET: paths.socketPath,
		ZGW_OMO_TOKEN_FILE: paths.tokenFile,
		ZGW_OMO_PORT: String(port),
		ZGW_OMO_BIN: ACTUAL.omo,
		OMO_RUNTIME: ACTUAL.nativeRuntime,
		OMO_MEMORY_HOME: paths.memoryDir,
		TMPDIR: join(paths.root, "tmp"),
		XDG_CONFIG_HOME: join(paths.root, "config"),
		PATH: FIXTURE_PATH,
		NO_COLOR: "1",
		ZGW_ACTUAL_FIXTURE_ROOT: paths.root,
	};
}

function launchctlPrint(paths: ActualPaths): string | null {
	const result = command(
		["launchctl", "print", `gui/${process.getuid?.() ?? 501}/${paths.label}`],
		{ check: false },
	);
	return result.code === 0 ? result.stdout : null;
}

export function ownedJobOutput(paths: ActualPaths): string | null {
	const output = launchctlPrint(paths);
	if (output === null) return null;
	if (!output.includes(paths.label) || !output.includes(paths.root)) {
		throw new ActualFixtureError(`launchd ownership mismatch for ${paths.label}`);
	}
	return output;
}

export function removeOwnedJob(paths: ActualPaths): void {
	if (ownedJobOutput(paths) === null) return;
	command(["launchctl", "remove", paths.label]);
}

export async function submitLegacy(
	paths: ActualPaths,
	port: number,
	outcomePattern: string,
): Promise<LaunchedLegacy> {
	writeFileSync(paths.stdoutLog, "");
	writeFileSync(paths.stderrLog, "");
	const logs = [paths.stdoutLog, paths.stderrLog] as const;
	const execEvent = await startLogWatcher(
		logs,
		"omo bridge: using ",
		"legacy bridge exec",
	);
	const outcome = await startLogWatcher(
		logs,
		outcomePattern,
		"legacy bridge outcome",
	);
	const env = isolatedEnv(paths, port);
	const assignments = Object.entries(env).map(([key, value]) => `${key}=${value}`);
	registerJob(paths.marker, paths.label);
	command([
		"launchctl",
		"submit",
		"-l",
		paths.label,
		"-o",
		paths.stdoutLog,
		"-e",
		paths.stderrLog,
		"--",
		"/usr/bin/env",
		"-i",
		...assignments,
		ACTUAL.bun,
		ACTUAL.legacyBridge,
		`--fixture-root=${paths.root}`,
	]);
	const output = ownedJobOutput(paths);
	if (
		output === null ||
		!output.includes("type = Submitted") ||
		!output.includes("properties = keepalive")
	) {
		throw new ActualFixtureError(`job is not Submitted KeepAlive:\n${output ?? "absent"}`);
	}
	const match = /^\s*pid = (\d+)$/m.exec(output);
	if (!match?.[1]) throw new ActualFixtureError(`launchd PID absent:\n${output}`);
	try {
		await execEvent.expectMatched();
	} catch (error) {
		const logs = `${readFileSync(paths.stdoutLog, "utf8")}\n${readFileSync(paths.stderrLog, "utf8")}`;
		throw new ActualFixtureError(
			`legacy bridge did not exec:\n${logs}\nlaunchd:\n${ownedJobOutput(paths) ?? "absent"}`,
			{ cause: error },
		);
	}
	return {
		paths,
		bridge: processIdentity(Number(match[1]), paths.marker),
		port,
		outcome,
	};
}

export function prepareReplacement(paths: ActualPaths): string {
	const directory = join(paths.root, "replacement");
	mkdirSync(directory, { mode: 0o700 });
	copyFileSync(ACTUAL.approvedBundle, join(directory, "bridge.build.js"));
	copyFileSync(ACTUAL.replacementModelControl, join(directory, "model-control.ts"));
	copyFileSync(ACTUAL.replacementContinuityControl, join(directory, "continuity-control.ts"));
	return join(directory, "bridge.build.js");
}

export function cleanupJobReceipt(paths: ActualPaths): {
	readonly jobAbsent: boolean;
	readonly rootExists: boolean;
} {
	return {
		jobAbsent: ownedJobOutput(paths) === null,
		rootExists: existsSync(paths.root),
	};
}
