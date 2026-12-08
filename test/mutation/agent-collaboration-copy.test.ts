import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runControl, runMutant, sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { COPY_GUARDS } from "../unit/agent-collaboration-copy.guards.ts";

test("G19 copy guards kill seeded changes of the Collaboration copy path", async () => {
	// Given real source replacements on the copy path and the existing isolated mutation runner.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
	const artifacts = "src/agent/artifacts.ts";
	const cases = [
		{ id: "consumed-only", anchor: 'activation.direction !== "reply" || activation.state !== "consumed"', before: 'activation.state !== "consumed"', after: "false", guard: "G19 an unsealed result file and an unconsumed reply" },
		{ id: "main-skipped", anchor: 'activation.direction !== "reply" || activation.state !== "consumed"', before: "binding.agentId === null) return []", after: "false) return []", guard: "G19 main receiving a result" },
		{ id: "repeat-returns-record", anchor: 'if (prior.state === "materialized")', before: 'prior.state === "materialized"', after: "false", guard: "G19 a repeated delivery" },
		{ id: "scoped-never-copied", anchor: 'if (artifact.storageClass === "scoped_document") return null;', before: 'artifact.storageClass === "scoped_document"', after: "false", guard: "G19 a scoped document" },
		{ id: "refusal-recorded", anchor: '"agent.collaboration.materialize_refused"', before: "this.store.appendEvent(", after: "void (", guard: "G19 a revoked grant" },
		{ id: "numbered-not-exact", anchor: 'directory: [binding.agentId, "knowledge", "source"]', offset: 1, before: "immutable: false });", after: "immutable: false, exact: true });", guard: "G19 a name taken by the owner's own file" },
		{ id: "receiver-source-folder", anchor: 'directory: [binding.agentId, "knowledge", "source"]', before: '"knowledge", "source"', after: '"knowledge", "outputs"', guard: "G19 a consumed reply puts one Collaboration copy" },
		{ id: "origin-record", anchor: '"agent.collaboration.materialized", { ...manifest', before: '"agent.collaboration.materialized"', after: '"agent.collaboration.copied"', guard: "G19 a consumed reply puts one Collaboration copy" },
		{ id: "reply-only", anchor: 'activation.direction !== "reply" || activation.state !== "consumed"', before: 'activation.direction !== "reply"', after: 'activation.direction !== "reply" && false', guard: "G19 a consumed reply puts one Collaboration copy" },
	];
	const mutants = cases.map(item => {
		const lines = readFileSync(join(import.meta.dir, "../..", artifacts), "utf8").split("\n");
		const index = lines.findIndex(line => line.includes(item.anchor)) + (item.offset ?? 0);
		const before = lines[index];
		if (index < (item.offset ?? 0) || before === undefined || !before.includes(item.before)) throw new TypeError(`mutation_anchor_missing:${item.id}`);
		return { id: item.id, file: artifacts, line: index + 1, operator: "g19-copy", before, after: before.replace(item.before, item.after) } satisfies Mutant;
	});
	const selected = sampleMutants(mutants, seed, 6);
	console.log(`MUTATION_SEED seed=${seed}`);
	console.log("G19_CREATED", JSON.stringify({ seed, candidates: mutants.length, selected, exclusions: [] }));
	const results: MutantResult[] = [];
	// When each selected change runs in its own copied tree.
	for (const mutant of selected) {
		const item = cases.find(candidate => candidate.id === mutant.id);
		if (!item) throw new TypeError("mutation_case_missing");
		const spec = { module: join(import.meta.dir, "../unit/agent-collaboration-copy.guards.ts"), guards: ["COPY_GUARDS"], only: item.guard, timeoutMs: 20_000 };
		await runControl(mutant, spec);
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log("G19_MUTANT", JSON.stringify(result));
		expect(result.verdict).toBe("killed");
		expect(result.killedBy?.startsWith(item.guard)).toBe(true);
	}
	// Then assertion kills cover at least 20% of the new cases (8 unit guards and 2 engine contracts).
	const watchers = COPY_GUARDS.filter(guard => results.some(result => result.killedBy?.startsWith(`${guard.name}:`)));
	const denominator = COPY_GUARDS.length + 2;
	const survivors = results.filter(result => result.verdict !== "killed");
	console.log("G19_MUTATION", JSON.stringify({ seed, results, survivors, equivalent: [], watchers: watchers.map(guard => guard.name), denominator, ratio: watchers.length / denominator }));
	expect(survivors).toEqual([]);
	expect(watchers.length / denominator).toBeGreaterThanOrEqual(0.2);
}, 240_000);
