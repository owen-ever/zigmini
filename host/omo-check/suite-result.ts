/**
 * Turns one `bun test` run of check.ts into its check result (bug 58).
 * A failing suite keeps the tail of its full output (stdout + stderr) for the check log and the check JSON;
 * a passing suite stays a one-line summary. No imports, so the mutation run can load a mutated copy alone.
 */

/** Upper bound of the kept output of one failing suite, in UTF-8 bytes. */
export const SUITE_OUTPUT_MAX_BYTES = 64 * 1024;

export interface SuiteResult {
	name: string;
	pass: number;
	fail: number;
	failures: string[];
	/** Only on a failing suite: the last `SUITE_OUTPUT_MAX_BYTES` bytes of the test output. */
	output?: string;
	/** Only on a failing suite: the byte size of the whole output before the cap. */
	outputBytes?: number;
}

export function tailBytes(text: string, max = SUITE_OUTPUT_MAX_BYTES): string {
	const bytes = Buffer.from(text, "utf8");
	if (bytes.length <= max) return text;
	return bytes.subarray(bytes.length - max).toString("utf8").replace(/^\uFFFD+/, "");
}

export function suiteResult(name: string, code: number, out: string, max = SUITE_OUTPUT_MAX_BYTES): SuiteResult {
	const count = (label: string) => Number(new RegExp(`^\\s*(\\d+) ${label}$`, "m").exec(out)?.[1] ?? 0);
	const failures = [...new Set(out.split("\n").filter((l) => l.startsWith("(fail)")).map((l) => l.replace(/\s*\[[\d.]+m?s\]$/, "")))];
	const fail = count("fail") || (code !== 0 && failures.length === 0 ? 1 : failures.length);
	if (code !== 0 && failures.length === 0) failures.push(out.trim().split("\n").slice(-5).join(" / "));
	const result: SuiteResult = { name, pass: count("pass"), fail, failures };
	if (code !== 0 || fail > 0) {
		result.output = tailBytes(out, max);
		result.outputBytes = Buffer.byteLength(out, "utf8");
	}
	return result;
}

export function resultLines(results: readonly SuiteResult[]): string[] {
	return results.flatMap((r) => {
		const summary = `  ${r.name}: 통과 ${r.pass}, 실패 ${r.fail}${r.failures.length ? ` — ${r.failures.join(" | ")}` : ""}`;
		if (r.output === undefined) return [summary];
		const kept = Buffer.byteLength(r.output, "utf8");
		const size = kept < (r.outputBytes ?? kept) ? `마지막 ${kept}바이트 / 전체 ${r.outputBytes}바이트` : `전체 ${kept}바이트`;
		return [summary, `  ${r.name} 실패 출력 (${size}):\n${r.output.trimEnd()}\n  ${r.name} 실패 출력 끝`];
	});
}
