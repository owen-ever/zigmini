import { afterAll, test } from "bun:test";
import { existsSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { ENGINE_GUARDS, GUARD_TEMPS, GUARDS, load } from "./agent-isolation-t14.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);
const trash = (dir: string) => renameSync(dir, join(homedir(), ".Trash", `${basename(dir)}-${crypto.randomUUID()}`));
afterAll(() => {
	for (const dir of GUARD_TEMPS.splice(0)) if (existsSync(dir)) trash(dir);
});
for (const guard of [...GUARDS, ...ENGINE_GUARDS]) test(guard.name, () => guard.run(modules), 30_000);
