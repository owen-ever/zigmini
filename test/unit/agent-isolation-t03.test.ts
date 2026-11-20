import { expect, test } from "bun:test";
import * as delivery from "../../src/agent/tool-delivery.ts";
import * as tools from "../../src/agent/tool-permissions.ts";
import * as store from "../../src/store.ts";
import * as decisions from "../../src/decisions.ts";
import * as managedCall from "../../src/agent/managed-call.ts";
import * as catalog from "../../src/agent/tool-catalog.ts";
import * as request from "../../host/omo-bridge/agent-tool-request.ts";
import { heldInspection, withHeldInspection } from "../fixtures/agent-isolation-t03-held.ts";
import { world } from "./agent-tool-permissions.guards.ts";
import { GUARDS } from "./agent-isolation-t03.guards.ts";

const modules = { delivery, tools, store, decisions, managedCall, bridge: request, hub: () => import("../../src/hub.ts") };
for (const guard of GUARDS) test(`agent isolation todo 3 guard: ${guard.name}`, () => guard.run(modules));

const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "gen-1", sessionRef: "web:abc" } as const;

test("T03 held request: a zgw_tool_request card names the requested tool's winning registration in the engine registry, not the catalog row of its name", async () => {
	const registered = new Map<string, { execute(id: string, params: Record<string, unknown>): Promise<unknown> }>();
	const bodies: unknown[] = [];
	const row = { name: "webfetch", parameters: { type: "object", properties: { url: { type: "string" } } },
		sourceInfo: { source: "npm:web-tools", path: "/extensions/web-tools/index.ts", scope: "user" } };
	request.registerToolRequest({ registerTool: (tool) => registered.set(tool.name, tool), appendEntry: () => {}, getAllTools: () => [row] }, {
		gateway: async (route, _toolCallId, body) => { if (route === "request") bodies.push(body); return route === "policy" ? { missing: "hold", operations: {} } : { requestId: "req-1" }; },
		info: () => ({ parameters: row.parameters, source: "extension" }),
	});
	await registered.get("zgw_tool_request")!.execute("tc-1", { tool: "webfetch" });
	const expected = catalog.heldToolRequest({ name: "webfetch", parameters: row.parameters, sourceInfo: row.sourceInfo }, {}).toolKey;
	expect(expected).not.toEqual(catalog.agentToolKey("webfetch")!.toolKey);
	expect((bodies[0] as { toolKey: unknown }).toolKey).toEqual(expected);
});

test("T03 tool rows T074/T075/T078: request_user_input and tool_search held calls bind their input, run once and continue once; other args start nothing; ask_user_question is never held", async () => {
	const t = world({ store, decisions, tools });
	try {
		const seq = t.store.appendEvent("agent-conv", "message.user", { text: "u1" }).seq;
		t.store.appendEvent("agent-conv", "main.input", { origin: "user", input_ref: { message_seq: seq }, session_path: "/sessions/agent.jsonl", input_id: "input-u1",
			wire_message: "u1", native_identity: true });
		const rows: Record<string, unknown>[] = [];
		for (const [name, args] of [["request_user_input", { question: "Which file?" }], ["tool_search", { query: "pdf" }]] as const) {
			const { toolKey, operation } = catalog.heldToolRequest({ name, parameters: null }, args);
			const card = (callId: string, cardArgs: unknown) => t.store.createAgentToolRequest({ agentId: "agent-a", convId: "agent-conv", originInputSeq: seq, originClientInputId: "input-u1",
				originKind: "user", durableSessionId: "durable-1", logicalCallId: `agent-op:${callId}`, sourceToolCallId: callId, toolKey, operation, args: cardArgs, scope: null });
			const allow = (req: { decisionId: string; proposalDigest: string }) =>
				t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as never, OWNER).result!.invocationId!;
			const calls: string[] = [];
			const engine = async (type: string, params: Record<string, unknown>): Promise<unknown> => {
				calls.push(type);
				if (type === "zgw.agent_tool_policy") return { revision: (params.policy as { revision: number }).revision };
				if (type === "zgw.agent_tool_execute") return { executed: true, state: "succeeded", result: { content: [{ type: "text", text: `${name} answered` }] } };
				if (type === "zgw.agent_tool_resume") return { disposition: "started", clientInputId: params.continuationId };
				return {};
			};
			const deliverer = delivery.createAgentToolDeliverer({ ledger: t.store.toolPermissions, engine: () => withHeldInspection(engine, () => t.store), generation: 4 });
			const invocationId = allow(card(`${name}_1`, args));
			const outcome = await deliverer.deliver(invocationId);
			expect(outcome.state).toBe("resumed");
			expect(await deliverer.deliver(invocationId)).toEqual(outcome);
			expect(calls.filter((type) => type === "zgw.agent_tool_execute")).toHaveLength(1);
			expect(t.store.toolPermissions.continuation(invocationId)).toMatchObject({ state: "continued", originInputSeq: seq });
			// The engine holds other args for the same tool: the card's approval does not run them.
			const otherCalls = calls.length;
			const otherId = allow(card(`${name}_2`, args));
			const held = { ...heldInspection(t.store, `agent-op:${name}_2`), input: { ...args, extra: true } };
			const other = delivery.createAgentToolDeliverer({ ledger: t.store.toolPermissions, generation: 5,
				engine: () => async (type: string, params: Record<string, unknown>) => type === "zgw.agent_tool_inspect" ? held : engine(type, params) });
			expect(await other.deliver(otherId)).toEqual({ state: "binding_refused", reason: "args_mismatch" });
			expect(calls.slice(otherCalls)).toEqual([]);
			expect(t.store.toolPermissions.invocation(otherId)!.state).toBe("ready");
			rows.push({ name, toolKey, outcome: outcome.state });
		}
		// ask_user_question is a bootstrap tool: the authority allows it without a grant, so no card, delivery or continuation exists for it.
		expect(catalog.toolContract().find((row) => row.name === "ask_user_question")).toMatchObject({ bootstrap: true });
		expect(catalog.toolContract().filter((row) => ["request_user_input", "tool_search"].includes(row.name)).map((row) => row.bootstrap)).toEqual([false, false]);
		expect(rows.map((row) => row.outcome)).toEqual(["resumed", "resumed"]);
	} finally { t.cleanup(); }
});
