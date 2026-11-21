import { afterAll, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildEngineClone } from "../fixtures/agent-tool-engine.ts";
import { ENGINE_GUARDS, GUARDS, load } from "./agent-isolation-t08.guards.ts";
import { disposeSetups } from "./agent-tool-adapters.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);
afterAll(() => modules.disposeEngine());
afterAll(disposeSetups);
for (const guard of GUARDS) test(guard.name, () => guard.run(modules), 30_000);
for (const guard of ENGINE_GUARDS) test(guard.name, () => guard.run(modules), 60_000);

test("the candidate manifest's t08 hashes match the patched engine the shared contract fixture builds", () => {
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t08-clone-")));
	try { buildEngineClone(temp); } finally { rmSync(temp, { recursive: true, force: true }); }
}, 60_000);
