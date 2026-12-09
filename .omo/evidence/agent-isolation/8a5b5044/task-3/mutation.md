# Task 3 - mutation sentinels

- Worktree: `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1-t03`, branch `feat/agent-isolation-8a5b5044-w1-t03`, HEAD `cf3f5deda30ac8087d808d38b8e93baca61b6599` (todo 1 + todo 2). Changes are uncommitted.
- `git diff --stat` (tracked files):
```
host/omo-bridge/agent-tool-request.ts              |  15 ++-
 src/agent/tool-delivery.ts                         | 143 ++++++++++++++++++---
 src/agent/tool-permissions.ts                      |  92 +++++++++++--
 src/hub.ts                                         |  10 +-
 test/contract/agent-tool-resume.contract.test.ts   |   2 +
 .../agent-isolation-candidate.manifest.json        |   7 +-
 6 files changed, 230 insertions(+), 39 deletions(-)
```
  New files: `host/omo-check/patches/omo-5.1.51-agent-isolation-t03.patch`, `test/unit/agent-isolation-t03.guards.ts`, `test/unit/agent-isolation-t03.test.ts`, `test/contract/agent-tool-origin.contract.inproc.ts`, `test/mutation/agent-isolation-t03.test.ts`.
- Candidate engine: E1 source `~/.zigmini/omo/5.1.51-zgw.8` (revision-8 hashes verified by `buildEngineClone`), baseline manifest sha256 `19911ca33b9c6aa3c749b5ebf8bf30a81e165ca3b321d779c2adeaf642b81eb0`, candidate manifest sha256 `6660eccc821e29ca4f6e441c914dcfb2b65e1f9f2355591d5b3c88bd7737528f` (patches t02 + t03), t03 patch sha256 `9e1a6a20d6b7ca892e752d2df469591afdcca59b74513045e7054c347b4e6f1b`.
  t03 patched hashes: agent-session.js `7350275f733351b5f9013f339bb32b6a2e309a73f0243912b1bc0407e1672f91`, connection-handler.js `8be903abcafd402c974412e9c00ecff47f2068a2d755a782df0056dda3d515fb` (base = the t02-patched E1 files).
- Model: the fixture's local scripted HTTP server only. No paid or subscription model was called.

## Sentinels
`test/mutation/agent-isolation-t03.test.ts` mutates the regions in `MUTATION_REGIONS` of `test/unit/agent-isolation-t03.guards.ts`:
- tool-delivery.ts: heldInputMatches, bindHeldOperation, continueOnce, resumeAnswer, the binding call before policy, the execute expectation, and the deliverer's `continued` record;
- tool-permissions.ts: existingRequest, inputSeqOf, bindOrigin, continued, deliveryBinding;
- hub.ts: the request route's origin.
The 11 GUARDS run against each mutated copy of `src/` and `host/omo-bridge/`. Operators: equality flip, logical flip, negation removal, boolean flip, literal swap, return change, statement deletion. Each run draws a fresh seed, which is printed. `ZGW_MUTATION_SEED` replays it.
The t03 engine patch (agent-session.js, connection-handler.js) is not mutated: each mutant would need a full engine clone. Its behavior is asserted by the origin contract (H/F/A).

## Runs (all kept, failures included)
| log | seed | sample | result |
| --- | --- | --- | --- |
| logs/mutation.log | 255856031 | 16 of 113 | 15/16. Survivor: deleting `if (!binding || !engine.inspect) return null;` (a ready delivery with no binding was not guarded). Guard added (no binding / no inspect port runs without inspection). |
| logs/mutation-sweep.log | 1463788073 | 113 of 113 (ZGW_MUTATION_COUNT=500) | 103/113. Survivors: duplicate outcome, deliverer `continued` record, collaboration `stored` branch, bindOrigin without a row and sibling request check, existingRequest tool key/operation/scope conflicts, inspection answer with session but no state. Guards added for each. |
| logs/mutation-sweep-2.log | 1811764395 | 113 of 113 | 113/113 killed |
| logs/mutation-final.log | 1991828270 | 16 of 113 | 16/16 killed |

Final command: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 ZGW_MUTATION_EVIDENCE_DIR=<EVIDENCE>/task-3/mutation-runs bun run heavy mutation -- bun run test:mutation agent-isolation-t03` -> exit 0, `MUTATION_RESULT seed=1991828270 killed=16/16`. JSON results: `mutation-runs/`.
Equivalent mutants excluded: none.

## Case count
New test cases: 20 (11 unit guards, 1 held-request unit test, 8 contract scenarios), plus the mutation driver. Mutation sentinels: the 11 guards (11/20 >= ceil(20 x 0.20) = 4).
