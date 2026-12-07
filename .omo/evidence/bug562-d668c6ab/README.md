# Bug 562 fix (work d668c6ab): runs

Engine patch `host/omo-check/patches/omo-5.1.79-session-held-reopen.patch`, manifest revision 12 (`5.1.79-zgw.12`).
Every run used `bun run heavy <kind> --clean-env -- ...`; home written as `~`. The record of the bug and its first repro
is in `../bug562-reopened-rotation/`.

| Run | Engine | Result | File |
|---|---|---|---|
| committed `reopened-rotation` contract test, before the fix | contract engine rev 10 (`5.1.79-zgw.10`) | fail: "gave up reopening parked session" before the successor's 40th held poll (14.7 s) | runs/before-old-engine.raw.txt |
| contract engine build | rev 12 | exit 0 | runs/build-engine.raw.txt |
| committed `reopened-rotation` contract test, after the fix | contract engine rev 12 | 2 pass | runs/after-new-engine.raw.txt |
| impact probe: gateway main after the engine gave up (probes/impact-old-engine) | rev 10 | the old engine gave up; the gateway's next `open_session` on slot a was refused `session_held` (one holder) while slot b was still exiting; the bare test client does not retry, so the main turn did not complete in 60 s | runs/impact2-old-engine.raw.txt (first, uninstrumented run: runs/impact-old-engine.raw.txt) |
| control: same order on the fixed engine (probes/control-new-engine) | rev 12 | the engine waited past the old cap and reopened main after slot b released it; the gateway's open, the main turn, the rotation and the next turn completed on the same thread | runs/impact2-control-new-engine.raw.txt (attempt 1 used the old log pattern by mistake: runs/impact2-control-attempt1-stale-pattern.raw.txt) |
| mutation `engine-5179-session-held-reopen` | rev 12 guards | seed 902266226, 6/6 killed | runs/mutation.raw.txt, mutation/ |
| mutation attempt 1 | rev 12 guards | stopped before mutants: control 9.8 s over the 3 s limit (real 250 ms polls); the guards now fire the watch's poll timer at once | runs/mutation-attempt1-control-slow.raw.txt |
| isolated `./check-omo.sh 5.1.79` attempt 1 | built in an isolated home | stopped: `engine_version_invalid` (bug 565, npm warning read as the version) | runs/omo-check-attempt1-npm-warn.raw.txt |
| isolated `./check-omo.sh 5.1.79` attempt 2 | isolated `5.1.79-zgw.12` | contract 29 pass; unit 5956 pass, 2 fail: the 357 package pin still named revision 10 (fixed in this work), and the baseline mode test under a `wheel`-group TMPDIR (bug 566) | runs/omo-check-attempt2-357-pin-and-wheel-tmp.raw.txt, runs/omo-check-two-failures-*.raw.txt |
| isolated `./check-omo.sh 5.1.79` attempt 3 | isolated `5.1.79-zgw.12`, staff-group TMPDIR | exit 1. contract 29 pass; unit 5963 pass, 3 fail, 20 unhandled errors. The 3 failures (`cli-migrate` improvement 470 worktree tests, `work.test.ts` idle-wait guard) passed in attempt 2 and pass alone on the same candidate (162 pass, runs/omo-check-three-failures-alone.raw.txt); they fail only when check-omo runs all of `test/unit` in one process (cause not confirmed). The errors are engine guard files that need the contract engine (`engine_5179_guard_needs_contract_engine`); check-omo counts only `(fail)` lines | runs/omo-check.raw.txt |
| `test:all` attempt 1 on bc8141c2 | contract engine rev 12 | exit 1 only from TREE_CHECK: the run's own log was written inside the worktree. tsc passed; unit shared=369 alone=5 failed=none; contract shared=114 alone=3 failed=none | runs/test-all-bc8141c2-attempt1-tree-check.excerpt.txt |
| `test:all` attempt 2 on bc8141c2 (log outside the worktree) | contract engine rev 12 | exit 1: TREE_CHECK clean, unit failed=none, contract failed=shared from one test, `security-import.contract.test.ts:114` (one empty fake-model request; passed in attempt 1; bug 567) | runs/test-all-bc8141c2-attempt2.excerpt.txt |
| `test:all` attempt 3 on 1cbf2c83 (bc8141c2 + docs/evidence only, log outside the worktree) | contract engine rev 12 | exit 0: TREE_CHECK clean, unit shared=369 alone=5 failed=none, contract shared=114 alone=3 failed=none | runs/test-all-1cbf2c83-attempt3.excerpt.txt |

Operational impact of the old engine (rev 10):

- CONFIRMED (contract harness): the successor deletes the park after 8 `session_held` refusals, and the gateway's first open of
  main on the new slot can still meet `session_held` while the old slot exits.
- ESTIMATED (not run): the production gateway opens through the generation router, which retries `session_held` for up to
  60 s (`src/omo/generations.ts:301-316`, bugs 131 and 134), so main is expected to come back once the old slot exits.
