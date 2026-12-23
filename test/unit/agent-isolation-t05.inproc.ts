import { afterAll, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildEngineClone } from "../fixtures/agent-tool-engine.ts";
import { ENGINE_GUARDS, GUARDS, load } from "./agent-isolation-t05.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);
afterAll(() => modules.disposeEngine());
for (const guard of GUARDS) test(guard.name, () => guard.run(modules), 30_000);
for (const guard of ENGINE_GUARDS) test(guard.name, () => guard.run(modules), 60_000);

test("the candidate manifest's t05 hashes match the patched engine the shared contract fixture builds", () => {
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t05-clone-")));
	try { buildEngineClone(temp); } finally { rmSync(temp, { recursive: true, force: true }); }
}, 60_000);
