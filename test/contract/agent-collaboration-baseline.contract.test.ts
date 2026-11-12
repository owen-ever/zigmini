/**
 * F3 D2 on the real engine: the pinned engine clone with the agent-tool-authority patch (as in
 * agent-collaboration-tool-permission.contract.test.ts), the real bridge, Hub, DecisionService and the 294 routes. A managed
 * agent with no grant replies through zgw_agent_result without a card; any other tool still raises the owner's card.
 */
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import { buildEngineClone } from "../fixtures/agent-tool-engine.ts";
import { gapsRig, type Observation } from "../fixtures/agent-collaboration-gaps-rig.ts";

const starts = (rows: readonly Observation[], actor: string, phase: string) => rows.filter(row => row.actor === actor && row.phase === phase && row.ordinal === 0);
const states = (rows: readonly Observation[], actor: string, phase: string) => rows.filter(row => row.actor === actor && row.phase === phase)
	.flatMap(row => row.toolResults.map(result => { try { return (JSON.parse(result) as { state?: unknown }).state ?? null; } catch { return null; } }));

test("F3-D2 a managed agent with no grant replies through zgw_agent_result without a card and the request completes once; zgw_aside still raises a card", async () => {
	const temp = mkdtempSync(join(tmpdir(), "d2b-engine-"));
	try {
		const rig = await gapsRig("d2b", undefined, { omoBin: join(buildEngineClone(temp), "node_modules/.bin/omo"), agentTools: true });
		try {
			// Given: B is a managed agent with no grant at all.
			const b = rig.define("B", []);
			rig.store.toolPermissions.startManaged(b);
			const convB = rig.hub().createConversation("B", b);
			await rig.script({
				"main:Q2D2_START": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "task", text: "Answer me." } }],
				"B:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "B DONE" } }],
				"B:Q2D2_ASIDE": [{ name: "zgw_aside", arguments: { operation: "open_owned", url: "https://example.com/" } }],
			});
			await rig.connect();
			const db = (rig.store as unknown as { db: Database }).db;
			const cards = () => db.query<{ decision_id: string; origin_kind: string; tool: string }, []>(
				"SELECT decision_id, origin_kind, json_extract(tool_key_json, '$.originalName') AS tool FROM agent_tool_requests").all();
			// When: main asks B, and B answers with zgw_agent_result.
			await rig.owner("main", "Q2D2_START");
			const request = () => rig.store.listAgentRequests("main").requests.find(r => r.targetConv === convB.id);
			await rig.waitUntil("B's request run settled (completed, or held on a card)", () => {
				const current = request();
				if (!current) return false;
				const runs = rig.store.agentActivations(current.id);
				return (current.state === "completed" && runs.some(x => x.direction === "reply" && x.quiesced)) ||
					(cards().length > 0 && runs.every(x => x.quiesced));
			});
			await rig.settle();
			let rows = await rig.observations();
			// Then: no card was asked, the result call ran, and the request completed with exactly one reply.
			expect(cards()).toEqual([]);
			expect(states(rows, "B", "request")).not.toContain("permission_pending");
			expect(starts(rows, "B", "request")).toHaveLength(1);
			expect(request()!.state).toBe("completed");
			expect(rig.store.agentActivations(request()!.id).filter(x => x.direction === "reply")).toHaveLength(1);
			expect(rig.store.agentActivations(request()!.id).filter(x => x.direction === "owner_answer")).toEqual([]);
			// When: the owner asks B directly, and B calls zgw_aside, which it has no grant for.
			const sessionB = await rig.sessionId(convB.id), cursor = rig.h.events.length;
			const asideSettled = rig.h.waitForEvent("B owner turn settled", e => e.type === "agent_settled" && e.sessionId === sessionB && rig.h.events.indexOf(e) >= cursor, 120000);
			await rig.owner(convB.id, "Q2D2_ASIDE");
			await asideSettled;
			await rig.waitUntil("B's zgw_aside card asked", () => cards().length === 1);
			await rig.settle();
			rows = await rig.observations();
			// Then: the other tool still raises the owner's card and is held, and nothing was refused.
			const [card] = cards();
			expect(card).toEqual({ decision_id: expect.any(String), origin_kind: "user", tool: "zgw_aside" });
			expect(rig.store.getDecision(card!.decision_id)).toMatchObject({ permission: false, status: "pending" });
			expect(states(rows, "B", "Q2D2_ASIDE")).toContain("permission_pending");
			expect(rig.errors).toEqual([]);
			expect(rig.store.eventsAfter(convB.id, 0).filter(e => e.type === "agent.collaboration.blocked")).toEqual([]);
			expect(rig.toolDeliveries).toEqual([]);
			console.log(`GAPS_EVIDENCE F3-D2-baseline ${JSON.stringify({ request: request()!.id, state: request()!.state, asideDecision: card!.decision_id })}`);
		} finally { await rig.stop(); }
	} finally {
		const trash = Bun.spawn(["/usr/bin/trash", temp], { stdout: "ignore", stderr: "pipe" });
		const [exit, stderr] = await Promise.all([trash.exited, new Response(trash.stderr).text()]);
		expect(exit, stderr).toBe(0);
	}
}, 600000);
