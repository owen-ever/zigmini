import { expect, test } from "bun:test";
import type { Envelope } from "../../src/protocol.ts";
import { gapsRig, record, type Observation } from "../fixtures/agent-collaboration-gaps-rig.ts";

// F3 (manual QA) of agent-collaboration-292 over the real engine, bridge, Hub and ingress with scripted inference.
// D1: the requester's open page gets a card's later states and the result body on live frames, without a history reload.
// 1c: A completes main's request after B's sealed reply (main -> A -> B), and main gets exactly one result.

const evidence = (name: string, value: unknown, home: string) => console.log(`GAPS_EVIDENCE ${name} ${JSON.stringify(value).replaceAll(home, "<fixture>")}`);
const of = (rows: readonly Observation[], actor: string, phase: string) => rows.filter(row => row.actor === actor && row.phase === phase);
const json = (text: string | undefined): Record<string, unknown> => {
	const value: unknown = JSON.parse(text ?? "null");
	if (!record(value)) throw new TypeError(`tool_result_not_object:${text}`);
	return value;
};
const field = (frame: Envelope, key: string): unknown => record(frame.data) ? frame.data[key] : undefined;
const about = (frames: readonly Envelope[], conv: string, requestId: string) =>
	frames.filter(frame => frame.conv === conv && field(frame, "requestId") === requestId && (frame.type === "agent.collaboration.status" || frame.type === "message.collaboration"));

test("F3 D1 the requester's socket gets the running and completed statuses and the reply with the result text as live frames, each stored frame once and equal to its stored event; the target gets the status live", async () => {
	const frames: Envelope[] = [];
	const rig = await gapsRig("f3d1", undefined, { broadcast: frame => { frames.push(frame); } });
	try {
		const a = rig.define("A", []);
		const convA = rig.hub().createConversation("A", a);
		await rig.script({
			"main:Q31_F3D1": [{ name: "zgw_agent_request", arguments: { agentId: a, kind: "task", text: "Answer at once." } }],
			"A:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "LIVE DONE" } }],
			"main:reply": [{ text: "main saw the result" }],
		});
		await rig.connect();
		// When: the owner starts main once and the exchange settles; no client ever asks for history.
		await rig.owner("main", "Q31_F3D1");
		await rig.waitUntil("main consumed A's reply", () => {
			const [request] = rig.store.listAgentRequests("main").requests;
			return request?.state === "completed" && rig.store.agentActivations(request.id).some(x => x.direction === "reply" && x.state === "consumed" && x.quiesced);
		});
		await rig.settle();
		expect(rig.errors).toEqual([]);
		const [request] = rig.store.listAgentRequests("main").requests;
		if (!request) throw new TypeError("f3d1_request_missing");
		// Then: main's frames for this request run from the sent request through running to completed and carry the reply text.
		const mine = about(frames, "main", request.id);
		const states = mine.filter(frame => frame.type === "agent.collaboration.status").map(frame => [field(frame, "state"), field(frame, "revision")] as const);
		expect(states.map(([state]) => state)).toContain("running");
		expect(states.at(-1)?.[0]).toBe("completed");
		expect(states.at(-1)?.[1]).toBe(request.revision);
		expect(states.map(([, revision]) => revision)).toEqual([...states.map(([, revision]) => revision as number)].sort((x, y) => x - y));
		const reply = mine.find(frame => frame.type === "message.collaboration" && field(frame, "direction") === "reply");
		expect([field(reply!, "text"), field(reply!, "resultId"), typeof reply!.seq]).toEqual(["LIVE DONE", request.resultId, "number"]);
		expect(mine.indexOf(reply!)).toBeGreaterThan(mine.findIndex(frame => field(frame, "state") === "completed"));
		// And: every stored frame equals its stored event, once; the status frames main got are exactly the stored ones.
		const stored = mine.filter(frame => typeof frame.seq === "number");
		expect(new Set(stored.map(frame => frame.seq)).size).toBe(stored.length);
		for (const frame of stored) expect(rig.store.getEvent(frame.seq!)?.data).toEqual(frame.data);
		expect(stored.filter(frame => frame.type === "agent.collaboration.status").map(frame => frame.seq)).toEqual(
			rig.store.eventsAfter("main", 0, -1).filter(e => e.type === "agent.collaboration.status" && record(e.data) && e.data.requestId === request.id).map(e => e.seq));
		// And: A's page got the same statuses as live frames (never stored) and its own outgoing reply; the C-4 notices came once per side.
		const theirs = about(frames, convA.id, request.id);
		const live = theirs.filter(frame => frame.type === "agent.collaboration.status");
		expect(live.length).toBeGreaterThan(0);
		expect(live.every(frame => frame.seq === undefined)).toBe(true);
		expect(field(live.at(-1)!, "state")).toBe("completed");
		expect(rig.store.eventsAfter(convA.id, 0, -1).filter(e => e.type === "agent.collaboration.status")).toHaveLength(0);
		expect(theirs.some(frame => frame.type === "message.collaboration" && field(frame, "direction") === "reply" && field(frame, "outgoing") === true)).toBe(true);
		expect(frames.filter(frame => frame.type === "notice" && field(frame, "kind") === "collaboration" && field(frame, "requestId") === request.id && field(frame, "direction") === "reply").map(frame => frame.conv).sort())
			.toEqual([convA.id, "main"].sort());
		evidence("F3-D1", { requestId: request.id, main: mine.map(frame => [frame.type, field(frame, "state") ?? field(frame, "direction"), frame.seq ?? "live"]),
			target: theirs.map(frame => [frame.type, field(frame, "state") ?? field(frame, "direction"), frame.seq ?? "live"]) }, rig.h.home);
	} finally { await rig.stop(); }
}, 300000);

