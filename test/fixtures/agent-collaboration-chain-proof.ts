import { expect } from "bun:test";
import { chainRecord, type ChainRuntime, type ChainTrace } from "./agent-collaboration-chain.ts";

/** Checks Q-09 only from the real HTTP handler's observed calls and the durable Store rows they produced. */
export async function proveChain(runtime: ChainRuntime, trace: ChainTrace) {
	const { store, actors } = runtime;
	const id = (index: number): string => {
		const actor = actors[index];
		if (!actor) throw new TypeError("chain_actor_missing");
		return actor.id;
	};
	const requests = trace.calls.filter(call => call.operation === "request");
	// A->B, B->C, C->D, D->E, E->F, then F->A (refused) and F->G (allowed), in model order.
	expect(requests.map(call => call.payload.agentId)).toEqual([id(1), id(2), id(3), id(4), id(5), id(0), id(6)]);
	const accepted = requests.slice(0, 5), cycle = requests[5], separate = requests[6];
	if (!cycle || !separate) throw new TypeError("chain_calls_missing");
	expect(accepted.map(call => call.status)).toEqual([202, 202, 202, 202, 202]);

	const rows = accepted.map(call => {
		const requestId = call.response.requestId;
		if (typeof requestId !== "string") throw new TypeError("chain_receipt_missing");
		const row = store.getAgentRequest(requestId);
		if (!row) throw new TypeError("chain_request_missing");
		return row;
	});
	const root = rows[0];
	if (!root) throw new TypeError("chain_root_missing");
	// Native context, not model text, names the parent: each hop is the child of the request that started its sender.
	expect(root.parentId ?? null).toBeNull();
	for (const [index, row] of rows.entries()) {
		expect(row.rootId).toBe(root.id);
		expect(row.requesterAgent).toBe(index === 0 ? id(0) : id(index));
		expect(row.targetAgent).toBe(id(index + 1));
		if (index > 0) expect(row.parentId).toBe(rows[index - 1]?.id ?? null);
		expect(accepted[index]?.context.requestId ?? null).toBe(index === 0 ? null : rows[index - 1]?.id ?? null);
	}

	// F->A is refused by ancestry, after F's directed policy allows A: not a policy or authentication denial.
	const parent = rows[4];
	if (!parent) throw new TypeError("chain_parent_missing");
	expect(cycle.status).toBe(409);
	expect(cycle.response.error).toBe("cycle_detected");
	expect(actors[5]?.targets).toContain(id(0));
	expect(cycle.context.requestId).toBe(parent.id);
	const all = store.listConversations().flatMap(conv => store.listAgentRequests(conv.id).requests);
	expect(all.filter(row => row.targetAgent === id(0))).toEqual([]);
	expect(store.getAgentRequest(parent.id)?.state).toBe(parent.state);

	// The same kind and text to a nonancestor is a normal question and is admitted.
	expect(separate.payload.kind).toBe(cycle.payload.kind);
	expect(separate.payload.text).toBe(cycle.payload.text);
	expect(separate.status).toBe(202);
	const allowedId = separate.response.requestId;
	if (typeof allowedId !== "string") throw new TypeError("chain_separate_receipt_missing");
	const allowed = store.getAgentRequest(allowedId);
	expect(allowed?.parentId).toBe(parent.id);
	expect(allowed?.rootId).toBe(root.id);
	expect(allowed?.targetAgent).toBe(id(6));

	// G observes its actual request through the registered requests tool.
	const observed = trace.calls.filter(call => call.operation === "requests");
	expect(observed).toHaveLength(1);
	expect(observed[0]?.status).toBe(200);
	expect(observed[0]?.payload.requestId).toBe(allowedId);
	const view = observed[0]?.response;
	expect(chainRecord(view) && JSON.stringify(view).includes(allowedId)).toBe(true);

	return {
		chain: rows.map(row => ({ id: row.id, parentId: row.parentId ?? null, rootId: row.rootId, from: row.requesterAgent, to: row.targetAgent })),
		depth: rows.length, cycle: { status: cycle.status, error: cycle.response.error, parentId: parent.id },
		separate: { status: separate.status, requestId: allowedId, sameKind: true, sameText: true },
	};
}
