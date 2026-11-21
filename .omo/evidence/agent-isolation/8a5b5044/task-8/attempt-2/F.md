# Task 8 attempt 2 - F

Same worktree, HEAD, engine and commands as H.md. Logs: attempt-2/logs/final-contract-network.log (registered), green-unit.log (engine and gateway guards).

| Scenario | Where | Observed |
| --- | --- | --- |
| @mcp: mention of a server the read grant does not name (F1) | registered owner input + engine guard | the private mention stays as typed, the granted context7 mention is inlined; without a read grant (or with a resource-less one, or only a list grant) nothing is expanded; fixture server reads: only context7://guide (one read) |
| MCP read of another server; read grant naming no server | registered model turns | `agent_tool_denied: scope_not_granted`; server reads +0 |
| Docs MCP tool without its grant (schema readOnlyHint) / grant for another inner operation | registered executeTool | `agent_tool_denied`; server calls +0 |
| Resource-less webfetch / web_search grant (BC3) | registered + engine guards | `agent_tool_denied: scope_not_granted`, lookups +0, provider requests +0 |
| Redirect to the gateway (name -> loopback), private DNS answer, ungranted origin | registered | `agent_network_protected_address` / `scope_not_granted`; gateway calls +0 |
| Revoke during the response, abort, 5 MB cap | registered + engine guards | no body released (revokeReleased false, abortReleased false, capRefused true) |
| DNS replacement, mixed answer, unknown name, default ports | engine guards | 1 lookup per hop and the checked address only; refused; ENOTFOUND fails closed; 80/443 checked |
