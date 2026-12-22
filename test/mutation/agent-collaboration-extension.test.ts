import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { GUARDS } from "../unit/agent-collaboration-extension.guards.ts";

const file = "host/omo-bridge/agent-collaboration.ts";
const targets = [
	{ anchor: 'if (api.sessionKind !== "interactive"', match: /api\.sessionKind !== "interactive"/g,
		values: ["false", 'api.sessionKind === "never"'], guard: "excludes work CLI speech" },
	{ anchor: 'if (Object.keys(p).some', match: /Object\.keys\(p\)\.some\(k => !Object\.hasOwn\(spec\.fields, k\)\)/g,
		values: ["false", "Object.keys(p).length === 0"], guard: "rejects model sender parent" },
	{ anchor: 'if (!text(b.definitionSha)', match: /b\.definitionSha !== this\.snapshot\.definitionSha/g,
		values: ["false", "b.definitionSha.length === 0"], guard: "rejects stale applied SHA" },
	{ anchor: 'if (call.signal?.aborted', match: /ctx\.sessionManager !== this\.runtime\?\.sessionManager/g,
		values: ["false", "ctx.sessionManager === undefined"], guard: "rejects foreign native manager" },
	{ anchor: 'if (this.frozen) fail', match: /this\.frozen/g,
		values: ["false", 'this.frozen === ""'], guard: "result freezes captured writes" },
	{ anchor: 'isPeer(): boolean', lines: 2, match: /this\.retiredPeer \|\|/g,
		values: ["false ||", "undefined ||"], guard: "retired peer cannot inherit" },
	{ file: "host/omo-bridge/agent-collaboration-files.ts", anchor: 'if (!record(claim)', match: /claim\.payload !== input\.payload/g,
		values: ["false", "claim.payload === undefined"], guard: "snapshot reuses sealed bytes" },
	{ file: "host/omo-bridge/agent-collaboration-files.ts", anchor: 'if (readError instanceof', match: /fail\("snapshot_unknown"\)/g,
		values: ['fail("snapshot_io_failed")', 'fail("file_not_found")'], guard: "snapshot incomplete claim" },
	{ file: "host/omo-bridge/agent-collaboration-files.ts", anchor: 'await Promise.allSettled', match: /\[\.\.\.this\.operations\]/g,
		values: ["[]", "[Promise.resolve()]"], guard: "snapshot freezes admission" },
	{ file: "host/omo-bridge/agent-collaboration-files.ts", anchor: 'if (!output &&', match: /!output/g,
		values: ["false", "output"], guard: "file boundary rejects knowledge" },
	{ file: "host/omo-bridge/agent-collaboration-files.ts", anchor: '...(loaded ? { expectedIdentity:', match: /loaded\.identity/g,
		values: ["undefined", "null"], guard: "file boundary preserves complete edit identity" },
	// The peer execute fence (after its parts check), not the earlier files.stage fence that the named guards never reach.
	{ file: "host/omo-bridge/agent-collaboration-files.ts", anchor: 'if (!parts.every(segment)) return fail("path_forbidden");', lines: 4, match: /signal\?\.aborted/g,
		values: ["false", "undefined"], guard: "file boundary keeps aborted native read" },
	{ file: "host/omo-bridge/agent-collaboration-files.ts", anchor: 'if (!parts.every(segment)) return fail("path_forbidden");', lines: 3, match: /captured\.assertWritable\(\)/g,
		values: ["void captured", "void 0"], guard: "file boundary fences old callback" },
	{ anchor: 'return { ...this.snapshot, ownedInFlight:', match: /this\.fileActivity\(\)/g,
		values: ["0", "-1"], guard: "file boundary exposes pending helper count" },
	{ anchor: 'assertGeneralTool(): void {', lines: 4, match: /this\.bound\?\.binding\.readContinuationId/g,
		values: ["false", "undefined"], guard: "read-only context blocks general tools" },
] as const;

test("extension watchers kill fresh seeded source mutations", async () => {
	// Given: two concrete source defects per boundary, selected with a new seed.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 32);
	const selected = targets.map((target, index) => {
		const candidates = enumerateMutants([{ file: "file" in target ? target.file : file, anchor: target.anchor, lines: "lines" in target ? target.lines : 1 }],
			target.values.map((value, variant) => ({ name: `extension-${index}-${variant}`, pattern: target.match, replace: () => value })))
			.filter(item => item.operator.startsWith("extension-"));
		expect(candidates.length).toBe(2);
		const [mutant] = sampleMutants(candidates, seed ^ index, 1);
		if (!mutant) throw new Error("extension_mutation_missing");
		return { mutant, guard: target.guard };
	});
	const spec = { module: join(import.meta.dir, "../unit/agent-collaboration-extension.guards.ts"),
		copy: ["host/omo-bridge", "src"], timeoutMs: 10000 };
	const first = selected[0];
	if (!first) throw new Error("extension_control_missing");
	await runControl(first.mutant, spec);
	// When: a separate source tree receives each real mutation.
	const results: MutantResult[] = [];
	const started = performance.now();
	for (const { mutant, guard } of selected) {
		if (overBudget(started, 120000)) throw new Error("extension_mutation_budget");
		results.push(await runMutant(mutant, { ...spec, only: guard }));
	}
	// Then: behavioral assertions kill every mutant, not a timeout or load failure.
	const survivors = results.filter(result => result.verdict !== "killed");
	console.log(`EXTENSION_MUTATION_JSON ${JSON.stringify({ seed, created: results.length, killed: results.length - survivors.length,
		survivors: survivors.length, watchers: targets.length, newCases: GUARDS.length + 15, results })}`);
	expect(survivors).toEqual([]);
	// Guards plus eight actual native rounds, five configuration cases, and two primary-file cases.
	expect(targets.length / (GUARDS.length + 15)).toBeGreaterThanOrEqual(0.2);
}, 180000);
