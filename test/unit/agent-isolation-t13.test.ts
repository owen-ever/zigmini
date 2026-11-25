import { afterAll, test } from "bun:test";
import { existsSync, mkdtempSync, realpathSync, renameSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { buildEngineClone } from "../fixtures/agent-tool-engine.ts";
import { disposeSetups } from "./agent-tool-adapters.guards.ts";
import { ENGINE_GUARDS, GUARD_TEMPS, GUARDS, load } from "./agent-isolation-t13.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);
const trash = (dir: string) => renameSync(dir, join(homedir(), ".Trash", `${basename(dir)}-${crypto.randomUUID()}`));
afterAll(() => {
	disposeSetups();
	for (const dir of GUARD_TEMPS.splice(0)) if (existsSync(dir)) trash(dir);
});
for (const guard of [...GUARDS, ...ENGINE_GUARDS]) test(guard.name, () => guard.run(modules), 30_000);

test("the candidate manifest's t13 hashes match the patched engine the shared contract fixture builds", () => {
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t13-clone-")));
	try { buildEngineClone(temp); } finally { trash(temp); }
}, 60_000);
