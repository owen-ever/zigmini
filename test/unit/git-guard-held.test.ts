import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./git-guard-held.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);
/** These break a write with a folder's mode, which Windows does not have. */
const MAC_HOST = new Set([
	"an approval that moves to main's next session is never in two sessions, also when the move breaks in the middle",
	"an approval whose write breaks after its record is lost, never given twice",
]);
const onMac = process.platform === "win32" ? test.skip : test;
// Most guards run the real `zigmini scan` child several times.
for (const guard of GUARDS) (MAC_HOST.has(guard.name) ? onMac : test)(`improvement 822 guard (unmutated): ${guard.name}`, () => guard.run(modules), 30_000);
