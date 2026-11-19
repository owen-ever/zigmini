import { afterAll, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GUARDS, load, results } from "./engine-compaction-original-package.guards.ts";

const root = join(import.meta.dir, "../..");
const modules = load(join(root, "src"), root);

for (const guard of GUARDS) test(`357 compaction package: ${guard.name}`, async () => guard.run(await modules), 60_000);

afterAll(() => {
	const directory = process.env.ZGW_COMPACTION_ORIGINAL_PACKAGE_EVIDENCE;
	if (!directory) return;
	mkdirSync(directory, { recursive: true });
	writeFileSync(join(directory, "task-6-failure.json"), `${JSON.stringify({ schema: 1, sparseStockCopy: true, productionEngineTouched: false,
		providerCalls: 0, results }, null, 2)}\n`);
});
