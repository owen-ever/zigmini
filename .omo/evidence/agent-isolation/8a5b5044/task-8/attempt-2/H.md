# Task 8 attempt 2 - H

- Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t08, branch feat/agent-isolation-8a5b5044-w2-t08, HEAD 6f449242eebaec3592f6ec6bb36d8ee80e4301e8, uncommitted. Attempt-1 evidence kept in task-8/ unchanged.
- Candidate engine: ~/.zigmini/omo/5.1.51-zgw.8 (E1 revision 8 verified) + t02, t03, t05, t08; candidate manifest sha256 2e1c013384df734cee8e2b7081806c93a782eecbc807f44059f64fd6740d5edc; t08 patch sha256 7bab74fb242ed2744deb04dca7723a4f5bfc7bc260c5bc25c1e07dc6657f7c1d (7 files: dispatch.js, webfetch fetcher.js + tool.js, websearch search.js + tool.js, mcp/resources.js, mcp/index.js).
- `git diff --numstat` (tracked, before the attempt-2 qa-index rows): qa-index.json +153/-0 (attempt 1, append-only), host/omo-bridge/agent-tool-adapters.ts +71/-2 (attempt 1, unchanged in attempt 2), test/contract/agent-tool-engine.contract.test.ts +2/-0, test/fixtures/agent-isolation-candidate.manifest.json +29/-3, test/fixtures/agent-tool-engine.ts +7/-1. New: the t08 patch, test/fixtures/agent-tool-mcp-server.ts, test/contract/agent-tool-network.contract.inproc.ts, test/unit/agent-isolation-t08.{guards,test}.ts, test/mutation/agent-isolation-t08.test.ts.
- Logs: attempt-2/logs/ (home as ~, temp as $TMPDIR). Disk before every heavy command 22-25 GiB available.

## Changes in attempt 2
- F1 (mention bypass): mcp/resources.js expandMcpResourceMentions(text, servers, ctx) expands only servers the governed session's current mcp_read_resource grant names (agentToolGuard + agentResourceAllowed, the tool's own check); a refused mention reads as an unknown server and nothing is read. mcp/index.js passes the input hook's ctx. CLI/main/work (no external authority) and a caller without ctx keep every server.
- F2/F3: one BC3 rule for every scoped class: dispatch.js resourceDecision covers exactly the named resource (no whole-tool kind); fetcher.js agentRelease checks the tool's resource from NETWORK_RESOURCES (webfetch `origin:<hop origin>`, web_search `provider:engine/web_search`, any other tool refused). Agrees with the gateway adapter (exact match, `provider:engine/web_search` for web_search). Product gap: decision.md.
- F4: the MCP cases now run on the registered agent path: test/fixtures/agent-tool-engine.ts option `mcpServers` (enables the engine's built-in mcp extension only when set) + local stdio fixture servers (test/fixtures/agent-tool-mcp-server.ts, call/read log). Document MCP via session.executeTool (preflight -> authority -> MCP dispatch -> server; the scripted model cannot spell hyphenated names), proxy MCP, MCP resources and mentions via model turns and owner input.

## TDD
- Red on the attempt-1 engine (attempt-2/logs/red-unit.log exit 1, 14 pass / 4 fail: resource-less webfetch allowed x2, governed mention expanded `private`, resource-less web_search searched; red-contract.log exit 1, 6 pass / 2 fail: resource-less webfetch fetched the page, governed mention inlined the private resource). The other registered MCP cases already passed before the change (they are the F4 evidence, not regressions).
- Green: logs/green-unit.log (18/18), logs/green-contract.log had 1 failure that was my test reading the whole conversation history (the earlier turn's legitimate expansion); the case now checks the turn's own user message, and the server log check is unchanged: green-contract-2.log 8/8; final text: final-contract-network.log 8/8.

## H runs (exit 0 unless noted)
| Scenario | Command (env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=~/.zigmini/omo/5.1.51-zgw.8 bun run heavy test -- ...) | Result |
| --- | --- | --- |
| Plan QA | bun test test/unit/agent-tool-adapters.test.ts test/contract/agent-tool-engine.contract.test.ts (logs/qa-plan.log) | 55 pass / 0 fail (T06 22, T02 9, T08 8 in their own processes) |
| todo-6 QA | harness-cleanup.contract.test.ts (logs/qa-todo6-harness.log) 3/3; agent-tool-engine.contract.test.ts reused from the identical plan-QA run | pass |
| t03/t04/t05 | bun test test/unit/agent-isolation-t03.test.ts test/unit/agent-isolation-t04.test.ts test/unit/agent-isolation-t05.test.ts (logs/qa-t03-t05-units.log) | 68 / 0 |
| agent-web | bun test test/unit/agent-web.test.ts test/unit/agent-tool-web.test.ts (logs/qa-agent-web.log) | 150 / 0 |
| tsc | bunx tsc --noEmit (logs/qa-tsc.log) | exit 0 (first run failed on one implicit-any in my new contract; typed; re-run green; contract re-run on the final text 8/8) |
| t08 unit | bun test test/unit/agent-isolation-t08.test.ts (logs/green-unit.log) | 18 / 0 |
| QA-T08-H registered webfetch | contract (logs/final-contract-network.log) | origin-named grant: page + same-origin redirect, 3 hops, 3 fence lookups, 3 page requests, gateway 0; resource-less grant refused (scope_not_granted), lookups +0 |
| QA-T08-H registered document MCP | same | exact-identity grant runs `context7:query-docs` once on the fixture server; server calls ["context7:call:query-docs"] |
| QA-T08-H registered MCP resources | same | list without a server shows only context7; read of context7 returns its body; server reads ["context7:read:context7://guide"] |
| QA-T08-H ungoverned unchanged | engine guards (unit) | webfetch, web_search, MCP list/read and mentions keep the engine's own path (no fence lookup, every server) |

Contract counters (AGENT_ISOLATION_T08_EVIDENCE, final run): QA-T08-H calls 3, hops 3, lookups 3, page 3, gateway 0, resourceLessGrantRefused true; document-mcp granted 1 refused 2 serverCalls [context7:call:query-docs]; proxy-mcp granted 1 refused 2 serverCalls [docsproxy:call:search]; mcp-resources listed [context7] reads [context7:read:context7://guide]; mcp-mention expanded [context7] refused 2 reads [context7:read:context7://guide]. Fixture receipt all 0 in every run.
