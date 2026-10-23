import { afterAll, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GUARDS, load } from "./engine-compaction-preservation.guards.ts";
import { observations, sourceIdentity } from "../fixtures/engine-compaction-preservation.ts";
import { idleObservations } from "./engine-compaction-preservation-idle.guards.ts";

const root = join(import.meta.dir, "../..");
const modules = await load(join(root, "src"), root, process.env.ZGW_COMPACTION_BASELINE === "1");
for (const guard of GUARDS) test(guard.name, () => guard.run(modules));

afterAll(() => {
	const directory = process.env.ZGW_COMPACTION_EVIDENCE_DIR;
	if (!directory) return;
	mkdirSync(directory, { recursive: true });
	writeFileSync(join(directory, "idle-observations.json"), `${JSON.stringify(idleObservations, null, 2)}\n`);
	writeFileSync(join(directory, "idle-source-identity.json"), `${JSON.stringify(sourceIdentity, null, 2)}\n`);
	for (const accepted of [true, false]) {
		const rows = observations.filter((row) => "accepted" in row && row.accepted === accepted);
		writeFileSync(join(directory, `task-3-${accepted ? "accepted" : "preserved"}.json`),
			`${JSON.stringify({ schema: 1, scope: "actual-module synthetic boundaries; no live provider calls", rows }, null, 2)}\n`);
	}
});
