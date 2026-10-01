import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	createOutputDirectory,
	parseArguments,
	SuiteUsageError,
} from "./suite_cli.ts";
import { removeRegisteredJobs } from "./suite_cleanup.ts";
import { runCli } from "./run.ts";

type CommandOptions = {
	readonly check?: boolean;
	readonly env?: Readonly<Record<string, string>>;
};

test("parses an explicit case and resolves caller-owned paths", () => {
	// Given
	const workingDirectory = "/tmp/continuity-suite-parser";

	// When
	const options = parseArguments([
		"--config",
		"fixture.json",
		"--output",
		"evidence",
		"--case",
		"eaddrinuse",
	], workingDirectory);

	// Then
	expect(options).toMatchObject({
		configPath: join(workingDirectory, "fixture.json"),
		outputPath: join(workingDirectory, "evidence"),
		selectedCases: ["eaddrinuse"],
		help: false,
	});
});

test("refuses to reuse an existing report directory", () => {
	// Given
	const root = mkdtempSync(join(tmpdir(), "continuity-suite-output-"));
	const output = join(root, "run");
	try {
		createOutputDirectory(output);

		// When
		const recreate = (): void => createOutputDirectory(output);

		// Then
		expect(recreate).toThrow(SuiteUsageError);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("removes only an exact registered fixture job", () => {
	// Given
	const marker = "/tmp/continuity-owned-marker";
	const label = "com.zigmini.continuity-fixture-actual-retirement-a1b2c3d4";
	const active = new Set([label]);
	const calls: string[][] = [];
	const command = (
		argv: readonly string[],
		_options: CommandOptions = {},
	): { readonly code: number; readonly stdout: string; readonly stderr: string } => {
		calls.push([...argv]);
		if (argv[1] === "print") {
			return active.has(label)
				? { code: 0, stdout: `label = ${label}\nmarker = ${marker}\n`, stderr: "" }
				: { code: 113, stdout: "", stderr: `Could not find service "${label}"` };
		}
		if (argv[1] === "remove" && argv[2] === label) {
			active.delete(label);
			return { code: 0, stdout: "", stderr: "" };
		}
		return { code: 1, stdout: "", stderr: "unexpected command" };
	};

	// When
	removeRegisteredJobs({ root: marker, marker, labels: [label] }, command);

	// Then
	expect(active.size).toBe(0);
	expect(calls).toEqual([
		["launchctl", "print", `gui/${process.getuid?.()}/${label}`],
		["launchctl", "remove", label],
	]);
});

test("refuses a registered label outside the fixture namespace", () => {
	// Given
	const marker = "/tmp/continuity-owned-marker";
	const label = "com.zigmini.production";
	const command = (
		argv: readonly string[],
		_options: CommandOptions = {},
	): { readonly code: number; readonly stdout: string; readonly stderr: string } => ({
		code: argv[1] === "print" ? 0 : 1,
		stdout: `label = ${label}\nmarker = ${marker}\n`,
		stderr: "",
	});

	// When
	const remove = (): void =>
		removeRegisteredJobs({ root: marker, marker, labels: [label] }, command);

	// Then
	expect(remove).toThrow(SuiteUsageError);
});

test("does not interpret a failed launchd inspection as an absent service", () => {
	const marker = "/tmp/continuity-owned-marker";
	const label = "com.zigmini.continuity-fixture-inspection";
	const command = () => ({ code: 1, stdout: "", stderr: "permission denied" });
	expect(() => removeRegisteredJobs({ root: marker, marker, labels: [label] }, command))
		.toThrow(SuiteUsageError);
});

test("rejects a non-macOS platform before creating output", async () => {
	// Given
	const root = mkdtempSync(join(tmpdir(), "continuity-suite-platform-"));
	const output = join(root, "must-not-exist");
	try {
		// When
		const code = await runCli(["--output", output], "linux");

		// Then
		expect(code).toBe(2);
		expect(existsSync(output)).toBe(false);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
