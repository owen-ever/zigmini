// Runs scripts/release-pack.ts of a disposable clone with only the APK build replaced by a copy of an already built APK.
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

const [root, apk] = process.argv.slice(2) as [string, string];
const { releaseDeps, releasePack } = await import(join(root, "scripts/release-pack.ts")) as typeof import("../../../../../scripts/release-pack.ts");
const built = join(root, "android/dist/zigmini.apk");
process.exit(releasePack({
	...releaseDeps(root),
	buildApk: () => {
		mkdirSync(dirname(built), { recursive: true });
		copyFileSync(apk, built);
		return 0;
	},
}));
