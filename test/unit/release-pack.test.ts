import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as releasePack from "../../scripts/release-pack.ts";
import { GUARDS, ROOT } from "./release-pack.guards.ts";

for (const guard of GUARDS) {
	test(`guard (unmutated): ${guard.name}`, async () => {
		await guard.run(releasePack);
	}, 60_000);
}

test("the CLI takes no arguments and exits 2 with the usage on stderr", () => {
	const run = Bun.spawnSync(["bun", join(ROOT, "scripts/release-pack.ts"), "--publish"], { stdout: "pipe", stderr: "pipe" });
	expect(run.exitCode).toBe(2);
	expect(run.stdout.toString()).toBe("");
	expect(run.stderr.toString()).toContain("사용법: bun scripts/release-pack.ts");
});

test("the release APK and its manifest stay out of git while the files allow list still ships assets/", () => {
	const ignore = readFileSync(join(ROOT, ".gitignore"), "utf8").split("\n");
	expect(ignore).toContain("assets/android/");
	const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { files: string[]; scripts: Record<string, string> };
	expect(pkg.files).toContain("assets/");
	expect(Object.values(pkg.scripts).some((script) => script.includes("publish"))).toBe(false);
});

test("the package version and the Android versionName agree, as release-pack requires", () => {
	const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string };
	expect(releasePack.gradleVersion(readFileSync(join(ROOT, releasePack.GRADLE_FILE), "utf8"))?.versionName).toBe(pkg.version);
});
