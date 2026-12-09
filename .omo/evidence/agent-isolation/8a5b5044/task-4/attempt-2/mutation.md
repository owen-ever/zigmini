# Task 4 attempt 2 - mutation

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1-t04, branch feat/agent-isolation-8a5b5044-w1-t04, HEAD cf3f5deda30ac8087d808d38b8e93baca61b6599 (uncommitted changes below).
- Engine: E1 installed 5.1.51-zgw.8, read only (AGENT_TOOL_ENGINE_SOURCE=~/.zigmini/omo/5.1.51-zgw.8). No engine patch and no candidate manifest in todo 4. Tool sources used by the built-in scan tools (sha256): grep/index.js 0d2f43d4...95ec, find.js bd9e1b07...f661, ls.js 7d3941ab...89c8, glob.js 7605f5bb...2322.
- Attempt 1 evidence is kept unchanged in ../ (H.md, F.md, A.md, mutation.md, cleanup.md, logs/); this folder adds attempt 2.

`git -C <wt> diff --stat` at the end of attempt 2 (tracked files; new files: test/unit/agent-isolation-t04.test.ts, test/unit/agent-isolation-t04.guards.ts, test/mutation/agent-isolation-t04.test.ts, evidence):

```
.../takeover-56c69b17/gaps/read/f3-receipts.jsonl  |  10 +-
 .../agent-isolation/8a5b5044/qa-index.json         | 306 +++++++++++++++++++++
 host/omo-bridge/agent-control.ts                   | 293 ++++++++++++++++++--
 src/agent/api.ts                                   |  11 +-
 src/agent/file-core.ts                             | 119 +++++++-
 src/agent/files.ts                                 |  81 ++++--
 6 files changed, 764 insertions(+), 56 deletions(-)
```
(f3-receipts.jsonl is rewritten by the existing test test/contract/agent-collaboration-read-engine.contract.test.ts on every run; it is not part of todo 4.)

Sentinel file: test/mutation/agent-isolation-t04.test.ts (guards: test/unit/agent-isolation-t04.guards.ts GUARDS; mutated copy of src/ and host/omo-bridge/).

New MUTATION_REGIONS in attempt 2: agent-control.ts scanCopy, startScan, endScan, the policy line for copies, the tool_result mapping; file-core.ts list(); src/agent/api.ts download refusals (4 lines from `if (target.area === "other")`), delete (5 lines from the trash-name loop: move, agent.updated, response) and restore (5 lines from freePath: move, agent.updated, response). The api.ts lines that use the core (`using content`, `content.read`/`content.move`) have no operator of the mutator, so the regions span the neighbouring statements whose mutants the guards must kill.

Candidates 157 (165 enumerated, 8 excluded as equivalent with reasons in EQUIVALENT: 1 from attempt 1 and 7 new: seen() `return false` deletion, startScan's final `return undefined`, the two rmSync force flips, list()'s openat-"." failure, readdir error branch, and the non-AgentContentError rethrow).

| run | command | seed | mutants | killed | survivors | evidence |
|---|---|---|---|---|---|---|
| full sweep 1/3 | `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=~/.zigmini/omo/5.1.51-zgw.8 ZGW_MUTATION_SEED=1312960407 ZGW_MUTATION_SLICE=1/3 ZGW_MUTATION_EVIDENCE_DIR=<this folder>/mutation bun run heavy mutation -- bun run test:mutation agent-isolation-t04` | 1312960407 | 53 | 53 | 0 | logs/mutation-sweep-1of3.log |
| full sweep 2/3 | same, SLICE=2/3 | 1312960407 | 52 | 52 | 0 | logs/mutation-sweep-2of3.log |
| full sweep 3/3 | same, SLICE=3/3 | 1312960407 | 52 | 52 | 0 | logs/mutation-sweep-3of3.log |
| sample | `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=~/.zigmini/omo/5.1.51-zgw.8 ZGW_MUTATION_EVIDENCE_DIR=<this folder>/mutation bun run heavy mutation -- bun run test:mutation agent-isolation-t04` (fresh random seed) | 2121996591 | 12 | 12 | 0 | logs/mutation-sample.log |
| final sample (after the type-only fix) | same | 375651691 | 12 | 12 | 0 | logs/mutation-final.log |

All exits 0. JSON per run in mutation/ (seed, mutants, killedBy). The sweep covers all 157 candidates exactly once (slices of one seeded shuffle). Replay: set ZGW_MUTATION_SEED (and ZGW_MUTATION_SLICE) to the same values.

New test cases: 28 guards in total, 8 of them new in attempt 2 (20 from attempt 1); all 28 are sentinels (the mutation run executes every guard), so the share is 100% (>= 20%).
