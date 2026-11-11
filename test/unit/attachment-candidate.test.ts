import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as paths from "../fixtures/attachments/engine/candidate-paths.ts";
import { GUARDS } from "./attachment-candidate.guards.ts";

for (const guard of GUARDS) test(`bug 304 candidate location watcher: ${guard.name}`, () => guard.run(paths));

test("bug 304: the attachment engine fixtures never read untracked evidence folders", () => {
	const dir = join(import.meta.dir, "../fixtures/attachments/engine");
	for (const file of ["candidate.ts", "candidate-paths.ts", "candidate-ready.ts"]) {
		expect(readFileSync(join(dir, file), "utf8")).not.toContain(".omo/evidence");
	}
});
