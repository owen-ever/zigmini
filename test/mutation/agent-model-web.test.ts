import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult } from "../fixtures/mutation.ts";
import { COMMAND21_REGIONS, GUARDS, MUTATION_REGIONS } from "../unit/agent-model-web.guards.ts";

// Local-only actual app-source mutations. The existing supervisor owns every mutant process and temp tree.
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/agent-model-web.guards.ts"),
	copy: ["web/app.js"],
};

test("designated-model header guards kill a fresh bounded sample of actual app source mutants", async () => {
	// Given a fresh seed (or the recorded seed for an explicit replay) and the current header bytes.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, [{
		name: "provider-id-swap",
		pattern: /chosen\.(?:provider|id)/g,
		replace: match => match === "chosen.provider" ? "chosen.id" : "chosen.provider",
	}, {
		name: "generation-guard-deletion",
		pattern: /if \(load !== modelLoad \|\| conv !== state\.current\) return;/g,
		replace: () => "",
	}, {
		name: "main-event-scope-removal",
		pattern: /if \(state\.current === "main"\) \{/g,
		replace: () => "if (true) {",
	}, {
		name: "designation-status-inversion",
		pattern: /modelDesignated\.hidden = !designated;/g,
		replace: () => "modelDesignated.hidden = Boolean(designated);",
	}]);
	// Seeded strata retain both asynchronous boundaries, the visible status and provider mapping.
	const stale = sampleMutants(candidates.filter(m => m.operator === "generation-guard-deletion" ||
		(m.operator === "logical-flip" && m.before.includes("load !== modelLoad"))), seed, 1)[0];
	const event = sampleMutants(candidates.filter(m => m.before.trim() === 'if (state.current === "main") {'), seed ^ 0x348, 1)[0];
	const designation = sampleMutants(candidates.filter(m => m.operator === "designation-status-inversion"), seed ^ 0x301, 1)[0];
	const provider = sampleMutants(candidates.filter(m => m.operator === "provider-id-swap"), seed ^ 0xA08, 1)[0];
	if (!stale || !event || !designation || !provider) throw new TypeError("header_mutation_stratum_missing");
	const required = [stale, event, designation, provider];
	const rest = sampleMutants(candidates.filter(m => !required.includes(m)), seed ^ 0xA12, 8);
	const sample = sampleMutants([...required, ...rest], seed, 12);
	const first = sample[0];
	if (!first) throw new TypeError("header_mutation_candidates_missing");
	const started = performance.now();
	console.log(`MUTATION_SEED bundle=agent-model-web seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	const control = await runControl(first, SPEC);
	const results: MutantResult[] = [];
	// When each source mutation runs against the same real-app guards.
	for (const mutant of sample) {
		if (performance.now() - started >= 120_000) throw new TypeError("header_mutation_budget_exceeded");
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	// Then every mutant is killed, with no silent equivalents or timing-based control pass.
	const survivors = results.filter(result => result.killedBy === null).map(result => result.id);
	const watched = GUARDS.filter(guard => results.some(result =>
		result.verdict === "killed" && result.killedBy?.startsWith(`${guard.name}:`))).map(guard => guard.name);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-model-web-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "web/app.js designated-model header", seed, count: sample.length,
		candidates: candidates.length, excluded: {}, control, ms, budgetMs: 120_000, maxMutants: 12, results, survivors,
		newFunctionalCases: 20, watched, observedRatio: watched.length / 20 }, null, 2)}\n`);
	console.log(`MUTATION_RESULT bundle=agent-model-web seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	expect(survivors).toEqual([]);
	expect(watched.length).toBeGreaterThanOrEqual(4);
	expect(ms).toBeLessThanOrEqual(120_000);
}, 120_000);

test("command21 header guards kill a fresh bounded sample of conversation-scope app mutants", async () => {
	// Given a fresh seed and the command21 header seams in web/app.js.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const operators = [
		{ name: "scoped-put-off", pattern: /const scopedPut = conv !== "main" && /g, replace: () => "const scopedPut = false && " },
		{ name: "conversation-locked", pattern: / \|\| source === "conversation"/g, replace: () => "" },
		{ name: "agent-update-refresh-removed", pattern: /if \(state\.current !== "main"\) void loadModels\(\);/g, replace: () => "" },
		{ name: "stale-retry-removed", pattern: /if \(retry && body\.error === "stale_model_state"\) return loadModels\(false\);/g, replace: () => "" },
		{ name: "follow-global-hidden", pattern: /if \(followable\) modelSelect\.append/g, replace: () => "if (false) modelSelect.append" },
		{ name: "follow-global-not-selected", pattern: /modelSelect\.value = following \? FOLLOW_GLOBAL/g, replace: () => "modelSelect.value = false ? FOLLOW_GLOBAL" },
		{ name: "follow-global-sends-put", pattern: /followGlobal \? \{ method: "DELETE" \}/g, replace: () => 'false ? { method: "DELETE" }' },
		// Command27 F3: the not-started placeholder for a scoped agent conversation without a model.
		{ name: "scoped-placeholder-hidden", pattern: /if \(!following && !selected\) modelSelect\.append/g, replace: () => "if (!followable && !selected) modelSelect.append" },
	];
	const candidates = enumerateMutants(COMMAND21_REGIONS, operators);
	const required = operators.map((operator, index) => {
		const chosen = sampleMutants(candidates.filter(m => m.operator === operator.name), seed + index, 1)[0];
		if (!chosen) throw new TypeError(`command21_header_stratum_missing:${operator.name}`);
		return chosen;
	});
	const sample = [...required, ...sampleMutants(candidates.filter(m => !required.includes(m)), seed, 14 - required.length)];
	const first = sample[0];
	if (!first) throw new TypeError("command21_header_candidates_missing");
	console.log(`MUTATION_SEED bundle=command21-header seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	const started = performance.now();
	const control = await runControl(first, SPEC);
	const results: MutantResult[] = [];
	// When each source mutation runs against the real-app header guards.
	for (const mutant of sample) {
		if (performance.now() - started >= 120_000) throw new TypeError("command21_header_budget_exceeded");
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	// Then every mutant is killed within the bound.
	const survivors = results.filter(result => result.killedBy === null).map(result => result.id);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${new Date().toISOString().replaceAll(":", "")}-command21-header-seed${seed}.json`), `${JSON.stringify({
		target: "web/app.js command21 conversation-scope header", seed, count: sample.length, candidates: candidates.length, excluded: {},
		control, ms, budgetMs: 120_000, maxMutants: 14, results, survivors }, null, 2)}\n`);
	console.log(`MUTATION_RESULT bundle=command21-header seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	expect(survivors).toEqual([]);
	expect(ms).toBeLessThanOrEqual(120_000);
}, 150_000);
