import { afterAll, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GUARDS } from "./engine-compaction-preservation.guards.ts";
import { load } from "./engine-5148-compaction.guards.ts";
import { load as loadActual, sourceIdentity } from "../fixtures/engine-compaction-preservation.ts";

// Default runs replay the shipping 5.1.48 patches; explicit actual-dist runs read the candidate itself.
const root = join(import.meta.dir, "../..");
const modules = process.env.ZGW_COMPACTION_SOURCE_ROOT
	? await loadActual(join(root, "src"), root)
	: await load(join(root, "src"), root);
for (const guard of GUARDS) test(`5148 ${guard.name}`, () => guard.run(modules));

afterAll(() => {
	const directory = process.env.ZGW_COMPACTION_EVIDENCE_DIR;
	if (!directory) return;
	mkdirSync(directory, { recursive: true });
	const sources = [...new Map(sourceIdentity.map((entry) => [JSON.stringify(entry), entry])).values()];
	writeFileSync(join(directory, "engine-5148-compaction-inputs.json"), `${JSON.stringify({
		mode: process.env.ZGW_COMPACTION_SOURCE_ROOT ? "actual-dist" : "manifest-replay", sources,
	}, null, 2)}\n`);
});
