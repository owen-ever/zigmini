# Task 5 parent follow-up

The independent verifier returned `needs-fix`, not approval. It observed that a failed compaction became `unknown/stopped` after watcher reconciliation, and found no committed task5 tree or final claim-inclusive security receipt.

The parent took file, staging, evidence and execution ownership from `st_01a15e4b`. No new work was delegated back. The worker's existing final scanner is not evidence for this changed follow-up input. Its source worktree remains isolated at the common-rule baseline until the corrected unit is committed.

## Reproduction and correction

The new shared guard `watcher-restores-compaction-failure-after-reconnect-and-store-reopen` uses the actual `Store` and `WorkWatcher`. Before the fix, `bun test test/unit/work-watch.test.ts -t watcher-restores-compaction-failure` failed with expected `compaction_failed` after reconnect, exit 1.

`WorkWatcher` now records only safe compaction failure state and its reset as existing `observation` updates. It restores those observations when creating live state. Recorded request IDs prevent a repeated failed terminal from changing the original failure time. Explicit new-run reset persists across another store reopen. Raw provider errors are not stored in this state.

The guard covers same-object reconnect, a new watcher with a reopened Store, repeated terminal delivery, original failure timestamp, public-marker exclusion, and a new run followed by another restart. No operating DB, service, provider, browser or Android process is used.

## Results

- Before fix: one targeted regression failed as expected, exit 1.
- After fix: `bun test test/unit/hub.test.ts test/unit/work-watch.test.ts`, 139 passed, exit 0.
- Actual `bun run typecheck`, exit 0. The installed TypeScript has no language server; this is compiler evidence, not an LSP pass.
- Fresh bounded code mutation passed: seed `240743249`, eight mutants sampled from 41, eight killed, zero survivors, exit 0. The new restart guard killed mutations that disabled persistence. The existing runner reported one passed file and no failed, timed-out or unrun file.
- Six shared guards cover nine new gateway behavior tests. Including the two Android scenarios gives six guards among eleven tests.
- The corrected staged tree passed the existing fixed security gate: `bun test test/unit/private-strings.test.ts -t "every file git tracks|every commit, tag|files npm would pack"`, three passed, zero failed, exit 0. This included the final correction, DoneClaim, follow-up receipt, initial independent findings and mutation evidence. All reachable Git history and npm/APK sources were checked. No scanner or allowlist was changed.

## Resources and remaining work

Parent scratch root: `/tmp/zgw-compaction-watch-parent-5N94tc`, with isolated home/tmp/cache children. Unit, typecheck, mutation and security monitors completed. Mutation ran under the shared mutation slot and existing runner with a task-local lock, a 150-second post-acquisition limit, and a separate one-hour queue monitor.

Cleanup found zero processes referencing either the parent's root or the original worker's removed root. A successful `lsof` cwd inspection found zero processes in the notices worktree. The parent scratch root, cache and local lock were removed with an explicit absence receipt.

The atomic commit containing this receipt binds the corrected source, docs and evidence; its exact SHA is recorded by the subsequent independent delta verifier. Independent delta verification remains the task5 acceptance gate. Candidate web/Android/live/runtime gates still belong to task 7.
