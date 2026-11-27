import { afterAll, test } from "bun:test";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildEngineClone } from "../fixtures/agent-tool-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { ENGINE_GUARDS, load } from "./agent-isolation-t11.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);
afterAll(() => modules.disposeEngine());
for (const guard of ENGINE_GUARDS) test(guard.name, () => guard.run(modules), 120_000);

test("the candidate manifest's t11 hashes match the patched engine the shared contract fixture builds", () => {
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t11-clone-")));
	try { buildEngineClone(temp); } finally { removeOwnedTemp(temp); }
}, 60_000);
