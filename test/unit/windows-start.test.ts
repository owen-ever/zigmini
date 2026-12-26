import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./windows-start.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);

const onMac = process.platform === "win32" ? test.skip : test;
/** These also check the Mac side, which needs a Mac's own links, file modes or path separators, so they run on a Mac only. */
const MAC_HOST = new Set([
	"agent-files-on-a-mac-still-open-their-root",
	"snapshot-leaves-out-node-modules-with-either-path-rule",
]);
for (const guard of GUARDS) (MAC_HOST.has(guard.name) ? onMac : test)(`windows start: ${guard.name}`, () => guard.run(modules), 60_000);
