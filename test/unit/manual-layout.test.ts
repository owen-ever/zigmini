import { expect, test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./manual-layout.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const stylesheet = load(join(ROOT, "src"), ROOT);
for (const guard of GUARDS) test(`manual layout guard: ${guard.name}`, async () => guard.run(await stylesheet));

test("the manual is the layer that the guarded rule lays out", async () => {
	expect(await Bun.file(join(ROOT, "web/index.html")).text()).toMatch(/<aside class="layer manual" id="manual"/);
});
