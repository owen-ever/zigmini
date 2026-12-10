# Agent isolation 8a5b5044, todo 8 on E2 (OMO 5.1.79), phase B

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2, branch feat/agent-isolation-8a5b5044-w2e2, HEAD c7ffbc63 (todo 7 on E2; verified clean before the merge).
Merge in progress, not committed: `git merge --no-ff --no-commit feat/agent-isolation-8a5b5044-w2-t08` (15615539, todo 8 attempt 3, verified on E1: verify-attempt-3.json, verify-scanfix.json).

## E2 source check (before use)

- ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw.
- host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json sha256 6ba5b04bd562aab08cf1b82c4634cbcfe5ebf446b976a5519df348a06d1e3435: all 91 E2 files = patchedSha256 (0 missing, 0 mismatches). `omo --version`: `omo 5.1.79 (engine: senpi 2026.11.18-3)`.

## Step 1: merge

Conflicts (3; one more than expected):
- .omo/evidence/agent-isolation/8a5b5044/qa-index.json: base 165 rows, ours 201 (+36: todo 1 on E2, todo 7, todo 7 on E2), theirs 216 (+51: todo 8). The 165 base rows are unchanged on both sides. Resolution: ours' 201 rows in order, then theirs' 51 new rows; 252 rows, 0 duplicates (by full row), valid JSON, same 1-space format. Then 2 rows for this phase (253-254 after the evidence writes).
- test/contract/agent-tool-engine.contract.test.ts: both sides appended one isolatedContract line at the same place (todo 7 restricted exec, todo 8 network). Resolution: both lines, todo 7 first; the todo 8 comment says "the same candidate engine" instead of "E1".
- test/fixtures/agent-isolation-candidate.manifest.json: ours' E2 manifest (base = agent-isolation-baseline.manifest.json, shipped 5.1.79 revision 1; revision 2; "about" unchanged) with omo-5.1.79-agent-isolation-t08.patch appended after t02, t03, t05, t07 and hashes recomputed (step 2).

Auto-merged, meaning checked:
- src/agent/tool-delivery.ts: todo 1's `usable()` (with `policyExclusion(grant.toolKey) === null`) gates every grant first; todo 8's MCP branch then pushes the usable MCP grant once as `{ toolName: tool, owner: server, operation: JSON [server, tool], resources }`. Both behaviours hold: excluded / not-provided / role-only / pre-todo-16 rows never reach enginePolicy or grantedOperations, and an MCP grant reaches the engine with its dispatch identity. policyExclusion of every MCP catalog row (context7 x2, grep_app, _ast_grep x3) is null, and server tools outside the catalog are null (BY_ENGINE_NAME skips MCP), so no MCP grant is dropped by the gate.
- host/omo-bridge/agent-tool-adapters.ts: todo 1's `case "owned_thread"` (adapter_not_ready) and todo 8's url/protectedHost/mcpServers/mcpToolServers/unnamedCovers/grantCovers both present. mcpToolServers reads the agent's active MCP grants without policyExclusion; equivalent to the engine's grantedMcpServers (which sees only usable grants) because no MCP catalog row is excluded today. Not changed (no behaviour difference now); noted for todo 30 if an MCP row ever becomes excluded.
- src/agent/tool-permissions.ts: todo 1's listedGrant/tool_not_grantable and todo 8's comment only.
- test/fixtures/agent-tool-engine.ts: todo 7's exec host and todo 8's mcpServers option (built-in mcp extension enabled only when set) both present; E2 baseline verification and home guard unchanged.
- test/unit/agent-tool-resume.guards.ts: todo 8's MCP grant shape guard (only theirs changed it).

Merge interaction found by the sweep (not a textual conflict): test/unit/agent-isolation-t01.guards.ts "T01 policy gate: grants of tools that must not run never reach the engine policy..." (added on the integration branch by 8b51d4e4, todo 1 on E2; absent on E1 15615539) expected the pre-todo-8 MCP grant tuple ["query-docs", "context7", "query"]. Todo 8 changed the pushed shape on purpose (on E1 a product-built MCP grant was refused with no_grant otherwise: verify-attempt-3.json D_tool_delivery). Fix: the expected tuple is the dispatch identity ["query-docs", "context7", JSON ["context7","query-docs"]]; the gate assertions (which six grants reach the policy, which seven are kept out, grantedOperations keys, recipient checks, blocked and stale epoch) are unchanged. Same correction todo 8 made in agent-tool-resume.guards.ts.

