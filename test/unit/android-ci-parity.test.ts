import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Bug 68: the local Android check required before a dev merge (`./android/build.sh test`) must run the same Gradle
// tasks as the CI `android` job, so a dev merge cannot skip tests that CI runs.

const ROOT = join(import.meta.dir, "../..");
const tasks = (line: string) => line.split(/\s+/).filter((word) => word.startsWith(":"));

function ciAndroidTasks(): string[] {
	const lines = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8").split("\n");
	const start = lines.indexOf("  android:");
	if (start < 0) throw new Error("ci_android_job_missing");
	const end = lines.findIndex((line, i) => i > start && /^ {2}\S/.test(line));
	return lines.slice(start, end < 0 ? undefined : end).filter((line) => /^\s*- run: gradle /.test(line)).flatMap(tasks);
}

function buildShTestTasks(): string[] {
	const lines = readFileSync(join(ROOT, "android/build.sh"), "utf8").split("\n");
	const start = lines.indexOf("test)");
	if (start < 0) throw new Error("build_sh_test_case_missing");
	const end = lines.findIndex((line, i) => i > start && line.trim() === ";;");
	return lines.slice(start, end).filter((line) => /^\s*run gradle /.test(line)).flatMap(tasks);
}

test("bug 68: ./android/build.sh test runs exactly the Gradle tasks of the CI android job", () => {
	const ci = ciAndroidTasks();
	expect(ci).toContain(":app:testDebugUnitTest");
	expect(buildShTestTasks()).toEqual(ci);
});
