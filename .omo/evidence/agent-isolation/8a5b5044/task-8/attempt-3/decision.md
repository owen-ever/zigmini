# Task 8 attempt 3 - decisions (operator decision 2026-11-21 applied)

Status: settled from the code and the decision; no point is left for the plan owner.

## 1. webfetch / web_search grants that name no site
Rule (decision-bc3-20261121.md, plan BC3 line 84 as amended): a webfetch/web_search grant naming no site or provider covers every public target; a grant naming sites covers only them; gateway surfaces, loopback, internal addresses and protected targets are refused whatever the grant. Implemented in the engine (t08 patch UNNAMED_COVERS/resourceDecision, patch:98-125) and in the gateway checker (host/omo-bridge/agent-tool-adapters.ts:282-311 grantCovers/unnamedCovers, WHOLE_WEB_TOOLS :225). The protected checks run before the grant in both (engine agentTargetRefusal + DNS check per hop; adapter url()). src/agent/tool-permissions.ts:436-439 documents the rule (comment). "Names no site" means the grant lists no resources at all; a grant listing any resource is exact (so a web_search grant naming an origin does not search). Every other scoped tool ($web_search, x_search, read, ...) keeps the empty-intersection deny.

## 2. "Allowed MCP server" for server-less mcp_list_resources and @mcp: mentions
Chosen (A): a resource grant that names servers allows exactly those; one that names none allows the servers whose MCP tools the agent holds through their registered identity (an active grant of a ToolKey with sourceKind mcp; its ownerId is the server). Engine: grantedMcpServers (patch:105) from the pushed policy's MCP grants (operation JSON [server, tool], owner equal to the server or absent). Gateway: mcpToolServers (agent-tool-adapters.ts:282) over the effective grants of this agent, lifecycle and authority epoch. mcp_read_resource, server-less mcp_list_resources and mention expansion use the same check (attempt-2 F1 fix kept: nothing outside the set is read).

Why it follows from the code and the decision:
- The decision: inside the granted tool there is no separate server/resource choice, and an omitted server lists only the allowed servers (never every server, never unconditionally invalid; plan todo 8 line 288).
- The only place the code ties a server to an agent's permission is the MCP ToolKey: registrationOf (src/agent/tool-catalog.ts:212) and mcpEntry (:57) make ownerId the server from the engine's dispatch operation. A grant on such a key is the owner's consent to that server for that agent.

Rejected:
- (B) Servers the agent's session has (its bound skills' mcp.json, host/omo-bridge/agent-control.ts:222-226, or every connected server): that is "every server" of the session, which todo 8 line 288 forbids, and BC8 (plan line 89) says a skill binding creates no tool grant.
- (C) Only servers named on the resource grant (attempt-2 rule): the decision removes the server choice; no product path creates such names (attempt-2 decision.md table), so mcp_read_resource would never work.
Consequence of (A): a server with resources but no tools can be read only by a grant that names it (owner edit API). Recorded as a risk.

## 3. MCP grant shape (pre-existing bug, fixed because QA-T08-H needs it)
Proof that QA-T08-H cannot pass without it: red-contract-network on the pre-fix code, the ledger row context7/query-docs through enginePolicy -> "ExecuteToolError: agent_tool_denied: no_grant".
Root cause: the gateway pushed { toolName: originalName, owner: ownerId, operation: catalog operation } per catalog operation (src/agent/tool-delivery.ts, old line 92); the engine's MCP call is { toolName: exposed name, identity: { owner: <MCP service entry object>, operation: JSON [server, tool] } } (E1 mcp/invocation.js:9-12, agent-session.js _agentToolSource), compared with === (dispatch.js policyGrantMatches). No string grant can equal the object owner, and 'query' never equals the JSON operation.
Fix: the gateway pushes one grant per MCP tool with the engine's dispatch operation (tool-delivery.ts:97-100); the engine matches that grant shape by the dispatch operation, only for a call from the MCP extension (patch:60-87). Rejected alternative: make the engine ignore the gateway's catalog operation for owner-bearing grants (no gateway change). It keeps a field the engine cannot interpret, and the owner-only test would let an extension tool spelling owner "context7" borrow the grant.
