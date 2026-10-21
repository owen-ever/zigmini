import { afterAll, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../fixtures/engine-compaction-package.ts";
import { GUARDS, load, mismatches } from "./engine-compaction-package.guards.ts";

for (const guard of GUARDS) test(`compaction package guard: ${guard.name}`, async () => {
	await guard.run(await load(join(ROOT, "src"), ROOT));
});

afterAll(() => {
	const directory = process.env.ZGW_COMPACTION_PACKAGE_EVIDENCE;
	if (!directory) return;
	mkdirSync(directory, { recursive: true });
	writeFileSync(join(directory, "task-6-mismatch.json"), `${JSON.stringify({
		schema: 1, fixtureOnly: true, productionPackageAltered: false, results: mismatches,
	}, null, 2)}\n`);
});
