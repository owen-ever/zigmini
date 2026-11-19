import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS as GUARD_REGIONS } from "../unit/agent-session.guards.ts";

/** Command25 N3: every bundle leaves its seed, mutants and survivors as a per-seed evidence file. */
function recordBundle(bundle: string, seed: number, record: Record<string, unknown>): void {
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${new Date().toISOString().replaceAll(":", "")}-${bundle}-seed${seed}.json`), `${JSON.stringify({ bundle, seed, ...record }, null, 2)}\n`);
}

/** The model guard union: command21 decisions plus the command25/27 reopen and follow-global fixes. */
const MODEL_UNION = ["MODEL_GUARDS", "CONVERSATION_GUARDS", "REOPEN_GUARDS", "FOLLOW_GLOBAL_GUARDS"];

const MUTATION_REGIONS = [
	...GUARD_REGIONS,
	{ file: "src/hub.ts", anchor: "const resumed = existsSync(sessionPath);", lines: 1 },
	{ file: "src/hub.ts", anchor: "hasSession(conv: string)", lines: 3 },
];

test("agent session guards kill a fresh seeded sample", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const all = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]);
	// These are different event types with globally unique sequences, so equality cannot occur.
	const equivalent = all.filter(mutant => mutant.operator === "relational-flip" && mutant.before.includes("applied.seq >"));
	const excluded = Object.fromEntries(equivalent.map(mutant => [mutant.id, "agent.applied and session.rotated cannot share an event sequence"]));
	const candidates = all.filter(mutant => !Object.hasOwn(excluded, mutant.id));
	const sample = sampleMutants(candidates, seed, 16);
	const spec = { module: join(import.meta.dir, "../unit/agent-session.guards.ts"), guards: ["LEGACY_GUARDS"] };
	// Command21 code lives inside the watched agent block, so its guards join the model union.
	const modelSpec = { module: spec.module, guards: MODEL_UNION };
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${equivalent.length}`);
	const first = sample[0];
	if (!first) throw new Error("mutation_sample_empty");
	await runControl(first, spec);
	await runControl(first, modelSpec);
	const results: MutantResult[] = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (performance.now() - started > 120_000) throw new Error(`mutation_budget_exceeded seed=${seed}`);
		const legacy = await runMutant(mutant, spec);
		// Preserve the full guard union without making one control child run both suites.
		results.push(legacy.killedBy === null ? await runMutant(mutant, modelSpec) : legacy);
	}
	const survivors = results.filter(result => result.killedBy === null);
	console.log(`AGENT_SESSION_MUTATION_JSON ${JSON.stringify({ seed, killed: results.length - survivors.length, survived: survivors.length, excluded, results })}`);
	recordBundle("agent-session-guards", seed, { target: "agent session block", count: sample.length, candidates: candidates.length,
		excluded, ms: Math.round(performance.now() - started), results, survivors: survivors.map(result => result.id) });
	expect(survivors.map(result => result.id)).toEqual([]);
}, 180_000);

test("model provenance guards kill source, boundary and latest-definition mutations", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const regions = [
		{ file: "src/hub.ts", anchor: 'if (conv !== "main" && rt.modelOrigin.source !== "global") continue;', lines: 1 },
		{ file: "src/hub.ts", anchor: "modelOrigin(applied.model)", lines: 1 },
		{ file: "src/hub.ts", anchor: "sessionActive: sessionId !== null,", lines: 1 },
		// Command21 I2 replaced the blanket existing-file unknown with the persisted-record lookup; watch its file seam.
		{ file: "src/hub.ts", anchor: "if (!existsSync(sessionPath)) return modelOrigin(definitionModel);", lines: 1 },
	];
	const operators = [{
		name: "latest-definition-inference", pattern: /modelOrigin\(applied\.model\)/g,
		replace: () => "modelOrigin(agent.fields.model ?? null)",
	}];
	// Stratify so every run watches all four contract seams, with seeded mutations within each seam.
	const required = regions.map((region, index) => {
		const chosen = sampleMutants(enumerateMutants([region], operators), seed + index, 1)[0];
		if (!chosen) throw new Error(`model_mutation_region_empty:${region.anchor}`);
		return chosen;
	});
	const all = enumerateMutants(regions, operators);
	const sample = [...required, ...sampleMutants(all.filter(m => !required.some(r => r.id === m.id)), seed, 12 - required.length)];
	// Command21: the file seam now belongs to the I2 record lookup, which the conversation guards exercise.
	const spec = { module: join(import.meta.dir, "../unit/agent-session.guards.ts"), guards: MODEL_UNION };
	const first = sample[0];
	if (!first) throw new Error("model_mutation_sample_empty");
	await runControl(first, spec);
	const results: MutantResult[] = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (performance.now() - started > 120_000) throw new Error(`model_mutation_budget_exceeded seed=${seed}`);
		results.push(await runMutant(mutant, spec));
	}
	const survivors = results.filter(result => result.killedBy === null);
	console.log(`MODEL_PROVENANCE_MUTATION_JSON ${JSON.stringify({ seed, candidates: all.length, count: sample.length,
		numerator: 4, denominator: 16, killed: results.length - survivors.length, survived: survivors.length, results })}`);
	recordBundle("model-provenance", seed, { target: "src/hub.ts model provenance seams", count: sample.length, candidates: all.length,
		excluded: {}, ms: Math.round(performance.now() - started), results, survivors: survivors.map(result => result.id) });
	expect(survivors.map(result => result.id)).toEqual([]);
}, 180_000);

