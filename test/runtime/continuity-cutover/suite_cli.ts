import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { CaseName, CliOptions } from "./suite_types.ts";
const CASE_NAMES = ["retirement", "eaddrinuse", "replacement"] as const;
const REPO_ROOT = resolve(import.meta.dir, "../../..");

export class SuiteUsageError extends Error {
	override readonly name = "SuiteUsageError";
}

export const HELP = `Usage:
  bun test/runtime/continuity-cutover/run.ts [options]

Options:
  --config PATH   Fixture manifest (default: test/runtime/continuity-cutover/fixture.json)
  --output PATH   New report directory (default: .omo/evidence/continuity-suite-runs/<unique>)
  --case NAME     all, retirement, eaddrinuse, or replacement (default: all)
  --help          Show this help
`;

function parseCase(value: string): readonly CaseName[] {
	if (value === "all") return CASE_NAMES;
	if (value === "retirement" || value === "eaddrinuse" || value === "replacement") {
		return [value];
	}
	throw new SuiteUsageError(`invalid --case value: ${value}`);
}

function optionValue(argv: readonly string[], index: number, option: string): string {
	const value = argv[index + 1];
	if (value === undefined || value.startsWith("--")) {
		throw new SuiteUsageError(`${option} requires a value`);
	}
	return value;
}

export function parseArguments(
	argv: readonly string[],
	workingDirectory = process.cwd(),
): CliOptions {
	let configPath = fileURLToPath(new URL("./fixture.json", import.meta.url));
	let outputPath: string | undefined;
	let selectedCases: readonly CaseName[] = CASE_NAMES;
	let help = false;
	const seen = new Set<string>();

	for (let index = 0; index < argv.length; index += 1) {
		const option = argv[index];
		if (option === undefined) continue;
		if (option === "--help") {
			help = true;
			continue;
		}
		if (option !== "--config" && option !== "--output" && option !== "--case") {
			throw new SuiteUsageError(`unknown argument: ${option}`);
		}
		if (seen.has(option)) throw new SuiteUsageError(`duplicate option: ${option}`);
		seen.add(option);
		const value = optionValue(argv, index, option);
		index += 1;
		switch (option) {
			case "--config":
				configPath = resolve(workingDirectory, value);
				break;
			case "--output":
				outputPath = resolve(workingDirectory, value);
				break;
			case "--case":
				selectedCases = parseCase(value);
				break;
			default:
				throw new SuiteUsageError(`unsupported option: ${option}`);
		}
	}

	const uniqueRun = `${new Date().toISOString().replaceAll(":", "-")}-${randomUUID()}`;
	return {
		configPath,
		outputPath: outputPath ?? join(
			REPO_ROOT,
			".omo",
			"evidence",
			"continuity-suite-runs",
			uniqueRun,
		),
		selectedCases,
		help,
	};
}

export function createOutputDirectory(outputPath: string): void {
	if (existsSync(outputPath)) {
		throw new SuiteUsageError(`output path already exists: ${outputPath}`);
	}
	mkdirSync(dirname(outputPath), { recursive: true, mode: 0o700 });
	mkdirSync(outputPath, { mode: 0o700 });
}
