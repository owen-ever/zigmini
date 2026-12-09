import { test, expect } from "bun:test";
import { join } from "node:path";
const WT = process.env.D11_WT!;
test("all lane mutants", async () => {
	const { enumerateMutants, runControl, runMutant } = await import(join(WT, "test/fixtures/mutation.ts"));
	const { MUTATION_REGIONS } = await import(join(WT, "test/unit/agent-model-lanes.guards.ts"));
	const spec = { module: join(WT, "test/unit/agent-model-lanes.guards.ts"), copy: ["src", "web", "host/omo-bridge"], timeoutMs: 60_000 };
	const all = enumerateMutants(MUTATION_REGIONS);
	await runControl(all[0], spec);
	const survivors = [];
	for (const m of all) { const r = await runMutant(m, spec); if (r.killedBy === null) { survivors.push(r.file + ":" + r.line + " " + r.operator + " | " + r.after.trim()); } }
	console.log("ALL_LANE_MUTANTS " + JSON.stringify({ total: all.length, survivors }));
	expect(survivors).toEqual([]);
}, 1_500_000);