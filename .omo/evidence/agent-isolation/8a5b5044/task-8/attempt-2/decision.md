# Task 8 attempt 2 - needs-plan-owner-decision (F2/F3: grants without resources)

Status: the engine and the gateway adapter now follow BC3 exactly, as instructed. A grant of a scoped tool covers only the resources it
names: `origin:` for webfetch hops, `provider:engine/web_search` for web_search, `mcp:<server>` for the MCP resource tools and
mentions. A grant that names none covers none (candidate dispatch.js resourceDecision; fetcher.js NETWORK_RESOURCES/agentRelease;
gateway host/omo-bridge/agent-tool-adapters.ts covered + ledgerGrants, unchanged). Proven by tests (H.md, F.md).

The open decision: with this rule there is no product path today that gives a registered agent a resource-scoped webfetch,
web_search or MCP-resource grant, and closing that needs files and design outside todo 8. I did not invent a policy for it.

## Proof (file:line in the worktree unless marked)

| Path that creates or delivers a grant | What it stores / sends | Source |
| --- | --- | --- |
| Held-call card (engine held the call, agent-control sends the card) | `scope: null` -> resources null | host/omo-bridge/agent-control.ts:632 (zgw_aside), :710 (held call) |
| Agent's own permission request (zgw_tool_request) | `scope: null` | host/omo-bridge/agent-tool-request.ts:159 |
| Owner's add from the agent editor | `resourcesJson(null)` | src/agent/tool-permissions.ts:1071 (ownerGrant) |
| Card answer | toolGrant {choice, proposalDigest} only; the stored scope is the proposal's (null above) | src/agent/tool-permissions.ts:575-581 |
| Owner's grant edit (API) | can add `scope.resources` (a new key classifies as narrowing and applies at once) | src/agent/tool-permissions.ts:1128-1180, :245-263; route POST /api/agents/:id/tool-permissions/:grantId/edit (:1567) |
| Owner's grant editor (web UI) | edits only keys the grant already has; a null-scope grant shows no field, so no origin/server can be added | web/agents.js:1663-1670 (scopeDraft), web/app.js:7197-7211 (renderScopeEditor) |
| Android | shows scope, cannot edit it | android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:2127-2159 |
| Legacy migration card | knowledge paths and web_search `provider:engine/web_search`; no webfetch or MCP item | src/agent/definition.ts:200-211 |
| Policy push to the engine | managed grant without resources -> `resources: []` (:91); legacy baseline names (LEGACY_SESSION_TOOLS incl. webfetch, web_search) and the session baseline -> `resources: []` (:66). The engine cannot tell a legacy name from a managed resource-less grant. | src/agent/tool-delivery.ts:61-67, :84-96 |

Consequences under BC3 (confirmed by the tests in this attempt for the engine rule; product reachability inferred from the table):
1. A managed agent whose webfetch / web_search / MCP-resource grant came from a card or the owner's add cannot use the tool at all
   (every call `agent_tool_denied: scope_not_granted`), including the held call that card approved. Plan acceptance "허용 공개 URL은
   작동" is met only for a grant that names its origins, which only the owner's edit API (no UI) can produce.
2. A legacy agent's pre-294 webfetch / web_search (BC4 "legacy baseline·명시적 migration은 유지") arrive as `resources: []` and are
   refused too: BC3 and BC4 conflict at the engine because tool-delivery.ts:66 collapses legacy names into the resource-less shape.
3. (Separate, pre-existing, inferred from code, confirmed for the engine side by a probe) Gateway-built MCP grants cannot match a
   real MCP call: enginePolicy pushes `toolName = toolKey.originalName` (e.g. `query-docs`), `owner = toolKey.ownerId` (a string)
   and the catalog operation (`query`) (src/agent/tool-delivery.ts:92, src/agent/tool-catalog.ts mcpEntry), while the engine's MCP
   dispatch identity is the exposed name (`mcp_context7_query-docs`) with an object owner (the MCP service entry) and the operation
   `["context7","query-docs"]` (E1 mcp/invocation.js:9-12, service-register.js:12-13; probe: identity owner type "object").
   policyGrantMatches compares them with `===` (candidate dispatch.js), so such a grant never matches.

## What would close it (for the plan owner; none of these files are todo 8's)
- A card or request that proposes the exact target resource of the held call (the gateway adapter already derives it: `origin:` of
  the URL, `mcp:<server>`, `provider:engine/web_search`): host/omo-bridge/agent-control.ts cardRequest, agent-tool-request.ts. No todo
  of the plan names this.
- A distinguishable legacy-baseline entry in the pushed policy (for example `resources` omitted for legacy names) and a matching engine
  rule, keeping BC4: src/agent/tool-delivery.ts (enginePolicy/withSessionBaseline, enginePolicyDigest), the engine authority. Todo 25
  supplies "mode/legacy baseline" as API state only; todo 30 owns the shipping manifest.
- An owner UI to add origins/servers to a grant: web/agents.js, web/app.js (todo 26 covers list/block/recovery UX, not adding scope).
- MCP grant shape alignment (item 3): src/agent/tool-delivery.ts / tool-catalog.ts or the engine identity (todo 1 / todo 30 area).

Decision needed: which rule the product applies to resource-less grants of scoped tools for managed and legacy agents, and which
todo carries resources from approval to the grant. Until then the uncommitted code follows BC3 literally.
