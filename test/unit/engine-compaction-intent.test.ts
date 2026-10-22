import { afterAll, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GUARDS, load } from "./engine-compaction-intent.guards.ts";
import { observations } from "../fixtures/engine-compaction-intent.ts";
const root = join(import.meta.dir, "../..");
const modules = await load(join(root, "src"), root, process.env.ZGW_COMPACTION_BASELINE === "1");
for (const guard of GUARDS) test(guard.name, () => guard.run(modules));
afterAll(() => {
	const directory = process.env.ZGW_COMPACTION_EVIDENCE_DIR;
	if (!directory) return;
	mkdirSync(directory, { recursive: true });
	for (const accepted of [true, false]) {
		const rows = observations.filter((row) => "accepted" in row && row.accepted === accepted);
		writeFileSync(join(directory, `task-4-${accepted ? "intent" : "rejected"}.json`),
			`${JSON.stringify({ schema: 1, scope: "actual module synthetic boundary observations; no model recall or live provider claim", rows }, null, 2)}\n`);
	}
});
