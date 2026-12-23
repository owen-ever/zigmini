import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type MutantResult, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-isolation-t22.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Mutants change one line of the todo 22 transfer wiring: the scoped stage, its receipts and the owner transfer route (src/agent/collaboration.ts),
// the attachment exporter's metadata preflight and release-checked export (src/attachments/service.ts), the eligibility hook (collaboration-admission.ts)
// and D10's peer scan copy (host/omo-bridge/agent-control.ts peerScanCopy).

const SPEC = { module: join(import.meta.dir, "../unit/agent-isolation-t22.guards.ts"), guards: ["GUARDS"], copy: ["src", "host/omo-bridge"], timeoutMs: 60_000 };
/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"src/agent/collaboration.ts#boolean-flip#0#const target = store.listConversations(false).find(c => c.agentId === agentId);":
		"With hidden conversations included the hidden target is found, but beginAgentStage refuses it with the same agent_not_found before any stage (guard 'hidden'). The only other effect is the preflight row kept for this operation key; it could matter only to a retry of the same call after a newer grant, and a newer grant comes only with a newer owner Send to the source, after which the old call's binding is no longer current (binding_mismatch, observed in a draft of the hidden guard) so it never reaches the preflight again.",
	"src/agent/collaboration.ts#statement-deletion#0#if (stage.source.kind !== \"attachment\" || !exports) throw new CollaborationStoreError(\"attachment_export_unavailable\", 503);":
		"The provider runs only for attachment and agent_path stages (src/agent/artifacts.ts stage); an agent_path stage never waits for an owner answer, so it never reaches answerTransfer's provider; and an attachment stage is answered only through the admission gate, whose attachment eligibility refuses with attachment_eligibility_unavailable when the gateway has no exporter (guard 'without the attachment exporter'), before any claim. The check only narrows types.",
	"src/agent/collaboration.ts#logical-flip#0#if (stage.source.kind !== \"attachment\" || !exports) throw new CollaborationStoreError(\"attachment_export_unavailable\", 503);":
		"Same line and reason as the statement deletion above: neither operand can be true when the provider runs.",
	"src/agent/collaboration.ts#statement-deletion#0#if (!artifact) throw new CollaborationStoreError(\"artifact_missing\");":
		"A stage becomes staged only in Store.sealAgentStage, which inserts its artifact row in the same transaction (src/store.ts sealAgentStage), and no code deletes an agent_artifacts row (a trashed artifact keeps its tombstone), so a staged stage always finds its artifact.",
	"src/attachments/service.ts#statement-deletion#0#if (!isDeepStrictEqual(current, receipt)) throw new AttachmentStoreError(\"attachment_scope_mismatch\");":
		"grantReceipt builds the same fields as activeGrant from the same grant and attachment rows (src/attachments/store.ts activeGrant/grantReceipt); a grant changes only by revocation, which grantReceipt refuses first (410), and the attachment row fields in the receipt never change after the grant exists, so a receipt that grantReceipt returns always equals the preflight receipt.",
};

test("agent isolation todo 22 guards kill a seeded sample of code mutants of the collaboration transfer wiring", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const budgetMs = 270_000;
	const started = performance.now();
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 16));
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("agent_isolation_t22_mutation_sample_empty");
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-isolation-t22-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "agent isolation todo 22: src/agent/collaboration.ts scoped stage and owner transfer, src/attachments/service.ts selectExport/exportBytes, collaboration-admission.ts eligibility, host/omo-bridge/agent-control.ts peerScanCopy (D10)",
		seed, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
