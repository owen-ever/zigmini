import { readSync } from "node:fs";
import { Store } from "../../src/store.ts";
import type { AgentRequestInput, AgentResultInput, CollaborationBinding, CollaborationGate } from "../../src/agent/collaboration-types.ts";

type Job = {
	readonly dir: string; readonly holdWriter: boolean; readonly binding: CollaborationBinding;
	readonly operation: { readonly kind: "admit"; readonly input: AgentRequestInput } |
		{ readonly kind: "result"; readonly input: AgentResultInput } |
		{ readonly kind: "cancel"; readonly input: { readonly requestId: string; readonly expectedRevision: number; readonly reason: string } };
};
function signal(): void {
	const byte = Buffer.alloc(1);
	if (readSync(0, byte, 0, 1, null) !== 1) throw new TypeError("writer_barrier_closed");
}
const argument = process.argv[2];
if (!argument) throw new TypeError("writer_job_missing");
const job: Job = JSON.parse(argument);
const store = new Store(job.dir);
const gate: CollaborationGate = {
	mode: "standalone",
	assertAccess(tx, source, target) {
		const policy = tx.query<{ allowed: number }, [string, string]>("SELECT allowed FROM fixture_policy WHERE source=? AND target=?").get(source.convId, target.convId);
		if (policy?.allowed !== 1) throw new TypeError("fixture_policy_denied");
	},
};
console.log("READY");
try {
	signal();
	console.log("ATTEMPT");
	const run = () => {
		switch (job.operation.kind) {
			case "admit": return store.acceptAgentRequest(job.operation.input, job.binding, gate);
			case "result": return store.commitAgentResult(job.operation.input, job.binding, gate);
			case "cancel": return store.cancelAgentRequest(job.operation.input, job.binding);
			default: throw new TypeError("writer_operation_invalid");
		}
	};
	const result = job.holdWriter ? store["db"].transaction(() => {
		console.log("LOCKED");
		signal();
		return run();
	}).immediate() : run();
	console.log("RESULT " + JSON.stringify({ ok: true, value: result }));
} catch (error) {
	if (!(error instanceof Error)) throw error;
	console.log("RESULT " + JSON.stringify({ ok: false, error: error.message }));
} finally {
	store.close();
	console.log("CLOSED");
}
