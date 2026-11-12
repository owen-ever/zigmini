# Bug 236 verification summary (2026-11-05 KST, branch fix/bug-236-queued-instruction, base origin/dev 0e7a7656)

- Reproduction (engine 5.1.51-zgw.4, 3 runs): steer during a required question -> disposition queued, isStreaming true, no user message until the answer. Files: repro-engine-5151-zgw4.txt, recheck-20261105.txt.
- Release on the real engine (3 runs + committed contract test): empty-answer release -> question_resolved comment-submitted -> queued instruction delivered as a user message.
- tsc --noEmit: exit 0.
- Unit (scripts/test-split.ts unit, clean env, real security baseline): shared 220 files 3653 pass 0 fail; alone 4 files 66 pass 0 fail (private-strings 28/28 incl. tracked files and Git objects).
- Contract (ZGW_OMO_BIN = 5.1.51-zgw.4 test pin): shared 63 files 186 pass 0 fail 1 skip. Alone: reopened-rotation and update-restart-continuity each failed once (fixed 60 s / 30 s waits, different test each run) right after the shared run; afterwards branch 2/2 runs and base 0e7a7656 2/2 runs pass for both files. Judged timing (bug 264 class), not caused by this change: no restart, bridge or rotation code changed.
- An earlier contract run without ZGW_OMO_BIN failed 8 tests that require an explicit pinned engine (diagrams, turn-stats, request-rules); with the pin all pass.
- Mutation (fresh random seeds): first run seed 1153397494 left 2 survivors (guard gaps, not equivalent); guards were strengthened; replay of that seed with all 36 candidates killed 36/36; later seeds 1574669008, 1258706609, 359431843 killed 12/12; final tree seeds main-question-release 114700923 12/12, work-question-release 1614518602 12/12. JSON per run in this folder.
- New tests: 6 unit guards (mutation watched), 2 contract cases changed/added in blocked-work-question, 1 real-engine contract test. Mutation-watched share: 6 of 9 new or changed cases.
- Bug 291 (engine turn deadline ends a required question after 1 h) was recorded, then cancelled by the operator ("engine intent, not a bug"); no record kept.
