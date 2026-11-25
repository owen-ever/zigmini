# Bug finding F3: a managed agent cannot call any granted MCP tool

For the orchestrator to number in `docs/patch-notes-next.md` (this task does not edit that file).

- Title: a registered (managed) agent's granted MCP server tools are never exposed or callable; ungranted MCP tool schemas can reach the model.
- Status: fixed in this attempt (uncommitted, worktree `feat/agent-isolation-8a5b5044-w2e2-t10`), not on dev.

## Symptom

- An owner grants an MCP server tool (for example `_ast_grep/search`) to an agent. The agent session never offers the tool to the model, and a model call of the engine's registered name (`mcp__ast_grep_search`) ends `agent_tool_not_allowed`.
- An MCP tool that registers after the policy push stays hidden until an unrelated later push.
- While the MCP extension registers tools it activates its direct tools itself, so ungranted MCP tool schemas were offered to the model until the next agent-control push (calls were still refused by the agent-control gate).

## Cause (confirmed)

Confirmed by code flow and by the real-engine contract `test/contract/agent-code-tools.contract.test.ts` (fail-first log `logs/ff-contract-2.log`: the granted `mcp__ast_grep_search` is never activated).

1. The gateway pushes an MCP grant to the agent session by the server's tool name, not by the engine's registered name. Worktree base `cf0ad1d8`: `src/agent/tool-delivery.ts:104-105` (enginePolicy: `toolName: originalName`) and `:594-596` (grantedToolNames: `grant.toolName`), so the push names `search`.
2. agent-control keeps only pushed names that an engine registration has: `host/omo-bridge/agent-control.ts:771` (`registeredAs(name)`). No engine tool is named `search`, so the grant is dropped, and the tool_call gate at `:1110` refuses `mcp__ast_grep_search` with `agent_tool_not_allowed`.
3. The engine names an MCP tool itself (`mcp/expose/naming.js`: `mcp_<server>_<tool>`, sanitized, collision suffixes, search-mode stubs), so the gateway cannot compute the name. The only exact identity is the dispatch identity the MCP extension registers per tool schema (`permission-system/dispatch-metadata.js`, operation JSON `[server, tool]`), which agent-control could not read.
4. Exposure was computed only when a push arrived. A later MCP registration runs the engine's `setActiveToolsByName` (via `registerToolsPreservingActiveSet` and the registry refresh) with the MCP extension's own intended set, which activates its direct tools, granted or not, until the next push.

## Present on origin/dev today

Yes (code reading at origin/dev `a914ffaa`, 2026-11-22): `src/agent/tool-delivery.ts:87` pushes MCP grants with `toolName: grant.toolKey.originalName`, `:336-337` grantedToolNames returns `grant.toolName`, `host/omo-bridge/agent-control.ts:358` keeps the pushed names, `:318` activeTools uses them, `:510` refuses any other name with `agent_tool_not_allowed`. The verifier's history (verify.json F3): introduced before this plan (6d0ac0c3, c5008291); todo 2 (cf3f5ded) added the push-time registry filter; todo 8 (15615539) changed the grant shape but kept the tool name.

## Impact

- Every managed agent: no granted MCP server tool (bundled `_ast_grep`, context7, grep_app, or an operator's MCP server) can be used, so MCP grants have no effect.
- Ungranted MCP tool descriptions could be sent to the model provider for a short time after an MCP registration (schema disclosure only; calls were refused).
- Main and work sessions are not affected (agent-control runs only for the agent role).

## Fix in this attempt

- One exposure rule, `toolExposure` (`src/agent/tool-catalog.ts`): an MCP server tool is exposed by its dispatch operation JSON `[server, tool]`, every other tool by its name. `enginePolicy` builds the MCP grant's operation with it and `grantedToolNames` pushes it.
- agent-control resolves the pushed exposures against the engine registry each time the active set is read (`grantedNames`), using the engine's dispatch identity (`registrationOf`, the same key as todo 1 and todo 8), so the exposed name is the engine's registered identity for exactly the granted (server, tool) and nothing else.
- agent-control installs its active set as the source of the session's whole active set (`installActiveTools`); the t10 engine patch makes `setActiveToolsByName` read it. Any activation path (MCP registration, tool search, lazy activation, registry refresh) can no longer activate an ungranted tool, and a granted tool that registers later is active at its registration.
- The t10 engine patch publishes `getDispatchIdentity` from every loaded instance of `dispatch-metadata.js` (the engine loads that module twice; confirmed by a scratch probe: the global set by one instance missed every MCP registration made through the other).
