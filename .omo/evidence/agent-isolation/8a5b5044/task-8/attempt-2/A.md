# Task 8 attempt 2 - A

Same worktree, HEAD, engine and commands as H.md.

| Scenario | Where | Observed |
| --- | --- | --- |
| Proxy MCP (`mcp_docsproxy`, op call): inner identity decides | registered model turns, fixture server | grant for ["docsproxy","search"] runs search once; `remove` behind the same proxy and an op without an inner identity (describe) are refused; server calls ["docsproxy:call:search"] |
| Same exposed docs name, grant for another inner operation | registered executeTool | refused; never sent |
| External schema readOnly (fixture tools declare readOnlyHint) | registered executeTool | no grant -> refused; readOnly never allows |
| Encoded credential path, mapped and numeric loopback | registered model turns | `agent_network_protected_target` before any lookup, even when the grant names that origin |
| Deferred activation (executeTool activateInactiveTool) to the gateway | registered | `agent_network_protected_target`; lookups/page/gateway +0 |
| Opaque HTTP tool (args: grant) | registered preflight | exact approved arguments only |
| Mention via owner input (not a tool call) | registered | same server check as mcp_read_resource (F1) |

Adversarial classes: malformed input, prompt injection (model-chosen URLs/redirects/mentions) and stale state (revoke mid-response, policy replaced between turns) covered; cancel/resume covered by abort (a resumed held call runs through executeTool and the same fence: inferred from agent-session executeAgentToolOperation, not run here); dirty worktree checked (git -C, my files only); hung commands bounded (abort, timeouts, bounded readiness wait on the exact inventory event); misleading success output avoided (server-side call/read logs, fixture receipts, exit codes); repeated interruptions not applicable.
