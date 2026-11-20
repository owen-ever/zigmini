# Task 1 attempt 2: F (QA-T01-F)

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

Command: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun test test/unit/agent-tool-catalog.test.ts test/unit/agent-tool-adapters.test.ts` -> exit 0, 85 pass / 0 fail (logs/qa.log).

Guard "T01-F: a re-registration under the same display name by another owner or schema runs zero times with the past grant". The registrations now come from the real E1 shapes. The grant was taken on the real `read` (builtin:read, builtin/temporary). Counters: runs=1 for the real registration. Every run below stays at 1:
- -e file `read`: deny unknown_operation, and invoke_exact -> no_grant.
- Changed schema: deny grant_not_active.
- Other harness origin `<builtin:files>`: deny grant_not_active.
- Gateway-folder `read`: deny unknown_operation.

New in attempt 2 (reload guard):
- The same MCP tool installed at another engine root keeps its digest.
- The same `query-docs` identity from another server (`context7b`) is `unrelated` to a context7 grant.
- A registration without the dispatch identity, a malformed operation, or the bracket-less `builtin:mcp` path is never the MCP tool. It stays opaque `builtin/engine/<name>`.
- 12 malformed-operation cases are checked: undefined, number, empty, `server/tool` text, broken JSON, arrays of length 1 and 3, empty parts, non-string part, array-like object, an array whose text is a valid operation, and null identity.

B-A19 (web_search_exa runs zero times even with a grant) and B-A20 (exact registration key) were kept. web_search_exa now uses its real extension path `<builtin:websearch>`.
