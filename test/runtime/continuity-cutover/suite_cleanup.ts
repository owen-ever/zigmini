import { cpSync, existsSync, lstatSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { SuiteUsageError } from "./suite_cli.ts";
import { serializeError } from "./suite_report.ts";
import type { CaseName, CleanupAudit, CleanupResult, RegisteredFixture, RuntimeModules, SerializedError } from "./suite_types.ts";
const FIXTURE_LABEL_PREFIX = "com.zigmini.continuity-fixture-";

function launchdJobOutput(
	label: string,
	command: RuntimeModules["command"],
): string | null {
	const uid = process.getuid?.();
	if (uid === undefined) throw new SuiteUsageError("launchd audit requires a POSIX user domain");
	const result = command(
		["launchctl", "print", `gui/${uid}/${label}`],
		{ check: false },
	);
	if (result.code === 0) return result.stdout;
	if (result.code === 113 && result.stderr.includes(`Could not find service "${label}"`)) return null;
	throw new SuiteUsageError(`launchd inspection failed for ${label}: ${result.stderr}`);
}

export function removeRegisteredJobs(
	registration: RegisteredFixture,
	command: RuntimeModules["command"],
): void {
	for (const label of registration.labels) {
		const output = launchdJobOutput(label, command);
		if (output === null) continue;
		if (
			!label.startsWith(FIXTURE_LABEL_PREFIX) ||
			!output.includes(label) ||
			!output.includes(registration.marker)
		) {
			throw new SuiteUsageError(`refusing to remove unproved launchd job: ${label}`);
		}
		command(["launchctl", "remove", label]);
	}
}

async function auditRegistration(
	registration: RegisteredFixture,
	index: number,
	caseName: CaseName,
	outputPath: string,
	runtime: RuntimeModules,
): Promise<CleanupAudit> {
	const errors: SerializedError[] = [];
	let diagnosticPath: string | undefined;
	let cleanup: CleanupResult | undefined;
	const rootRemained = existsSync(registration.root);

	if (rootRemained) {
		let diagnosticsPreserved = false;
		const skippedDiagnosticEntries: string[] = [];
		diagnosticPath = join(
			outputPath,
			"diagnostics",
			`${caseName}-${index + 1}`,
		);
		try {
			mkdirSync(dirname(diagnosticPath), { recursive: true, mode: 0o700 });
			cpSync(registration.root, diagnosticPath, {
				recursive: true,
				errorOnExist: true,
				force: false,
				preserveTimestamps: true,
				filter: (source) => {
					const entry = lstatSync(source);
					const copyable = entry.isDirectory() || entry.isFile() || entry.isSymbolicLink();
					if (!copyable) {
						skippedDiagnosticEntries.push(relative(registration.root, source));
					}
					return copyable;
				},
			});
			if (skippedDiagnosticEntries.length > 0) {
				writeFileSync(
					join(diagnosticPath, "_skipped-special-files.json"),
					`${JSON.stringify(skippedDiagnosticEntries, null, 2)}\n`,
					{ flag: "wx", mode: 0o600 },
				);
			}
			diagnosticsPreserved = true;
		} catch (error) {
			errors.push(serializeError(error));
		}
		errors.push(serializeError(
			new SuiteUsageError(`registered runtime remained after ${caseName}: ${registration.root}`),
		));
		try {
			cleanup = await runtime.cleanupOwned(
				registration.marker,
				registration.root,
				() => removeRegisteredJobs(registration, runtime.command),
				!diagnosticsPreserved,
			);
		} catch (error) {
			errors.push(serializeError(error));
		}
	} else {
		for (const label of registration.labels) {
			try {
				if (launchdJobOutput(label, runtime.command) !== null) {
					errors.push(serializeError(
						new SuiteUsageError(
							`registered launchd job remained after runtime removal: ${label}`,
						),
					));
				}
			} catch (error) {
				errors.push(serializeError(error));
			}
		}
		try {
			removeRegisteredJobs(registration, runtime.command);
		} catch (error) {
			errors.push(serializeError(error));
		}
	}

	for (const label of registration.labels) {
		try {
			if (launchdJobOutput(label, runtime.command) !== null) {
				errors.push(serializeError(
					new SuiteUsageError(`registered launchd job is still present: ${label}`),
				));
			}
		} catch (error) {
			errors.push(serializeError(error));
		}
	}
	if (existsSync(registration.root)) {
		errors.push(serializeError(
			new SuiteUsageError(`registered runtime is still present: ${registration.root}`),
		));
	}
	try {
		if (runtime.ownedProcesses(registration.marker).length > 0) {
			errors.push(serializeError(new SuiteUsageError(
				`registered fixture processes remain: ${registration.marker}`,
			)));
		}
	} catch (error) {
		errors.push(serializeError(error));
	}

	return {
		root: registration.root,
		marker: registration.marker,
		labels: registration.labels,
		...(diagnosticPath === undefined ? {} : { diagnosticPath }),
		...(cleanup === undefined ? {} : { cleanup }),
		errors,
	};
}

export async function auditRegistrations(
	registrations: readonly RegisteredFixture[],
	caseName: CaseName,
	outputPath: string,
	runtime: RuntimeModules,
): Promise<readonly CleanupAudit[]> {
	const audits: CleanupAudit[] = [];
	for (let index = 0; index < registrations.length; index += 1) {
		const registration = registrations[index];
		if (registration === undefined) continue;
		audits.push(await auditRegistration(
			registration,
			index,
			caseName,
			outputPath,
			runtime,
		));
	}
	return audits;
}

export function cleanupErrors(audits: readonly CleanupAudit[]): readonly SerializedError[] {
	return audits.flatMap((audit) => audit.errors);
}
