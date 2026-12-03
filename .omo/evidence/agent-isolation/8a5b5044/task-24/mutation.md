# task-24 mutation

Runner: test/mutation/agent-isolation-t24.test.ts (existing in-house mutator test/fixtures/mutation.ts, operators of that file plus
RELATIONAL_FLIP; each mutant runs every guard of test/unit/agent-isolation-t24.guards.ts in a child process against a mutated copy of
src/ and host/omo-bridge/). Regions: MUTATION_REGIONS in that guards file (27 regions over agent-control.ts KnowledgeLock, file-core.ts
kernel lock / publish exact check / identity-checked move / locked(), store.ts keep rule and listing, artifacts.ts classification and
move, the collector). Local only; not in test:all or CI. Command (slot launcher, kind mutation, clean env):
`ZGW_MUTATION_COUNT=1000 ZGW_MUTATION_EVIDENCE_DIR=<task-24>/mutation-runs bun test test/mutation/agent-isolation-t24.test.ts`

Sentinel ratio: new test cases 18 (16 unit guards + contract scenario G + the mutation test). Mutation sentinels: the 16 guards, all in
the mutation guard set: 16/18 = 89 % (>= 20 %). Input randomisation is not used.

## Gate runs on the final bytes (fresh random seeds, sample = all candidates)

| Run | Seed | Candidates | Killed | Survivors | EQUIVALENT | Log |
| --- | --- | --- | --- | --- | --- | --- |
| g-mutation-1 | 1293524088 | 88 | 88 | 0 | none | gates/g-mutation-1.log, mutation-runs/*seed1293524088.json |
| g-mutation-2 | 666626268 | 88 | 88 | 0 | none | gates/g-mutation-2.log, mutation-runs/*seed666626268.json |

## Development runs (before the gates; all candidates)

| Run | Seed | Result | Action |
| --- | --- | --- | --- |
| dev 1 | 77166112 | 75/94, 19 survivors | Added guards: lock file replaced by a copy, forged incarnation while holding, held lock not re-taken (mtime), lockFile race (spy on lstatSync), move with a stale identity, same-bytes artifact replacement before the tombstone, open request's completed receipt, interrupted request with running/unknown activation. Simplified lines that were unreachable or redundant instead of listing them as equivalent: unbound stage rule to `stage?.state !== "invalidated"` (a sealed stage only goes staged -> invalidated; deny/cancel precede any seal, store.ts answerAgentStage), `taken !== -1` (openat returns -1 on error), receipt `files` extraction, `claimLock` without `?? false`; narrowed the collector region to the new keep line (the `!row` line is the pre-existing re-list guard). |
| dev 2 | 1516304738 | 85/85 | - |
| dev 3 | 50234300 | 88/88 | after the open-claim rule (premise P4) and the widened receipt region |

## Existing mutation specs whose anchors pointed at replaced lines

The old lock lines (`held && !ours && live(held.pid)`, `const ours = held?.sessionId`, `claimLock(root, sessionId)`) and the old
trash check (`!grant.revoked || ...`) no longer exist. Each anchor now names the line that carries the same rule and that the spec's
own guards exercise:
- test/unit/agent-compaction.guards.ts: `if (fd === null) return false;` (an overlapping session is refused) and `const claimLock = ...`.
- test/unit/agent-control.guards.ts: `if (!claimLock()) return` and the release-ownership line `if (this.fd !== undefined && this.current(this.fd)) unlinkSync(this.path);`.
- test/mutation/agent-collaboration-gaps-http.test.ts: `if (!grant.revoked) return "grant_live";` (same match/values).

| Run | Seed | Result |
| --- | --- | --- |
| agent-collaboration-gaps-http | 2827857913 | 10/10 |
| agent-compaction (first anchors, pointed at the legacy-record and current() lines) | 791605160 | 8/11; 3 survivors on lines those old guards never exercise -> anchors moved as above |
| agent-compaction (final anchors) | 1063660678 | 8/8 |
| agent-control (first anchors) | 946677185 | 37/39; survivors: legacy-record line (moved as above) and the apply_patch `..` deletion (below) |
| agent-control (final anchors) | 419399779 | 37/38; only survivor: the apply_patch `..` deletion |
| agent-control on pristine d7b96066, same seed | 946677185 | 38/39; the same apply_patch `..` deletion survives (pre-existing, bug candidate B-t24-2) |

B-t24-2 (pre-existing, not in todo-24 code): the region anchor `return blocked(WRITE_DOTDOT_REASON)` matches two lines of
host/omo-bridge/agent-control.ts (2 on d7b96066 as well); the first match is the apply_patch target check, and deleting it survives the
agent-control guards on d7b96066 and on the final bytes (later realpath/inside checks still refuse the path, so no guard sees the
difference). Not changed here: it is outside todo 24.
