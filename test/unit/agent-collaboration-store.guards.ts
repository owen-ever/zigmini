import { strictEqual, deepStrictEqual, throws } from "node:assert/strict";
import { join } from "node:path";
import { world, request } from "../fixtures/agent-collaboration-store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { CORE_GUARDS } from "../fixtures/agent-collaboration-store-core.ts";
import { ARTIFACT_GUARDS } from "../fixtures/agent-collaboration-store-artifacts.ts";
import { ADVERSARIAL_GUARDS } from "../fixtures/agent-collaboration-store-adversarial.ts";
import { TRANSFER_GUARDS } from "../fixtures/agent-collaboration-store-transfers.ts";
import { BOUNDARY_GUARDS } from "../fixtures/agent-collaboration-store-boundaries.ts";
import { REPAIR_GUARDS } from "../fixtures/agent-collaboration-store-repairs.ts";
import { OWNERSHIP_GUARDS } from "../fixtures/agent-collaboration-store-ownership.ts";
import { READ_OWNERSHIP_GUARDS } from "../fixtures/agent-collaboration-store-read-ownership.ts";

export async function load(src: string) {
	const storage: typeof import("../../src/store.ts") = await import(join(src, "store.ts"));
	return { storage };
}
type Modules = Awaited<ReturnType<typeof load>>;
export const GUARDS: readonly Guard<Modules>[] = [
	...CORE_GUARDS,
	...ARTIFACT_GUARDS,
	...ADVERSARIAL_GUARDS,
	...TRANSFER_GUARDS,
	...BOUNDARY_GUARDS,
	...REPAIR_GUARDS,
	...OWNERSHIP_GUARDS,
	...READ_OWNERSHIP_GUARDS,
	{ name: "Q-03 exact operation survives reopen and rejects changed payload", run: ({ storage }) => {
		// Given a real Store and a trusted current input.
		const w = world(storage);
		try {
			const first = w.store.acceptAgentRequest(request(), w.main, w.gate);
			// When the exact operation is submitted through another connection.
			const reopened = w.reopen();
			const repeated = reopened.acceptAgentRequest(request(), w.main, w.gate);
			// Then it has the same receipt, no new request or input, and changed payload conflicts.
			deepStrictEqual(repeated, first);
			throws(() => reopened.acceptAgentRequest({ ...request(), text: "Different" }, w.main, w.gate), { code: "submission_conflict" });
			strictEqual(w.db.query<{ n: number }, []>("SELECT count(*) n FROM agent_requests").get()?.n, 1);
			strictEqual(w.db.query<{ n: number }, []>("SELECT count(*) n FROM agent_activations").get()?.n, 1);
			strictEqual(w.store.recentEvents("main").filter(e => e.type === "message.collaboration").length, 1);
			strictEqual(w.store.recentEvents("A").filter(e => e.type === "message.collaboration").length, 1);
		} finally { w.close(); }
	} },
	{ name: "Q-15 stale binding and self invocation cannot admit", run: ({ storage }) => {
		// Given an owner input and an independently bound agent input.
		const w = world(storage);
		try {
			const a = w.actors[0];
			if (!a) throw new TypeError("fixture_actor_missing");
			// When admission receives stale or self-targeting context.
			throws(() => w.store.acceptAgentRequest(request(), { ...w.main, inputId: "stale" }, w.gate), { code: "binding_conflict" });
			throws(() => w.store.acceptAgentRequest(request(), a, w.gate), { code: "cycle_detected" });
			// Then neither partial admission nor a fake owner message exists.
			strictEqual(w.db.query<{ n: number }, []>("SELECT count(*) n FROM agent_requests").get()?.n, 0);
			deepStrictEqual(w.store.recentEvents("A").filter(e => e.type === "message.user"), []);
		} finally { w.close(); }
	} },
];
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/store.ts", anchor: 'if (binding.agentId === target.agentId)', lines: 1 },
	{ file: "src/store.ts", anchor: 'if (parent && this.db.query(`SELECT id FROM agent_requests WHERE parent_id=? AND state NOT IN ${AGENT_REQUEST_FINAL_SQL}`).get(parent.id)) throw', lines: 1 },
	{ file: "src/store.ts", anchor: 'if (activation.state === "consumed") return activation;', lines: 1 },
	{ file: "src/store.ts", anchor: 'if (!stage || stage.revision !== expectedRevision || stage.state !== "ready")', lines: 1 },
	{ file: "src/store.ts", anchor: 'if (grant.revision !== input.expectedRevision)', lines: 1 },
	{ file: "src/store.ts", anchor: 'if (!evidence.helperStopped || !evidence.leaseReleased)', lines: 1 },
];
