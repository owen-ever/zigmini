# Task 1 attempt 2: A (QA-T01-A)

Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1, branch feat/agent-isolation-8a5b5044-w1, HEAD 8f0255543a7f4eacc8f621e2ed6c4bfc209486e3 (uncommitted diff).

`git diff --stat` (tracked files):
```
host/omo-bridge/agent-tool-adapters.ts  |  24 ++--
 src/agent/tool-catalog.ts               | 203 +++++++++++++++++++++++++++++---
 src/agent/tool-permission-types.ts      |  14 ++-
 test/unit/agent-tool-adapters.guards.ts |  27 ++---
 test/unit/agent-tool-adapters.test.ts   |  26 +++-
 test/unit/agent-tool-catalog.test.ts    | 164 +++++++++++++++++++++++++-
 6 files changed, 404 insertions(+), 54 deletions(-)
```
Untracked files of this todo: test/contract/agent-tool-registry.contract.test.ts, test/mutation/agent-isolation-t01.test.ts, test/unit/agent-isolation-t01.guards.ts, test/unit/agent-isolation-t01.registry.json.

Engine E1: ~/.zigmini/omo/5.1.51-zgw.8 (read only, APFS-cloned with `cp -cR` into a temp folder per run). Manifest host/omo-check/patches/omo-5.1.51-gateway-port.manifest.json revision 8, sha256 c636fa0e7e1992214048c6fa7e9a270225deeb793afa6bb2a405a644e1f6f527; the contract test runs `verifyHashes(clone, manifest, "patchedSha256")` before it starts the engine.

Command: as F, exit 0, 85 pass / 0 fail (logs/qa.log).

Guard "T01-A" now starts from the real E1 `mcp__ast_grep_rewrite` registration (identity `["_ast_grep","rewrite"]`):
- With `annotations.readOnlyHint: true`, `exposure: "search"` and `allowLazyActivation: true` it keeps effect `local_write`, operations `["write"]` and the same digest.
- A grant on the real `mcp__ast_grep_search` gives `grant_tool_mismatch` for a write.

Kept from attempt 1, now with the real -e shape (owner `cli:evil.ts`):
- A foreign `readOnlyHint` stays exact-args external_write.
- A wildcard originalName grant gives grant_tool_mismatch.
- A foreign `zgw_work_report` is opaque, with no role; work -> unknown_operation.
- Foreign `ask_user_question` and `zgw_tool_status` are not bootstrap (no_grant).
- The real gateway `zgw_tool_status` is allowed.

Alias and lazy activation: getAllTools fields outside the identity (label, exposure, allowLazyActivation, searchText) never change the key (reload guard). The exposed name is display only: a collision-suffixed name with context7's identity is context7 (identity guard). Another extension's tool with a context7 identity stays `extension`.
Prompt injection (not applicable as text): no model text reaches registrationOf. Its inputs are the engine's sourceInfo and dispatch identity, and a forged identity on a non-MCP path is ignored (asserted).
