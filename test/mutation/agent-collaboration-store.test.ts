import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS } from "../unit/agent-collaboration-store.guards.ts";
import { RACES } from "../fixtures/agent-collaboration-store-races.ts";
import { OWNERSHIP_GUARDS } from "../fixtures/agent-collaboration-store-ownership.ts";
import { READ_OWNERSHIP_GUARDS } from "../fixtures/agent-collaboration-store-read-ownership.ts";

test("Store guards kill bounded fresh-seed source mutations including count and depth caps", async () => {
	// Given actual Store source mutations, including regressions that introduce forbidden global caps.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
	const candidates = enumerateMutants(MUTATION_REGIONS);
	const lines = readFileSync(join(import.meta.dir, "../../src/store.ts"), "utf8").split("\n");
	const index = lines.findIndex(line => line.includes("const rootId = parent?.rootId ?? id;"));
	const before = lines[index];
	if (index < 0 || before === undefined) throw new TypeError("cap_mutation_anchor_missing");
	const caps: Mutant[] = [
		{ id: "store-total-count-cap", file: "src/store.ts", line: index + 1, operator: "count-cap-insertion", before,
			after: `if (this.db.query<{ n: number }, []>("SELECT count(*) n FROM agent_requests").get()?.n === 4) throw new CollaborationStoreError("mutant_count_cap"); ${before}` },
		{ id: "store-depth-cap", file: "src/store.ts", line: index + 1, operator: "depth-cap-insertion", before,
			after: `if (parent?.parentId !== null && parent?.parentId !== undefined) throw new CollaborationStoreError("mutant_depth_cap"); ${before}` },
	];
	const prepareStart = lines.findIndex(line => line.includes("\tprepareAgentResult("));
	const cancelStart = lines.findIndex(line => line.includes("\tcancelAgentRequest("));
	if (prepareStart < 0) throw new TypeError("prepare_mutation_anchor_missing");
	if (cancelStart < 0) throw new TypeError("cancel_mutation_anchor_missing");
	const regressions = [
		{ id: "cancel-requested-release", anchor: 'throw new CollaborationStoreError("read_cancelled")', start: 0,
			remove: 'request.state === "cancel_requested"', replace: "false", guard: "B1 grant cancellation remains enforced in a new owner turn when settled=false" },
		{ id: "cancelled-release", anchor: 'throw new CollaborationStoreError("read_cancelled")', start: 0,
			remove: 'request.state === "cancelled"', replace: "false", guard: "B1 grant cancellation remains enforced in a new owner turn when settled=true" },
		{ id: "parent-reply-excluded", anchor: "this.agentExecutionRequest(activation)?.id !== request.id", start: prepareStart,
			remove: "this.agentExecutionRequest(activation)?.id !== request.id", replace: "activation.requestId !== request.id", guard: "B2 exact consumed child reply" },
		{ id: "unrelated-parent-accepted", anchor: "this.agentExecutionRequest(activation)?.id !== request.id", start: prepareStart,
			remove: "this.agentExecutionRequest(activation)?.id !== request.id", replace: "false", guard: "B2 unrelated running request" },
		{ id: "activation-binding-unchecked", anchor: "!isDeepStrictEqual(activation.binding, binding)", start: prepareStart,
			remove: "!isDeepStrictEqual(activation.binding, binding)", replace: "false", guard: "B2 parent result preparation rejects changed_binding" },
		{ id: "parent-revision-unchecked", anchor: 'activation.state !== "consumed"', start: prepareStart,
			remove: "request.revision !== input.expectedRevision", replace: "false", guard: "B2 parent result preparation rejects revision" },
		{ id: "current-binding-unchecked", anchor: "this.assertAgentBinding(binding);", start: prepareStart,
			remove: "this.assertAgentBinding(binding);", replace: "void binding;", guard: "B2 parent result preparation rejects old_binding" },
		{ id: "cancel-misses-reply", anchor: "SELECT id FROM agent_requests WHERE root_id=?2 AND parent_id=?1)", start: 0,
			remove: "parent_id=?1", replace: "id=?1", guard: "B3 parent cancellation" },
		{ id: "decision-uses-child", anchor: "const request = activation ? this.agentExecutionRequest(activation) : null;", start: 0,
			remove: "this.agentExecutionRequest(activation)", replace: "this.getAgentRequest(activation.requestId)", guard: "B4 reply decision" },
		{ id: "stage-uses-child", anchor: "const originRequest = origin === null", start: 0,
			remove: "this.agentExecutionRequest(origin)", replace: "this.getAgentRequest(origin.requestId)", guard: "B5 reply stage" },
		{ id: "unknown-uses-child", anchor: "const request = execution;", start: 0,
			remove: "const request = execution;", replace: "const request = this.getAgentRequest(activation.requestId);", guard: "ownership unknown reply" },
		{ id: "decision-current-unchecked", anchor: "!isDeepStrictEqual(this.agentBinding(activation.targetConv), activation.binding)", start: 0,
			remove: "!isDeepStrictEqual(this.agentBinding(activation.targetConv), activation.binding)", replace: "false", guard: "ownership reply decision rejects generation" },
		{ id: "decision-cancel-unchecked", anchor: '(request && (request.targetConv !== activation.targetConv', start: 0,
			remove: 'request.state === "cancel_requested"', replace: "false", guard: "ownership reply decision rejects cancel" },
		{ id: "decision-epoch-unchecked", anchor: "(activation.binding.agentId !== null", start: 0,
			remove: "this.ensureAgentLifecycle(activation.binding.agentId) !== activation.binding.lifecycleEpoch", replace: "false", guard: "ownership reply decision rejects epoch" },
		{ id: "decision-session-unchecked", anchor: "this.getConversation(activation.targetConv)?.threadId !== activation.binding.sessionPath", start: 0,
			remove: "this.getConversation(activation.targetConv)?.threadId !== activation.binding.sessionPath", replace: "false", guard: "ownership reply decision rejects session" },
		{ id: "reader-uses-grant-owner", anchor: "json_extract(r.data,'$.binding.activationId')=? LIMIT 1`).get(activation.id)", start: 0,
			remove: "json_extract(r.data,'$.binding.activationId')=? LIMIT 1`).get(activation.id)", replace: "json_extract(r.data,'$.grant.requestId')=? LIMIT 1`).get(request.id)", guard: "ownership reader on a child grant" },
		{ id: "cancel-misses-owner-turn-reader", anchor: "${unsettledRead} AND json_extract(r.data,'$.grant.requestId')=?", start: 0,
			remove: "'$.grant.requestId'", replace: "'$.grant.grantId'", guard: "ownership reader of an owner turn" },
		{ id: "reader-of-another-execution-counts", anchor: "AND json_extract(r.data,'$.binding.activationId') IS NULL", start: 0,
			remove: "AND json_extract(r.data,'$.binding.activationId') IS NULL", replace: "", guard: "ownership reader of another request" },
		{ id: "read-question-unchecked", anchor: "this.agentRequestBlocked(execution.id, hold?.decisionId", start: 0,
			remove: 'this.agentRequestBlocked(execution.id, hold?.decisionId ?? "")', replace: "false", guard: "ownership raw read release" },
		{ id: "hold-uses-child", anchor: "const dependent = this.assertAgentReadExecution(binding);", start: 0,
			remove: "this.assertAgentReadExecution(binding)", replace: 'this.getAgentRequest(this.getAgentActivation(binding.activationId ?? "")?.requestId ?? "")', guard: "ownership hold links only the parent" },
		{ id: "read-loses-original-owner", anchor: "const activationId = hold ? hold.readScope.activationId", start: 0,
			remove: "hold ? hold.readScope.activationId : binding.activationId", replace: "binding.activationId", guard: "ownership held release fences parent cancellation" },
		{ id: "queued-read-ignores-cancel", anchor: 'execution.state === "cancel_requested" || execution.state === "cancelled"', start: 0,
			remove: 'execution.state === "cancel_requested" || execution.state === "cancelled"', replace: "false", guard: "ownership cancelled parent prevents queued" },
		{ id: "parentless-reopens-child", anchor: 'case "reply": return correlated.parentId', start: 0,
			remove: "correlated.parentId === null ? null : this.getAgentRequest(correlated.parentId)", replace: "correlated", guard: "ownership parentless main reply" },
		{ id: "cancel-misses-active-stage", anchor: 'WHERE origin_request_id=? AND state IN', start: 0,
			remove: "origin_request_id=?", replace: "source_activation_id=?", guard: "ownership parent stage remains active" },
		{ id: "queued-hold-no-longer-blocks", anchor: "AND json_extract(h.data,'$.continuation.state')<>'released'", start: 0,
			remove: "json_extract(h.data,'$.continuation.state')<>'released'", replace: "json_extract(h.data,'$.continuation.state')='dispatched'", guard: "ownership allowed queued hold still blocks" },
		{ id: "cancel-misses-steered-read", anchor: "AND NOT EXISTS (SELECT 1 FROM events WHERE type='agent.collaboration.read.settled'", start: cancelStart,
			remove: "AND NOT EXISTS", replace: "AND json_extract(h.data,'$.continuation.state')='dispatched' AND NOT EXISTS", guard: "ownership steered read-only execution" },
		{ id: "cancel-misses-released-fresh-read", anchor: "AND NOT EXISTS (SELECT 1 FROM events WHERE type='agent.collaboration.read.settled'", start: cancelStart,
			remove: "AND NOT EXISTS", replace: "AND json_extract(h.data,'$.continuation.state')<>'released' AND NOT EXISTS", guard: "B6 released read waits for exact fresh settlement when settledBeforeCancel=false" },
		{ id: "cancel-ignores-fresh-settlement", anchor: "AND NOT EXISTS (SELECT 1 FROM events WHERE type='agent.collaboration.read.settled'", start: cancelStart,
			remove: "${EVENT_REF}=+h.id", replace: "${EVENT_REF}='never-settled'", guard: "B6 released read waits for exact fresh settlement when settledBeforeCancel=true" },
	];
	const repairs = regressions.map(regression => {
		const index = lines.findIndex((line, at) => at >= regression.start && line.includes(regression.anchor));
		const before = lines[index];
		if (before === undefined || !before.includes(regression.remove)) throw new TypeError(`repair_mutation_anchor_missing:${regression.id}`);
		return { id: regression.id, file: "src/store.ts", line: index + 1, operator: "contract-condition-removal", before,
			after: before.replace(regression.remove, regression.replace), guard: regression.guard };
	});
	const sample = [...sampleMutants(candidates, seed, 12), ...caps];
	const spec = { module: join(import.meta.dir, "../unit/agent-collaboration-store.guards.ts"), timeoutMs: 20_000 };
	const first = sample[0];
	if (!first) throw new TypeError("store_mutation_sample_empty");
	console.log("MUTATION_SEED", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length + repairs.length, mandatoryCaps: caps.length, mandatoryRepairs: repairs.length, excluded: [] }));
	await runControl(first, spec);
	// When each source operator/statement is changed in an isolated actual Store copy.
	const results: MutantResult[] = [];
	for (const mutant of sample) results.push(await runMutant(mutant, spec));
	for (const mutant of sampleMutants(repairs, seed, repairs.length)) {
		const regression = repairs.find(item => item.id === mutant.id);
		if (!regression) throw new TypeError("repair_mutation_missing");
		const result = await runMutant(mutant, { ...spec, only: regression.guard });
		results.push(result);
		console.log("T2_MUTANT", JSON.stringify(result));
		expect(result.verdict).toBe("killed");
		expect(result.killedBy?.startsWith(regression.guard)).toBe(true);
	}
	// Then every selected regression is killed by the direct Store guards.
	const survivors = results.filter(result => result.killedBy === null);
	console.log("T2_MUTATION", JSON.stringify({ seed, results, survivors }));
	expect(survivors).toEqual([]);
	const watchers = GUARDS.filter(guard => results.some(result => result.killedBy?.startsWith(`${guard.name}:`)));
	const denominator = GUARDS.length + RACES.length + 1;
	console.log("T2_WATCHERS", JSON.stringify({ names: watchers.map(guard => guard.name), denominator, ratio: watchers.length / denominator }));
	expect(watchers.length / denominator).toBeGreaterThanOrEqual(0.2);
	const added = [...OWNERSHIP_GUARDS, ...READ_OWNERSHIP_GUARDS];
	const addedWatchers = added.filter(guard => watchers.some(watcher => watcher.name === guard.name));
	console.log("T2_NEW_WATCHERS", JSON.stringify({ names: addedWatchers.map(guard => guard.name), denominator: added.length, ratio: addedWatchers.length / added.length }));
	expect(addedWatchers.length / added.length).toBeGreaterThanOrEqual(0.2);
}, 120_000);