test("command21 conversation-scope guards kill seeded source mutations", async () => {
	// Given a fresh seed (or a recorded seed for replay) and the command21 seams in src/hub.ts.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const regions = [
		{ file: "src/hub.ts", anchor: 'const source = designation.source === "dedicated" ? "dedicated"', lines: 2 },
		{ file: "src/hub.ts", anchor: 'if (modelOrigin(this.definitionModel(conv)).source === "dedicated") throw', lines: 1 },
		{ file: "src/hub.ts", anchor: "if (revision !== this.modelRevision || (reopened && ", lines: 5 },
		// Command25 N1/N2/N4 and command27 N5 seams.
		{ file: "src/hub.ts", anchor: "reopened = resumed || data.attached === true;", lines: 1 },
		{ file: "src/hub.ts", anchor: 'rt.modelOrigin = designated.source === "dedicated" ? designated', lines: 3 },
		// Command27 F1: the closed-session revert marker (read, applied once at reopen, then dropped).
		{ file: "src/hub.ts", anchor: "applyGlobal = reopened && reverted", lines: 2 },
		{ file: "src/hub.ts", anchor: "origin = this.store.getSetting(`${FOLLOW_GLOBAL_SETTING}${convId}`) !== null", lines: 2 },
		{ file: "src/hub.ts", anchor: 'const designated = conv === "main" ? null : this.currentDesignation(conv);', lines: 5 },
		{ file: "src/hub.ts", anchor: "designation = this.currentDesignation(convId) ??", lines: 2 },
		{ file: "src/hub.ts", anchor: "if (error instanceof AgentSessionError) return null;", lines: 1 },
		{ file: "src/hub.ts", anchor: "async clearConversationModel(convId: string)", lines: 18 },
		{ file: "src/hub.ts", anchor: "private requireUndesignatedAgent(convId: string): void {", lines: 5 },
		{ file: "src/hub.ts", anchor: "// Command27 (N5): a deleted conversation keeps no model choice of its own.", lines: 2 },
		{ file: "src/hub.ts", anchor: "if (!existsSync(sessionPath)) return modelOrigin(definitionModel);", lines: 4 },
		{ file: "src/hub.ts", anchor: "let model = this.conversationModel(conv.id) ?? this.savedModel();", lines: 1 },
		{ file: "src/hub.ts", anchor: 'return definitionModel === null ? { source: "global"', lines: 1 },
	];
	const operators = [
		{ name: "record-ignored", pattern: /recordedOrigin\(applied, definitionModel\)/g, replace: () => "modelOrigin(definitionModel)" },
		{ name: "conversation-choice-dropped", pattern: /this\.conversationModel\(conv\.id\) \?\? this\.savedModel\(\)/g, replace: () => "this.savedModel()" },
		{ name: "open-sync-skipped", pattern: /if \(revision !== this\.modelRevision \|\| \(reopened && rt\.modelOrigin\.source === "conversation"\) \|\| applyGlobal\) \{/g, replace: () => "if (false) {" },
		{ name: "designated-refusal-removed", pattern: /throw new Error\("model_designated"\);/g, replace: () => ";" },
		{ name: "reopen-sync-skipped", pattern: / \|\| \(reopened && rt\.modelOrigin\.source === "conversation"\) \|\|/g, replace: () => " ||" },
		{ name: "open-designation-ignored", pattern: /rt\.modelOrigin = designated\.source === "dedicated" \? designated/g, replace: () => "rt.modelOrigin = false ? designated" },
		{ name: "live-designation-ignored", pattern: /if \(designated\?\.source === "dedicated"\) \{/g, replace: () => "if (false) {" },
		{ name: "broken-definition-fallback-removed", pattern: /if \(error instanceof AgentSessionError\) return null;/g, replace: () => "" },
		{ name: "conversation-choice-kept", pattern: /this\.store\.deleteSetting\(`\$\{CONVERSATION_MODEL_SETTING\}\$\{convId\}`\);/g, replace: () => "" },
		{ name: "follow-global-origin-kept", pattern: /rt\.modelOrigin = \{ source: "global", dedicated: null \};/g, replace: () => "" },
		// Command27 F1 seams.
		{ name: "revert-marker-not-saved", pattern: /this\.store\.setSetting\(`\$\{FOLLOW_GLOBAL_SETTING\}\$\{convId\}`, "1"\);/g, replace: () => "" },
		{ name: "revert-global-not-applied", pattern: /applyGlobal = reopened && reverted && rt\.modelOrigin\.source === "global";/g, replace: () => "applyGlobal = false;" },
		{ name: "revert-applied-to-every-reopen", pattern: /applyGlobal = reopened && reverted && /g, replace: () => "applyGlobal = reopened && " },
		{ name: "revert-marker-kept", pattern: /if \(reverted\) this\.store\.deleteSetting\(revertKey\);/g, replace: () => "" },
		{ name: "revert-origin-ignored", pattern: /: reverted \? \{ source: "global", dedicated: null \} : origin;/g, replace: () => ": origin;" },
		{ name: "closed-revert-read-ignored", pattern: /origin = this\.store\.getSetting\(`\$\{FOLLOW_GLOBAL_SETTING\}\$\{convId\}`\) !== null \?/g, replace: () => "origin = false ?" },
	];
	const enumerated = enumerateMutants(regions, operators);
	// Equivalent: the q3 fallback's non-global value is read only by checks for "global", "conversation" and "dedicated"
	// (setModel, the header source, open finalization and the open sync), so any other non-matching literal behaves the same.
	const equivalent = enumerated.filter(mutant => mutant.operator === "literal-swap" && mutant.before.includes('return definitionModel === null ? { source: "global"'));
	const excluded = Object.fromEntries(equivalent.map(mutant => [mutant.id, "the fallback's non-global origin literal is never compared to \"unknown\"; every reader tests global, conversation or dedicated"]));
	const all = enumerated.filter(mutant => !Object.hasOwn(excluded, mutant.id));
	// Every run watches each named seam once, then fills the bounded sample from all candidates.
	const required = operators.map((operator, index) => {
		const chosen = sampleMutants(all.filter(m => m.operator === operator.name), seed + index, 1)[0];
		if (!chosen) throw new Error(`command21_mutation_stratum_empty:${operator.name}`);
		return chosen;
	});
	const sample = [...required, ...sampleMutants(all.filter(m => !required.includes(m)), seed, 20 - required.length)];
	const spec = { module: join(import.meta.dir, "../unit/agent-session.guards.ts"), guards: MODEL_UNION };
	const first = sample[0];
	if (!first) throw new Error("command21_mutation_sample_empty");
	console.log(`MUTATION_SEED bundle=command21-server seed=${seed} sample=${sample.length} candidates=${all.length} excluded=${equivalent.length}`);
	const control = await runControl(first, spec);
	const results: MutantResult[] = [];
	const started = performance.now();
	// When each mutant runs against the real hub with the model guards.
	for (const mutant of sample) {
		if (performance.now() - started > 120_000) throw new Error(`command21_mutation_budget_exceeded seed=${seed}`);
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	// Then nothing survives and the record can be replayed with the same seed.
	const survivors = results.filter(result => result.killedBy === null).map(result => result.id);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${new Date().toISOString().replaceAll(":", "")}-command21-server-seed${seed}.json`), `${JSON.stringify({
		target: "src/hub.ts command21 conversation scope", seed, count: sample.length, candidates: all.length, excluded,
		control, ms, budgetMs: 120_000, maxMutants: 20, results, survivors }, null, 2)}\n`);
	console.log(`MUTATION_RESULT bundle=command21-server seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	expect(survivors).toEqual([]);
}, 180_000);
