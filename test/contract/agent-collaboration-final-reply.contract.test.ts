import { expect, test } from "bun:test";
import { gapsRig } from "../fixtures/agent-collaboration-gaps-rig.ts";

test("Q-19 a child that ends interrupted without a result wakes its idle waiting_peer parent once with that state", async () => {
	const rig = await gapsRig("q19w");
	try {
		// Given: X asks A; A, executing that request, asks B; B's turn is held while A's turn ends in waiting_peer.
		const b = rig.define("B", []), a = rig.define("A", [b]), x = rig.define("X", [a]);
		const convX = rig.hub().createConversation("X", x), convA = rig.hub().createConversation("A", a);
		rig.hub().createConversation("B", b);
		await rig.script({
			"X:Q19_WAKE_START": [{ name: "zgw_agent_request", arguments: { agentId: a, kind: "question", text: "Ask B for the figure." } }],
			"A:request": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "question", text: "What is the figure?" } }],
			"B:request": [{ park: "b" }],
		});
		await rig.connect();
		await rig.owner(convX.id, "Q19_WAKE_START");
		await rig.parked("b");
		const parent = () => rig.store.listAgentRequests(convX.id).requests.find(r => r.requesterConv === convX.id);
		const child = () => rig.store.listAgentRequests(convA.id).requests.find(r => r.requesterConv === convA.id);
		await rig.waitUntil("A idle in waiting_peer", () => parent()?.state === "waiting_peer" &&
			rig.store.agentActivations(parent()!.id).some(x => x.direction === "request" && x.quiesced));
		expect(rig.store.agentActivations(child()!.id).filter(x => x.direction === "reply")).toHaveLength(0);
		// When: B's turn ends without submitting a result.
		await rig.unpark("b");
		await rig.waitUntil("A woken by the final reply and X told of A's outcome", () => child()?.state === "interrupted" &&
			rig.store.agentActivations(child()!.id).some(x => x.direction === "reply" && x.quiesced) &&
			parent()?.state === "interrupted" && rig.store.agentActivations(parent()!.id).some(x => x.direction === "reply" && x.quiesced));
		await rig.settle();
		expect(rig.errors).toEqual([]);
		// Then: B's request is interrupted/result_missing and A got exactly one reply, which A consumed.
		const childRequest = child()!;
		expect(childRequest.cancelReason).toBe("result_missing");
		const replies = rig.store.agentActivations(childRequest.id).filter(x => x.direction === "reply");
		expect(replies.map(x => [x.targetConv, x.state])).toEqual([[convA.id, "consumed"]]);
		// And: A's model saw that one reply, with the child's state and reason and no text or files, then A left waiting_peer.
		const rows = await rig.observations();
		const seen = rows.filter(row => row.actor === "A" && row.phase === "reply");
		expect(seen.map(row => [row.requestId, row.ordinal])).toEqual([[childRequest.id, 0]]);
		expect(seen[0]?.reply).toEqual({ requestId: childRequest.id, rootId: childRequest.rootId, direction: "reply", trust: "delegated",
			state: "interrupted", reason: "result_missing", resultId: null, manifest: [] });
		const states = rig.store.eventsAfter(convX.id, 0, -1).flatMap(e => e.type === "agent.collaboration.status" && typeof e.data === "object" && e.data !== null &&
			"requestId" in e.data && e.data.requestId === parent()!.id && "state" in e.data ? [e.data.state] : []);
		expect(states.slice(states.indexOf("waiting_peer"))).toEqual(["waiting_peer", "running", "interrupted"]);
		// And: nothing re-ran B, and X heard of A's own outcome once.
		expect(rows.filter(row => row.actor === "B" && row.phase === "request")).toHaveLength(1);
		expect(rows.filter(row => row.actor === "X" && row.phase === "reply")).toHaveLength(1);
	} finally { await rig.stop(); }
}, 300000);
