# Task 1 attempt 2: mutation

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

Sentinel file: test/mutation/agent-isolation-t01.test.ts. It mutates the regions of test/unit/agent-isolation-t01.guards.ts MUTATION_REGIONS, which now include `function mcpOperation(`, the fixed path match in registrationOf, stableEntry, registrationDigest, unclassifiedDescriptor, describeTool, authorizeTool, readyOutcome, toolStatus, toolContract, heldToolRequest, and the adapters' browser_target case.

Final run (fresh seed):
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 ZGW_MUTATION_EVIDENCE_DIR=<attempt-2>/mutation-runs bun run heavy mutation -- bun run test:mutation agent-isolation-t01`
-> exit 0. `MUTATION_SEED seed=2087764694 sample=20 candidates=132 excluded=0`, `MUTATION_RESULT seed=2087764694 killed=20/20` (logs/mutation.log, mutation-runs/*seed2087764694.json). Replay: `ZGW_MUTATION_SEED=2087764694`.

Full sweeps (diagnostic, ZGW_MUTATION_COUNT=500 so all 132 candidates run):
- Sweep 1, seed 1423973143: 130/132 (logs/mutation-sweep.log). It found two real test gaps:
  - Deleting `if (typeof operation !== "string") return null;` survived: an array whose text is a valid operation would bind an MCP identity.
  - `stableEntry`'s `scope !== "temporary" && ...` -> `||` survived: the real-shape -e fixture has no root.
  Cases added: the array operation, and the real loose-file shape (resource-loader.js: local/temporary with its folder as root -> `local:evil.ts`).
- Sweep 2, seed 694078146: 132/132, 0 survivors (logs/mutation-sweep-2.log). It kills `path === MCP_EXTENSION_PATH` -> `!==`, the `mcp !== null` flip, every `mcpOperation` operator, and statement deletion.

Equivalent mutants excluded: none.

Counts for the todo: 18 new test cases. That is attempt 1's 17 plus the attempt-2 contract test. The attempt-2 guard changes extend existing guards and add no new cases. Of the 18, 12 are mutation sentinels (the guards), at least ceil(18 x 0.2) = 4.
