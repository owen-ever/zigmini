import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runControl, runMutant, sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS } from "../unit/agent-collaboration-lineage.guards.ts";
import { FENCES } from "../unit/agent-collaboration-lineage-fences.guards.ts";
import { FILES } from "../unit/agent-collaboration-lineage-files.guards.ts";

test("lineage guards kill bounded seeded changes to actual Store source", async () => {
	// Given actual changed Store lines and reproducible bounded sampling.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
	console.log(`MUTATION_SEED seed=${seed}`);
	const cases = [
		{ id: "raw-release", anchor: "AND EXISTS (SELECT 1 FROM events WHERE type='agent.collaboration.release'", before: "type='agent.collaboration.release'", after: "type='absent.release'", guard: "lineage exact raw exposure when released" },
		{ id: "text-child", anchor: "pending.add(activation.requestId)", before: "pending.add(activation.requestId)", after: "pending.add(id)", guard: "lineage consumed child preserves scoped inputs when files=false" },
		{ id: "file-child", anchor: "for (const artifact of result.manifest)", before: "inputs.add(artifact.id)", after: "inputs.add(id)", guard: "lineage consumed child preserves scoped inputs when files=true" },
		{ id: "held-receipt", anchor: "CAST(events.seq AS TEXT)", before: "CAST(events.seq AS TEXT)", after: "CAST(events.seq+1 AS TEXT)", guard: "lineage held release joins its original execution when fresh=true" },
		{ id: "managed-admission", anchor: "this.deriveOutputLineage(stage.originRequestId).storageClass", before: 'this.deriveOutputLineage(stage.originRequestId).storageClass === "scoped_document"', after: "false", guard: "lineage managed output rechecks at admission" },
		{ id: "freeze", anchor: 'execution.state === "result_preparing"', before: 'execution.state === "result_preparing"', after: "false", guard: "freeze wins against a previously started raw release", fences: true },
		{ id: "direct-input", anchor: "for (const artifactId of request.payload.files) inputs.add", before: "inputs.add(artifactId)", after: "inputs.add(id)", guard: "lineage preserves sorted direct inputs" },
		{ id: "exact-binding", anchor: "isDeepStrictEqual(reader.binding, activation.binding)", before: "isDeepStrictEqual(reader.binding, activation.binding)", after: "true", guard: "lineage exact raw exposure when other-binding" },
		{ id: "ordinary-source", anchor: 'stage.source.path.split(/[\\\\/]/)[0] === "outputs"', before: '=== "outputs"', after: '=== "source"', guard: "lineage scoped execution still admits unrelated ordinary source" },
		{ id: "consumed-only", anchor: 'activation.targetConv !== request.targetConv || activation.state !== "consumed"', before: 'activation.state !== "consumed"', after: '!["queued", "consumed"].includes(activation.state)', guard: "lineage excludes an unconsumed child reply" },
	];
	const lines = readFileSync(join(import.meta.dir, "../../src/store.ts"), "utf8").split("\n");
	const mutants = cases.map(item => {
		const index = lines.findIndex(line => line.includes(item.anchor));
		const before = lines[index];
		if (before === undefined || !before.includes(item.before)) throw new TypeError(`mutation_anchor_missing:${item.id}`);
		return { id: item.id, file: "src/store.ts", line: index + 1, operator: "lineage-regression", before,
			after: before.replace(item.before, item.after) } satisfies Mutant;
	});
	const selected = [...mutants.slice(0, 6), ...sampleMutants(mutants.slice(6), seed, 2)];
	console.log("T3_LINEAGE_CREATED", JSON.stringify({ seed, selected, exclusions: [] }));
	const results: MutantResult[] = [];
	// When copied source is changed, each watcher must kill by an actual assertion rather than timeout or import error.
	for (const mutant of selected) {
		const item = cases.find(candidate => candidate.id === mutant.id);
		if (!item) throw new TypeError("mutation_case_missing");
		const spec = { module: join(import.meta.dir, item.fences ? "../unit/agent-collaboration-lineage-fences.guards.ts" : "../unit/agent-collaboration-lineage.guards.ts"),
			guards: item.fences ? ["FENCES"] : ["GUARDS"], only: item.guard, timeoutMs: 20_000 };
		await runControl(mutant, spec);
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log("T3_LINEAGE_MUTANT", JSON.stringify(result));
		expect(result.verdict).toBe("killed");
		expect(result.killedBy?.startsWith(item.guard)).toBe(true);
	}
	// Then at least 20% of all new cases are independently demonstrated source-mutation watchers.
	const watchers = [...GUARDS, ...FENCES, ...FILES].filter(guard => results.some(result => result.killedBy?.startsWith(`${guard.name}:`)));
	const denominator = GUARDS.length + FENCES.length + FILES.length + 1;
	console.log("T3_LINEAGE_MUTATION", JSON.stringify({ seed, created: results.length, killed: results.filter(result => result.verdict === "killed").length,
		survivors: results.filter(result => result.verdict !== "killed"), equivalent: [], watchers: watchers.map(guard => guard.name),
		denominator, ratio: watchers.length / denominator }));
	expect(watchers.length / denominator).toBeGreaterThanOrEqual(0.2);
}, 240_000);
