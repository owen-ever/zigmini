import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SerializedError, SuiteReport } from "./suite_types.ts";

export function serializeError(error: unknown): SerializedError {
	if (error instanceof Error) {
		return {
			name: error.name,
			message: error.message,
			...(error.stack === undefined ? {} : { stack: error.stack }),
		};
	}
	return { name: "NonError", message: String(error) };
}

export function writeReports(report: SuiteReport): void {
	writeFileSync(
		join(report.outputPath, "report.json"),
		`${JSON.stringify(report, null, 2)}\n`,
		{ flag: "wx", mode: 0o600 },
	);
	const lines = [
		"# Continuity cutover suite",
		"",
		`- Status: ${report.status}`,
		`- Cases: ${report.selectedCases.join(", ")}`,
		`- Completed: ${report.cases.map((entry) => `${entry.case}=${entry.status}`).join(", ") || "none"}`,
		`- Interrupted by: ${report.interruptedBy ?? "no"}`,
		`- Cleanup errors: ${report.cleanupErrors.length}`,
		`- Report: ${join(report.outputPath, "report.json")}`,
		"",
	];
	writeFileSync(
		join(report.outputPath, "summary.md"),
		lines.join("\n"),
		{ flag: "wx", mode: 0o600 },
	);
}