test("F3 1c A completes main's request after B's sealed reply: B's result reaches A, A's result names the parent request, and main gets exactly one result", async () => {
	const rig = await gapsRig("f3c");
	try {
		const b = rig.define("B", []), a = rig.define("A", [b]);
		const convA = rig.hub().createConversation("A", a), convB = rig.hub().createConversation("B", b);
		const output = "OUTPUT_292 F3 1c criteria";
		await rig.script({
			"main:Q32_F3C": [{ name: "zgw_agent_request", arguments: { agentId: a, kind: "task", text: "Ask B for the criteria, then answer." } }],
			"A:request": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "question", text: "Which criteria?" } }],
			"B:request": [{ name: "write", arguments: { path: "outputs/criteria.txt", content: output } },
				{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "CRITERIA", outputs: ["outputs/criteria.txt"] } }],
			"A:reply": [{ name: "zgw_agent_files", arguments: { operation: "read", requestId: "$requestId", artifactId: "$manifest0" } },
				{ name: "zgw_agent_result", arguments: { requestId: "$parentId", status: "completed", text: "A DONE after B" } }],
			"main:reply": [{ text: "main saw the result" }],
		});
		await rig.connect();
		// When: the owner starts main once; A asks B, B seals its answer, A reads it and completes main's request.
		await rig.owner("main", "Q32_F3C");
		await rig.waitUntil("main consumed A's reply", () => {
			const [root] = rig.store.listAgentRequests("main").requests;
			return root?.state === "completed" && rig.store.agentActivations(root.id).some(x => x.direction === "reply" && x.state === "consumed" && x.quiesced);
		});
		await rig.settle();
		expect(rig.errors).toEqual([]);
		// Then: both requests completed in one tree, A's result is main's one result, and B's sealed file is the child's.
		const [root] = rig.store.listAgentRequests("main").requests;
		if (!root?.resultId) throw new TypeError("f3c_root_result_missing");
		const child = rig.store.listAgentRequests(convA.id).requests.find(r => r.requesterConv === convA.id);
		if (!child?.resultId) throw new TypeError("f3c_child_result_missing");
		expect([child.parentId, child.rootId, root.rootId, root.parentId]).toEqual([root.id, root.id, root.id, null]);
		expect([root.state, child.state]).toEqual(["completed", "completed"]);
		expect(rig.store.agentResult(root.resultId)?.text).toBe("A DONE after B");
		const childResult = rig.store.agentResult(child.resultId)!;
		expect([childResult.text, childResult.manifest.length]).toEqual(["CRITERIA", 1]);
		expect(rig.store.eventsAfter("main", 0, -1).filter(e => e.type === "message.collaboration" && record(e.data) && e.data.direction === "reply")).toHaveLength(1);
		expect(rig.store.agentActivations(root.id).filter(x => x.direction === "reply")).toHaveLength(1);
		expect(rig.store.eventsAfter("main", 0, -1).filter(e => e.type === "agent.collaboration.final_reply")).toHaveLength(0);
		// And: A's reply turn read B's sealed bytes and its result call was accepted on the parent id; main's reply turn ran once.
		const rows = await rig.observations();
		const read = json(of(rows, "A", "reply").find(row => row.ordinal === 1)?.toolResults[0]);
		expect([read.preview, read.artifactId]).toEqual([output, childResult.manifest[0]!.id]);
		const resultCall = of(rows, "A", "reply").find(row => row.ordinal === 2)?.toolResults[0] ?? "";
		expect(resultCall).not.toMatch(/binding_conflict|result_conflict|collaboration_http_/);
		expect(json(resultCall).requestId).toBe(root.id);
		expect(of(rows, "main", "reply").filter(row => row.ordinal === 0)).toHaveLength(1);
		expect(rig.store.eventsAfter(convB.id, 0, -1).filter(e => e.type === "message.user")).toHaveLength(0);
		evidence("F3-1c", { root: root.id, child: child.id, rootResult: rig.store.agentResult(root.resultId)?.text, childFile: childResult.manifest[0]!.sha256,
			activations: rig.store.agentActivations(root.id).map(x => `${x.direction}:${x.state}`).sort() }, rig.h.home);
	} finally { await rig.stop(); }
}, 300000);
