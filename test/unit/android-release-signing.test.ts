import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GUARDS, REPO_FILES } from "./android-release-signing.guards.ts";

for (const guard of GUARDS) test(`release signing: ${guard.name}`, () => guard.run(REPO_FILES), 30_000);

const ROOT = join(import.meta.dir, "../..");

test("release signing: the CI android job still builds debug only", () => {
	const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
	expect(ci).not.toContain("assembleRelease");
	expect(ci).not.toContain("ZIGMINI_ANDROID_KEYSTORE");
});

test("release signing: build.sh usage lists release and dist/ stays untracked", () => {
	const script = readFileSync(join(ROOT, "android/build.sh"), "utf8");
	expect(script).toContain("[apk|test|release|test-live");
	expect(readFileSync(join(ROOT, ".gitignore"), "utf8")).toContain("android/dist/");
});