## Step 2: patch port

Method and every hand-resolved block: conflict-blocks.md.

| Patch | Targets | Merge result | E1 hunks | E2 hunks | sha256 |
|---|---|---|---|---|---|
| omo-5.1.79-agent-isolation-t08.patch | permission-system/dispatch.js, webfetch/fetcher.js, webfetch/tool.js, websearch/search.js, websearch/tool.js, mcp/resources.js, mcp/index.js | 4 blocks in 2 files (webfetch/tool.js 2, websearch/search.js 2) | 25 | 29 | 700fa4fa1a483c0a919695740294c07bb1e1dd1609f72792d026800ca2a3ab96 |

- Replay: E2 + t02, t03, t05, t07 (5.1.79) + the new t08 through src/engine/apply-patch.ts gives exactly the resolved texts (7/7). All 7 resolved files pass `node --check`.
- Order: t08 is applied after t07 (candidate manifest order), so the E1 finding V3-3 (t08's dispatch.js hunk headers written before t07) is resolved by construction: the new hunks are diffs against the t07 stage.
- Overlap with omo-5.1.79-agent-tool-authority.patch and t07: only permission-system/dispatch.js; clean merge, meaning check in conflict-blocks.md.
- IPV4_PROTECTED (fetcher.js) and the gateway table (agent-tool-adapters.ts) stay numeric octets; the patch has no dotted-quad literal.
- New on E2 (resolution 2): webfetch's 5.1.79 browser routes (signed-in read, app-shell render) are off for a governed session. New guard in ENGINE_GUARDS and 3 engine mutation regions; one existing region anchor re-indented (`...(agent === undefined ? {} : { agent })` is now inside the 5.1.79 ternary). All 33 engine anchors match exactly one line of the new patch.
- Removed: host/omo-check/patches/omo-5.1.51-agent-isolation-t08.patch (brought in by the merge; removed from index and working tree). git grep finds no remaining reference outside .omo.

## Candidate manifest (recomputed with the repo applier)

test/fixtures/agent-isolation-candidate.manifest.json sha256 777d44e1a1f1c3ad64d66a28102dcdceb5a68484565ec4daa892c8a763b78438: 20 files, patches t02, t03, t05, t07, t08 (all 5.1.79). dispatch.js and mcp/index.js patchedSha256 updated; 5 new files (webfetch fetcher.js, tool.js, websearch search.js, tool.js, mcp/resources.js) with originalSha256 = the E2 file and patchedSha256 = after the five patches. Every file the baseline lists has candidate originalSha256 = baseline patchedSha256 (0 mismatches). Every engine run's clone reported `candidate manifest sha256 777d44e1a1f1...` (logs/qa-t08.log; no 5.1.51 name in that log).

Unchanged: src/engine/compat.json (9c70c2677070a1b0f1c1aabf239255d1f821462a7eef3f15fa1babfe8acff2e6), host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json (6ba5b04b...), test/fixtures/agent-isolation-baseline.manifest.json (66264356...).

## Test-side edits (E1 names and defaults to E2)

- test/unit/agent-isolation-t08.guards.ts: PATCH -> omo-5.1.79-agent-isolation-t08.patch; buildEngine default source -> contractEngineRoot() and manifest name/version from the baseline's upstream omo (as t05/t07 guards on E2; the old default was the installed E1 ~/.zigmini/omo/5.1.51-zgw.8); the new browser-route guard, its /shell fixture page and 3 regions; one re-indented anchor. sha256 1619910b7ab93733b2a53e1c4d65502945b5d9f41e463aa04e2a957353e78e12.
- test/mutation/agent-isolation-t08.test.ts: comment and evidence target name (5.1.79 patch, E2).
- test/unit/agent-isolation-t01.guards.ts: the merge interaction above. sha256 ed18e7dae040a738f246e739fbd55719c8e955f5dd06084f9d063b390e0f3b66.
