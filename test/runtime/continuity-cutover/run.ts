import { existsSync } from "node:fs";
import { parseArguments, createOutputDirectory, HELP } from "./suite_cli.ts";
import { auditRegistrations, cleanupErrors } from "./suite_cleanup.ts";
import { serializeError, writeReports } from "./suite_report.ts";
import type { CaseReport, CleanupAudit, CliOptions, RuntimeModules, SerializedError, SuiteReport } from "./suite_types.ts";

async function loadRuntimeModules(): Promise<RuntimeModules> {
	const [
		pins,
		registry,
		cleanup,
		processes,
		retirement,
		failure,
		replacement,
	] = await Promise.all([
		import("./actual_pins.ts"),
		import("./fixture_registry.ts"),
		import("./actual_cleanup.ts"),
		import("./actual_process.ts"),
		import("./actual_retirement.ts"),
		import("./actual_failure.ts"),
		import("./actual_replacement.ts"),
	]);
	return {
		actual: pins.ACTUAL,
		fixturePath: pins.FIXTURE_PATH,
		registeredFixtures: registry.registeredFixtures,
		cleanupOwned: cleanup.cleanupOwned,
		ownedProcesses: processes.ownedProcesses,
		command: processes.command,
		cases: {
			retirement: retirement.runRetirement,
			eaddrinuse: failure.runEaddrinuse,
			replacement: replacement.runReplacement,
		},
	};
}

export async function runCli(
	argv: readonly string[],
	platform = process.platform,
): Promise<number> {
	let options: CliOptions;
	try {
		options = parseArguments(argv);
	} catch (error) {
		console.error(serializeError(error).message);
		console.error(HELP);
		return 2;
	}
	if (options.help) {
		console.log(HELP);
		return 0;
	}
	if (platform !== "darwin") {
		console.error("continuity cutover suite requires macOS GUI launchd");
		return 2;
	}
	if (!existsSync(options.configPath)) {
		console.error(`fixture config does not exist: ${options.configPath}`);
		return 2;
	}

	try {
		createOutputDirectory(options.outputPath);
	} catch (error) {
		console.error(serializeError(error).message);
		return 2;
	}
	process.env.ZGW_CUTOVER_TEST_CONFIG = options.configPath;
	process.env.ZGW_CUTOVER_TEST_OUTPUT = options.outputPath;

	const startedAt = new Date().toISOString();
	const reports: CaseReport[] = [];
	const allCleanupErrors: SerializedError[] = [];
	let interruptedBy: NodeJS.Signals | null = null;
	let setupError: SerializedError | undefined;
	let runtime: RuntimeModules | undefined;
	let auditedRegistrations = 0;
	let finalCleanupAudit: readonly CleanupAudit[] = [];
	const requestStop = (signal: NodeJS.Signals): void => {
		interruptedBy ??= signal;
	};
	const onSigint = (): void => requestStop("SIGINT");
	const onSigterm = (): void => requestStop("SIGTERM");
	process.on("SIGINT", onSigint);
	process.on("SIGTERM", onSigterm);

	try {
		runtime = await loadRuntimeModules();
		for (const caseName of options.selectedCases) {
			if (interruptedBy !== null) break;
			const caseStartedAt = new Date().toISOString();
			let outcome: Readonly<Record<string, unknown>> | undefined;
			let caseError: SerializedError | undefined;
			try {
				outcome = await runtime.cases[caseName]();
			} catch (error) {
				caseError = serializeError(error);
			}
			const registrations = runtime.registeredFixtures();
			const currentRegistrations = registrations.slice(auditedRegistrations);
			auditedRegistrations = registrations.length;
			const audits = await auditRegistrations(
				currentRegistrations,
				caseName,
				options.outputPath,
				runtime,
			);
			const auditErrors = cleanupErrors(audits);
			allCleanupErrors.push(...auditErrors);
			if (caseError === undefined && auditErrors.length > 0) {
				caseError = auditErrors[0];
			}
			reports.push({
				case: caseName,
				startedAt: caseStartedAt,
				endedAt: new Date().toISOString(),
				status: caseError === undefined ? "passed" : "failed",
				...(outcome === undefined ? {} : { outcome }),
				...(caseError === undefined ? {} : { error: caseError }),
				cleanupAudit: audits,
			});
			if (caseError !== undefined || interruptedBy !== null) break;
		}
	} catch (error) {
		setupError = serializeError(error);
	} finally {
		if (runtime !== undefined) {
			const remaining = runtime.registeredFixtures().slice(auditedRegistrations);
			const fallbackCase = options.selectedCases[reports.length] ?? options.selectedCases.at(-1);
			if (fallbackCase !== undefined && remaining.length > 0) {
				finalCleanupAudit = await auditRegistrations(
					remaining,
					fallbackCase,
					options.outputPath,
					runtime,
				);
				allCleanupErrors.push(...cleanupErrors(finalCleanupAudit));
			}
		}
	}

	const failed = setupError !== undefined ||
		reports.some((report) => report.status === "failed") ||
		allCleanupErrors.length > 0;
	const status = interruptedBy !== null
		? "interrupted"
		: failed
			? "failed"
			: "passed";
	const report: SuiteReport = {
		startedAt,
		endedAt: new Date().toISOString(),
		status,
		interruptedBy,
		configPath: options.configPath,
		outputPath: options.outputPath,
		selectedCases: options.selectedCases,
		provenance: {
			actual: runtime?.actual ?? {},
			fixturePath: runtime?.fixturePath ?? "",
		},
		cases: reports,
		finalCleanupAudit,
		...(setupError === undefined ? {} : { setupError }),
		cleanupErrors: allCleanupErrors,
	};
	try {
		writeReports(report);
	} finally {
		process.off("SIGINT", onSigint);
		process.off("SIGTERM", onSigterm);
	}
	console.log(`continuity suite ${status}: ${options.outputPath}`);
	return status === "passed" ? 0 : 1;
}

if (import.meta.main) {
	process.exitCode = await runCli(Bun.argv.slice(2));
}
