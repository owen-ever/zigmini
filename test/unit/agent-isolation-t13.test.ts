import { afterAll, test } from "bun:test";
import { existsSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildEngineClone } from "../fixtures/agent-tool-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { disposeSetups } from "./agent-tool-adapters.guards.ts";
import { ENGINE_GUARDS, GUARD_TEMPS, GUARDS, load } from "./agent-isolation-t13.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);
afterAll(() => {
	disposeSetups();
	for (const dir of GUARD_TEMPS.splice(0)) if (existsSync(dir)) removeOwnedTemp(dir);
});
for (const guard of [...GUARDS, ...ENGINE_GUARDS]) test(guard.name, () => guard.run(modules), 30_000);

test("the candidate manifest's t13 hashes match the patched engine the shared contract fixture builds", () => {
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t13-clone-")));
	try { buildEngineClone(temp); } finally { removeOwnedTemp(temp); }
}, 60_000);
