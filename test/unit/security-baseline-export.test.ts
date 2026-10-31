import { test } from "bun:test";
import { join } from "node:path";
import { EXPORT_GUARDS, loadExport } from "./security-baseline-export.guards.ts";

for (const guard of EXPORT_GUARDS) test(`security baseline export guard: ${guard.name}`, async () => {
	const modules = await loadExport(join(import.meta.dir, "../../src"));
	await guard.run(modules);
});
