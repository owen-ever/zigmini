import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP } from "../fixtures/mutation.ts";
import { GUARDS, load, MUTATION_REGIONS } from "./agent-isolation-t26.guards.ts";
import { MUTATION_REGIONS as REQUEST_REGIONS } from "./agent-tool-request.guards.ts";
import { GUARDS as WEB_GUARDS, load as loadWeb, MUTATION_REGIONS as WEB_REGIONS } from "./agent-isolation-t26-web.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);
const web = await loadWeb(join(ROOT, "src"), ROOT);

for (const guard of GUARDS) test(`T26 guard: ${guard.name}`, async () => { await guard.run(modules); });
for (const guard of WEB_GUARDS) test(`T26 web guard: ${guard.name}`, async () => { await guard.run(web); });

// A region that yields no mutant watches nothing (verifier N4): every todo-26 region, and the agent-tool-request region of agentToolKey, must.
test("T26 mutation regions: every region yields at least one mutant", () => {
	const empty = [...MUTATION_REGIONS, ...WEB_REGIONS, ...REQUEST_REGIONS.filter((region) => region.anchor.startsWith("export function agentToolKey("))]
		.filter((region) => enumerateMutants([region], [RELATIONAL_FLIP]).length === 0).map((region) => `${region.file}:${region.anchor}`);
	expect(empty).toEqual([]);
});
